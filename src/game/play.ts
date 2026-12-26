import type { Q } from '../core/db.ts';
import { acceptable, clean } from '../core/moderation.ts';
import { canonical, sha256, token } from '../core/secrets.ts';
import { arenaNow, challengeOf, score, type Objective } from '../world/arena.ts';
import type { Axis, Element, Locale } from '../world/elements.ts';
import { create, discover, evolve, judge, propose, settle, targetOf, type Turn } from '../world/engine.ts';
import { Refusal, refuse } from '../world/refuse.ts';
import { RULES } from '../world/rules.ts';
import { genesis, type Being, type Mode, type Planet } from '../world/state.ts';
import { allow, guestHash, homeOf, limit, newWorldKey, owns, scopeOf, type Actor } from './auth.ts';
import { blankWorld, count, insertWorld, lockWorlds, need, newId, readWorld, saveWorld, schedule, ts, turnOf, unschedule, type App, type World } from './store.ts';
import { being, factText, nextActions, planet, sky, standing, RULEBOOK, type Detail, type Next } from './view.ts';

export type Origin = 'web' | 'mcp' | 'app' | 'host';
export interface Call { app: App; actor: Actor; locale: Locale; origin: Origin; ip?: string; aiReady?: boolean; /** Set only by the scheduler: the epoch it was allowed to act under. */ steward?: { epoch: number } }
export type Input = Record<string, any>;
export interface Ctx { q: Q; w: World; t: Turn; receipt: string; now: number; other: (id: string) => { w: World; t: Turn } }
export const detailOf = (c: Call): Detail => (c.origin === 'web' || c.origin === 'app' ? 'full' : 'brief');
type Out = { delta: Record<string, unknown>; draw?: number; /** The action continues on another planet: what to do there, and nothing about this one's pockets. */ next?: Next[]; extra?: Record<string, unknown>; /** Rows that point at lives born in this same turn. */ after?: () => Promise<void> };

/** Same key and same request give the first answer back; the same key for something else is refused. */
async function claimKey(q: Q, scope: string, tool: string, input: Input, now: number): Promise<{ id: string; old?: any }> {
  const { world_key: _k, ...body } = input, hash = sha256(`${tool}:${canonical(body)}`), id = newId();
  const [row] = await q('INSERT INTO pw.receipts (id, scope, idempotency_key, tool, payload_hash, planet_id, at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (scope, idempotency_key) DO NOTHING RETURNING id', [id, scope, input.idempotency_key, tool, hash, input.world_id ?? null, ts(now)]);
  if (row) return { id };
  const [old] = await q('SELECT payload_hash, result FROM pw.receipts WHERE scope=$1 AND idempotency_key=$2', [scope, input.idempotency_key]);
  if (!old || old.payload_hash !== hash || !old.result) refuse('idem');
  return { id, old: { ...old.result, replayed: true } };
}
/**
 * The only way a planet changes on request. One transaction holds the idempotency record, the planet's row lock, ownership,
 * control epoch and version checks, the rule itself, the facts and the stored receipt. Any refusal rolls all of it back.
 */
