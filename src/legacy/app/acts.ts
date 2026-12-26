import { PACK } from '../content/index.ts';
import { pickScene } from '../content/scenes.ts';
import { OUTCOME_SPOT, TEMPLATE, hookIndex, readyToResolve, resolve, slotOf, type Seat } from '../domain/events.ts';
import { lastNode, pathCost, shortestPath } from '../domain/map.ts';
import { hash32 } from '../domain/rng.ts';
import { RECIPES, RESOURCES, REST_PLACES, RULES, npcByRole } from '../domain/rules.ts';
import type { ChoiceId, ItemId, LocationId, NpcRole, TemplateId } from '../domain/types.ts';
import { fail } from './errors.ts';
import { acceptable } from '../../core/moderation.ts';
import { PHRASES } from '../content/index.ts';
import {
  Tx, addItem, finishAction, freeSlots, loadEvents, lockChars, ms, need, newId, saveChar, takeItem, terminal, ts,
  type CharRow, type Echo, type EventRow, type SceneLog,
} from './store.ts';

/** Rules shared by players, townsfolk and autopilot. Callers hold the acting character's row lock. */
const idle = (c: CharRow) => { if (c.travel || c.activity) fail('busy', {}, c.version); };

export async function move(tx: Tx, c: CharRow, to: LocationId, action_id?: string) {
  idle(c);
  if (to === c.location_id) fail('same_place', {}, c.version);
  const path = shortestPath(c.location_id, to), cost = pathCost(path);
  if (!path.length) fail('invalid_input', { detail: 'location_id' });
  if (c.energy < cost) fail('tired', {}, c.version);
  c.energy -= cost;
  c.travel = { path, started_at: tx.now, arrive_at: tx.now + (path.length - 1) * RULES.edgeMs, ...(action_id ? { action_id } : {}) };
  await saveChar(tx, c);
  await tx.schedule('act', c.world_id, c.id, c.travel.arrive_at);
}
export async function rest(tx: Tx, c: CharRow, action_id?: string) {
  idle(c);
  if (!REST_PLACES.includes(c.location_id)) fail('no_rest', {}, c.version);
  if (c.energy >= RULES.maxEnergy) fail('rested', {}, c.version);
  c.activity = { kind: 'rest', started_at: tx.now, ends_at: tx.now + RULES.restMs, ...(action_id ? { action_id } : {}) };
  await saveChar(tx, c);
  await tx.schedule('act', c.world_id, c.id, c.activity.ends_at);
}
export async function stop(tx: Tx, c: CharRow) {
  const doing = c.travel ?? c.activity;
  if (!doing) return fail('nothing_to_cancel', {}, c.version);
  if (c.travel) c.location_id = lastNode(c.travel, tx.now);
  c.travel = null; c.activity = null;
  if (doing.action_id) await finishAction(tx, c, doing.action_id, 'CANCELLED');
  await saveChar(tx, c);
  await tx.unschedule(`act:${c.id}`);
}
export async function gather(tx: Tx, c: CharRow, item: string, action_id?: string) {
  idle(c);
  if (RESOURCES[c.location_id] !== item) fail('nothing_here', {}, c.version);
  const ready = c.gather_ready[c.location_id] ?? 0;
  if (ready > tx.now) fail('cooldown', { s: Math.ceil((ready - tx.now) / 1000) }, c.version);
  if (c.energy < RULES.gatherEnergy) fail('tired', {}, c.version);
  const [room] = await tx.q(`SELECT coalesce(sum(1) FILTER (WHERE quantity > 0), 0)::int AS used, coalesce(max(quantity) FILTER (WHERE item_id = $2), 0)::int AS have FROM pw.inventory WHERE character_id = $1`, [c.id, item]);
  if (room.have >= RULES.stackSize || (!room.have && room.used >= RULES.bagSlots)) fail('bag_full', {}, c.version);
  c.energy -= RULES.gatherEnergy;
  c.gather_ready = { ...c.gather_ready, [c.location_id]: tx.now + RULES.gatherCooldownMs };
  c.activity = { kind: 'gather', started_at: tx.now, ends_at: tx.now + RULES.gatherMs, item_id: item as ItemId, ...(action_id ? { action_id } : {}) };
  await saveChar(tx, c);
  await tx.schedule('act', c.world_id, c.id, c.activity.ends_at);
}
export async function craft(tx: Tx, c: CharRow, recipe: string) {
  idle(c);
  const r = RECIPES[recipe] ?? fail('no_recipe');
  if (c.energy < RULES.craftEnergy) fail('tired', {}, c.version);
  for (const [item, n] of Object.entries(r.cost)) if (!(await takeItem(tx.q, c.id, item as ItemId, n))) fail('no_materials', {}, c.version);
  if (!(await addItem(tx.q, c.id, r.gives))) fail('bag_full', {}, c.version);
  c.energy -= RULES.craftEnergy;
  if (c.kind === 'PLAYER') await tx.remember(c.id, 'crafted', { item: r.gives });
  await saveChar(tx, c);
}

