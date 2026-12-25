import { randomUUID } from 'node:crypto';
import { PACK, clueText, endingText, hookText, npcReply, sceneLines, type DiaryKind, type DiaryParams } from '../content/index.ts';
import { SCENE } from '../content/scenes.ts';
import { TEMPLATE, slotOf } from '../domain/events.ts';
import { recover } from '../domain/map.ts';
import { hash32 } from '../domain/rng.ts';
import { RULES } from '../domain/rules.ts';
import type { Activity, AppearanceId, ChoiceId, EndingId, EventState, ItemId, Locale, LocationId, Mode, NpcRole, OutcomeCode, Policy, TemplateId, Trait, Travel } from '../domain/types.ts';
import type { Db, Q } from '../../core/db.ts';
import { fail } from './errors.ts';
import type { Vault } from '../../core/secrets.ts';

export interface App {
  db: Db; vault: Vault; baseUrl: string; now: () => number; aiEnabled: boolean; log: (e: Record<string, unknown>) => void;
}
export const ms = (t: Date | string | number) => (typeof t === 'number' ? t : new Date(t).getTime());
export const iso = (t: Date | string | number) => new Date(t).toISOString();
export const ts = (n: number) => new Date(n);

type Stored<T> = T & { action_id?: string };
export interface CharRow {
  id: string; account_id: string | null; guest_id: string | null; world_id: string; kind: 'PLAYER' | 'NPC'; npc_role: NpcRole | null;
  nickname: string; appearance_id: AppearanceId; trait: Trait; look_seed: number; locale: Locale; location_id: LocationId;
  travel: Stored<Travel> | null; activity: Stored<Activity> | null; energy: number; energy_at: Date; mode: Mode; paused: boolean; policy: Policy;
  gather_ready: Partial<Record<LocationId, number>>; tick: number; version: number; control_epoch: number; last_seen_at: Date; deleted_at: Date | null;
}
export interface SeatRow { slot_id: string; character_id: string; choice_id: ChoiceId | null; status: 'ACTIVE' | 'DONE' | 'LEFT'; share_name: boolean; nickname: string; kind: 'PLAYER' | 'NPC'; npc_role: NpcRole | null; trait: Trait; gone: boolean }
export interface Echo { source_event_id: string; slot_id: string; choice_id: ChoiceId; character_id: string; trait: Trait }
export interface EventRow {
  id: string; world_id: string; template_id: TemplateId; template_version: string; state: EventState; seed: number; hook: number; created_by: string;
  deadline: Date; round: number; version: number; outcome_code: OutcomeCode | null; ending_id: EndingId | null; decor: ChoiceId | null; echo: Echo | null;
  created_at: Date; resolved_at: Date | null; seats: SeatRow[]; echo_name: string | null; reserved: boolean; seen_ending: boolean;
}

