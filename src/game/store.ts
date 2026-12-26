import { randomUUID } from 'node:crypto';
import { iso, ms, ts, type App } from '../core/app.ts';
import type { Q } from '../core/db.ts';
import type { Locale } from '../world/elements.ts';
import { Turn, settle } from '../world/engine.ts';
import { refuse } from '../world/refuse.ts';
import { arenaNow } from '../world/arena.ts';
import type { Being, Fact, Mode, Planet, SkyEvent, Unit } from '../world/state.ts';

export { iso, ms, ts, type App };
export const newId = () => randomUUID();
export const say = (l: Locale, t: { zh: string; en: string }) => t[l];
export interface Memory { counts: Record<string, number>; notable: { kind: string; at: string; params: Record<string, unknown> }[] }
/** What the database knows about a planet beyond the rules of the world. */
export interface World {
  p: Planet; owner_guest: string | null; owner_account: string | null; house: boolean; seq: number; open: boolean; cohort: 'human' | 'agent' | 'house' | 'test'; memory: Memory; seen_at: number;
  budget: { limit: number; spent: number; reserved: number; until: number | null }; arena: { challenge_id: string; home_id: string; match_id: string | null } | null;
}
const COLUMNS = `pl.*,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'element', u.element, 'from', u.origin, 'at', u.made_at) ORDER BY u.made_at, u.id), '[]') FROM pw.essences u WHERE u.planet_id = pl.id AND u.spent_at IS NULL) AS units,
  (SELECT coalesce(jsonb_agg(to_jsonb(l) - 'planet_id' ORDER BY l.born_at, l.id), '[]') FROM pw.lives l WHERE l.planet_id = pl.id) AS lives,
  (SELECT coalesce(jsonb_agg(to_jsonb(e) - 'planet_id' ORDER BY e.opened_at), '[]') FROM (SELECT * FROM pw.sky_events x WHERE x.planet_id = pl.id ORDER BY x.opened_at DESC LIMIT 6) e) AS events`;
