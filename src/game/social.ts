import type { Q } from '../core/db.ts';
import { token } from '../core/secrets.ts';
import { challengeOf, openArena, score, type Score } from '../world/arena.ts';
import { BIOME, ELEMENT, type Element, type Locale, type Text } from '../world/elements.ts';
import { coin } from '../world/dream.ts';
import { cross, discover, create, evolve, gain, hatch, settle, twin, beingOf, Turn } from '../world/engine.ts';
import { hexToHsl, hslToHex } from '../world/genome.ts';
import { commitment, rolls } from '../world/random.ts';
import { refuse } from '../world/refuse.ts';
import { RULES } from '../world/rules.ts';
import { awake, type Being, type Planet } from '../world/state.ts';
import { arenaNow } from '../world/arena.ts';
import { acceptable, clean } from '../core/moderation.ts';
import { limit, owns, homeOf } from './auth.ts';
import { act, arrive, detailOf, register, type Call, type Input } from './play.ts';
import { blankWorld, count, insertWorld, iso, linkId, lockWorlds, meet, ms, need, newId, openLink, readWorld, saveWorld, ts, turnOf, type App, type World } from './store.ts';
import { NOTICE, being, type Next } from './view.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const homeOnly = (w: World) => { if (w.p.kind !== 'home') refuse('arena_only'); };
const visitable = (w: World, met: boolean) => { if (w.p.kind !== 'home') refuse('not_found'); if (!w.open && !w.house && !met) refuse('closed'); };
const known = async (q: Q, a: string, b: string) => !!(await q('SELECT 1 FROM pw.neighbours WHERE planet_id=$1 AND other_id=$2', [a, b])).length;
/** Open proposals of every kind count together, so nobody can flood the sky. */
async function room(q: Q, id: string, now: number) {
  const [r] = await q("SELECT (SELECT count(*)::int FROM pw.trades WHERE from_id=$1 AND status='open' AND expires_at > $2) + (SELECT count(*)::int FROM pw.matches WHERE from_id=$1 AND status='asked' AND expires_at > $2) + (SELECT count(*)::int FROM pw.encounters WHERE from_id=$1 AND status='asked' AND expires_at > $2) AS n", [id, ts(now)]);
  if (r.n >= RULES.maxOpenOffers) refuse('offers_full', { n: RULES.maxOpenOffers });
}
const asked = (t: Turn, from: World, what: string, id: string) => t.fact('asked', [id], { what, world: from.p.name, world_id: from.p.id });