export async function act(c: Call, tool: string, i: Input, o: { others?: string[]; /** Control changes and answers to others do not depend on what the planet looks like. */ loose?: boolean; takeover?: boolean }, body: (x: Ctx) => Promise<Out> | Out) {
  const { app } = c; if (!c.steward) allow(c.actor, 'world:write');
  return app.db.tx(async (q) => {
    const now = app.now(), scope = c.steward ? `steward:${i.world_id}` : scopeOf(c.actor), key = await claimKey(q, scope, tool, i, now); if (key.old) return key.old;
    const worlds = await lockWorlds(q, [i.world_id, ...(o.others ?? [])]), w = worlds.get(i.world_id) ?? refuse('not_found');
    if (!c.steward && !owns(w, c.actor)) refuse('not_yours');
    let news: string[] | undefined; try {
      if ((c.steward?.epoch ?? i.control_epoch ?? w.p.epoch) !== w.p.epoch) refuse('epoch');
      if (!c.steward && !o.takeover && (w.p.mode === 'rule' || w.p.mode === 'hosted')) refuse('hosted');
      if (!o.loose && !c.steward && i.expected_version !== w.p.version) { news = (await q('SELECT kind, params FROM pw.chronicle WHERE planet_id=$1 ORDER BY seq DESC LIMIT 3', [w.p.id])).reverse().map((r) => factText(r.kind, r.params, c.locale, w.p)); refuse('stale', { v: w.p.version }); }
      const turns = new Map<string, Turn>(), other = (id: string) => { const x = worlds.get(id) ?? refuse('not_found'); if (!turns.has(id)) turns.set(id, turnOf(x, now)); return { w: x, t: turns.get(id)! }; };
      const { t } = other(w.p.id), out = await body({ q, w, t, receipt: key.id, now, other });
      if (w.p.kind === 'arena') { t.now = arenaNow(w.p); settle(t); } // the move itself took five minutes
      const resolved = judge(t); for (const [id, x] of turns) await saveWorld(q, worlds.get(id)!, x, { receipt: key.id, command: id === w.p.id });
      await out.after?.();
      const result = { status: 'ok' as const, receipt_id: key.id, replayed: false, world_id: w.p.id, world_version: w.p.version, control_epoch: w.p.epoch, rule_version: w.p.rule, draw: out.draw ?? null, delta: { ...out.delta, ...(out.next ? {} : { energy: w.p.moves ?? w.p.energy, resources: w.p.units.map((u) => ({ resource_id: u.id, element: u.element })) }), ...(w.p.kind === 'arena' ? { arena: standing(w.p, challengeOf(w.p.seed).objective) } : {}), sky_resolved: resolved.map((e) => sky(w.p, e, c.locale)) }, ...out.extra, next_actions: out.next ?? nextActions(w, c.locale, now) };
      await q('UPDATE pw.receipts SET result=$2, planet_id=$3, draw=$4, rule=$5 WHERE id=$1', [key.id, result, w.p.id, out.draw ?? null, w.p.rule]);
      return result;
    } catch (e) { if (e instanceof Refusal) e.at = { world_version: w.p.version, control_epoch: w.p.epoch, ...(news ? { changed: news } : {}) }; throw e; }
  });
}
const words = (raw: unknown, max: number): string => { const s = clean(String(raw ?? '').replace(/<[^<>]{0,80}>|[<>]/g, ' ')); return s ? acceptable(s, max) ?? refuse('words') : ''; };

/** The registry credits the first body of its kind. Wording, colour and size do not count, so nobody can rename their way to a first. Growing changes a body too, but only an arrival makes history. */
export async function register(x: { q: Q; now: number }, w: World, t: Turn, b: Being, arrival = true) {
  if (w.p.kind !== 'home') return { first: false, seen: 0 };
  const [r] = await x.q('INSERT INTO pw.discoveries (trait_key, life_id, planet_id, title, first_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (trait_key) DO UPDATE SET seen = discoveries.seen + 1 RETURNING seen, (seen = 1) AS first', [b.key, b.id, w.p.id, b.title, ts(x.now)]);
  if (r.first && arrival) t.fact('first_of_kind', [b.id], { title: b.title });
  return { first: r.first as boolean, seen: Number(r.seen) };
}
/** Where the weathers that just moved will come to rest if nothing else changes. */
const heading = (p: Planet, moved: object) => { const to = targetOf(p); return Object.fromEntries((Object.keys(moved) as Axis[]).map((a) => [a, Math.round(to[a])])); };
/** Arena moves are kept as they were made, so anyone can replay a finished run from its seed. */
async function log(x: Ctx, move: Record<string, unknown>) { if (x.w.p.kind === 'arena') await x.q('UPDATE pw.scores SET moves = moves || $2::jsonb WHERE arena_id=$1', [x.w.p.id, JSON.stringify([move])]); }

