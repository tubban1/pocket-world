import { randomUUID } from 'node:crypto';
import { reserve, settleUsage } from '../ai/budget.ts';
import { HOSTED_TOOLS, type Observation, type Provider } from '../ai/provider.ts';
import { token } from '../core/secrets.ts';
import type { Q } from '../core/db.ts';
import type { Contracts } from '../contracts/index.ts';
import { BIOMES, type Biome, type Text } from '../world/elements.ts';
import { create, tick } from '../world/engine.ts';
import { Refusal } from '../world/refuse.ts';
import { RULES } from '../world/rules.ts';
import { genesis } from '../world/state.ts';
import { PLAY, control, register, type Call } from './play.ts';
import { SOCIAL, finishRun, inbox } from './social.ts';
import { fair, steward } from './steward.ts';
import { blankWorld, insertWorld, lockWorlds, ms, newId, readWorld, saveWorld, schedule, ts, turnOf, type App, type World } from './store.ts';
import { RULEBOOK, nextActions, planet } from './view.ts';

interface Job { id: string; kind: string; world_id: string | null; entity_id: string; due_at: Date; attempt: number; epoch: number | null; lease_token: string }
export interface Drain { processed: number; failed: number; maxLagMs: number }
export interface Brain { provider?: Provider | null; contracts?: Contracts }
class LostLease extends Error {}
const LEASE_MS = 45_000, NIL = '00000000-0000-0000-0000-000000000000';