// ── People ──────────────────────────────────────────────────────────────────────────────────────

/** Raises closeness once per call and records the moment two characters become friends. */
export async function warm(tx: Tx, a: CharRow | { id: string; kind: string; nickname: string; npc_role: NpcRole | null }, b: typeof a, by: number, opts: { chat?: boolean; story?: boolean } = {}) {
  const [x, y] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
  const [r] = await tx.q(
    `INSERT INTO pw.relationships (a_id, b_id, affinity, stories, last_chat_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (a_id, b_id) DO UPDATE SET affinity = relationships.affinity + $3, stories = relationships.stories + $4, last_chat_at = coalesce($5, relationships.last_chat_at), updated_at = $6
     RETURNING affinity`, [x, y, by, opts.story ? 1 : 0, opts.chat ? ts(tx.now) : null, ts(tx.now)]);
  if (r.affinity >= 3 && r.affinity - by < 3) {
    for (const [me, other] of [[a, b], [b, a]] as const) if (me.kind === 'PLAYER') await tx.remember(me.id, 'befriended', other.npc_role ? { who_role: other.npc_role } : { who: other.nickname, who_id: other.id });
  }
  return r.affinity as number;
}
export async function assertUnblocked(tx: Tx, me: string, others: string[]) {
  if (!others.length) return;
  const [b] = await tx.q('SELECT 1 FROM pw.blocks WHERE (blocker_id = $1 AND blocked_id = ANY($2::uuid[])) OR (blocked_id = $1 AND blocker_id = ANY($2::uuid[])) LIMIT 1', [me, others]);
  if (b) fail('blocked');
}
export async function chat(tx: Tx, c: CharRow, target_id: string, said: string | null) {
  if (c.travel) fail('busy', {}, c.version);
  if (target_id === c.id) fail('far');
  const [t] = await tx.q<CharRow & { affinity: number | null; stories: number | null; last_chat_at: Date | null }>(
    `SELECT t.*, r.affinity, r.stories, r.last_chat_at FROM pw.characters t
     LEFT JOIN pw.relationships r ON r.a_id = least(t.id, $2::uuid) AND r.b_id = greatest(t.id, $2::uuid)
     WHERE t.id = $1 AND t.world_id = $3 AND t.deleted_at IS NULL`, [target_id, c.id, c.world_id]);
  if (!t || t.location_id !== c.location_id || t.travel) return fail('far', {}, c.version);
  await assertUnblocked(tx, c.id, [t.id]);
  let log: SceneLog; let line: { scene?: string; said?: string };
  if (said === null) {
    const s = pickScene({ role: c.npc_role, trait: c.trait }, { role: t.npc_role, trait: t.trait }, c.id, t.id, tx.now);
    if (!s) return;
    log = { k: 'scene', id: s.id, a: s.swapped ? t.id : c.id, b: s.swapped ? c.id : t.id, loc: c.location_id };
    line = { scene: s.id };
  } else {
    const text = acceptable(said, 240) ?? fail('words');
    if (t.kind === 'PLAYER' && !(t.stories ?? 0) && !Object.values(PHRASES).flat().includes(text)) fail('strangers');
    let reply: Extract<SceneLog, { k: 'talk' }>['reply'];
    if (t.npc_role) {
      const [m] = await tx.q(`SELECT m.outcome_code AS outcome, (SELECT jsonb_agg(jsonb_build_object('nickname', pc.nickname, 'npc_role', pc.npc_role)) FROM pw.participants p JOIN pw.characters pc ON pc.id = p.character_id
        WHERE p.event_id = m.event_id AND p.status = 'DONE' AND p.choice_id IS NOT NULL) AS seats FROM pw.world_marks m WHERE m.world_id = $1 ORDER BY m.placed_at DESC LIMIT 1`, [c.world_id]);
      reply = { role: t.npc_role, affinity: t.affinity ?? 0, seed: `${c.id}:${tx.now}`, gossip: m?.seats ? { outcome: m.outcome, seats: m.seats } : null };
    }
    log = { k: 'talk', a: c.id, b: t.id, loc: c.location_id, said: text, ...(reply ? { reply } : {}) };
    line = { said: text };
  }
  // Two people can greet each other in the same instant. Take hold of what is between them first, then ask when they last talked.
  const [pair] = await tx.q<{ last_chat_at: Date | null }>(`INSERT INTO pw.relationships (a_id, b_id, affinity, stories, updated_at) VALUES (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), 0, 0, $3)
     ON CONFLICT (a_id, b_id) DO UPDATE SET affinity = relationships.affinity RETURNING last_chat_at`, [c.id, t.id, ts(tx.now)]);
  const fresh = !pair.last_chat_at || tx.now - ms(pair.last_chat_at) > 10 * 60_000;
  await warm(tx, c, t, fresh ? 1 : 0, { chat: true });
  if (fresh) for (const [me, other] of [[c, t], [t, c]] as const) {
    if (me.kind === 'PLAYER') await tx.remember(me.id, 'chatted', { loc: c.location_id, ...(other.npc_role ? { who_role: other.npc_role } : { who: other.nickname, who_id: other.id }), ...line });
  }
  tx.emit(c.world_id, 'scene_played', c.id, c.version, log);
}

