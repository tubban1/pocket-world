import { randomUUID } from 'node:crypto';
import type { Provider } from '../ai/provider.ts';
import { decide } from '../domain/mind.ts';
import { roll } from '../domain/rng.ts';
import { RULES } from '../domain/rules.ts';
import * as act from './acts.ts';
import { cadence, look, perform, ruleTurn, think, toIntent, townOpportunity } from './autopilot.ts';
import { erase } from './commands.ts';
import { GameError } from './errors.ts';
import { Tx, lockChars, ms, saveChar, settle, ts, type App, type CharRow } from './store.ts';

interface Job { id: string; kind: string; world_id: string | null; entity_id: string; due_at: Date; attempt: number; epoch: number | null; unique_key: string; lease_token: string }
export interface Drain { processed: number; failed: number; maxLagMs: number }
class LostLease extends Error {}
const LEASE_MS = 30_000, NIL = '00000000-0000-0000-0000-000000000000';

/** Finish or re-arm a job in the same transaction as its effect. A lost lease rolls the effect back too. */
async function finish(tx: Tx, j: Job, next: number | null) {
  const rows = next === null
    ? await tx.q('DELETE FROM pw.jobs WHERE id=$1 AND lease_token=$2 RETURNING id', [j.id, j.lease_token])
    : await tx.q('UPDATE pw.jobs SET due_at=$3, lease_until=NULL, lease_token=NULL, attempt=0, last_error=NULL WHERE id=$1 AND lease_token=$2 RETURNING id', [j.id, j.lease_token, ts(next)]);
  if (!rows.length) throw new LostLease();
}
const busyUntil = (c: CharRow) => c.travel?.arrive_at ?? c.activity?.ends_at ?? 0;