const at = (v: string | null) => (v === null ? null : Date.parse(v));
function toWorld(r: any): World {
  const beings: Being[] = r.lives.map((l: any) => ({ id: l.id, kind: l.kind, title: l.title, story: l.story, genome: l.genome, key: l.trait_key, region: l.region, spot: l.spot, comfort: l.comfort, rarity: l.rarity, status: l.status, origin: l.origin, parents: l.parents, fruit_at: at(l.fruit_at), rest_until: at(l.rest_until)!, born_at: at(l.born_at)!, version: Number(l.version) }));
  const events: SkyEvent[] = r.events.map((e: any) => ({ id: e.id, cause: e.cause, facts: e.facts, sky: e.sky, region: e.region, title: e.title, story: e.story, wish: e.wish, met: e.met, missed: e.missed, status: e.status, author: e.author, result: e.result, opened_at: at(e.opened_at)!, deadline: at(e.deadline)!, closed_at: at(e.closed_at) }));
  const units: Unit[] = r.units.map((u: any) => ({ id: u.id, element: u.element, from: u.from, at: at(u.at)! }));
  return {
    p: { id: r.id, kind: r.kind, name: r.name, biome: r.biome, seed: r.seed, rule: r.rule, look: r.look, draws: r.draws, skies: r.skies, energy: r.energy, energy_at: ms(r.energy_at), climate: r.climate, climate_at: ms(r.climate_at), regions: r.regions, units, beings, bonds: r.bonds, events, marks: r.marks, version: r.version, epoch: r.epoch, mode: r.mode as Mode, goal: r.goal, moves: r.moves, mutated_at: ms(r.mutated_at), next_event_at: ms(r.next_event_at), ticked_at: ms(r.ticked_at), created_at: ms(r.created_at) },
    owner_guest: r.owner_guest, owner_account: r.owner_account, house: r.house, seq: r.seq, open: r.open, cohort: r.cohort, memory: { counts: {}, notable: [], ...r.memory }, seen_at: ms(r.seen_at),
    budget: { limit: r.budget_micro_usd, spent: r.budget_spent, reserved: r.budget_reserved, until: r.hosted_until ? ms(r.hosted_until) : null }, arena: r.arena,
  };
}
export async function readWorld(q: Q, id: string): Promise<World | null> {
  const [r] = await q(`SELECT ${COLUMNS} FROM pw.planets pl WHERE pl.id=$1 AND pl.deleted_at IS NULL`, [id]); return r ? toWorld(r) : null;
}
/** Lock in id order, always, so two planets meeting from both sides can never deadlock. */
export async function lockWorlds(q: Q, ids: string[]): Promise<Map<string, World>> {
  const want = [...new Set(ids)];
  await q('SELECT id FROM pw.planets WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [want]);
  return new Map((await q(`SELECT ${COLUMNS} FROM pw.planets pl WHERE pl.id = ANY($1::uuid[]) AND pl.deleted_at IS NULL`, [want])).map((r) => [r.id, toWorld(r)]));
}

const NOTABLE = new Set(['hatched', 'twin', 'sky_met', 'match_won', 'egg_hatched_away', 'first_of_kind']);
function remember(m: Memory, facts: Fact[], now: number) {
  for (const f of facts) { m.counts[f.kind] = (m.counts[f.kind] ?? 0) + 1; if (NOTABLE.has(f.kind) || (f.kind === 'born' && ['rare', 'exceptional'].includes(String(f.params.rarity)))) m.notable = [...m.notable, { kind: f.kind, at: iso(now), params: Object.fromEntries(['title', 'rarity', 'region', 'world', 'mine', 'theirs'].flatMap((k) => (f.params[k] === undefined ? [] : [[k, f.params[k]]]))) }].slice(-10); }
}
/** News from outside that changes nothing this planet's owner could be deciding about, so it must not invalidate their move. */
const QUIET = new Set(['asked', 'egg_hatched_away', 'match_won', 'match_lost', 'match_drawn', 'scored', 'duel_on', 'mood', 'first_of_kind']);
/** Write one planet's turn back in a single statement: the row, new and spent essences, changed lives, events and the facts. */
export async function saveWorld(q: Q, w: World, t: Turn, o: { receipt?: string; command?: boolean } = {}): Promise<void> {
  const { p } = w; if (o.command || t.facts.some((f) => !QUIET.has(f.kind))) p.version += 1;
  remember(w.memory, t.facts, t.now); const from = w.seq; w.seq += t.facts.length;
  const lives = p.beings.filter((b) => t.touched.has(b.id)).map((b) => ({ id: b.id, kind: b.kind, title: b.title, story: b.story, genome: b.genome, trait_key: b.key, region: b.region, spot: b.spot, comfort: b.comfort, rarity: b.rarity, status: b.status, origin: b.origin, parents: b.parents, fruit_at: b.fruit_at && iso(b.fruit_at), rest_until: iso(b.rest_until), born_at: iso(b.born_at), version: b.version }));
  await q(`WITH main AS (UPDATE pw.planets SET name=$2, draws=$3, skies=$4, energy=$5, energy_at=$6, climate=$7, climate_at=$8, bonds=$9, marks=$10, memory=$11, goal=$12, mode=$13, version=$14, epoch=$15, seq=$16, moves=$17, open=$18, mutated_at=$19, next_event_at=$20, ticked_at=$21 WHERE id=$1),
    spent AS (UPDATE pw.essences SET spent_at=$22, spent_by=$23 WHERE id = ANY($24::uuid[]) AND spent_at IS NULL),
    made AS (INSERT INTO pw.essences (id, planet_id, element, origin, made_at) SELECT x.id, $1, x.element, x."from", to_timestamp(x.at / 1000.0) FROM jsonb_to_recordset($25::jsonb) AS x(id uuid, element text, "from" text, at double precision) ON CONFLICT (id) DO NOTHING),
    alive AS (INSERT INTO pw.lives (id, planet_id, kind, title, story, genome, trait_key, region, spot, comfort, rarity, status, origin, parents, fruit_at, rest_until, born_at, version)
      SELECT x.id, $1, x.kind, x.title, x.story, x.genome, x.trait_key, x.region, x.spot, x.comfort, x.rarity, x.status, x.origin, ARRAY(SELECT jsonb_array_elements_text(x.parents)::uuid), x.fruit_at, x.rest_until, x.born_at, x.version
      FROM jsonb_to_recordset($26::jsonb) AS x(id uuid, kind text, title jsonb, story jsonb, genome jsonb, trait_key text, region text, spot jsonb, comfort int, rarity text, status text, origin text, parents jsonb, fruit_at timestamptz, rest_until timestamptz, born_at timestamptz, version bigint)
      ON CONFLICT (id) DO UPDATE SET title=excluded.title, genome=excluded.genome, trait_key=excluded.trait_key, region=excluded.region, spot=excluded.spot, comfort=excluded.comfort, rarity=excluded.rarity, status=excluded.status, fruit_at=excluded.fruit_at, rest_until=excluded.rest_until, version=excluded.version),
    sky AS (INSERT INTO pw.sky_events (id, planet_id, author, cause, facts, sky, region, title, story, wish, met, missed, status, result, opened_at, deadline, closed_at)
      SELECT x.id, $1, x.author, x.cause, x.facts, x.sky, x.region, x.title, x.story, x.wish, x.met, x.missed, x.status, x.result, x.opened_at, x.deadline, x.closed_at
      FROM jsonb_to_recordset($27::jsonb) AS x(id uuid, author text, cause text, facts jsonb, sky text, region text, title jsonb, story jsonb, wish jsonb, met jsonb, missed jsonb, status text, result jsonb, opened_at timestamptz, deadline timestamptz, closed_at timestamptz)
      ON CONFLICT (id) DO UPDATE SET status=excluded.status, result=excluded.result, closed_at=excluded.closed_at)
    INSERT INTO pw.chronicle (planet_id, seq, kind, refs, params, receipt_id, at) SELECT $1, $28::bigint + x.ord, x.v->>'kind', ARRAY(SELECT jsonb_array_elements_text(x.v->'refs')::uuid), x.v->'params', $23, $22 FROM jsonb_array_elements($29::jsonb) WITH ORDINALITY AS x(v, ord)`,
  [p.id, p.name, p.draws, p.skies, p.energy, ts(p.energy_at), p.climate, ts(p.climate_at), p.bonds, JSON.stringify(p.marks), w.memory, p.goal, p.mode, p.version, p.epoch, w.seq, p.moves, w.open, ts(p.mutated_at), ts(p.next_event_at), ts(p.ticked_at),
    ts(t.now), o.receipt ?? null, t.usedUnits.map((u) => u.id), JSON.stringify(t.newUnits.filter((u) => p.units.includes(u))), JSON.stringify(lives),
    JSON.stringify(p.events.map((e) => ({ ...e, opened_at: iso(e.opened_at), deadline: iso(e.deadline), closed_at: e.closed_at && iso(e.closed_at) }))), from, JSON.stringify(t.facts)]);
}
export const turnOf = (w: World, now: number) => { const t = new Turn(w.p, w.p.kind === 'arena' ? arenaNow(w.p) : now); settle(t); return t; };
export async function insertWorld(q: Q, w: World): Promise<void> {
  const { p } = w;
  await q(`WITH main AS (INSERT INTO pw.planets (id, kind, owner_guest, owner_account, house, name, biome, seed, rule, look, draws, skies, energy, energy_at, climate, climate_at, regions, memory, goal, mode, version, epoch, moves, arena, open, cohort, mutated_at, next_event_at, ticked_at, seen_at, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$29,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$14,$14,$14) RETURNING id)
    INSERT INTO pw.essences (id, planet_id, element, origin, made_at) SELECT x.id, main.id, x.element, x.origin, $14::timestamptz + x.ord * interval '1 microsecond' FROM main, ROWS FROM (jsonb_to_recordset($28::jsonb) AS (id uuid, element text, "from" text)) WITH ORDINALITY AS x(id, element, origin, ord)`,
  [p.id, p.kind, w.owner_guest, w.owner_account, w.house, p.name, p.biome, p.seed, p.rule, p.look, p.draws, p.skies, p.energy, ts(p.created_at || w.seen_at), p.climate, JSON.stringify(p.regions), w.memory, p.goal, p.mode, p.version, p.epoch, p.moves, w.arena, w.open, w.cohort, ts(p.mutated_at), ts(p.next_event_at), JSON.stringify(p.units), ts(p.climate_at)]);
}
export const blankWorld = (p: Planet, o: Partial<World>): World => ({ p, owner_guest: null, owner_account: null, house: false, seq: 0, open: true, cohort: 'human', memory: { counts: {}, notable: [] }, seen_at: p.created_at, budget: { limit: 0, spent: 0, reserved: 0, until: null }, arena: null, ...o });

// ── Scheduler rows ──────────────────────────────────────────────────────────────────────────────
export async function schedule(q: Q, kind: string, planet: string | null, entity: string, due: number, epoch: number | null = null, o: { sooner?: boolean } = {}) {
  await q(`INSERT INTO pw.jobs (kind, world_id, entity_id, due_at, unique_key, epoch) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (unique_key) DO UPDATE SET due_at = ${o.sooner ? 'least(jobs.due_at, excluded.due_at)' : 'excluded.due_at'}, epoch = excluded.epoch, status = 'QUEUED', attempt = 0, last_error = NULL ${o.sooner ? '' : ', lease_until = NULL, lease_token = NULL'}`, [kind, planet, entity, ts(due), `${kind}:${entity}`, epoch]);
}
export const unschedule = (q: Q, kind: string, entity: string) => q('DELETE FROM pw.jobs WHERE unique_key=$1', [`${kind}:${entity}`]);
/** Counting for the growth loop. Subjects are keyed hashes; cohort keeps house planets and tests out of human numbers. */
export async function count(app: App, q: Q, type: string, planet: string, cohort: string, ref: string | null = null) {
  await q('INSERT INTO pw.growth_events (cohort, subject_hash, event_id, type, occurred_at) VALUES ($1,$2,$3,$4,$5)', [cohort, app.vault.mac('growth', planet).slice(0, 16), ref, type, ts(app.now())]);
}
export async function meet(q: Q, a: string, b: string, via: string, now: number) {
  await q('INSERT INTO pw.neighbours (planet_id, other_id, via, at) VALUES ($1,$2,$3,$4), ($2,$1,$3,$4) ON CONFLICT (planet_id, other_id) DO UPDATE SET at = excluded.at', [a, b, via, ts(now)]);
}
export const need = <T>(x: T | null | undefined, reason: Parameters<typeof refuse>[0] = 'not_found'): T => x ?? refuse(reason);

// ── Links that carry their own proof ────────────────────────────────────────────────────────────
/** 16 bytes of id and 12 of keyed hash. Nothing in the database, a log or a backup is enough to rebuild one. */
export const linkId = (app: App, kind: 'egg' | 'share', id: string) => Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url') + app.vault.mac(kind, id).slice(0, 16);
export function openLink(app: App, kind: 'egg' | 'share', link: string): string | null {
  if (!/^[A-Za-z0-9_-]{38}$/.test(link)) return null;
  const h = Buffer.from(link.slice(0, 22), 'base64url').toString('hex'), id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return app.vault.same(link.slice(22), app.vault.mac(kind, id).slice(0, 16)) ? id : null;
}