async function handOver(tx: Tx, from: CharRow, to: CharRow, item: ItemId): Promise<boolean> {
  const own = from.npc_role && npcByRole(from.npc_role).gift === item; // townsfolk always have one more of their own
  const [room] = await tx.q('SELECT coalesce(sum(1) FILTER (WHERE quantity > 0), 0)::int AS used, coalesce(max(quantity) FILTER (WHERE item_id = $2), 0)::int AS have FROM pw.inventory WHERE character_id = $1', [to.id, item]);
  if (to.kind === 'PLAYER' && (room.have >= RULES.stackSize || (!room.have && room.used >= RULES.bagSlots))) return false;
  if (!own && !(await takeItem(tx.q, from.id, item))) return false;
  if (to.kind === 'PLAYER') await addItem(tx.q, to.id, item);
  await warm(tx, from, to, 2);
  if (from.kind === 'PLAYER') await tx.remember(from.id, 'gift_sent', { item, ...(to.npc_role ? { who_role: to.npc_role } : { who: to.nickname, who_id: to.id }) });
  if (to.kind === 'PLAYER') await tx.remember(to.id, 'gift_got', { item, ...(from.npc_role ? { who_role: from.npc_role } : { who: from.nickname, who_id: from.id }) });
  return true;
}
/** Both rows must already be locked. */
export async function offerGift(tx: Tx, c: CharRow, t: CharRow | undefined, item: ItemId): Promise<string> {
  if (!t || t.world_id !== c.world_id || t.location_id !== c.location_id || t.travel || c.travel) return fail('far', {}, c.version);
  await assertUnblocked(tx, c.id, [t.id]);
  const own = c.npc_role && npcByRole(c.npc_role).gift === item;
  if (!own) { const [has] = await tx.q('SELECT 1 FROM pw.inventory WHERE character_id=$1 AND item_id=$2 AND quantity > 0', [c.id, item]); if (!has) fail('no_item', {}, c.version); }
  const [open] = await tx.q("SELECT 1 FROM pw.gift_offers WHERE from_id=$1 AND status='OPEN' AND expires_at > $2", [c.id, ts(tx.now)]);
  if (open) fail('gift_open', {}, c.version);
  const auto = t.kind === 'NPC' || (t.mode !== 'MANUAL' && !t.paused && t.policy.allow_gift);
  const accepted = auto ? await handOver(tx, c, t, item) : false;
  if (auto && !accepted) fail('gift_gone', {}, c.version);
  const id = newId();
  await tx.q('INSERT INTO pw.gift_offers (id, world_id, from_id, to_id, item_id, status, version, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8)',
    [id, c.world_id, c.id, t.id, item, accepted ? 'ACCEPTED' : 'OPEN', ts(tx.now + RULES.giftTtlMs), ts(tx.now)]);
  for (const who of [c, t]) if (who.kind === 'PLAYER') tx.emit(c.world_id, 'gift_changed', id, 1, null, who.id);
  if (accepted) { await saveChar(tx, c); if (t.kind === 'PLAYER') await saveChar(tx, t); }
  return id;
}
export async function respondGift(tx: Tx, me: CharRow, giver: CharRow | undefined, gift: { id: string; item_id: ItemId; status: string; expires_at: Date; version: number }, accept: boolean) {
  if (gift.status !== 'OPEN' || ms(gift.expires_at) <= tx.now) fail('gift_over');
  if (accept) {
    if (!giver || giver.location_id !== me.location_id || giver.world_id !== me.world_id || giver.travel || me.travel) return fail('far', {}, me.version);
    if (!(await handOver(tx, giver, me, gift.item_id))) fail('gift_gone', {}, me.version);
  }
  await tx.q('UPDATE pw.gift_offers SET status=$2, version=version+1 WHERE id=$1', [gift.id, accept ? 'ACCEPTED' : 'DECLINED']);
  for (const who of [me, giver]) if (who?.kind === 'PLAYER') tx.emit(me.world_id, 'gift_changed', gift.id, gift.version + 1, null, who.id);
  await saveChar(tx, me);
  if (accept && giver?.kind === 'PLAYER') await saveChar(tx, giver);
}