export const PLAY: Record<string, (c: Call, i: Input) => Promise<any>> = {
  discover_resources: (c, i) => act(c, 'discover_resources', i, {}, async (x) => {
    const r = discover(x.t, i.region_id); await log(x, { do: 'discover', region_id: i.region_id });
    return { draw: r.draw, delta: { kind: 'found', region_id: r.region, found: r.found.map((u) => ({ resource_id: u.id, element: u.element })), ...(r.found.length > 1 ? { notes: [c.locale === 'zh' ? '运气好：这次多找到了一份（8% 的机会）。' : 'Lucky: a second one turned up (an 8% chance).'] } : {}) } };
  }),
  create_life: (c, i) => make(c, i, 'life'),
  create_object: (c, i) => make(c, i, 'object'),
  evolve_entity: (c, i) => act(c, 'evolve_entity', i, {}, async (x) => {
    const r = evolve(x.t, { entity_id: i.entity_id, resource_id: i.resource_id, desired_trait: words(i.desired_trait, 120), design: i.design }); await log(x, { do: 'evolve', ...i, idempotency_key: undefined, world_id: undefined, expected_version: undefined, control_epoch: undefined });
    const known = await register(x, x.w, x.t, r.being, false);
    return { draw: r.draw, delta: { kind: 'evolved', entity: being(r.being, c.locale, detailOf(c)), spent: [r.spent], rarity: r.rarity, gained: { mutations: r.mutations, power: r.power, lost_power: r.lost, stature: r.grew }, climate_shift: r.climate, climate_heading: heading(x.w.p, r.climate), notes: r.notes.map((n) => n[c.locale]), registry: known } };
  }),
  propose_event: (c, i) => act(c, 'propose_event', i, {}, (x) => {
    const e = propose(x.t, { title: words(i.title, 40) || refuse('invalid', { detail: 'title' }), story: words(i.story, 300), sky: i.sky, region_id: i.region_id, wish: i.wish });
    return { delta: { kind: 'sky_opened', event: sky(x.w.p, e, c.locale) } };
  }),
  set_control_mode: (c, i) => act(c, 'set_control_mode', i, { loose: true, takeover: true }, async (x) => {
    const { w, t, q, now } = x, mode = i.mode as Mode; if (w.p.kind !== 'home') refuse('arena_only');
    if (mode === 'hosted') {
      if (!c.aiReady) refuse('ai_off'); if (!w.owner_account) refuse('need_account'); if (!c.actor.scopes?.includes('ai:manage')) refuse('scope', { scope: 'ai:manage' });
      const limit = Math.round((i.budget_usd ?? 0) * 1e6); if (limit <= 0) refuse('no_budget');
      w.budget = { limit, spent: 0, reserved: w.budget.reserved, until: now + (i.hours ?? 24) * 3600_000 };
      await q('UPDATE pw.planets SET budget_micro_usd=$2, budget_spent=0, hosted_until=$3 WHERE id=$1', [w.p.id, limit, ts(w.budget.until!)]);
    }
    if (i.goal !== undefined) w.p.goal = words(i.goal, 500);
    await control(q, w, t, mode, now); return { delta: { kind: 'control', mode, goal: w.p.goal } };
  }),
  stop_hosting: (c, i) => act(c, 'stop_hosting', { ...i, idempotency_key: i.idempotency_key ?? newId() }, { loose: true, takeover: true }, async (x) => { await control(x.q, x.w, x.t, 'manual', x.now); return { delta: { kind: 'control', mode: 'manual', goal: x.w.p.goal } }; }),
  set_world_settings: (c, i) => act(c, 'set_world_settings', i, { loose: true, takeover: true }, (x) => {
    if (i.name !== undefined) { const n = words(i.name, 24) || refuse('invalid', { detail: 'name' }); x.w.p.name = { zh: n, en: n }; } if (i.open !== undefined) x.w.open = i.open; if (i.goal !== undefined) x.w.p.goal = words(i.goal, 500);
    return { delta: { kind: 'settings', name: x.w.p.name[c.locale], open: x.w.open, goal: x.w.p.goal } };
  }),
};
const make = (c: Call, i: Input, kind: Being['kind']) => act(c, `create_${kind}`, i, {}, async (x) => {
  const name = i.name ? words(i.name, 24) : undefined, r = create(x.t, kind, { resource_ids: i.resource_ids, concept: words(i.concept, 500), traits: i.traits ?? [], name, region_id: i.region_id, design: i.design });
  await log(x, { do: `create_${kind}`, resource_ids: i.resource_ids, concept: i.concept, traits: i.traits, region_id: i.region_id, design: i.design });
  const known = await register(x, x.w, x.t, r.being);
  if (x.w.p.kind === 'home' && !c.steward) { const n = x.w.p.beings.filter((b) => b.origin === 'made').length; if (n <= 2) await count(c.app, x.q, n === 1 ? 'activation' : 'repeat_creation', x.w.p.id, x.w.cohort); }
  return { draw: r.draw, delta: { kind: 'born', entity: being(r.being, c.locale, detailOf(c)), spent: r.spent, tension: r.tension, rarity: r.being.rarity, climate_shift: r.climate, climate_heading: heading(x.w.p, r.climate), notes: r.notes.map((n) => n[c.locale]), registry: known } };
});
/** Taking or giving control always turns the epoch, so whatever was decided before the switch can no longer land. */
export async function control(q: Q, w: World, t: Turn, mode: Mode, now: number) {
  w.p.mode = mode; w.p.epoch += 1; t.fact('control', [], { mode });
  if (mode === 'rule' || mode === 'hosted') await schedule(q, 'host', w.p.id, w.p.id, now + 2_000, w.p.epoch); else await unschedule(q, 'host', w.p.id);
}