async function act_(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const tx = new Tx(q, app.now()), c = (await lockChars(q, [j.entity_id])).get(j.entity_id);
    if (c && (await settle(tx, c))) await saveChar(tx, c);
    // A newer walk may have replaced the one this job was for. Its own upsert already moved due_at and the lease.
    await finish(tx, j, c && busyUntil(c) > tx.now ? busyUntil(c) : null);
    await tx.flush();
  });
}
async function deadline(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const tx = new Tx(q, app.now());
    const [e] = await q('SELECT 1 FROM pw.world_events WHERE id=$1', [j.entity_id]);
    const later = e ? await act.deadline(tx, j.entity_id) : null;
    if (later !== null) await finish(tx, j, later);
    else await q('DELETE FROM pw.jobs WHERE id=$1 AND lease_token=$2', [j.id, j.lease_token]); // usually gone already: conclude() removes it
    await tx.flush();
  });
}
/** asleep: nobody here and nobody on autopilot. quiet: only autopilots, so townsfolk slow down too. */
async function townMood(tx: Tx, world: string): Promise<'asleep' | 'quiet' | 'awake'> {
  const [w] = await tx.q(`SELECT last_active_at, EXISTS (SELECT 1 FROM pw.characters c WHERE c.world_id=w.id AND c.kind='PLAYER' AND c.deleted_at IS NULL AND c.mode <> 'MANUAL' AND NOT c.paused) AS hosted FROM pw.worlds w WHERE id=$1`, [world]);
  if (!w) return 'asleep';
  return tx.now - ms(w.last_active_at) <= RULES.roomIdleMs ? 'awake' : w.hosted ? 'quiet' : 'asleep';
}
async function tick(app: App, j: Job, provider: Provider | null) {
  let proposal: Awaited<ReturnType<typeof think>> | null = null;
  if (provider && app.aiEnabled) {
    const [c] = await app.db.q<CharRow>("SELECT * FROM pw.characters WHERE id=$1 AND deleted_at IS NULL AND mode='AI' AND NOT paused AND account_id IS NOT NULL", [j.entity_id]);
    if (c && busyUntil(c) <= app.now()) proposal = await think(app, provider, c); // outside any transaction
  }
  const run = (mayAct: boolean) => app.db.tx(async (q) => {
    const tx = new Tx(q, app.now()), c = (await lockChars(q, [j.entity_id])).get(j.entity_id);
    // The epoch check is the takeover guarantee: once a person has control, nothing scheduled earlier may act.
    if (!c || c.mode === 'MANUAL' || c.paused || (c.kind === 'PLAYER' && j.epoch !== null && j.epoch !== c.control_epoch)) { await finish(tx, j, null); return; }
    const mood = c.kind === 'NPC' ? await townMood(tx, c.world_id) : 'awake';
    if (mood === 'asleep') { await finish(tx, j, null); return; }
    const before = c.version;
    if (await settle(tx, c)) await saveChar(tx, c);
    if (busyUntil(c) > tx.now) { await finish(tx, j, busyUntil(c) + 1_500); await tx.flush(); return; }
    if (mayAct) {
      if (c.mode === 'AI' && proposal && ['budget', 'calls', 'frozen', 'failing'].includes(proposal.reason)) await degrade(tx, c, proposal.reason);
      if (c.paused) { await finish(tx, j, null); await tx.flush(); return; }
      if (proposal?.proposal) {
        const s = await look(q, c, tx.now), stale = proposal.proposal.control_epoch !== c.control_epoch;
        const intent = stale ? null : toIntent(proposal.proposal, s);
        await perform(tx, c, intent ?? decide(s.mind, s.scene));
      } else await ruleTurn(tx, c);
    }
    await q('UPDATE pw.characters SET tick = tick + 1 WHERE id=$1', [c.id]);
    const wait = cadence(c, tx.now, roll('cadence', c.id, c.tick)) * (mood === 'quiet' ? 3 : 1);
    await finish(tx, j, Math.max(tx.now + wait, busyUntil(c) + 4_000));
    if (c.version !== before || mayAct) await tx.flush();
  });
  try { await run(true); } catch (e) {
    if (!(e instanceof GameError)) throw e; // a rule said no, so nothing was written: look again next time
    await run(false);
  }
}
/** Out of budget: continue for free, or stop, exactly as the player chose. */
async function degrade(tx: Tx, c: CharRow, reason: string) {
  if (c.policy.fallback_mode === 'PAUSED') c.paused = true; else c.mode = 'RULE';
  c.control_epoch += 1;
  await saveChar(tx, c);
  await tx.q('UPDATE pw.jobs SET epoch=$2 WHERE unique_key=$1', [`tick:${c.id}`, c.control_epoch]);
  tx.emit(c.world_id, 'mode_changed', c.id, c.version, { reason }, c.id);
}
async function guestExpire(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const tx = new Tx(q, app.now());
    const [g] = await q('SELECT expires_at, revoked_at FROM pw.guest_sessions WHERE id=$1', [j.entity_id]);
    if (g && !g.revoked_at && ms(g.expires_at) > tx.now) return finish(tx, j, ms(g.expires_at));
    const [row] = await q('SELECT id FROM pw.characters WHERE guest_id=$1 AND deleted_at IS NULL', [j.entity_id]);
    const c = row && (await lockChars(q, [row.id])).get(row.id);
    if (c) await erase(tx, c); // also removes this job
    else await finish(tx, j, null);
    await tx.flush();
  });
}
async function opportunity(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const tx = new Tx(q, app.now());
    if ((await townMood(tx, j.entity_id)) === 'asleep') return finish(tx, j, null);
    await townOpportunity(tx, j.entity_id);
    await finish(tx, j, tx.now + RULES.opportunityMs);
    await tx.flush();
  });
}
async function maintenance(app: App, j: Job) {
  await app.db.tx(async (q) => {
    const now = app.now(), ago = (h: number) => ts(now - h * 3600_000);
    await q('DELETE FROM pw.event_log WHERE occurred_at < $1', [ago(48)]);
    await q('DELETE FROM pw.actions WHERE created_at < $1', [ago(48)]);
    await q('DELETE FROM pw.rate_counters WHERE window_start < $1', [ago(24)]);
    await q('DELETE FROM pw.guest_access WHERE expires_at < $1', [ago(1)]);
    await q('DELETE FROM pw.claim_codes WHERE expires_at < $1', [ago(24)]);
    await q('DELETE FROM pw.login_states WHERE expires_at < $1', [ago(1)]);
    await q('DELETE FROM pw.oauth_codes WHERE expires_at < $1', [ago(24)]);
    await q('DELETE FROM pw.oauth_tokens WHERE expires_at < $1', [ago(24)]);
    await q('DELETE FROM pw.growth_events WHERE occurred_at < $1', [ago(90 * 24)]);
    await q('DELETE FROM pw.scheduler_runs WHERE at < $1', [ago(72)]);
    await q('DELETE FROM pw.memories m USING (SELECT id, row_number() OVER (PARTITION BY character_id ORDER BY occurred_at DESC, ordinal DESC) AS n FROM pw.memories) x WHERE x.id=m.id AND x.n > 400');
    await finish(new Tx(q, now), j, now + 3600_000);
  });
}