// ── Trading ─────────────────────────────────────────────────────────────────────────────────────
const offerTrade = (c: Call, i: Input) => { if (i.target_world_id === i.world_id) refuse('self'); return act(c, 'offer_trade', i, { others: [i.target_world_id], loose: true }, async ({ q, w, now, other }) => {
  homeOnly(w); const to = other(i.target_world_id); visitable(to.w, await known(q, w.p.id, to.w.p.id)); await room(q, w.p.id, now);
  if (!i.offered_ids.every((id: string) => w.p.units.some((u) => u.id === id)) || !i.requested_ids.every((id: string) => to.w.p.units.some((u) => u.id === id))) refuse('gone_unit');
  const id = newId(); await q('INSERT INTO pw.trades (id, from_id, to_id, offered, requested, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, w.p.id, to.w.p.id, i.offered_ids, i.requested_ids, ts(now + RULES.tradeTtlMs), ts(now)]); asked(to.t, w, 'trade', id);
  return { delta: { kind: 'trade_offered', offer_id: id, expires_at: iso(now + RULES.tradeTtlMs) } };
}); };
async function respondTrade(c: Call, i: Input) {
  const [o] = await c.app.db.q('SELECT from_id, to_id FROM pw.trades WHERE id=$1', [i.offer_id]); if (!o) refuse('not_found'); if (o.to_id !== i.world_id) refuse('not_you');
  return act(c, 'respond_trade', i, { others: [o.from_id], loose: true }, async ({ q, w, t, now, other }) => {
    const [d] = await q('SELECT * FROM pw.trades WHERE id=$1 FOR UPDATE', [i.offer_id]); if (d.status !== 'open' || ms(d.expires_at) <= now) refuse('offer_gone');
    if (!i.accept) { await q("UPDATE pw.trades SET status='declined', closed_at=$2 WHERE id=$1", [d.id, ts(now)]); return { delta: { kind: 'trade_closed', offer_id: d.id, accepted: false } }; }
    const from = other(d.from_id), gave = from.w.p.units.filter((u) => d.offered.includes(u.id)), got = w.p.units.filter((u) => d.requested.includes(u.id));
    if (gave.length !== d.offered.length || got.length !== d.requested.length) refuse('offer_broken');
    if (w.p.units.length - got.length + gave.length > RULES.bag || from.w.p.units.length - gave.length + got.length > RULES.bag) refuse('bag_full', { n: RULES.bag });
    await q('UPDATE pw.essences SET planet_id = CASE WHEN id = ANY($1::uuid[]) THEN $3::uuid ELSE $4::uuid END WHERE id = ANY($1::uuid[] || $2::uuid[]) AND spent_at IS NULL', [d.offered, d.requested, w.p.id, from.w.p.id]);
    w.p.units = [...w.p.units.filter((u) => !got.includes(u)), ...gave]; from.w.p.units = [...from.w.p.units.filter((u) => !gave.includes(u)), ...got];
    const e = (xs: typeof gave) => xs.map((u) => u.element); t.fact('traded', [d.id], { world: from.w.p.name, gave: e(got), got: e(gave) }); from.t.fact('traded', [d.id], { world: w.p.name, gave: e(gave), got: e(got) });
    await q("UPDATE pw.trades SET status='done', closed_at=$2 WHERE id=$1", [d.id, ts(now)]); await meet(q, w.p.id, from.w.p.id, 'trade', now); await count(c.app, q, 'traded', w.p.id, w.cohort, d.id);
    return { delta: { kind: 'trade_done', offer_id: d.id, accepted: true, gave: e(got), got: e(gave) } };
  });
}

// ── Collisions ──────────────────────────────────────────────────────────────────────────────────
const best = (p: Planet, now: number, id?: string): Being => { if (id) { const b = beingOf(p, id); if (b.status !== 'awake') refuse('asleep'); if (b.kind !== 'life') refuse('object_egg'); if (b.rest_until > now) refuse('resting', { m: Math.ceil((b.rest_until - now) / 60_000) }); return b; } const lives = awake(p).filter((b) => b.kind === 'life'); if (!lives.length) refuse('nobody_free'); return lives.filter((b) => b.rest_until <= now).sort((x, y) => y.genome.stage - x.genome.stage || y.comfort - x.comfort)[0] ?? refuse('resting', { m: Math.ceil((Math.min(...lives.map((b) => b.rest_until)) - now) / 60_000) }); };
const collaborate = (c: Call, i: Input) => { if (i.target_world_id === i.world_id) refuse('self'); return act(c, 'collaborate', i, { others: [i.target_world_id], loose: true }, async ({ q, w, now, other }) => {
  homeOnly(w); const to = other(i.target_world_id); visitable(to.w, await known(q, w.p.id, to.w.p.id)); await room(q, w.p.id, now); const mine = best(w.p, now, i.entity_id), said = clean(i.proposal), id = newId();
  if (said && !acceptable(said, 500)) refuse('words');
  await q('INSERT INTO pw.encounters (id, from_id, to_id, from_life, proposal, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, w.p.id, to.w.p.id, mine.id, said, ts(now + RULES.inviteTtlMs), ts(now)]); asked(to.t, w, 'collision', id);
  return { delta: { kind: 'collision_asked', request_id: id, entity_id: mine.id, expires_at: iso(now + RULES.inviteTtlMs) } };
}); };
async function respondCollaboration(c: Call, i: Input) {
  const [o] = await c.app.db.q('SELECT from_id, to_id FROM pw.encounters WHERE id=$1', [i.request_id]); if (!o) refuse('not_found'); if (o.to_id !== i.world_id) refuse('not_you');
  return act(c, 'respond_collaboration', i, { others: [o.from_id], loose: true }, async (x) => {
    const { q, w, t, now } = x, [d] = await q('SELECT * FROM pw.encounters WHERE id=$1 FOR UPDATE', [i.request_id]); if (d.status !== 'asked' || ms(d.expires_at) <= now) refuse('offer_gone');
    if (!i.accept) { await q("UPDATE pw.encounters SET status='declined', closed_at=$2 WHERE id=$1", [d.id, ts(now)]); return { delta: { kind: 'collision_closed', request_id: d.id, accepted: false } }; }
    const from = x.other(d.from_id), a = best(from.w.p, now, d.from_life), b = best(w.p, now, i.entity_id);
    // Both skies pull at each other for a moment; both grounds keep the same child. Nothing on either side is lost.
    const roll = rolls(c.app.vault.mac('encounter', d.id), 1), born = cross(a.genome, b.genome, roll, undefined, false, d.proposal ?? ''), title: Text = coin(born.genome), was = { ...w.p.climate };
    for (const k of Object.keys(w.p.climate) as (keyof typeof w.p.climate)[]) { const m = w.p.climate[k], n = from.w.p.climate[k]; w.p.climate[k] = Math.round((m + (n - m) * 0.2) * 10) / 10; from.w.p.climate[k] = Math.round((n + (m - n) * 0.2) * 10) / 10; }
    a.rest_until = b.rest_until = now + RULES.eggRestMs; from.t.touch(a); t.touch(b);
    const c1 = twin(t, born, title, [a.id, b.id], `twin:${d.id}`, roll), c2 = twin(from.t, born, title, [a.id, b.id], `twin:${d.id}`, roll); await register(x, w, t, c1); await register(x, from.w, from.t, c2);
    await q("UPDATE pw.encounters SET status='met', to_life=$2, children=$3, ends_at=$4, closed_at=$5 WHERE id=$1", [d.id, b.id, [c1.id, c2.id], ts(now + RULES.encounterMs), ts(now)]); await meet(q, w.p.id, from.w.p.id, 'collision', now); await count(c.app, q, 'collided', w.p.id, w.cohort, d.id);
    return { delta: { kind: 'collided', request_id: d.id, accepted: true, entity: being(c1, c.locale, detailOf(c)), twin_entity_id: c2.id, ends_at: iso(now + RULES.encounterMs), climate_was: was } };
  });
}

// ── Challenges ──────────────────────────────────────────────────────────────────────────────────
const DAY = 86400_000;
export async function dailyChallenge(app: App, q: Q, now: number): Promise<any> {
  const day = iso(now).slice(0, 10), id = `daily-${day}`, [old] = await q('SELECT * FROM pw.challenges WHERE id=$1', [id]); if (old) return old;
  return makeChallenge(app, q, id, 'daily', Date.parse(`${day}T00:00:00Z`), DAY);
}
async function makeChallenge(app: App, q: Q, id: string, kind: 'daily' | 'duel', opens: number, lasts: number) {
  const seed = app.vault.mac('challenge', id), k = challengeOf(seed);
  const [r] = await q('INSERT INTO pw.challenges (id, seed, fingerprint, biome, objective, title, ask, kind, opens_at, closes_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO UPDATE SET kind=excluded.kind RETURNING *', [id, seed, commitment(seed), k.biome, k.objective, k.title, k.ask, kind, ts(opens), ts(opens + lasts)]); return r;
}
/** Everyone gets their own copy of the same planet, once per challenge. */
async function openRun(q: Q, ch: any, home: World, match: string | null, now: number): Promise<string> {
  const id = newId(), [had] = await q('SELECT arena_id FROM pw.scores WHERE challenge_id=$1 AND home_id=$2', [ch.id, home.p.id]); if (had) return had.arena_id;
  await insertWorld(q, blankWorld(openArena(id, ch.seed), { owner_guest: home.owner_guest, owner_account: home.owner_account, house: home.house, cohort: home.cohort, open: false, seen_at: now, arena: { challenge_id: ch.id, home_id: home.p.id, match_id: match } }));
  const [r] = await q('INSERT INTO pw.scores (challenge_id, home_id, arena_id, match_id, cohort, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (challenge_id, home_id) DO UPDATE SET created_at = scores.created_at RETURNING arena_id', [ch.id, home.p.id, id, match, home.cohort, ts(now)]); return r.arena_id;
}
/** Moves are made on the arena, with the arena's own version and epoch, so the first thing to do is to look at it. */
const goThere = (arena_id: string, title: string, l: Locale): Next[] => [{ tool: 'observe_world', why: l === 'zh' ? `看看挑战用的星球：${title}` : `See the planet of this challenge: ${title}`, arguments: { world_id: arena_id } }];
const playChallenge = (c: Call, i: Input) => act(c, 'play_challenge', i, { loose: true }, async ({ q, w, now }) => {
  homeOnly(w); const ch = i.challenge_id === 'today' ? await dailyChallenge(c.app, q, now) : (await q('SELECT * FROM pw.challenges WHERE id=$1', [i.challenge_id]))[0]; if (!ch) refuse('not_found'); if (ms(ch.closes_at) <= now) refuse('arena_over');
  const [done] = await q('SELECT finished_at FROM pw.scores WHERE challenge_id=$1 AND home_id=$2', [ch.id, w.p.id]); if (done?.finished_at) refuse('played');
  const arena_id = await openRun(q, ch, w, null, now); return { delta: { kind: 'arena_opened', challenge_id: ch.id, arena_id, title: ch.title[c.locale], ask: ch.ask[c.locale] }, next: goThere(arena_id, ch.title[c.locale], c.locale) };
});
const challengeAgent = (c: Call, i: Input) => { if (i.target_world_id === i.world_id) refuse('self'); return act(c, 'challenge_agent', i, { others: [i.target_world_id], loose: true }, async ({ q, w, now, other }) => {
  homeOnly(w); const to = other(i.target_world_id); visitable(to.w, await known(q, w.p.id, to.w.p.id)); await room(q, w.p.id, now); const id = newId();
  const ch = i.challenge_id === 'today' ? await dailyChallenge(c.app, q, now) : i.challenge_id === 'new' ? await makeChallenge(c.app, q, `duel-${id.slice(0, 13)}`, 'duel', now, 2 * DAY) : (await q('SELECT * FROM pw.challenges WHERE id=$1 AND closes_at > $2', [i.challenge_id, ts(now)]))[0]; if (!ch) refuse('not_found');
  await q('INSERT INTO pw.matches (id, challenge_id, from_id, to_id, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, ch.id, w.p.id, to.w.p.id, ts(now + RULES.inviteTtlMs), ts(now)]); asked(to.t, w, 'challenge', id);
  return { delta: { kind: 'challenge_asked', invitation_id: id, challenge_id: ch.id, title: ch.title[c.locale], expires_at: iso(now + RULES.inviteTtlMs) } };
}); };
async function respondChallenge(c: Call, i: Input) {
  const [o] = await c.app.db.q('SELECT from_id, to_id FROM pw.matches WHERE id=$1', [i.invitation_id]); if (!o) refuse('not_found'); if (o.to_id !== i.world_id) refuse('not_you');
  return act(c, 'respond_challenge', i, { others: [o.from_id], loose: true }, async ({ q, w, t, now, other }) => {
    const [d] = await q('SELECT * FROM pw.matches WHERE id=$1 FOR UPDATE', [i.invitation_id]); if (d.status !== 'asked' || ms(d.expires_at) <= now) refuse('offer_gone');
    if (!i.accept) { await q("UPDATE pw.matches SET status='declined', closed_at=$2 WHERE id=$1", [d.id, ts(now)]); return { delta: { kind: 'challenge_closed', invitation_id: d.id, accepted: false } }; }
    const from = other(d.from_id), [ch] = await q('SELECT * FROM pw.challenges WHERE id=$1', [d.challenge_id]); await q("UPDATE pw.matches SET status='running', expires_at=$2 WHERE id=$1", [d.id, ts(now + RULES.inviteTtlMs)]);
    const mine = await openRun(q, ch, w, d.id, now); await openRun(q, ch, from.w, d.id, now); await meet(q, w.p.id, from.w.p.id, 'challenge', now); await count(c.app, q, 'dueled', w.p.id, w.cohort, d.id); for (const [here, there] of [[t, from.w], [from.t, w]] as const) here.fact('duel_on', [d.id], { world: there.p.name, title: ch.title }); await settleMatches(q, ch.id, [w.p.id, from.w.p.id], now, other);
    return { delta: { kind: 'duel_on', invitation_id: d.id, accepted: true, challenge_id: ch.id, arena_id: mine, title: ch.title[c.locale], ask: ch.ask[c.locale] }, next: goThere(mine, ch.title[c.locale], c.locale) };
  });
}
/** Close every running match on this challenge whose two sides are both done. The caller holds both home locks. */
async function settleMatches(q: Q, challenge: string, homes: string[], now: number, other: (id: string) => { w: World; t: Turn }) {
  const rows = await q("SELECT m.*, a.score AS sa, b.score AS sb FROM pw.matches m LEFT JOIN pw.scores a ON a.challenge_id=m.challenge_id AND a.home_id=m.from_id LEFT JOIN pw.scores b ON b.challenge_id=m.challenge_id AND b.home_id=m.to_id WHERE m.challenge_id=$1 AND m.status='running' AND m.from_id = ANY($2::uuid[]) AND m.to_id = ANY($2::uuid[]) FOR UPDATE OF m", [challenge, homes]);
  for (const m of rows) {
    if (!m.sa || !m.sb) continue; const [x, y] = [m.sa.total, m.sb.total], a = other(m.from_id), b = other(m.to_id), word = (p: number, o: number) => (p > o ? 'match_won' : p < o ? 'match_lost' : 'match_drawn');
    const win = x > y ? a : x < y ? b : null, prize = win && gain(win.t, BIOME[win.w.p.biome].native, 'match', `match:${m.id}`)?.element;
    a.t.fact(word(x, y), [m.id], { world: b.w.p.name, mine: x, theirs: y, ...(win === a && prize ? { got: prize } : {}) }); b.t.fact(word(y, x), [m.id], { world: a.w.p.name, mine: y, theirs: x, ...(win === b && prize ? { got: prize } : {}) });
    await q("UPDATE pw.matches SET status='done', result=$2, closed_at=$3 WHERE id=$1", [m.id, { from: x, to: y }, ts(now)]);
  }
}
/** Lock everything a finished run can touch: the arena, its home and the homes it is matched against. */
export async function finishRun(app: App, arena_id: string, o: { force?: boolean } = {}): Promise<Score | null> {
  const [s] = await app.db.q('SELECT s.challenge_id, s.home_id, ARRAY(SELECT CASE WHEN m.from_id=s.home_id THEN m.to_id ELSE m.from_id END FROM pw.matches m WHERE m.challenge_id=s.challenge_id AND m.status=\'running\' AND s.home_id IN (m.from_id, m.to_id)) AS rivals FROM pw.scores s WHERE s.arena_id=$1', [arena_id]); if (!s) return null;
  return app.db.tx(async (q) => {
    const now = app.now(), worlds = await lockWorlds(q, [arena_id, s.home_id, ...s.rivals]), arena = worlds.get(arena_id), home = worlds.get(s.home_id); if (!arena || !home) return null;
    const [row] = await q('SELECT score, finished_at FROM pw.scores WHERE arena_id=$1 FOR UPDATE', [arena_id]); if (row.finished_at) return row.score; if (!o.force && (arena.p.moves ?? 0) > 0) return null;
    const [ch] = await q('SELECT objective FROM pw.challenges WHERE id=$1', [s.challenge_id]), result = score(arena.p, ch.objective), turns = new Map<string, Turn>(), other = (id: string) => { const w = worlds.get(id)!; if (!turns.has(id)) turns.set(id, turnOf(w, now)); return { w, t: turns.get(id)! }; };
    await q('UPDATE pw.scores SET score=$2, finished_at=$3 WHERE arena_id=$1', [arena_id, result, ts(now)]); await q('UPDATE pw.planets SET moves=0 WHERE id=$1', [arena_id]); other(home.p.id).t.fact('scored', [arena_id], { total: result.total, challenge: s.challenge_id });
    await settleMatches(q, s.challenge_id, [s.home_id, ...s.rivals], now, other); for (const [id, t] of turns) await saveWorld(q, worlds.get(id)!, t); await count(app, q, 'challenge_finished', home.p.id, home.cohort, arena_id); return result;
  });
}
const finishChallenge = async (c: Call, i: Input) => { const w = need(await readWorld(c.app.db.q, i.world_id)); if (!owns(w, c.actor) && !c.steward) refuse('not_yours'); if (w.p.kind !== 'arena') refuse('not_found'); const r = await finishRun(c.app, w.p.id, { force: true }); return { status: 'ok', data: await replayOf(c.app, w.p.id, c.locale), score: r }; };
/** Once a run is over its seed and moves are public, and anyone can recompute the score. */
export async function replayOf(app: App, arena_id: string, l: Locale) {
  const [r] = await app.db.q('SELECT s.*, c.seed, c.fingerprint, c.objective, c.title, c.ask, p.name FROM pw.scores s JOIN pw.challenges c ON c.id=s.challenge_id JOIN pw.planets p ON p.id=s.home_id WHERE s.arena_id=$1', [arena_id]); if (!r) refuse('not_found');
  return { arena_id, challenge_id: r.challenge_id, title: r.title[l], ask: r.ask[l], objective: r.objective, player: r.name[l], cohort: r.cohort, finished: !!r.finished_at, score: r.score, seed_fingerprint: r.fingerprint, seed: r.finished_at ? r.seed : null, moves: r.finished_at ? r.moves : [] };
}
export function replay(arena_id: string, seed: string, moves: any[]) {
  const p = openArena(arena_id, seed), { objective } = challengeOf(seed);
  for (const m of moves) { const t = new Turn(p, arenaNow(p)); if (m.do === 'discover') discover(t, m.region_id); else if (m.do === 'evolve') evolve(t, m); else create(t, m.do === 'create_object' ? 'object' : 'life', { ...m, concept: clean(m.concept ?? ''), traits: m.traits ?? [] }); t.now = arenaNow(p); settle(t); }
  return score(p, objective);
}

// ── Eggs ────────────────────────────────────────────────────────────────────────────────────────
const eggLook = (b: Being, seed: string) => { const r = rolls(seed, 0, 'shell'), [h, s, l] = hexToHsl(b.genome.palette[0]); return { palette: [hslToHex(h + (r('h') - 0.5) * 30, s, l), b.genome.palette[1], b.genome.palette[2]], elements: b.genome.elements, pattern: Math.floor(r('pattern') * 5), seed: Math.floor(r('seed') * 1e6), size: b.genome.stature }; };
const createEgg = (c: Call, i: Input) => act(c, 'create_egg_gift', i, { loose: true }, async ({ q, w, t, now }) => {
  homeOnly(w); const b = beingOf(w.p, i.entity_id); if (b.kind !== 'life') refuse('object_egg'); if (b.status !== 'awake') refuse('asleep'); if (b.rest_until > now) refuse('resting', { m: Math.ceil((b.rest_until - now) / 60_000) });
  const [n] = await q("SELECT count(*)::int AS n FROM pw.eggs WHERE planet_id=$1 AND status='open' AND expires_at > $2", [w.p.id, ts(now)]); if (n.n >= RULES.maxOpenEggs) refuse('eggs_full', { n: RULES.maxOpenEggs });
  if (w.p.energy < RULES.cost.lay) refuse('tired', { need: RULES.cost.lay, have: w.p.energy, s: 60 }); w.p.energy -= RULES.cost.lay;
  const id = newId(), seed = token(24), look = eggLook(b, seed); b.rest_until = now + RULES.eggRestMs; t.touch(b); t.fact('egg_laid', [b.id], { title: b.title });
  await q('INSERT INTO pw.eggs (id, planet_id, parent_id, seed, look, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, w.p.id, b.id, seed, look, ts(now + RULES.eggTtlMs), ts(now)]);
  const [mine] = await q('SELECT 1 FROM pw.eggs WHERE claimed_by=$1 LIMIT 1', [w.p.id]); await count(c.app, q, mine ? 'reshare' : 'egg_laid', w.p.id, w.cohort, id);
  const gift_id = linkId(c.app, 'egg', id); return { delta: { kind: 'egg_laid', gift_id, url: `${c.app.baseUrl}/e/${gift_id}`, look, parent: { entity_id: b.id, name: b.title[c.locale] }, expires_at: iso(now + RULES.eggTtlMs) } };
});
/** The lie of the land is public: without it nobody else could draw the same planet. */
const placesOf = (rs: Planet['regions'], l: Locale) => rs.map((x) => ({ region_id: x.id, name: x.name[l], lat: x.lat, lon: x.lon }));
/** Reading an egg never hatches it, however many link previews ask. */
export async function previewGift(c: Call, gift: string) {
  const id = openLink(c.app, 'egg', gift) ?? refuse('not_found'), [e] = await c.app.db.q('SELECT e.*, p.name, p.biome, p.look AS planet_look, p.regions, p.house, p.deleted_at, l.title, l.genome FROM pw.eggs e JOIN pw.planets p ON p.id=e.planet_id JOIN pw.lives l ON l.id=e.parent_id WHERE e.id=$1', [id]); if (!e) refuse('not_found');
  const l = c.locale, now = c.app.now(), status = e.status === 'open' && (ms(e.expires_at) <= now || e.deleted_at) ? 'expired' : e.status, home = await homeOf(c.app.db.q, c.actor);
  return { gift_id: gift, status, look: e.look, from: { name: e.name[l], biome: e.biome, biome_name: BIOME[e.biome as Planet['biome']].name[l], look: e.planet_look, regions: placesOf(e.regions, l) }, parent: { name: e.title[l] ?? '', form: e.genome.form, elements: (e.genome.elements as Element[]).map((x) => ELEMENT[x].name[l]), generation: e.genome.generation }, expires_at: iso(e.expires_at), mine: home === e.planet_id, notice: NOTICE(l) };
}
export async function claimEgg(c: Call, i: Input) {
  const { app } = c, id = openLink(app, 'egg', i.gift_id) ?? refuse('not_found'), [e0] = await app.db.q('SELECT planet_id, status, expires_at FROM pw.eggs WHERE id=$1', [id]); if (!e0) refuse('not_found');
  if (e0.status !== 'hatched' && (e0.status !== 'open' || ms(e0.expires_at) <= app.now())) refuse('egg_gone'); // say so before making anyone a planet
  await limit(app, `claim:${c.ip ?? 'none'}`, 30, 3600_000); const [spent] = e0.status === 'hatched' ? await app.db.q('SELECT claimed_by FROM pw.eggs WHERE id=$1', [id]) : []; if (spent && spent.claimed_by !== (await homeOf(app.db.q, c.actor))) refuse('egg_gone');
  const home = await arrive(c), mine = home.world.p.id; if (mine === e0.planet_id) refuse('own_egg');
  const out = await act(c, 'claim_egg', { gift_id: i.gift_id, idempotency_key: i.idempotency_key, world_id: mine }, { others: [e0.planet_id], loose: true, takeover: true }, async (x) => {
    const { q, w, t, now } = x, [e] = await q('SELECT * FROM pw.eggs WHERE id=$1 FOR UPDATE', [id]);
    if (e.status === 'hatched') refuse('egg_raced'); if (e.status !== 'open' || ms(e.expires_at) <= now) refuse('egg_gone');
    const from = x.other(e.planet_id), parent = beingOf(from.w.p, e.parent_id), b = hatch(t, parent, { id: e.id, seed: e.seed }), reg = await register(x, w, t, b);
    const got = gain(from.t, BIOME[w.p.biome].native, 'egg', `thanks:${e.id}`)?.element; from.t.fact('egg_hatched_away', [parent.id], { title: b.title, world: w.p.name, world_id: w.p.id, ...(got ? { got } : {}) });
    return { after: async () => { await q("UPDATE pw.eggs SET status='hatched', claimed_by=$2, child_id=$3, claimed_at=$4 WHERE id=$1", [e.id, w.p.id, b.id, ts(now)]); await meet(q, w.p.id, from.w.p.id, 'egg', now); await count(app, q, home.created ? 'egg_claimed_new' : 'egg_claimed', w.p.id, w.cohort, e.id); }, delta: { kind: 'hatched', entity: being(b, c.locale, detailOf(c)), from: { world_id: from.w.p.id, name: from.w.p.name[c.locale] }, parent: { entity_id: parent.id, name: parent.title[c.locale] }, registry: reg, new_world: home.created } };
  });
  return home.world_key ? { ...out, world_key: home.world_key } : out;
}

// ── Showing a discovery ─────────────────────────────────────────────────────────────────────────
const shareDiscovery = (c: Call, i: Input) => act(c, 'share_discovery', i, { loose: true }, async ({ q, w, now }) => {
  homeOnly(w); const b = beingOf(w.p, i.entity_id), id = newId();
  const [r] = await q('INSERT INTO pw.shares (id, planet_id, life_id, visibility, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (life_id) WHERE revoked_at IS NULL DO UPDATE SET visibility=excluded.visibility, expires_at=excluded.expires_at RETURNING id', [id, w.p.id, b.id, i.visibility, ts(now + RULES.shareTtlMs), ts(now)]); await count(c.app, q, 'shared', w.p.id, w.cohort, b.id);
  const share_id = linkId(c.app, 'share', r.id); return { delta: { kind: 'shared', share_id, url: `${c.app.baseUrl}/s/${share_id}`, visibility: i.visibility, expires_at: iso(now + RULES.shareTtlMs) } };
});
export async function viewDiscovery(c: Call, share: string) {
  const id = openLink(c.app, 'share', share) ?? refuse('not_found'), [r] = await c.app.db.q('SELECT s.*, p.name, p.biome, p.look, p.regions, p.deleted_at, to_jsonb(l) AS life, d.life_id AS first_life, d.seen FROM pw.shares s JOIN pw.planets p ON p.id=s.planet_id JOIN pw.lives l ON l.id=s.life_id LEFT JOIN pw.discoveries d ON d.trait_key=l.trait_key WHERE s.id=$1', [id]); if (!r) refuse('not_found'); if (r.revoked_at || r.deleted_at || ms(r.expires_at) <= c.app.now()) refuse('offer_gone');
  const l = c.locale, b = r.life, v = being({ ...b, key: b.trait_key, fruit_at: null, rest_until: 0, born_at: Date.parse(b.born_at) }, l, 'full'); // no owner, no goal, no history: only the creature and where it lives
  return { share_id: share, entity: { ...v, parents: [], can_lay_at: null, ripens_at: null }, planet: { name: r.name[l], biome: r.biome, biome_name: BIOME[r.biome as Planet['biome']].name[l], look: r.look, regions: placesOf(r.regions, l) }, first_of_kind: r.first_life === b.id, seen: Number(r.seen ?? 1), visibility: r.visibility, notice: NOTICE(l) };
}
const revokeLink = async (c: Call, i: Input) => act(c, 'revoke_link', i, { loose: true, takeover: true }, async ({ q, w, now }) => {
  const kind = i.kind as 'egg' | 'share', id = openLink(c.app, kind, i.link_id) ?? refuse('not_found');
  const rows = kind === 'egg' ? await q("UPDATE pw.eggs SET status='revoked' WHERE id=$1 AND planet_id=$2 AND status='open' RETURNING id", [id, w.p.id]) : await q('UPDATE pw.shares SET revoked_at=$3 WHERE id=$1 AND planet_id=$2 AND revoked_at IS NULL RETURNING id', [id, w.p.id, ts(now)]); if (!rows.length) refuse('offer_gone');
  return { delta: { kind: 'revoked', link_kind: kind, link_id: i.link_id } };
});

// ── Who else is out there ───────────────────────────────────────────────────────────────────────
export async function neighbours(c: Call, world_id: string, max = 8) {
  const now = c.app.now(), rows = await c.app.db.q(`SELECT p.id, p.name, p.biome, p.look, p.house, p.climate, n.via, (SELECT count(*)::int FROM pw.lives l WHERE l.planet_id=p.id AND l.status='awake') AS lives, (SELECT coalesce(jsonb_agg(jsonb_build_object('resource_id', u.id, 'element', u.element)), '[]') FROM pw.essences u WHERE u.planet_id=p.id AND u.spent_at IS NULL) AS units,
      (SELECT jsonb_build_object('id', l.id, 'title', l.title, 'form', l.genome->'form') FROM pw.lives l WHERE l.planet_id=p.id AND l.status='awake' AND l.kind='life' ORDER BY (l.genome->>'stage')::int DESC, l.comfort DESC LIMIT 1) AS star
    FROM pw.planets p LEFT JOIN pw.neighbours n ON n.planet_id=$1 AND n.other_id=p.id WHERE p.kind='home' AND p.deleted_at IS NULL AND p.id <> $1 AND (p.open OR p.house OR n.via IS NOT NULL) AND (p.house OR n.via IS NOT NULL OR p.seen_at > $2) ORDER BY (n.via IS NOT NULL) DESC, n.at DESC NULLS LAST, row_number() OVER (PARTITION BY p.house ORDER BY p.seen_at DESC), p.house LIMIT $3`, [world_id, ts(now - 7 * DAY), max]);
  return rows.map((r) => ({ world_id: r.id, name: r.name[c.locale], biome: r.biome, biome_name: BIOME[r.biome as Planet['biome']].name[c.locale], look: r.look, house: r.house, via: r.via ?? null, lives: r.lives, resources: r.units.map((u: any) => ({ ...u, name: ELEMENT[u.element as Element].name[c.locale] })), star: r.star ? { entity_id: r.star.id, name: r.star.title[c.locale], form: r.star.form } : null }));
}
/** Everything waiting for an answer, and everything you are waiting for. */
export async function inbox(c: Call, id: string) {
  const l = c.locale, now = ts(c.app.now()), q = c.app.db.q, [trades, matches, meets, eggs] = await Promise.all([
    q(`SELECT t.*, a.name AS an, b.name AS bn, (SELECT jsonb_agg(u.element) FROM pw.essences u WHERE u.id = ANY(t.offered)) AS oe, (SELECT jsonb_agg(u.element) FROM pw.essences u WHERE u.id = ANY(t.requested)) AS re FROM pw.trades t JOIN pw.planets a ON a.id=t.from_id JOIN pw.planets b ON b.id=t.to_id WHERE (t.from_id=$1 OR t.to_id=$1) AND t.status='open' AND t.expires_at > $2 ORDER BY t.created_at DESC LIMIT 10`, [id, now]),
    q(`SELECT m.*, a.name AS an, b.name AS bn, c.title, c.ask, s.arena_id, s.finished_at, s.score FROM pw.matches m JOIN pw.planets a ON a.id=m.from_id JOIN pw.planets b ON b.id=m.to_id JOIN pw.challenges c ON c.id=m.challenge_id LEFT JOIN pw.scores s ON s.challenge_id=m.challenge_id AND s.home_id=$1 WHERE (m.from_id=$1 OR m.to_id=$1) AND (m.status IN ('asked','running') OR m.closed_at > $2::timestamptz - interval '1 day') AND m.status <> 'declined' AND (m.status='done' OR m.expires_at > $2) ORDER BY m.created_at DESC LIMIT 10`, [id, now]),
    q(`SELECT e.*, a.name AS an, b.name AS bn, a.biome AS ab, b.biome AS bb, a.look AS al, b.look AS bl, l.title AS lt, k.title AS kt FROM pw.encounters e JOIN pw.planets a ON a.id=e.from_id JOIN pw.planets b ON b.id=e.to_id JOIN pw.lives l ON l.id=e.from_life LEFT JOIN pw.lives k ON k.id=e.to_life WHERE (e.from_id=$1 OR e.to_id=$1) AND ((e.status='asked' AND e.expires_at > $2) OR (e.status='met' AND e.ends_at > $2)) ORDER BY e.created_at DESC LIMIT 10`, [id, now]),
    q(`SELECT e.id, e.status, e.look, e.expires_at, e.claimed_at, l.title, k.title AS child, p.name AS claimed_name FROM pw.eggs e JOIN pw.lives l ON l.id=e.parent_id LEFT JOIN pw.lives k ON k.id=e.child_id LEFT JOIN pw.planets p ON p.id=e.claimed_by WHERE e.planet_id=$1 AND e.status <> 'revoked' AND (e.expires_at > $2 OR e.status='hatched') ORDER BY e.created_at DESC LIMIT 10`, [id, now])]);
  const side = (r: any) => ({ mine: r.from_id === id, with: { world_id: r.from_id === id ? r.to_id : r.from_id, name: (r.from_id === id ? r.bn : r.an)[l] } });
  return {
    trades: trades.map((r) => ({ offer_id: r.id, ...side(r), offered: r.oe ?? [], requested: r.re ?? [], expires_at: iso(r.expires_at) })),
    challenges: matches.map((r) => ({ invitation_id: r.id, ...side(r), status: r.status, challenge_id: r.challenge_id, title: r.title[l], ask: r.ask[l], arena_id: r.arena_id ?? null, my_score: r.score?.total ?? null, result: r.result ? { mine: r.from_id === id ? r.result.from : r.result.to, theirs: r.from_id === id ? r.result.to : r.result.from } : null, expires_at: iso(r.expires_at) })),
    collisions: meets.map((r) => ({ request_id: r.id, ...side(r), status: r.status, proposal: r.proposal, my_life: (r.from_id === id ? r.lt : r.kt)?.[l] ?? null, their_life: (r.from_id === id ? r.kt : r.lt)?.[l] ?? null, planet: r.from_id === id ? { biome: r.bb, look: r.bl } : { biome: r.ab, look: r.al }, ends_at: r.ends_at ? iso(r.ends_at) : null, expires_at: iso(r.expires_at) })),
    eggs: eggs.map((r) => { const g = linkId(c.app, 'egg', r.id); return { gift_id: g, url: `${c.app.baseUrl}/e/${g}`, status: r.status, look: r.look, parent: r.title[l], child: r.child?.[l] ?? null, hatched_on: r.claimed_name?.[l] ?? null, expires_at: iso(r.expires_at) }; }),
  };
}
export async function board(c: Call, home: string | null) {
  const now = c.app.now(), ch = await dailyChallenge(c.app, c.app.db.q, now), rows = await c.app.db.q("SELECT * FROM (SELECT s.cohort, p.name, s.home_id, (s.score->>'total')::float AS total, row_number() OVER (PARTITION BY s.cohort ORDER BY (s.score->>'total')::float DESC, s.finished_at) AS n FROM pw.scores s JOIN pw.planets p ON p.id=s.home_id WHERE s.challenge_id=$1 AND s.finished_at IS NOT NULL) x WHERE n <= 5 OR home_id=$2", [ch.id, home]), [mine] = home ? await c.app.db.q('SELECT arena_id, score, finished_at FROM pw.scores WHERE challenge_id=$1 AND home_id=$2', [ch.id, home]) : [];
  const of = (k: string) => rows.filter((r) => r.cohort === k && r.n <= 5).map((r) => ({ name: r.name[c.locale], total: r.total, rank: Number(r.n), me: r.home_id === home }));
  return { challenge_id: ch.id, title: ch.title[c.locale], ask: ch.ask[c.locale], objective: ch.objective, biome: ch.biome, seed_fingerprint: ch.fingerprint, closes_at: iso(ch.closes_at), mine: mine ? { arena_id: mine.arena_id, finished: !!mine.finished_at, total: mine.score?.total ?? null } : null, humans: of('human'), agents: of('agent'), house: of('house') };
}
export const isId = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);
export const SOCIAL: Record<string, (c: Call, i: Input) => Promise<any>> = {
  offer_trade: async (c, i) => offerTrade(c, i), respond_trade: respondTrade, collaborate: async (c, i) => collaborate(c, i), respond_collaboration: respondCollaboration, play_challenge: playChallenge, challenge_agent: async (c, i) => challengeAgent(c, i), respond_challenge: respondChallenge, finish_challenge: finishChallenge,
  create_egg_gift: createEgg, claim_egg: claimEgg, share_discovery: shareDiscovery, revoke_link: revokeLink,
};