// ── Arriving ────────────────────────────────────────────────────────────────────────────────────
export interface Arrival { world: World; created: boolean; world_key?: string }
/** One planet per guest or account. Safe to repeat; two arrivals at once with one secret end up on the same planet. */
export async function arrive(c: Call, o: { goal?: string } = {}): Promise<Arrival> {
  const { app } = c; let actor = c.actor, world_key: string | undefined;
  const have = await homeOf(app.db.q, actor); if (have) return { world: need(await readWorld(app.db.q, have)), created: false };
  await limit(app, `join:${c.ip ?? 'none'}`, 60, 3600_000);
  if (!actor.guestId && !actor.accountId && !actor.bootstrap) { if (c.origin === 'web') refuse('no_world'); world_key = newWorldKey(); actor = { bootstrap: world_key }; }
  if (actor.accountId && !actor.guestId) allow(actor, 'world:write');
  try {
    return await app.db.tx(async (q) => {
      const now = app.now(), id = newId(); let guest = actor.guestId ?? null;
      if (!guest && actor.bootstrap) { const [g] = await q('INSERT INTO pw.guest_sessions (secret_hash, cohort, expires_at) VALUES ($1,$2,$3) ON CONFLICT (secret_hash) DO UPDATE SET expires_at = guest_sessions.expires_at RETURNING id', [guestHash(actor.bootstrap), 'A', ts(now + RULES.guestTtlMs)]); guest = g.id; }
      const w = blankWorld(genesis({ id, seed: token(32), now, goal: o.goal ? words(o.goal, 500) : '', mode: c.origin === 'mcp' ? 'external' : 'manual' }), { owner_guest: guest, owner_account: guest ? null : actor.accountId ?? null, cohort: c.origin === 'mcp' ? 'agent' : 'human' });
      await insertWorld(q, w); const t = turnOf(w, now); t.fact('arrived', []); await saveWorld(q, w, t);
      await schedule(q, 'tick', id, id, now + RULES.tickMs); if (guest) await schedule(q, 'expire', null, guest, now + RULES.guestTtlMs);
      await count(app, q, 'arrival', id, w.cohort); c.actor = guest ? { guestId: guest } : actor; return { world: w, created: true, world_key };
    });
  } catch (e: any) { if (e.code !== '23505') throw e; const id = await homeOf(app.db.q, actor.guestId || actor.accountId ? actor : { guestId: (await app.db.q('SELECT id FROM pw.guest_sessions WHERE secret_hash=$1', [guestHash(actor.bootstrap!)]))[0]?.id }); return { world: need(id ? await readWorld(app.db.q, id) : null), created: false, world_key }; }
}

// ── Looking ─────────────────────────────────────────────────────────────────────────────────────
/** An owner looking counts as being there: time catches up, the planet wakes, and its clock keeps running for a while. */
export async function attend(c: Call, id: string): Promise<World> {
  const { app } = c, now = app.now(), w = need(await readWorld(app.db.q, id)); if (!owns(w, c.actor)) return w;
  const due = now - w.p.climate_at > 20_000 || w.p.beings.some((b) => b.fruit_at !== null && b.fruit_at <= now) || w.p.events.some((e) => e.status === 'open' && e.deadline <= now);
  if (w.p.kind !== 'home' || (!due && now - w.seen_at < 30_000)) return w;
  return app.db.tx(async (q) => {
    const x = need((await lockWorlds(q, [id])).get(id)), t = turnOf(x, now), gap = now - x.seen_at, day = Math.floor((now - x.p.created_at) / 86400_000);
    await saveWorld(q, x, t); await q('UPDATE pw.planets SET seen_at=$2 WHERE id=$1', [id, ts(now)]); await schedule(q, 'tick', id, id, now + RULES.tickMs, null, { sooner: true });
    if (gap > 20 * 60_000 && (day === 1 || day === 7)) await count(app, q, `return_d${day}`, id, x.cohort);
    x.seen_at = now; return x;
  });
}
export async function objectiveOf(q: Q, w: World): Promise<Objective | null> { if (!w.arena) return null; const [r] = await q('SELECT objective FROM pw.challenges WHERE id=$1', [w.arena.challenge_id]); return r?.objective ?? null; }
export async function lookAt(c: Call, id: string, detail: Detail) {
  const w = await attend(c, id), owner = owns(w, c.actor); if (!owner && !w.open && !w.house) refuse('closed');
  const objective = await objectiveOf(c.app.db.q, w);
  return { w, owner, view: planet(w, c.locale, c.app.now(), { owner, detail, objective }) };
}
export const rulebook = RULEBOOK;
export { score };
export type { Element };
