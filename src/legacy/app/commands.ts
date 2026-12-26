import { PACK } from '../content/index.ts';
import { TEMPLATE } from '../domain/events.ts';
import { hash32, pick } from '../domain/rng.ts';
import { NPCS, RULES } from '../domain/rules.ts';
import { APPEARANCES, DEFAULT_POLICY, TRAITS, type ChoiceId, type ItemId, type Locale, type Mode, type NpcRole, type Policy, type TemplateId } from '../domain/types.ts';
import * as act from './acts.ts';
import type { Actor } from './auth.ts';
import { guestHash } from './auth.ts';
import type { Q } from '../../core/db.ts';
import { fail } from './errors.ts';
import { acceptable } from '../../core/moderation.ts';
import { canonical, sha256 } from '../../core/secrets.ts';
import { publicStory, invitationView } from './queries.ts';
import {
  CHAR_PRIVATE, Tx, actorOwns, eventView, iso, loadEvents, lockChars, ms, need, newId, orderedNames, privateChar, saveChar, settle, terminal, ts,
  type App, type CharRow, type Echo,
} from './store.ts';

export interface Call { app: App; actor: Actor; locale: Locale; ip?: string }
interface Done { entity: { id: string; version: number }; state?: 'COMMITTED' | 'PENDING'; data?: (receipt: any, q: Q) => unknown }
type Input = Record<string, any>;

/**
 * The only write path. One transaction holds: the idempotency record, the acting character's lock, version and
 * control-epoch checks, the rule itself, the world log and the stored receipt. Any refusal rolls all of it back.
 */
async function command(call: Call, tool: string, input: Input, opts: {
  scope?: string; also?: (i: Input, q: Q) => Promise<string[]> | string[]; physical?: boolean; anyVersion?: boolean; oauth?: string;
}, body: (tx: Tx, c: CharRow, rows: Map<string, CharRow>, action_id: string) => Promise<Done>) {
  const { app, actor } = call;
  if (!actor.guestId && !actor.accountId) fail(opts.oauth ? 'need_account' : 'no_identity');
  if (actor.accountId && !actor.guestId && !actor.scopes?.includes(opts.oauth ?? 'player:write')) fail('scope', { scope: opts.oauth ?? 'player:write' });
  const scope = actor.accountId ? `account:${actor.accountId}` : `guest:${actor.guestId}`;
  return app.db.tx(async (q) => {
    const tx = new Tx(q, app.now());
    const replay = await remember(q, scope, tool, input);
    if (replay.done) return replay.result;
    const extra = opts.also ? await opts.also(input, q) : [];
    const rows = await lockChars(q, [input.character_id, ...extra]);
    const c = rows.get(input.character_id);
    if (!actorOwns(c, actor)) return fail('not_yours');
    if (input.control_epoch !== undefined && input.control_epoch !== c.control_epoch) fail('epoch', {}, c.version);
    if (!opts.anyVersion && input.expected_version !== undefined && input.expected_version !== c.version) fail('stale', {}, c.version);
    if (opts.physical && c.mode !== 'MANUAL' && !c.paused) fail('autopilot', {}, c.version);
    const before = c.version;
    const moved = await settle(tx, c);
    const done = await body(tx, c, rows, replay.id);
    if (moved && c.version === before) await saveChar(tx, c);
    const seqs = await tx.flush();
    const cursor = seqs.get(c.world_id) ?? (await q('SELECT seq FROM pw.worlds WHERE id=$1', [c.world_id]))[0].seq;
    const receipt = { receipt_id: replay.id, action_state: done.state ?? 'COMMITTED', entity_id: done.entity.id, version: done.entity.id === c.id ? c.version : done.entity.version, control_epoch: c.control_epoch, event_cursor: cursor };
    const data = done.data ? await done.data(receipt, q) : receipt;
    await q('UPDATE pw.actions SET result=$2, action_state=$3 WHERE id=$1', [replay.id, data, receipt.action_state]);
    return data;
  });
}
/** Same key + same payload returns the first receipt; same key + different payload is refused. */
async function remember(q: Q, scope: string, tool: string, input: Input): Promise<{ done: true; result: any } | { done: false; id: string }> {
  const { guest_access_token: _secret, claim_code: _code, ...payload } = input;
  const hash = sha256(`${tool}:${canonical(payload)}`);
  const [ins] = await q('INSERT INTO pw.actions (actor_scope, idempotency_key, tool, payload_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (actor_scope, idempotency_key) DO NOTHING RETURNING id', [scope, input.idempotency_key, tool, hash]);
  if (ins) return { done: false, id: ins.id };
  const [old] = await q('SELECT payload_hash, result FROM pw.actions WHERE actor_scope=$1 AND idempotency_key=$2', [scope, input.idempotency_key]);
  if (!old || old.payload_hash !== hash) fail('idem');
  return { done: true, result: old.result };
}
export async function limit(app: App, key: string, max: number, windowMs: number) {
  const now = app.now(), start = Math.floor(now / windowMs) * windowMs;
  const [r] = await app.db.q('INSERT INTO pw.rate_counters (key, window_start) VALUES ($1,$2) ON CONFLICT (key, window_start) DO UPDATE SET n = rate_counters.n + 1 RETURNING n', [app.vault.mac('rate', key), ts(start)]);
  if (r.n > max) fail('too_fast', { s: Math.ceil((start + windowMs - now) / 1000) });
}