// ── Stories ─────────────────────────────────────────────────────────────────────────────────────

export async function lockEvent(tx: Tx, id: string, viewer: string | null): Promise<EventRow> {
  await tx.q('SELECT 1 FROM pw.world_events WHERE id = $1 FOR UPDATE', [id]);
  const [e] = await loadEvents(tx.q, viewer, 'e.id = $1', [id], tx.now);
  return need(e);
}
const alive = (tx: Tx, e: EventRow) => { if (terminal(e.state) || ms(e.deadline) <= tx.now) fail('story_over', {}, e.version); };
export const seated = async (tx: Tx, id: string) => (await tx.q("SELECT event_id FROM pw.participants WHERE character_id=$1 AND status='ACTIVE'", [id]))[0]?.event_id as string | undefined;

async function sit(tx: Tx, c: CharRow, event_id: string, slot_id: string, share_name: boolean) {
  await tx.q(`INSERT INTO pw.participants (event_id, character_id, slot_id, share_name, joined_at) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (event_id, character_id) DO UPDATE SET slot_id=excluded.slot_id, status='ACTIVE', choice_id=NULL, chosen_at=NULL, share_name=excluded.share_name, joined_at=excluded.joined_at`,
    [event_id, c.id, slot_id, share_name, ts(tx.now)]);
}
export async function startEvent(tx: Tx, c: CharRow, template: TemplateId, opts: { echo?: Echo; share_name?: boolean } = {}): Promise<string> {
  const t = TEMPLATE[template];
  if (await seated(tx, c.id)) fail('in_story', {}, c.version);
  if (!opts.echo) {
    if (c.location_id !== t.location || c.travel) fail('wrong_place', { loc: PACK[c.locale].loc[t.location] }, c.version);
    if (c.kind === 'PLAYER') {
      const [last] = await tx.q("SELECT created_at FROM pw.world_events WHERE created_by=$1 AND template_id=$2 AND echo IS NULL AND state <> 'CANCELLED' AND created_at > $3 ORDER BY created_at DESC LIMIT 1", [c.id, template, ts(tx.now - RULES.templateCooldownMs)]);
      if (last) fail('story_cooldown', { m: Math.max(1, Math.ceil((ms(last.created_at) + RULES.templateCooldownMs - tx.now) / 60_000)) }, c.version);
    }
  }
  const [prior] = await tx.q('SELECT outcome_code FROM pw.world_events WHERE world_id=$1 AND template_id=$2 AND state=\'RESOLVED\' ORDER BY resolved_at DESC LIMIT 1', [c.world_id, template]);
  const id = newId(), deadline = tx.now + RULES.eventMs;
  await tx.q(`INSERT INTO pw.world_events (id, world_id, template_id, template_version, state, seed, hook, created_by, deadline, echo, created_at) VALUES ($1,$2,$3,$4,'OPEN',$5,$6,$7,$8,$9,$10)`,
    [id, c.world_id, template, t.version, hash32(id, tx.now), hookIndex(template, prior?.outcome_code ?? null), c.id, ts(deadline), opts.echo ?? null, ts(tx.now)]);
  const slot = t.slots.find((s) => !s.optional && s.id !== opts.echo?.slot_id)!;
  await sit(tx, c, id, slot.id, !!opts.share_name);
  if (c.kind === 'PLAYER') await tx.remember(c.id, opts.echo ? 'story_joined' : 'story_started', { story: template, slot: slot.id }, id);
  await tx.schedule('deadline', c.world_id, id, deadline);
  tx.emit(c.world_id, 'event_changed', id, 1);
  return id;
}
export async function joinEvent(tx: Tx, c: CharRow, event_id: string, opts: { slot_id?: string; expected?: number; invited?: boolean; share_name?: boolean } = {}) {
  const current = await seated(tx, c.id);
  if (current) fail('in_story', {}, c.version);
  const e = await lockEvent(tx, event_id, c.id);
  if (e.world_id !== c.world_id) fail('not_found');
  alive(tx, e);
  const free = freeSlots(e);
  const slot = opts.slot_id ? free.find((s) => s.id === opts.slot_id) : free.find((s) => !s.optional) ?? free[0];
  if (!slot) return fail('story_full', {}, e.version);
  if (e.reserved && !opts.invited) fail('reserved');
  if (opts.expected !== undefined && opts.expected !== e.version) fail('stale', {}, e.version);
  await assertUnblocked(tx, c.id, e.seats.map((s) => s.character_id));
  await sit(tx, c, e.id, slot.id, !!opts.share_name);
  await tx.q('UPDATE pw.world_events SET version=version+1 WHERE id=$1', [e.id]);
  const who = c.npc_role ? { who_role: c.npc_role } : { who: c.nickname, who_id: c.id };
  for (const s of e.seats) if (s.kind === 'PLAYER') await tx.remember(s.character_id, 'friend_joined', { ...who, story: e.template_id, slot: slot.id }, e.id);
  if (c.kind === 'PLAYER') await tx.remember(c.id, 'story_joined', { story: e.template_id, slot: slot.id }, e.id);
  tx.emit(c.world_id, 'event_changed', e.id, e.version + 1);
}
export async function choose(tx: Tx, c: CharRow, event_id: string, choice: ChoiceId, opts: { expected?: number; solo?: boolean } = {}) {
  const e = await lockEvent(tx, event_id, c.id);
  const mine = e.seats.find((s) => s.character_id === c.id);
  if (!mine) return fail('not_in_story');
  alive(tx, e);
  if (opts.expected !== undefined && opts.expected !== e.version) fail('stale', {}, e.version);
  if (!slotOf(e.template_id, mine.slot_id)!.choices.includes(choice)) fail('bad_choice');
  if (opts.solo && (e.created_by !== c.id || e.seats.length > 1 || e.echo)) fail('not_solo', {}, e.version);
  await tx.q('UPDATE pw.participants SET choice_id=$3, chosen_at=$4 WHERE event_id=$1 AND character_id=$2', [e.id, c.id, choice, ts(tx.now)]);
  const first = mine.choice_id === null;
  mine.choice_id = choice;
  if (c.kind === 'PLAYER' && first) await tx.remember(c.id, 'story_chose', { story: e.template_id, choice }, e.id);
  e.version += 1; e.state = 'ACTIVE';
  if (opts.solo || readyToResolve(e.template_id, seatsOf(e))) return conclude(tx, e);
  await tx.q("UPDATE pw.world_events SET state='ACTIVE', version=$2 WHERE id=$1", [e.id, e.version]);
  tx.emit(c.world_id, 'event_changed', e.id, e.version);
}
export async function leaveEvent(tx: Tx, c: CharRow, event_id: string, expected?: number) {
  const e = await lockEvent(tx, event_id, c.id);
  if (!e.seats.some((s) => s.character_id === c.id)) return fail('not_in_story');
  if (terminal(e.state)) fail('story_over', {}, e.version);
  if (expected !== undefined && expected !== e.version) fail('stale', {}, e.version);
  await tx.q("UPDATE pw.participants SET status='LEFT', choice_id=NULL WHERE event_id=$1 AND character_id=$2", [e.id, c.id]);
  e.seats = e.seats.filter((s) => s.character_id !== c.id);
  e.version += 1;
  if (!e.seats.some((s) => s.kind === 'PLAYER') && !(e.seats.length && c.kind === 'NPC')) return close(tx, e, 'CANCELLED');
  if (e.state === 'ACTIVE' && readyToResolve(e.template_id, seatsOf(e))) return conclude(tx, e);
  await tx.q('UPDATE pw.world_events SET version=$2 WHERE id=$1', [e.id, e.version]);
  tx.emit(e.world_id, 'event_changed', e.id, e.version);
}
const seatsOf = (e: EventRow): Seat[] => [...e.seats, ...(e.echo ? [e.echo] : [])].map((s) => ({ slot_id: s.slot_id, choice_id: s.choice_id, trait: s.trait }));