/** Finish or re-arm a job in the same transaction as its effect. A lost lease rolls the effect back too. */
async function finish(q: Q, j: Job, next: number | null) {
  const rows = next === null ? await q('DELETE FROM pw.jobs WHERE id=$1 AND lease_token=$2 RETURNING id', [j.id, j.lease_token])
    : await q('UPDATE pw.jobs SET due_at=$3, lease_until=NULL, lease_token=NULL, attempt=0, last_error=NULL WHERE id=$1 AND lease_token=$2 RETURNING id', [j.id, j.lease_token, ts(next)]);
  if (!rows.length) throw new LostLease();
}
const attended = (w: World, now: number) => now - w.seen_at < RULES.attendedMs;
async function tickPlanet(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const now = app.now(), w = (await lockWorlds(q, [j.entity_id])).get(j.entity_id);
    // Nobody around and nobody in charge: the planet sleeps, costs nothing, and catches up when someone looks.
    if (!w || w.p.kind !== 'home' || (!w.house && w.p.mode !== 'rule' && w.p.mode !== 'hosted' && now - w.seen_at > RULES.sleepMs)) return finish(q, j, null);
    const t = turnOf(w, now); tick(t); await saveWorld(q, w, t); await finish(q, j, now + (attended(w, now) ? RULES.tickMs : w.house ? RULES.idleTickMs : w.p.mode === 'manual' ? RULES.idleTickMs : 3 * RULES.tickMs));
  });
}
const stewardCall = (app: App, w: World, epoch: number): Call => ({ app, actor: {}, locale: 'en', origin: 'host', steward: { epoch } });
/** One decision for a planet someone handed over. The epoch the job was scheduled under travels into the write, so a takeover always wins. */
async function hostPlanet(app: App, j: Job, brain: Brain) {
  const w = await readWorld(app.db.q, j.entity_id), now = app.now(), epoch = j.epoch ?? 0;
  if (!w || w.p.epoch !== epoch || (w.p.mode !== 'rule' && w.p.mode !== 'hosted')) return app.db.tx((q) => finish(q, j, null));
  const c = stewardCall(app, w, epoch), run = async (tool: string, args: Record<string, unknown>) => { try { return await PLAY[tool](c, { ...args, world_id: w.p.id, idempotency_key: randomUUID() }); } catch (e) { if (e instanceof Refusal) return e; throw e; } };
  if (w.house) await answerMail(app, w, c);
  let act = null as { tool: string; arguments: Record<string, unknown> } | null, mode = w.p.mode;
  if (mode === 'hosted') {
    const p = brain.provider, held = p && brain.contracts ? await reserve(app, p, w.p.id, epoch) : null;
    if (!held) { // money, time or provider is gone: hand over to the free rules, and say so in the chronicle
      await app.db.tx(async (q) => { const x = (await lockWorlds(q, [w.p.id])).get(w.p.id); if (x && x.p.epoch === epoch) { const t = turnOf(x, now); await control(q, x, t, 'rule', now); await saveWorld(q, x, t); } else await finish(q, j, null); }); return;
    }
    const seen: Observation = { rules: RULEBOOK('en'), goal: w.p.goal, planet: planet(w, 'en', now, { owner: true, detail: 'brief' }), suggestions: nextActions(w, 'en', now), tools: Object.fromEntries(HOSTED_TOOLS.map((n) => [n, brain.contracts!.get(n)!.inputSchema.properties])), budget_left_usd: (w.budget.limit - w.budget.spent - w.budget.reserved) / 1e6 };
    const r = await p!.propose(seen, AbortSignal.timeout(28_000)); await settleUsage(app, p!, held, r);
    if (r.ok && (HOSTED_TOOLS as readonly string[]).includes(r.intent.tool)) {
      const args = { ...r.intent.arguments, world_id: w.p.id }, full = { ...args, idempotency_key: randomUUID(), expected_version: w.p.version, control_epoch: epoch }, bad = brain.contracts!.inputError(brain.contracts!.get(r.intent.tool)!, full);
      if (!bad) { const out = await run(r.intent.tool, args); if (!(out instanceof Refusal)) act = r.intent; }
    }
    if (act) return rearm(app, j, w, now);
  }
  // The free rules take this turn: because that is what was asked for, or because the model had nothing usable to say.
  const x = act ? null : steward((await readWorld(app.db.q, w.p.id)) ?? w, app.now()); if (x) await run(x.tool, x.arguments);
  await rearm(app, j, w, now);
}
async function rearm(app: App, j: Job, w: World, now: number) { const roll = (j.due_at.getTime() / 1000) % 60; await app.db.tx((q) => finish(q, j, now + (w.house ? 9 : attended(w, now) ? 1.2 : 3) * 60_000 + roll * 1000)); }
/** Only house planets answer by themselves. A person's consent is never given for them, whoever is hosting. */
async function answerMail(app: App, w: World, c: Call) {
  const box = await inbox({ ...c, actor: {} }, w.p.id), send = async (tool: string, i: Record<string, unknown>) => { try { return await SOCIAL[tool](c, { ...i, world_id: w.p.id, idempotency_key: randomUUID() }); } catch (e) { if (e instanceof Refusal) return null; throw e; } };
  for (const x of box.trades) if (!x.mine) await send('respond_trade', { offer_id: x.offer_id, accept: fair(x.offered, x.requested) });
  for (const x of box.collisions) if (!x.mine && x.status === 'asked') await send('respond_collaboration', { request_id: x.request_id, accept: true });
  for (const x of box.challenges) {
    let arena = x.arena_id; if (!x.mine && x.status === 'asked') arena = (await send('respond_challenge', { invitation_id: x.invitation_id, accept: true }))?.delta.arena_id ?? null;
    if (arena && x.my_score === null) await playArena(app, arena);
  }
}
/** A house planet plays its own copy with the same free rules and the same number of moves as anyone. */
export async function playArena(app: App, arena: string) {
  for (let i = 0; i <= RULES.arenaActions; i++) {
    const w = await readWorld(app.db.q, arena); if (!w || !w.p.moves) break; const x = steward(w, 0); if (!x) break;
    try { await PLAY[x.tool](stewardCall(app, w, w.p.epoch), { ...x.arguments, world_id: arena, idempotency_key: randomUUID() }); } catch (e) { if (!(e instanceof Refusal)) throw e; break; }
  }
  await finishRun(app, arena, { force: true });
}
/** Forget a planet: its words, its links and its owner. The bodies stay as nameless rows only where another planet's family tree points at them. */
export async function eraseWorld(q: Q, id: string, now: number) {
  for (const t of ['chronicle', 'receipts', 'neighbours', 'sky_events']) await q(`DELETE FROM pw.${t} WHERE planet_id=$1`, [id]);
  await q('DELETE FROM pw.neighbours WHERE other_id=$1', [id]); await q("UPDATE pw.lives SET title='{\"zh\":\"\",\"en\":\"\"}', story='{\"zh\":\"\",\"en\":\"\"}' WHERE planet_id=$1", [id]); await q('UPDATE pw.shares SET revoked_at=$2 WHERE planet_id=$1 AND revoked_at IS NULL', [id, ts(now)]);
  await q("UPDATE pw.eggs SET status='revoked' WHERE planet_id=$1 AND status='open'", [id]); await q("UPDATE pw.trades SET status='broken', closed_at=$2 WHERE status='open' AND (from_id=$1 OR to_id=$1)", [id, ts(now)]); await q("UPDATE pw.encounters SET status='declined', proposal='', closed_at=$2 WHERE status='asked' AND (from_id=$1 OR to_id=$1)", [id, ts(now)]); await q("UPDATE pw.encounters SET proposal='' WHERE from_id=$1", [id]);
  await q("UPDATE pw.matches SET status='declined', closed_at=$2 WHERE status IN ('asked','running') AND (from_id=$1 OR to_id=$1)", [id, ts(now)]); await q("UPDATE pw.discoveries SET title='{\"zh\":\"\",\"en\":\"\"}' WHERE planet_id=$1", [id]);
  await q("UPDATE pw.planets SET deleted_at=$2, owner_guest=NULL, owner_account=NULL, goal='', memory='{}', name='{\"zh\":\"\",\"en\":\"\"}', open=false, mode='manual', epoch=epoch+1 WHERE id=$1 OR (kind='arena' AND arena->>'home_id'=$1::text)", [id, ts(now)]);
  await q('DELETE FROM pw.jobs WHERE entity_id=$1 OR world_id=$1', [id]);
}
async function expireGuest(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const now = app.now(), [g] = await q('SELECT expires_at, revoked_at FROM pw.guest_sessions WHERE id=$1 FOR UPDATE', [j.entity_id]); if (g && !g.revoked_at && ms(g.expires_at) > now) return finish(q, j, ms(g.expires_at));
    const rows = await q("SELECT id FROM pw.planets WHERE owner_guest=$1 AND kind='home' AND deleted_at IS NULL", [j.entity_id]); await finish(q, j, null); for (const r of rows) await eraseWorld(q, r.id, now); await q('UPDATE pw.guest_sessions SET revoked_at=coalesce(revoked_at,$2) WHERE id=$1', [j.entity_id, ts(now)]);
  });
}
/** The first wish on each of them, made with the same rules and the same essences as anyone's. After that they are on their own. */
const FIRST: Record<Biome, Text> = { ocean: { zh: '一头背上驮着小屋的鲸', en: 'a whale carrying a small house on its back' }, crystal: { zh: '一只头上戴着提灯的猫头鹰', en: 'an owl wearing a lantern on its head' }, volcanic: { zh: '一条戴着冰柱王冠的红龙', en: 'a red dragon with a crown of icicles' }, garden: { zh: '一只背着森林的老鹿', en: 'an old deer carrying a forest on its back' } };
/** Four quiet planets run by the free rules, one per biome, so nobody ever arrives in an empty sky. */
export async function ensureHouse(app: App) {
  const now = app.now(), have = new Set((await app.db.q('SELECT biome FROM pw.planets WHERE house AND deleted_at IS NULL')).map((r) => r.biome));
  for (const biome of BIOMES) if (!have.has(biome)) await app.db.tx(async (q) => {
    const id = newId(), p = genesis({ id, seed: token(32), now, biome, mode: 'rule' }), w = blankWorld(p, { house: true, cohort: 'house', open: true }); await insertWorld(q, w);
    const t = turnOf(w, now), { being, draw } = create(t, 'life', { resource_ids: p.units.slice(0, 2).map((u) => u.id), concept: FIRST[biome].en, traits: [] }); being.story = FIRST[biome]; await register({ q, now }, w, t, being);
    // Made by the house, and written down like anyone's: what was spent, on which draw, under which rules.
    const receipt = newId(); await q('INSERT INTO pw.receipts (id, scope, idempotency_key, tool, payload_hash, planet_id, at, draw, rule) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [receipt, 'house', id, 'create_life', '', id, ts(now), draw, p.rule]); await saveWorld(q, w, t, { receipt });
    await schedule(q, 'tick', id, id, now + 5_000); await schedule(q, 'host', id, id, now + 6_000, 1);
  }).catch((e: any) => { if (e.code !== '23505') throw e; });
}
async function maintenance(app: App, j: Job) {
  await ensureHouse(app); const now = app.now(), ago = (h: number) => ts(now - h * 3600_000), q0 = app.db.q;
  for (const r of await q0("SELECT s.arena_id FROM pw.scores s JOIN pw.challenges c ON c.id=s.challenge_id WHERE s.finished_at IS NULL AND (c.closes_at < $1 OR EXISTS (SELECT 1 FROM pw.matches m WHERE m.challenge_id=s.challenge_id AND m.status='running' AND m.expires_at < $1 AND s.home_id IN (m.from_id, m.to_id))) LIMIT 50", [ts(now)])) await finishRun(app, r.arena_id, { force: true });
  await app.db.tx(async (q) => {
    for (const [t, col, h] of [['receipts', 'at', 72], ['rate_counters', 'window_start', 24], ['guest_access', 'expires_at', 1], ['claim_codes', 'expires_at', 24], ['login_states', 'expires_at', 1], ['oauth_codes', 'expires_at', 24], ['oauth_tokens', 'expires_at', 24], ['growth_events', 'occurred_at', 90 * 24], ['scheduler_runs', 'at', 72], ['essences', 'spent_at', 30 * 24]] as const) await q(`DELETE FROM pw.${t} WHERE ${col} < $1`, [ago(h)]);
    await q('DELETE FROM pw.chronicle c USING pw.planets p WHERE p.id=c.planet_id AND c.seq < p.seq - 500'); await q("DELETE FROM pw.sky_events WHERE status <> 'open' AND closed_at < $1", [ago(7 * 24)]); await finish(q, j, now + 3600_000);
  });
}
/** Scheduled by v0.3. Its tables are kept for regression only, so these rows are cleared as they come due. */
const RETIRED = new Set(['act', 'deadline', 'opportunity', 'guest_expire']);

export async function claimJobs(app: App, limit: number, world?: string): Promise<Job[]> {
  const now = app.now();
  return app.db.q<Job>(`UPDATE pw.jobs SET lease_until=$2, lease_token=$3, attempt=attempt+1 WHERE id IN (SELECT id FROM pw.jobs WHERE status='QUEUED' AND due_at <= $1 AND (lease_until IS NULL OR lease_until <= $1) ${world ? 'AND world_id=$5' : ''} ORDER BY due_at LIMIT $4 FOR UPDATE SKIP LOCKED) RETURNING *`, [ts(now), ts(now + LEASE_MS), randomUUID(), limit, ...(world ? [world] : [])]);
}
export async function runJob(app: App, j: Job, brain: Brain): Promise<boolean> {
  try {
    if (j.kind === 'tick') await tickPlanet(app, j); else if (j.kind === 'host') await hostPlanet(app, j, brain); else if (j.kind === 'expire') await expireGuest(app, j); else if (j.kind === 'maintenance') await maintenance(app, j);
    else if (RETIRED.has(j.kind)) await app.db.tx((q) => finish(q, j, null)); else throw new Error(`unknown job kind ${j.kind}`);
    return true;
  } catch (e: any) {
    if (e instanceof LostLease) return true; // someone else owns it now; our effects were rolled back
    const dead = j.attempt >= 3 && !['tick', 'host', 'maintenance'].includes(j.kind), error = e instanceof Refusal ? e.reason : `${e.code ?? ''} ${e.message}`.trim().slice(0, 200);
    app.log({ level: 'error', msg: dead ? 'job_dead' : 'job_failed', kind: j.kind, job: j.id, attempt: j.attempt, error });
    await app.db.q('UPDATE pw.jobs SET status=$3, due_at=$4, lease_until=NULL, lease_token=NULL, last_error=$5 WHERE id=$1 AND lease_token=$2', [j.id, j.lease_token, dead ? 'DEAD' : 'QUEUED', ts(app.now() + (j.attempt >= 3 ? 300_000 : 5_000 * 3 ** j.attempt)), error]).catch(() => {});
    return false;
  }
}
export async function drain(app: App, o: { worker: string; limit?: number; world?: string; concurrency?: number } & Brain): Promise<Drain> {
  const jobs = await claimJobs(app, o.limit ?? 40, o.world), out: Drain = { processed: 0, failed: 0, maxLagMs: 0 }; if (!jobs.length) return out;
  const now = app.now(), queue = [...jobs]; for (const j of jobs) out.maxLagMs = Math.max(out.maxLagMs, now - ms(j.due_at));
  await Promise.all(Array.from({ length: Math.min(o.concurrency ?? 6, jobs.length) }, async () => { for (let j = queue.shift(); j; j = queue.shift()) (await runJob(app, j, o)) ? out.processed++ : out.failed++; }));
  await app.db.q('INSERT INTO pw.scheduler_runs (worker, at, processed, failed, max_lag_ms) VALUES ($1,$2,$3,$4,$5)', [o.worker, ts(app.now()), out.processed, out.failed, Math.min(out.maxLagMs, 2_000_000_000)]); return out;
}
export async function ensureMaintenance(app: App) { await app.db.q("INSERT INTO pw.jobs (kind, entity_id, due_at, unique_key) VALUES ('maintenance',$1,$2,'maintenance') ON CONFLICT DO NOTHING", [NIL, ts(app.now())]); }
/** Keeps planets alive with no client connected. Used by the standalone worker and, time-boxed, by the cron route. */
export async function runWorker(app: App, o: { worker: string; signal: AbortSignal; idleMs?: number } & Brain) {
  await ensureHouse(app); await ensureMaintenance(app); const total = { processed: 0, failed: 0, maxLagMs: 0 };
  while (!o.signal.aborted) {
    let r: Drain = { processed: 0, failed: 0, maxLagMs: 0 }; try { r = await drain(app, o); } catch (e: any) { app.log({ level: 'error', msg: 'drain_failed', error: String(e.message).slice(0, 200) }); }
    total.processed += r.processed; total.failed += r.failed; total.maxLagMs = Math.max(total.maxLagMs, r.maxLagMs);
    if (r.processed + r.failed === 0) await new Promise<void>((done) => { const t = setTimeout(done, o.idleMs ?? 1_000); o.signal.addEventListener('abort', () => { clearTimeout(t); done(); }, { once: true }); });
  }
  return total;
}