const own = (c: CharRow): Done => ({ entity: c });
const withEvent = (call: Call, c: CharRow, id: string): Done => ({
  entity: { id, version: 0 },
  data: async (receipt, q) => {
    const [e] = await loadEvents(q, c.id, 'e.id=$1', [id], call.app.now());
    return { receipt: { ...receipt, version: e.version }, event: eventView(call.locale, e, c.id) };
  },
});
export async function readChar(call: { app: App; locale: Locale }, q: Q, id: string) {
  const [c] = await q(`SELECT c.*, ${CHAR_PRIVATE} FROM pw.characters c WHERE c.id=$1`, [id]);
  return privateChar(call.locale, c, c, call.app.now());
}

export async function createWorld(q: Q, now: number): Promise<string> {
  const id = newId();
  await q('INSERT INTO pw.worlds (id, template_version, max_players, last_active_at) VALUES ($1,$2,$3,$4)', [id, '2', RULES.maxPlayers, ts(now)]);
  for (const n of NPCS) await q(`INSERT INTO pw.characters (world_id, kind, npc_role, nickname, appearance_id, trait, look_seed, location_id, energy, energy_at, mode, policy) VALUES ($1,'NPC',$2,$3,$4,$5,$6,$7,$8,$9,'RULE',$10)`,
    [id, n.role, n.name, n.appearance, n.trait, hash32(n.role) >>> 1, n.home, RULES.startEnergy, ts(now), DEFAULT_POLICY]);
  return id;
}
/** Everyone shares one town until it is full; an invited friend may squeeze in. */
export async function pickWorld(q: Q, now: number): Promise<string> {
  const find = () => q(`SELECT w.id FROM pw.worlds w WHERE (SELECT count(*) FROM pw.characters c WHERE c.world_id=w.id AND c.kind='PLAYER' AND c.deleted_at IS NULL AND c.last_seen_at > $1) < w.max_players ORDER BY w.created_at LIMIT 1`, [ts(now - 86400_000)]);
  const [w] = await find();
  if (w) return w.id;
  await q("SELECT pg_advisory_xact_lock(hashtext('pocket-new-world'))");
  const [again] = await find();
  return again?.id ?? createWorld(q, now);
}
/** Wake a sleeping town: townsfolk get their next decision, spread out so they never move in unison. */
export async function wake(q: Q, world: string, now: number) {
  await q('UPDATE pw.worlds SET last_active_at=$2 WHERE id=$1', [world, ts(now)]);
  await q(`INSERT INTO pw.jobs (kind, world_id, entity_id, due_at, unique_key)
    SELECT 'tick', $1, c.id, $2::timestamptz + (interval '1 millisecond' * (2000 + (row_number() OVER (ORDER BY c.npc_role)) * 7000)), 'tick:' || c.id FROM pw.characters c WHERE c.world_id=$1 AND c.kind='NPC'
    UNION ALL SELECT 'opportunity', $1, $1, $2::timestamptz + interval '20 seconds', 'opportunity:' || $1::text
    ON CONFLICT (unique_key) DO NOTHING`, [world, ts(now)]);
}