async function close(tx: Tx, e: EventRow, state: 'EXPIRED' | 'CANCELLED') {
  await tx.q('UPDATE pw.world_events SET state=$2, version=$3, resolved_at=$4 WHERE id=$1', [e.id, state, e.version, ts(tx.now)]);
  await tx.q("UPDATE pw.participants SET status='DONE' WHERE event_id=$1 AND status='ACTIVE'", [e.id]);
  await tx.unschedule(`deadline:${e.id}`);
  if (state === 'EXPIRED') for (const s of e.seats) if (s.kind === 'PLAYER') await tx.remember(s.character_id, 'story_expired', { story: e.template_id }, e.id);
  tx.emit(e.world_id, 'event_changed', e.id, e.version);
}
/** Freeze choices and settle exactly once: the outcome row's primary key backs up the event lock. */
export async function conclude(tx: Tx, e: EventRow) {
  const r = resolve(e.template_id, seatsOf(e).filter((s) => s.choice_id), e.seed);
  if (!r) return close(tx, e, 'EXPIRED');
  const now = ts(tx.now), spot = OUTCOME_SPOT[r.outcome];
  await tx.q('INSERT INTO pw.event_outcomes (event_id, outcome_code, frozen_choices, payload, created_at) VALUES ($1,$2,$3,$4,$5)', [e.id, r.outcome, r.frozen, { ending: r.ending, version: e.template_version }, now]);
  await tx.q("UPDATE pw.world_events SET state='RESOLVED', version=$2, outcome_code=$3, ending_id=$4, decor=$5, resolved_at=$6 WHERE id=$1", [e.id, e.version, r.outcome, r.ending, r.decor, now]);
  await tx.q("UPDATE pw.participants SET status='DONE' WHERE event_id=$1 AND status='ACTIVE'", [e.id]);
  await tx.q('INSERT INTO pw.event_stamps (event_id, character_id, outcome_code, ending_id, created_at) SELECT $1, character_id, $2, $3, $4 FROM pw.participants WHERE event_id=$1 AND status=\'DONE\' AND choice_id IS NOT NULL', [e.id, r.outcome, r.ending, now]);
  const [mark] = await tx.q(`INSERT INTO pw.world_marks (world_id, spot, event_id, outcome_code, ending_id, decor, placed_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (world_id, spot) DO UPDATE SET event_id=$3, outcome_code=$4, ending_id=$5, decor=$6, placed_at=$7, version=world_marks.version+1 RETURNING version`, [e.world_id, spot, e.id, r.outcome, r.ending, r.decor, now]);
  await tx.unschedule(`deadline:${e.id}`);
  for (const s of e.seats) if (s.kind === 'PLAYER') await tx.remember(s.character_id, 'story_ended', { story: e.template_id, ending: r.ending }, e.id);

  const people = e.seats.map((s) => ({ id: s.character_id, kind: s.kind, nickname: s.nickname, npc_role: s.npc_role }));
  if (e.echo) {
    const [src] = await tx.q("SELECT id, kind, nickname, npc_role, world_id FROM pw.characters WHERE id=$1 AND deleted_at IS NULL AND kind='PLAYER'", [e.echo.character_id]);
    if (src && people[0]) {
      await tx.remember(src.id, 'story_echoed', { who: people[0].nickname, who_id: people[0].id, story: e.template_id, ending: r.ending }, e.id);
      tx.emit(src.world_id, 'event_changed', e.id, e.version, null, src.id);
      people.push(src);
    }
  }
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) if (people[i].id !== people[j].id) await warm(tx, people[i], people[j], 3, { story: true });
  tx.emit(e.world_id, 'event_changed', e.id, e.version);
  tx.emit(e.world_id, 'mark_changed', e.id, mark.version, { spot });
  for (const v of await tx.q('SELECT id, version FROM pw.characters WHERE id = ANY($1::uuid[])', [e.seats.map((s) => s.character_id)])) tx.emit(e.world_id, 'character_changed', v.id, v.version);
  await tx.grow('event_resolved', hash32(e.created_by).toString(36), e.id);
}
export async function deadline(tx: Tx, event_id: string) {
  const e = await lockEvent(tx, event_id, null);
  if (terminal(e.state)) return null;
  if (ms(e.deadline) > tx.now) return ms(e.deadline);
  e.version += 1;
  await conclude(tx, e);
  return null;
}
/** An NPC accepts a seat because a player asked. The NPC still makes its own choice on its own tick. */
export async function inviteNeighbor(tx: Tx, c: CharRow, npc: CharRow | undefined, event_id: string, expected: number) {
  if (!npc) return fail('no_neighbor');
  const e = await lockEvent(tx, event_id, c.id);
  if (!e.seats.some((s) => s.character_id === c.id)) fail('not_in_story');
  if (e.version !== expected) fail('stale', {}, e.version);
  if (await seated(tx, npc.id)) fail('no_neighbor', {}, c.version);
  await joinEvent(tx, npc, e.id, { invited: true });
  await tx.schedule('tick', npc.world_id, npc.id, tx.now + 5_000 + (hash32(e.id, npc.id) % 9_000));
}
export { lockChars };