/** One transaction: collects world-log entries and writes them last, under the world row lock, so cursors never skip. */
export class Tx {
  readonly q: Q; readonly now: number; private out = new Map<string, Array<{ type: string; entity_id: string; version: number; owner_id: string | null; payload: unknown }>>();
  constructor(q: Q, now: number) { this.q = q; this.now = now; }
  emit(world: string, type: string, entity_id: string, version: number, payload: unknown = null, owner_id: string | null = null) {
    const xs = this.out.get(world) ?? this.out.set(world, []).get(world)!;
    xs.push({ type, entity_id, version, owner_id, payload });
  }
  /** Returns the last sequence written for each world. */
  async flush(): Promise<Map<string, number>> {
    const seqs = new Map<string, number>();
    for (const [world, xs] of [...this.out].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const [r] = await this.q(
        `WITH w AS (UPDATE pw.worlds SET seq = seq + $2 WHERE id = $1 RETURNING seq),
         ins AS (INSERT INTO pw.event_log (world_id, seq, type, entity_id, version, owner_id, payload, occurred_at)
           SELECT $1, w.seq - $2 + x.ord, x.v->>'type', (x.v->>'entity_id')::uuid, (x.v->>'version')::bigint, (x.v->>'owner_id')::uuid, nullif(x.v->'payload', 'null'::jsonb), $4
           FROM w, jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(v, ord))
         SELECT seq FROM w`, [world, xs.length, JSON.stringify(xs), ts(this.now)]);
      seqs.set(world, r.seq);
    }
    this.out.clear();
    return seqs;
  }
  async remember(character_id: string, kind: DiaryKind, params: DiaryParams, event_id: string | null = null) {
    await this.q('INSERT INTO pw.memories (character_id, event_id, kind, params, seed, occurred_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [character_id, event_id, kind, params, hash32(character_id, kind, this.now) >>> 1, ts(this.now)]);
  }
  async schedule(kind: string, world_id: string | null, entity_id: string, due: number, key = `${kind}:${entity_id}`, epoch: number | null = null) {
    await this.q(`INSERT INTO pw.jobs (kind, world_id, entity_id, due_at, unique_key, epoch) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (unique_key) DO UPDATE SET due_at = excluded.due_at, epoch = excluded.epoch, status = 'QUEUED', attempt = 0, lease_until = NULL, lease_token = NULL, last_error = NULL`,
      [kind, world_id, entity_id, ts(due), key, epoch]);
  }
  async unschedule(key: string) { await this.q('DELETE FROM pw.jobs WHERE unique_key = $1', [key]); }
  async grow(type: string, subject: string, event_id: string | null = null, cohort = 'A') {
    await this.q('INSERT INTO pw.growth_events (cohort, subject_hash, event_id, type, occurred_at) VALUES ($1,$2,$3,$4,$5)', [cohort, subject, event_id, type, ts(this.now)]);
  }
}

export async function lockChars(q: Q, ids: string[]): Promise<Map<string, CharRow>> {
  const rows = await q<CharRow>('SELECT * FROM pw.characters WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE', [[...new Set(ids)]]);
  return new Map(rows.map((r) => [r.id, r]));
}
export async function saveChar(tx: Tx, c: CharRow, emit = true) {
  c.version += 1;
  await tx.q(`UPDATE pw.characters SET world_id=$2, location_id=$3, travel=$4, activity=$5, energy=$6, energy_at=$7, mode=$8, paused=$9, policy=$10,
    gather_ready=$11, tick=$12, version=$13, control_epoch=$14 WHERE id=$1`,
    [c.id, c.world_id, c.location_id, c.travel, c.activity, c.energy, c.energy_at, c.mode, c.paused, c.policy, c.gather_ready, c.tick, c.version, c.control_epoch]);
  if (emit) tx.emit(c.world_id, 'character_changed', c.id, c.version);
}
export async function addItem(q: Q, character: string, item: ItemId): Promise<boolean> {
  const [r] = await q(
    `INSERT INTO pw.inventory (character_id, item_id, quantity)
     SELECT $1, $2, 1 WHERE EXISTS (SELECT 1 FROM pw.inventory WHERE character_id=$1 AND item_id=$2 AND quantity > 0)
        OR (SELECT count(*) FROM pw.inventory WHERE character_id=$1 AND quantity > 0) < $3
     ON CONFLICT (character_id, item_id) DO UPDATE SET quantity = pw.inventory.quantity + 1 WHERE pw.inventory.quantity < $4
     RETURNING quantity`.replaceAll('pw.inventory.quantity', 'inventory.quantity'), [character, item, RULES.bagSlots, RULES.stackSize]);
  return !!r;
}
export async function takeItem(q: Q, character: string, item: ItemId, n = 1): Promise<boolean> {
  const [r] = await q('UPDATE pw.inventory SET quantity = quantity - $3 WHERE character_id=$1 AND item_id=$2 AND quantity >= $3 RETURNING quantity', [character, item, n]);
  return !!r;
}

/** Bring a locked character up to `now`: arrivals, finished activities, natural recovery. Safe to repeat. */
export async function settle(tx: Tx, c: CharRow): Promise<boolean> {
  const r = recover(c.energy, ms(c.energy_at), tx.now);
  c.energy = r.energy; c.energy_at = ts(r.at);
  const done = c.travel && c.travel.arrive_at <= tx.now ? c.travel : c.activity && c.activity.ends_at <= tx.now ? c.activity : null;
  if (!done) return false;
  if (c.travel) { c.location_id = c.travel.path[c.travel.path.length - 1]; c.travel = null; }
  else if (c.activity) {
    const a = c.activity; c.activity = null;
    if (a.kind === 'rest') { c.energy = Math.min(RULES.maxEnergy, c.energy + RULES.restEnergy); if (c.kind === 'PLAYER') await tx.remember(c.id, 'rested', { loc: c.location_id }); }
    if (a.kind === 'gather' && a.item_id && (await addItem(tx.q, c.id, a.item_id)) && c.kind === 'PLAYER') await tx.remember(c.id, 'gathered', { loc: c.location_id, item: a.item_id });
  }
  if (done.action_id) await finishAction(tx, c, done.action_id, 'COMPLETED');
  return true;
}
export async function finishAction(tx: Tx, c: CharRow, action_id: string, state: 'COMPLETED' | 'CANCELLED') {
  await tx.q('UPDATE pw.actions SET action_state = $2 WHERE id = $1', [action_id, state]);
  tx.emit(c.world_id, 'action_changed', c.id, c.version + 1, { receipt_id: action_id, action_state: state, entity_id: c.id, version: c.version + 1, control_epoch: c.control_epoch }, c.id);
}

// ── Read models ─────────────────────────────────────────────────────────────────────────────────

export const charName = (l: Locale, c: { nickname: string; npc_role: NpcRole | null; gone?: boolean }) =>
  c.npc_role ? PACK[l].npc[c.npc_role].name : c.gone || !c.nickname ? PACK[l].someone : c.nickname;
const travelView = (t: Travel | null) => (t ? { path: t.path, started_at: iso(t.started_at), arrive_at: iso(t.arrive_at) } : null);

export interface CharExtra { bag?: { item_id: ItemId; quantity: number }[]; keepsake: EndingId | null; guest_expires_at?: Date | string | null }
export function publicChar(l: Locale, c: CharRow, x: CharExtra, anonymous = false) {
  return {
    character_id: c.id, kind: c.kind, nickname: anonymous && c.kind === 'PLAYER' ? PACK[l].species[c.appearance_id] : charName(l, c), appearance_id: c.appearance_id,
    location_id: c.location_id, travel: travelView(c.travel), npc_role: c.npc_role, trait: c.trait, look_seed: c.look_seed,
    activity: c.activity ? { kind: c.activity.kind, started_at: iso(c.activity.started_at), ends_at: iso(c.activity.ends_at) } : null, keepsake: x.keepsake,
  };
}
export function privateChar(l: Locale, c: CharRow, x: CharExtra, now: number) {
  return {
    ...publicChar(l, c, x), mode: c.mode, paused: c.paused, version: c.version, control_epoch: c.control_epoch,
    energy: recover(c.energy, ms(c.energy_at), now).energy, inventory: (x.bag ?? []).slice(0, 8), policy: c.policy,
    guest_expires_at: x.guest_expires_at ? iso(x.guest_expires_at) : null,
  };
}
/** Fragment: owner-only extras for character row alias `c`. */
export const CHAR_EXTRA = `
  (SELECT s.ending_id FROM pw.event_stamps s WHERE s.character_id = c.id ORDER BY s.created_at DESC LIMIT 1) AS keepsake`;
export const CHAR_PRIVATE = `${CHAR_EXTRA},
  (SELECT coalesce(jsonb_agg(jsonb_build_object('item_id', i.item_id, 'quantity', i.quantity) ORDER BY i.item_id), '[]') FROM pw.inventory i WHERE i.character_id = c.id AND i.quantity > 0) AS bag,
  (SELECT g.expires_at FROM pw.guest_sessions g WHERE g.id = c.guest_id) AS guest_expires_at`;

/** Fragment: event row alias `e` with seats. $VIEWER must be replaced by a uuid parameter. */
export const eventCols = (viewer: string, now: string) => `e.*,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('slot_id', p.slot_id, 'character_id', p.character_id, 'choice_id', p.choice_id, 'status', p.status, 'share_name', p.share_name,
     'nickname', pc.nickname, 'kind', pc.kind, 'npc_role', pc.npc_role, 'trait', pc.trait, 'gone', pc.deleted_at IS NOT NULL)), '[]')
     FROM pw.participants p JOIN pw.characters pc ON pc.id = p.character_id WHERE p.event_id = e.id AND p.status <> 'LEFT') AS seats,
  (SELECT CASE WHEN ec.deleted_at IS NULL THEN ec.nickname END FROM pw.characters ec WHERE ec.id = (e.echo->>'character_id')::uuid) AS echo_name,
  EXISTS (SELECT 1 FROM pw.invitations i WHERE i.event_id = e.id AND i.revoked_at IS NULL AND i.expires_at > ${now}) AS reserved,
  EXISTS (SELECT 1 FROM pw.event_stamps s WHERE s.character_id = ${viewer} AND s.ending_id = e.ending_id AND s.event_id <> e.id AND s.created_at < e.resolved_at) AS seen_ending`;

export async function loadEvents(q: Q, viewer: string | null, where: string, params: unknown[], now: number): Promise<EventRow[]> {
  const n = params.length;
  return q<EventRow>(`SELECT ${eventCols(`$${n + 1}::uuid`, `$${n + 2}::timestamptz`)} FROM pw.world_events e WHERE ${where}`, [...params, viewer, ts(now)]);
}
export const terminal = (s: EventState) => s === 'RESOLVED' || s === 'EXPIRED' || s === 'CANCELLED';
export const freeSlots = (e: EventRow) => TEMPLATE[e.template_id].slots.filter((s) => s.id !== e.echo?.slot_id && !e.seats.some((p) => p.slot_id === s.id));

export function orderedNames(l: Locale, e: EventRow, opts: { consentOnly?: boolean } = {}): string[] {
  return TEMPLATE[e.template_id].slots.flatMap((s) => {
    if (e.echo?.slot_id === s.id) return [e.echo_name && !opts.consentOnly ? PACK[l].echoOf.replace('{name}', e.echo_name) : PACK[l].echoOf.replace('{name}', PACK[l].someone)];
    const p = e.seats.find((x) => x.slot_id === s.id);
    if (!p) return [];
    return [opts.consentOnly && p.kind === 'PLAYER' && !p.share_name ? PACK[l].someone : charName(l, p)];
  });
}
/** Deciders first: ending prose speaks about `{a}` as someone who truly chose. */
export function endingNames(l: Locale, e: EventRow, consentOnly = false): string[] {
  const seats = TEMPLATE[e.template_id].slots.map((s) => e.seats.find((x) => x.slot_id === s.id)).filter((x) => !!x);
  const name = (p: SeatRow) => (consentOnly && p.kind === 'PLAYER' && !p.share_name ? PACK[l].someone : charName(l, p));
  const mine = seats.filter((p) => p.choice_id).map(name);
  if (e.echo) mine.push(e.echo_name && !consentOnly ? e.echo_name : PACK[l].someone);
  return [...mine, ...seats.filter((p) => !p.choice_id).map(name)];
}
export function eventView(l: Locale, e: EventRow, viewer: string | null) {
  const t = TEMPLATE[e.template_id], c = PACK[l].tpl[e.template_id];
  const me = e.seats.find((p) => p.character_id === viewer);
  const over = terminal(e.state);
  const free = freeSlots(e);
  const others = e.seats.some((p) => p.character_id !== viewer) || !!e.echo;
  const end = e.ending_id ? endingText(l, e.ending_id, endingNames(l, e)) : null;
  return {
    event_id: e.id, template_id: e.template_id, template_version: e.template_version, state: e.state, version: e.version, deadline: iso(e.deadline),
    location_id: t.location, open_slots: over ? 0 : free.length, round: e.round, outcome_code: e.outcome_code,
    eligible_choices: me && !over ? [...slotOf(e.template_id, me.slot_id)!.choices] : [], my_slot: me?.slot_id ?? null,
    title: c.title, hook: hookText(l, e.template_id, e.hook),
    participants: t.slots.map((s) => {
      const base = { slot_id: s.id, slot_name: c.slots[s.id].name };
      if (e.echo?.slot_id === s.id) return { ...base, filled_by: 'ECHO' as const, character_id: null, name: PACK[l].echoOf.replace('{name}', e.echo_name ?? PACK[l].someone), has_chosen: true, choice_id: over ? e.echo.choice_id : null };
      const p = e.seats.find((x) => x.slot_id === s.id);
      if (!p) return { ...base, filled_by: null, character_id: null, name: null, has_chosen: false, choice_id: null };
      return { ...base, filled_by: p.kind, character_id: p.gone ? null : p.character_id, name: charName(l, p), has_chosen: p.choice_id !== null, choice_id: over || p.character_id === viewer ? p.choice_id : null };
    }),
    my_clue: me ? clueText(l, e.template_id, me.slot_id, e.seed) : null, my_choice: me?.choice_id ?? null,
    created_by_me: e.created_by === viewer, can_finish_solo: !over && !!me && e.created_by === viewer && !others, seats_reserved: !over && e.reserved,
    ending_id: e.ending_id, ending_title: end?.title ?? null, ending_text: end?.text ?? null, decor: e.decor, my_ending_is_new: !!me && !!e.ending_id && !e.seen_ending,
  };
}
export type EventView = ReturnType<typeof eventView>;

/** Scenes are stored language-free and rendered for each reader. */
export type SceneLog =
  | { k: 'scene'; id: string; a: string; b: string; loc: LocationId }
  | { k: 'talk'; a: string; b: string; loc: LocationId; said: string; reply?: { role: NpcRole; affinity: number; seed: string; gossip: { outcome: OutcomeCode; seats: { nickname: string; npc_role: NpcRole | null }[] } | null } };
export function sceneView(l: Locale, s: SceneLog) {
  if (s.k === 'scene') return { scene_id: s.id, location_id: s.loc, lines: sceneLines(s.id, l).map(([w, text]) => ({ speaker_id: w === 0 ? s.a : s.b, text })) };
  const lines = [{ speaker_id: s.a, text: s.said }];
  if (s.reply) lines.push({ speaker_id: s.b, text: npcReply(l, s.reply.role, s.reply.affinity, s.reply.gossip && { outcome: s.reply.gossip.outcome, names: s.reply.gossip.seats.map((x) => charName(l, x)) }, s.reply.seed) });
  return { scene_id: null, location_id: s.loc, lines };
}
export const sceneExists = (id: string) => SCENE.has(id);
export function actorOwns(c: CharRow | undefined, actor: { guestId?: string; accountId?: string }): c is CharRow {
  return !!c && c.kind === 'PLAYER' && ((!!actor.guestId && c.guest_id === actor.guestId) || (!!actor.accountId && c.account_id === actor.accountId));
}
export const need = <T>(x: T | null | undefined, reason: Parameters<typeof fail>[0] = 'not_found'): T => x ?? fail(reason);
export const newId = () => randomUUID();