async function invitationFor(q: Q, app: App, public_id: string) {
  const [i] = await q('SELECT i.*, e.world_id FROM pw.invitations i JOIN pw.world_events e ON e.id = i.event_id WHERE i.public_id_hash=$1', [sha256(`inv:${public_id}`)]);
  if (!i) return fail('not_found');
  if (i.revoked_at || ms(i.expires_at) <= app.now()) fail('invite_gone');
  return i as { id: string; event_id: string; creator_id: string; world_id: string };
}

export const COMMANDS = {
  async create_guest_character(call: Call, i: Input) {
    const { app, actor } = call;
    if (actor.guestId) return fail('has_character');
    if (!actor.bootstrap) return fail('no_channel', { url: app.baseUrl });
    if (call.ip) await limit(app, `create:${call.ip}`, 40, 3600_000);
    const secret = guestHash(actor.bootstrap), locale: Locale = i.locale ?? call.locale;
    return app.db.tx(async (q) => {
      const now = app.now(), tx = new Tx(q, now);
      const replay = await remember(q, `boot:${secret}`, 'create_guest_character', i);
      if (replay.done) return replay.result;
      const id = newId(), seed = hash32(id);
      const nickname = i.nickname === undefined ? pick(PACK[locale].nicknames, seed) : acceptable(i.nickname, 24) ?? fail('words');
      const world = i.invitation_id ? (await invitationFor(q, app, i.invitation_id)).world_id : await pickWorld(q, now);
      const expires = now + RULES.guestTtlMs, cohort = seed % 2 ? 'B' : 'A';
      const [g] = await q('INSERT INTO pw.guest_sessions (secret_hash, expires_at, cohort) VALUES ($1,$2,$3) ON CONFLICT (secret_hash) DO NOTHING RETURNING id', [secret, ts(expires), cohort]);
      if (!g) return fail('has_character');
      await q(`INSERT INTO pw.characters (id, guest_id, world_id, kind, nickname, appearance_id, trait, look_seed, locale, location_id, energy, energy_at, policy, last_seen_at) VALUES ($1,$2,$3,'PLAYER',$4,$5,$6,$7,$8,'square',$9,$10,$11,$10)`,
        [id, g.id, world, nickname, i.appearance_id ?? pick(APPEARANCES, 'look', seed), i.traits ?? pick(TRAITS, 'trait', seed), i.look_seed ?? seed >>> 1, locale, RULES.startEnergy, ts(now), DEFAULT_POLICY]);
      await tx.remember(id, 'arrived', {});
      await tx.schedule('guest_expire', world, g.id, expires);
      tx.emit(world, 'character_changed', id, 1);
      await tx.grow('guest_created', sha256(g.id).slice(0, 16), null, cohort);
      await wake(q, world, now);
      const cursor = (await tx.flush()).get(world)!;
      const data = { character: await readChar({ app, locale }, q, id), world_id: world, guest_expires_at: iso(expires), event_cursor: cursor };
      await q('UPDATE pw.actions SET result=$2 WHERE id=$1', [replay.id, data]);
      return data;
    });
  },
  move_character: (call: Call, i: Input) => command(call, 'move_character', i, { physical: true }, async (tx, c, _r, a) => { await act.move(tx, c, i.location_id, a); return { ...own(c), state: 'PENDING' }; }),
  rest_character: (call: Call, i: Input) => command(call, 'rest_character', i, { physical: true }, async (tx, c, _r, a) => { await act.rest(tx, c, a); return { ...own(c), state: 'PENDING' }; }),
  cancel_travel: (call: Call, i: Input) => command(call, 'cancel_travel', i, { physical: true }, async (tx, c) => { await act.stop(tx, c); return own(c); }),
  gather_resource: (call: Call, i: Input) => command(call, 'gather_resource', i, { physical: true }, async (tx, c, _r, a) => { await act.gather(tx, c, i.resource_id, a); return { ...own(c), state: 'PENDING' }; }),
  craft_item: (call: Call, i: Input) => command(call, 'craft_item', i, { physical: true }, async (tx, c) => { await act.craft(tx, c, i.recipe_id); return own(c); }),
  talk_character: (call: Call, i: Input) => command(call, 'talk_character', i, {}, async (tx, c) => { await act.chat(tx, c, i.target_character_id, i.message); return own(c); }),
  offer_gift: (call: Call, i: Input) => command(call, 'offer_gift', i, { also: () => [i.target_character_id] }, async (tx, c, rows) => {
    const gift_id = await act.offerGift(tx, c, rows.get(i.target_character_id), i.item_id as ItemId);
    return { ...own(c), data: (receipt) => ({ receipt, gift_id }) };
  }),
  respond_gift: (call: Call, i: Input) => command(call, 'respond_gift', i, {
    also: async (_i, q) => (await q('SELECT from_id FROM pw.gift_offers WHERE id=$1 AND to_id=$2', [i.gift_id, i.character_id])).map((g) => g.from_id),
  }, async (tx, c, rows) => {
    const [g] = await tx.q('SELECT * FROM pw.gift_offers WHERE id=$1 AND to_id=$2 FOR UPDATE', [i.gift_id, c.id]);
    if (!g) return fail('not_found');
    if (g.version !== i.expected_gift_version) fail('stale', {}, g.version);
    await act.respondGift(tx, c, rows.get(g.from_id), g, i.accept);
    return own(c);
  }),
  start_event: (call: Call, i: Input) => command(call, 'start_event', i, {}, async (tx, c) => {
    const echo = i.echo_of ? await echoFrom(tx, call.app, c, i.template_id, i.echo_of) : undefined;
    return withEvent(call, c, await act.startEvent(tx, c, i.template_id as TemplateId, { echo, share_name: i.share_name }));
  }),
  join_event: (call: Call, i: Input) => command(call, 'join_event', i, {}, async (tx, c) => {
    let invited = false;
    if (i.invitation_id) {
      const inv = await invitationFor(tx.q, call.app, i.invitation_id);
      if (inv.event_id !== i.event_id) fail('invite_gone');
      invited = true;
      if (inv.world_id !== c.world_id) await relocate(tx, c, inv.world_id);
    }
    await act.joinEvent(tx, c, i.event_id, { slot_id: i.slot_id, expected: i.expected_event_version, invited, share_name: i.share_name });
    if (invited) await tx.grow('invited_join', sha256(c.guest_id ?? c.account_id!).slice(0, 16), i.event_id, call.actor.cohort);
    return withEvent(call, c, i.event_id);
  }),
  submit_choice: (call: Call, i: Input) => command(call, 'submit_choice', i, {}, async (tx, c) => {
    const [had] = await tx.q("SELECT 1 FROM pw.participants WHERE character_id=$1 AND chosen_at IS NOT NULL LIMIT 1", [c.id]);
    await act.choose(tx, c, i.event_id, i.choice_id as ChoiceId, { expected: i.expected_event_version, solo: i.solo_finish });
    if (!had) await tx.grow('first_choice_committed', sha256(c.guest_id ?? c.account_id!).slice(0, 16), i.event_id, call.actor.cohort);
    return withEvent(call, c, i.event_id);
  }),
  leave_event: (call: Call, i: Input) => command(call, 'leave_event', i, {}, async (tx, c) => { await act.leaveEvent(tx, c, i.event_id, i.expected_event_version); return own(c); }),
  invite_neighbor: (call: Call, i: Input) => command(call, 'invite_neighbor', i, {
    also: async (_i, q) => (await q("SELECT n.id FROM pw.characters n JOIN pw.characters c ON c.world_id = n.world_id WHERE c.id=$1 AND n.kind='NPC' AND n.npc_role=$2", [i.character_id, i.npc_role])).map((n) => n.id),
  }, async (tx, c, rows) => {
    await act.inviteNeighbor(tx, c, [...rows.values()].find((r) => r.npc_role === (i.npc_role as NpcRole)), i.event_id, i.expected_event_version);
    return withEvent(call, c, i.event_id);
  }),
  create_invitation: (call: Call, i: Input) => command(call, 'create_invitation', i, {}, async (tx, c) => {
    const { app } = call, e = await act.lockEvent(tx, i.event_id, c.id);
    if (!e.seats.some((s) => s.character_id === c.id)) return fail('not_in_story');
    if (terminal(e.state)) fail('story_over', {}, e.version);
    if (e.version !== i.expected_event_version) fail('stale', {}, e.version);
    let [inv] = await tx.q('SELECT id, expires_at FROM pw.invitations WHERE event_id=$1 AND revoked_at IS NULL', [e.id]);
    if (!inv) {
      if (eventView(call.locale, e, c.id).open_slots < 1) fail('story_full', {}, e.version);
      const [{ n }] = await tx.q("SELECT count(*)::int AS n FROM pw.invitations i JOIN pw.world_events e ON e.id=i.event_id WHERE i.creator_id=$1 AND i.revoked_at IS NULL AND e.state IN ('OPEN','ACTIVE')", [c.id]);
      if (n >= RULES.maxActiveInvitations) fail('too_many_invites');
      inv = { id: newId(), expires_at: ts(tx.now + RULES.invitationTtlMs) };
      await tx.q('INSERT INTO pw.invitations (id, public_id_hash, event_id, creator_id, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [inv.id, sha256(`inv:${app.vault.mac('inv', inv.id)}`), e.id, c.id, inv.expires_at, ts(tx.now)]);
      const deadline = Math.max(ms(e.deadline), tx.now + RULES.invitedEventMs);
      await tx.q('UPDATE pw.world_events SET deadline=$2, version=version+1 WHERE id=$1', [e.id, ts(deadline)]);
      await tx.schedule('deadline', e.world_id, e.id, deadline);
      await tx.q('UPDATE pw.participants SET share_name = true WHERE event_id=$1 AND character_id=$2', [e.id, c.id]);
      const [prior] = await tx.q("SELECT 1 FROM pw.growth_events WHERE subject_hash=$1 AND type='invited_join' LIMIT 1", [sha256(c.guest_id ?? c.account_id!).slice(0, 16)]);
      await tx.grow(prior ? 'reinvite_created' : 'invite_created', sha256(c.guest_id ?? c.account_id!).slice(0, 16), e.id, call.actor.cohort);
      tx.emit(c.world_id, 'event_changed', e.id, e.version + 1);
    }
    return { entity: { id: e.id, version: e.version }, data: (_r, q) => invitationView({ app, locale: call.locale }, q, app.vault.mac('inv', inv.id)) };
  }),
  revoke_invitation: (call: Call, i: Input) => command(call, 'revoke_invitation', i, {}, async (tx, c) => {
    const [r] = await tx.q('UPDATE pw.invitations SET revoked_at=$4 WHERE public_id_hash=$1 AND event_id=$2 AND creator_id=$3 AND revoked_at IS NULL RETURNING event_id', [sha256(`inv:${i.public_id}`), i.event_id, c.id, ts(tx.now)]);
    if (!r) return fail('not_found');
    const [e] = await tx.q('UPDATE pw.world_events SET version=version+1 WHERE id=$1 RETURNING version', [i.event_id]);
    tx.emit(c.world_id, 'event_changed', i.event_id, e.version);
    return own(c);
  }),
  set_control_mode: (call: Call, i: Input) => command(call, 'set_control_mode', i, { anyVersion: i.mode === 'MANUAL' || i.paused }, async (tx, c) => {
    const { app, actor } = call, mode = i.mode as Mode;
    if (mode === 'AI') {
      if (!actor.accountId || !c.account_id) fail('need_account');
      if (!actor.scopes?.includes('ai:manage')) fail('scope', { scope: 'ai:manage' });
      if (!app.aiEnabled) fail('ai_off');
      const [a] = await tx.q('SELECT ai_daily_limit_micro_usd AS n FROM pw.accounts WHERE id=$1', [actor.accountId]);
      if (!a.n) fail('ai_budget');
    }
    const was = c.mode !== 'MANUAL' && !c.paused, will = mode !== 'MANUAL' && !i.paused;
    c.mode = mode; c.paused = i.paused;
    if (i.policy) c.policy = i.policy as Policy;
    c.control_epoch += 1;
    await saveChar(tx, c);
    if (will) await tx.schedule('tick', c.world_id, c.id, Math.max(tx.now + 3_000, c.travel?.arrive_at ?? 0, c.activity?.ends_at ?? 0), `tick:${c.id}`, c.control_epoch);
    else await tx.unschedule(`tick:${c.id}`);
    if (was !== will) await tx.remember(c.id, will ? 'handed_over' : 'took_over', {});
    tx.emit(c.world_id, 'mode_changed', c.id, c.version, null, c.id);
    return { ...own(c), data: async (receipt, q) => ({ receipt, character: await readChar(call, q, c.id) }) };
  }),
  create_story_share: (call: Call, i: Input) => command(call, 'create_story_share', i, {}, async (tx, c) => {
    const { app } = call, [e] = await loadEvents(tx.q, c.id, 'e.id=$1', [i.event_id], tx.now);
    if (!e || !e.seats.some((s) => s.character_id === c.id)) return fail('not_in_story');
    if (e.state !== 'RESOLVED') fail('not_finished', {}, e.version);
    await tx.q('UPDATE pw.participants SET share_name=$3 WHERE event_id=$1 AND character_id=$2', [e.id, c.id, i.consent_public_nickname]);
    let [s] = await tx.q('SELECT id FROM pw.story_shares WHERE event_id=$1 AND creator_id=$2 AND revoked_at IS NULL', [e.id, c.id]);
    if (!s) {
      s = { id: newId() };
      await tx.q('INSERT INTO pw.story_shares (id, public_id_hash, event_id, creator_id, consent_version, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [s.id, sha256(`story:${app.vault.mac('story', s.id)}`), e.id, c.id, '2026-12', ts(tx.now + RULES.storyTtlMs), ts(tx.now)]);
      tx.emit(c.world_id, 'story_shared', e.id, e.version, { share_id: app.vault.mac('story', s.id), active: true }, c.id);
    }
    return { entity: { id: e.id, version: e.version }, data: (_r, q) => publicStory({ app, locale: call.locale }, q, app.vault.mac('story', s.id)) };
  }),
  /** The card's author takes the link down; any other participant only withdraws their own name from it. */
  revoke_story_share: (call: Call, i: Input) => command(call, 'revoke_story_share', i, {}, async (tx, c) => {
    const [s] = await tx.q('SELECT id, creator_id FROM pw.story_shares WHERE public_id_hash=$1 AND event_id=$2 AND revoked_at IS NULL', [sha256(`story:${i.public_id}`), i.event_id]);
    const [p] = await tx.q('UPDATE pw.participants SET share_name=false WHERE event_id=$1 AND character_id=$2 RETURNING 1', [i.event_id, c.id]);
    if (!s || !p) return fail('not_found');
    if (s.creator_id === c.id) await tx.q('UPDATE pw.story_shares SET revoked_at=$2 WHERE id=$1', [s.id, ts(tx.now)]);
    tx.emit(c.world_id, 'story_shared', i.event_id, 0, { share_id: i.public_id, active: false }, c.id);
    return own(c);
  }),
  block_character: (call: Call, i: Input) => command(call, 'block_character', i, {}, async (tx, c) => {
    if (i.target_character_id === c.id) fail('invalid_input', { detail: 'target_character_id' });
    const [t] = await tx.q("SELECT 1 FROM pw.characters WHERE id=$1 AND kind='PLAYER' AND deleted_at IS NULL", [i.target_character_id]);
    if (!t) fail('not_found');
    if (i.blocked) await tx.q('INSERT INTO pw.blocks (blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c.id, i.target_character_id]);
    else await tx.q('DELETE FROM pw.blocks WHERE blocker_id=$1 AND blocked_id=$2', [c.id, i.target_character_id]);
    return own(c);
  }),
  report_content: (call: Call, i: Input) => command(call, 'report_content', i, {}, async (tx, c) => {
    const [t] = await tx.q('SELECT 1 FROM pw.characters WHERE id=$1 AND world_id=$2', [i.target_character_id, c.world_id]);
    if (!t) fail('not_found');
    await tx.q('INSERT INTO pw.reports (reporter_id, target_id, category) VALUES ($1,$2,$3)', [c.id, i.target_character_id, i.category]);
    return own(c);
  }),
  delete_guest_character: (call: Call, i: Input) => command(call, 'delete_guest_character', i, {}, async (tx, c) => {
    if (!c.guest_id) return fail('not_yours');
    await erase(tx, c);
    return own(c);
  }),
  delete_character: (call: Call, i: Input) => command(call, 'delete_character', i, { oauth: 'player:write' }, async (tx, c) => {
    if (!c.account_id || c.account_id !== call.actor.accountId) return fail('not_yours');
    await erase(tx, c);
    return own(c);
  }),
  /** Needs both proofs at once: the signed-in account and the one-time code minted by the guest's own session. */
  async claim_character(call: Call, i: Input) {
    const { app, actor } = call;
    if (!actor.accountId) return fail('need_account');
    if (!actor.scopes?.includes('player:claim')) return fail('scope', { scope: 'player:claim' });
    return app.db.tx(async (q) => {
      const tx = new Tx(q, app.now());
      const replay = await remember(q, `account:${actor.accountId}`, 'claim_character', i);
      if (replay.done) return replay.result;
      const [code] = await q('SELECT * FROM pw.claim_codes WHERE code_hash=$1 FOR UPDATE', [sha256(`claim:${i.claim_code}`)]);
      if (!code || code.used_at || ms(code.expires_at) <= tx.now || code.character_id !== i.character_id) return fail('claim_invalid');
      const c = (await lockChars(q, [i.character_id])).get(i.character_id);
      if (!c || c.guest_id !== code.guest_id) return fail('claim_invalid');
      if (c.version !== i.expected_version) fail('stale', {}, c.version);
      await settle(tx, c);
      await q('UPDATE pw.characters SET account_id=$2, guest_id=NULL WHERE id=$1', [c.id, actor.accountId]);
      await q('UPDATE pw.claim_codes SET used_at=$2, claimed_by=$3 WHERE code_hash=$1', [code.code_hash, ts(tx.now), actor.accountId]);
      await dropGuest(tx, code.guest_id);
      c.control_epoch += 1;
      await saveChar(tx, c);
      if (c.mode !== 'MANUAL' && !c.paused) await tx.schedule('tick', c.world_id, c.id, tx.now + 5_000, `tick:${c.id}`, c.control_epoch);
      const cursor = (await tx.flush()).get(c.world_id)!;
      const receipt = { receipt_id: replay.id, action_state: 'COMMITTED', entity_id: c.id, version: c.version, control_epoch: c.control_epoch, event_cursor: cursor };
      const data = { receipt, character: await readChar(call, q, c.id) };
      await q('UPDATE pw.actions SET result=$2 WHERE id=$1', [replay.id, data]);
      return data;
    });
  },
  set_ai_budget: async (call: Call, i: Input) => {
    const { app, actor } = call;
    if (!actor.accountId) return fail('need_account');
    if (!actor.scopes?.includes('ai:manage')) return fail('scope', { scope: 'ai:manage' });
    return app.db.tx(async (q) => {
      const now = app.now(), replay = await remember(q, `account:${actor.accountId}`, 'set_ai_budget', i);
      if (replay.done) return replay.result;
      const [c] = await q('SELECT id FROM pw.characters WHERE id=$1 AND account_id=$2 AND deleted_at IS NULL', [i.character_id, actor.accountId]);
      if (!c) return fail('not_yours');
      await q('UPDATE pw.accounts SET ai_daily_limit_micro_usd=$2 WHERE id=$1', [actor.accountId, i.daily_limit_micro_usd]);
      const day = iso(now).slice(0, 10);
      const [b] = await q(`INSERT INTO pw.budgets (account_id, day, limit_micro_usd) VALUES ($1,$2,$3) ON CONFLICT (account_id, day) DO UPDATE SET limit_micro_usd=$3, version=budgets.version+1 RETURNING spent, reserved`, [actor.accountId, day, i.daily_limit_micro_usd]);
      const data = { character_id: c.id, day, daily_limit_micro_usd: i.daily_limit_micro_usd, spent_micro_usd: b.spent, reserved_micro_usd: b.reserved };
      await q('UPDATE pw.actions SET result=$2 WHERE id=$1', [replay.id, data]);
      return data;
    });
  },
};

async function echoFrom(tx: Tx, app: App, c: CharRow, template: TemplateId, public_id: string): Promise<Echo> {
  const [src] = await tx.q(
    `SELECT e.id, e.template_id, p.slot_id, p.choice_id, p.character_id, pc.trait FROM (
       SELECT event_id, creator_id FROM pw.invitations WHERE public_id_hash=$1 AND revoked_at IS NULL AND expires_at > $3
       UNION ALL SELECT event_id, creator_id FROM pw.story_shares WHERE public_id_hash=$2 AND revoked_at IS NULL AND expires_at > $3) x
     JOIN pw.world_events e ON e.id = x.event_id AND e.state = 'RESOLVED'
     JOIN pw.participants p ON p.event_id = e.id AND p.character_id = x.creator_id AND p.status = 'DONE' AND p.choice_id IS NOT NULL
     JOIN pw.characters pc ON pc.id = p.character_id AND pc.deleted_at IS NULL`, [sha256(`inv:${public_id}`), sha256(`story:${public_id}`), ts(tx.now)]);
  if (!src || src.template_id !== template || TEMPLATE[template].slots.find((s) => s.id === src.slot_id)?.optional) return fail('echo_unavailable');
  if (src.character_id === c.id) fail('own_echo');
  await act.assertUnblocked(tx, c.id, [src.character_id]);
  const [again] = await tx.q("SELECT 1 FROM pw.world_events WHERE created_by=$1 AND echo->>'source_event_id'=$2 AND state <> 'CANCELLED' LIMIT 1", [c.id, src.id]);
  if (again) fail('echo_unavailable');
  return { source_event_id: src.id, slot_id: src.slot_id, choice_id: src.choice_id, character_id: src.character_id, trait: src.trait };
}
async function relocate(tx: Tx, c: CharRow, world: string) {
  if (c.travel || c.activity) fail('busy', {}, c.version);
  const [busy] = await tx.q("SELECT 1 FROM pw.participants WHERE character_id=$1 AND status='ACTIVE'", [c.id]);
  if (busy) fail('in_story', {}, c.version);
  tx.emit(c.world_id, 'character_changed', c.id, c.version + 1, { gone: true });
  c.world_id = world; c.location_id = 'square';
  await saveChar(tx, c);
  await tx.q('UPDATE pw.jobs SET world_id=$2 WHERE entity_id=$1', [c.id, world]);
}
async function dropGuest(tx: Tx, guest: string) {
  await tx.q('UPDATE pw.guest_sessions SET revoked_at=$2 WHERE id=$1', [guest, ts(tx.now)]);
  await tx.q('UPDATE pw.guest_access SET revoked_at=$2 WHERE guest_id=$1 AND revoked_at IS NULL', [guest, ts(tx.now)]);
  await tx.unschedule(`guest_expire:${guest}`);
}
/** Remove the person, keep only the anonymous fact that a shared story ended a certain way. */
export async function erase(tx: Tx, c: CharRow) {
  const [seat] = await tx.q("SELECT event_id FROM pw.participants WHERE character_id=$1 AND status='ACTIVE'", [c.id]);
  if (seat) await act.leaveEvent(tx, c, seat.event_id);
  const now = ts(tx.now);
  await tx.q('DELETE FROM pw.memories WHERE character_id=$1', [c.id]);
  await tx.q('DELETE FROM pw.inventory WHERE character_id=$1', [c.id]);
  await tx.q('DELETE FROM pw.relationships WHERE a_id=$1 OR b_id=$1', [c.id]);
  await tx.q('DELETE FROM pw.blocks WHERE blocker_id=$1 OR blocked_id=$1', [c.id]);
  await tx.q("UPDATE pw.gift_offers SET status='EXPIRED', version=version+1 WHERE (from_id=$1 OR to_id=$1) AND status='OPEN'", [c.id]);
  await tx.q("UPDATE pw.memories SET params = params - 'who' - 'who_id' - 'said' WHERE params->>'who_id' = $1", [c.id]);
  await tx.q('UPDATE pw.invitations SET revoked_at=$2 WHERE creator_id=$1 AND revoked_at IS NULL', [c.id, now]);
  await tx.q('UPDATE pw.story_shares SET revoked_at=$2 WHERE creator_id=$1 AND revoked_at IS NULL', [c.id, now]);
  await tx.q('UPDATE pw.participants SET share_name=false WHERE character_id=$1', [c.id]);
  await tx.q("UPDATE pw.event_log SET payload=NULL WHERE world_id=$1 AND type='scene_played' AND (payload->>'a'=$2 OR payload->>'b'=$2)", [c.world_id, c.id]);
  await tx.q('DELETE FROM pw.jobs WHERE entity_id=$1', [c.id]);
  await tx.q('DELETE FROM pw.claim_codes WHERE character_id=$1', [c.id]);
  c.version += 1; c.control_epoch += 1;
  await tx.q("UPDATE pw.characters SET deleted_at=$2, nickname='', travel=NULL, activity=NULL, paused=true, mode='MANUAL', version=$3, control_epoch=$4 WHERE id=$1", [c.id, now, c.version, c.control_epoch]);
  if (c.guest_id) await dropGuest(tx, c.guest_id);
  tx.emit(c.world_id, 'character_changed', c.id, c.version, { gone: true });
}
export { orderedNames };