export async function claim(app: App, limit: number, world?: string): Promise<Job[]> {
  const now = app.now();
  return app.db.q<Job>(`UPDATE pw.jobs SET lease_until=$2, lease_token=$3, attempt=attempt+1 WHERE id IN (
      SELECT id FROM pw.jobs WHERE status='QUEUED' AND due_at <= $1 AND (lease_until IS NULL OR lease_until <= $1) ${world ? 'AND world_id=$5' : ''} ORDER BY due_at LIMIT $4 FOR UPDATE SKIP LOCKED)
    RETURNING *`, [ts(now), ts(now + LEASE_MS), randomUUID(), limit, ...(world ? [world] : [])]);
}
export async function runJob(app: App, j: Job, provider: Provider | null): Promise<boolean> {
  try {
    switch (j.kind) {
      case 'act': await act_(app, j); break;
      case 'deadline': await deadline(app, j); break;
      case 'tick': await tick(app, j, provider); break;
      case 'opportunity': await opportunity(app, j); break;
      case 'guest_expire': await guestExpire(app, j); break;
      case 'maintenance': await maintenance(app, j); break;
      default: throw new Error(`unknown job kind ${j.kind}`);
    }
    return true;
  } catch (e: any) {
    if (e instanceof LostLease) return true; // someone else owns it now; our effects were rolled back
    const recurring = ['tick', 'opportunity', 'maintenance'].includes(j.kind), dead = j.attempt >= 3 && !recurring;
    const error = e instanceof GameError ? e.reason : `${e.code ?? ''} ${e.message}`.trim().slice(0, 200);
    app.log({ level: 'error', msg: dead ? 'job_dead' : 'job_failed', kind: j.kind, job: j.id, attempt: j.attempt, error });
    await app.db.q('UPDATE pw.jobs SET status=$3, due_at=$4, lease_until=NULL, lease_token=NULL, last_error=$5 WHERE id=$1 AND lease_token=$2',
      [j.id, j.lease_token, dead ? 'DEAD' : 'QUEUED', ts(app.now() + (j.attempt >= 3 ? 300_000 : 5_000 * 3 ** j.attempt)), error]).catch(() => {});
    return false;
  }
}
export async function drain(app: App, o: { worker: string; provider?: Provider | null; limit?: number; world?: string; concurrency?: number }): Promise<Drain> {
  const jobs = await claim(app, o.limit ?? 40, o.world), out: Drain = { processed: 0, failed: 0, maxLagMs: 0 };
  if (!jobs.length) return out;
  const now = app.now(), queue = [...jobs];
  for (const j of jobs) out.maxLagMs = Math.max(out.maxLagMs, now - ms(j.due_at));
  await Promise.all(Array.from({ length: Math.min(o.concurrency ?? 6, jobs.length) }, async () => {
    for (let j = queue.shift(); j; j = queue.shift()) (await runJob(app, j, o.provider ?? null)) ? out.processed++ : out.failed++;
  }));
  await app.db.q('INSERT INTO pw.scheduler_runs (worker, at, processed, failed, max_lag_ms) VALUES ($1,$2,$3,$4,$5)', [o.worker, ts(app.now()), out.processed, out.failed, Math.min(out.maxLagMs, 2_000_000_000)]);
  return out;
}
export async function ensureMaintenance(app: App) {
  await app.db.q("INSERT INTO pw.jobs (kind, entity_id, due_at, unique_key) VALUES ('maintenance',$1,$2,'maintenance') ON CONFLICT DO NOTHING", [NIL, ts(app.now() + 60_000)]);
}
/** Drives the town with no client connected. Used by the standalone worker and, time-boxed, by the cron route. */
export async function runWorker(app: App, o: { worker: string; provider?: Provider | null; signal: AbortSignal; idleMs?: number }) {
  await ensureMaintenance(app);
  const total = { processed: 0, failed: 0, maxLagMs: 0 };
  while (!o.signal.aborted) {
    let r: Drain = { processed: 0, failed: 0, maxLagMs: 0 };
    try { r = await drain(app, o); } catch (e: any) { app.log({ level: 'error', msg: 'drain_failed', error: String(e.message).slice(0, 200) }); }
    total.processed += r.processed; total.failed += r.failed; total.maxLagMs = Math.max(total.maxLagMs, r.maxLagMs);
    if (r.processed + r.failed === 0) await new Promise<void>((done) => { const t = setTimeout(done, o.idleMs ?? 1_000); o.signal.addEventListener('abort', () => { clearTimeout(t); done(); }, { once: true }); });
  }
  return total;
}
