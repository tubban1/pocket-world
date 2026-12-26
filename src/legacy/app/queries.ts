import { PACK, clueText, diaryText, endingText, hookText } from '../content/index.ts';
import { ALL_ENDINGS, TEMPLATE } from '../domain/events.ts';
import { worldClock } from '../domain/map.ts';
import { RULES } from '../domain/rules.ts';
import { LOCATIONS, TEMPLATES, type AppearanceId, type EndingId, type Locale, type NpcRole, type SpotId, type Trait } from '../domain/types.ts';
import type { Actor } from './auth.ts';
import type { Q } from '../../core/db.ts';
import { fail } from './errors.ts';
import { sha256 } from '../../core/secrets.ts';
import {
  CHAR_EXTRA, CHAR_PRIVATE, actorOwns, charName, endingNames, eventCols, eventView, freeSlots, iso, loadEvents, ms, privateChar, publicChar, sceneView, terminal, ts,
  type App, type CharRow, type EventRow, type SceneLog,
} from './store.ts';

export interface Reader { app: App; locale: Locale }
interface Call extends Reader { actor: Actor }
type Input = Record<string, any>;

const clock = (now: number) => ({ town_hour: Math.round(worldClock(now).hour * 100) / 100, day_length_ms: RULES.dayMs });
const VISIBLE = "(c.kind='NPC' OR c.last_seen_at > $NOW::timestamptz - interval '20 minutes' OR (c.mode <> 'MANUAL' AND NOT c.paused))";

const MARKS = `SELECT m.*, (SELECT jsonb_agg(jsonb_build_object('nickname', pc.nickname, 'npc_role', pc.npc_role, 'kind', pc.kind, 'share', p.share_name, 'gone', pc.deleted_at IS NOT NULL) ORDER BY p.joined_at)
  FROM pw.participants p JOIN pw.characters pc ON pc.id=p.character_id WHERE p.event_id=m.event_id AND p.status='DONE') AS names FROM pw.world_marks m`;
const markView = (l: Locale, m: any, anonymous = false) => ({
  spot: m.spot as SpotId, event_id: m.event_id, outcome_code: m.outcome_code, ending_id: m.ending_id, decor: m.decor,
  names: (m.names ?? []).map((n: any) => (anonymous && n.kind === 'PLAYER' && !n.share ? PACK[l].someone : charName(l, n))).slice(0, 3), placed_at: iso(m.placed_at), version: m.version,
});
const giftView = (l: Locale, g: any, now: number) => ({
  gift_id: g.id, status: g.status === 'OPEN' && ms(g.expires_at) <= now ? 'EXPIRED' : g.status, version: g.version, item_id: g.item_id,
  from_character_id: g.from_id, from_name: charName(l, g), to_character_id: g.to_id, expires_at: iso(g.expires_at),
});
const GIFTS = 'SELECT g.*, f.nickname, f.npc_role FROM pw.gift_offers g JOIN pw.characters f ON f.id=g.from_id';

async function mine(call: Call, id: string): Promise<CharRow> {
  if (!call.actor.guestId && !call.actor.accountId) return fail('no_identity');
  if (call.actor.accountId && !call.actor.guestId && !call.actor.scopes?.includes('player:read')) return fail('scope', { scope: 'player:read' });
  const [c] = await call.app.db.q<CharRow>(`SELECT c.*, ${CHAR_PRIVATE} FROM pw.characters c WHERE c.id=$1 AND c.deleted_at IS NULL`, [id]);
  return actorOwns(c, call.actor) ? c : fail('not_yours');
}

export async function invitationView(r: Reader, q: Q, public_id: string) {
  const now = r.app.now(), l = r.locale;
  const [i] = await q('SELECT i.*, c.appearance_id, c.look_seed, c.trait, c.nickname, c.deleted_at FROM pw.invitations i JOIN pw.characters c ON c.id=i.creator_id WHERE i.public_id_hash=$1', [sha256(`inv:${public_id}`)]);
  if (!i) return fail('not_found');
  if (i.revoked_at || ms(i.expires_at) <= now) return fail('invite_gone');
  const [e] = await loadEvents(q, null, 'e.id=$1', [i.event_id], now);
  const open = !terminal(e.state) && ms(e.deadline) > now, free = freeSlots(e).find((s) => !s.optional) ?? freeSlots(e)[0];
  const host = e.seats.find((s) => s.character_id === i.creator_id);
  const joinable = open && !!free;
  const core = TEMPLATE[e.template_id].slots.filter((s) => !s.optional);
  const echo_available = e.state === 'RESOLVED' && !!host?.choice_id && core.some((s) => s.id === host.slot_id) && !i.deleted_at;
  const seat = joinable ? free : echo_available ? core.find((s) => s.id !== host!.slot_id) : undefined;
  return {
    public_id, url: `${r.app.baseUrl}/i/${public_id}`,
    event: {
      event_id: e.id, template_id: e.template_id, state: e.state, deadline: iso(e.deadline), open_slots: joinable ? freeSlots(e).length : 0, outcome_code: e.outcome_code,
      hook: hookText(l, e.template_id, e.hook), public_character_name: host?.share_name && !host.gone ? i.nickname : null, version: e.version,
      title: PACK[l].tpl[e.template_id].title, joinable, echo_available, slot_id: seat?.id ?? null, slot_name: seat ? PACK[l].tpl[e.template_id].slots[seat.id].name : null,
      clue: seat ? clueText(l, e.template_id, seat.id, e.seed) : null, choices: seat ? [...seat.choices] : [],
      ending_title: e.ending_id ? PACK[l].ending[e.ending_id].title : null,
      inviter: i.deleted_at ? null : { appearance_id: i.appearance_id, look_seed: i.look_seed, trait: i.trait, has_chosen: !!host?.choice_id },
    },
  };
}
/** Who stands in the picture on a shared card. A deleted resident leaves an empty place; names are the caller's concern. */
export async function cast(q: Q, event_id: string) {
  const rows = await q("SELECT p.slot_id, c.appearance_id, c.look_seed, c.trait, c.npc_role, c.deleted_at IS NOT NULL AS gone FROM pw.participants p JOIN pw.characters c ON c.id=p.character_id WHERE p.event_id=$1 AND p.status <> 'LEFT' ORDER BY p.joined_at", [event_id]);
  return rows.filter((x) => !x.gone).map((x) => ({ species: x.appearance_id, seed: x.look_seed, trait: x.trait, role: x.npc_role })) as { species: AppearanceId; seed: number; trait: Trait; role: NpcRole | null }[];
}
export async function publicStory(r: Reader, q: Q, public_id: string) {
  const now = r.app.now(), l = r.locale;
  const [s] = await q('SELECT s.* FROM pw.story_shares s WHERE s.public_id_hash=$1', [sha256(`story:${public_id}`)]);
  if (!s) return fail('not_found');
  if (s.revoked_at || ms(s.expires_at) <= now) return fail('invite_gone');
  const [e] = await loadEvents(q, null, 'e.id=$1', [s.event_id], now);
  const c = PACK[l].tpl[e.template_id], view = eventView(l, e, null);
  const seat = (id: string) => e.seats.find((x) => x.slot_id === id);
  const shown = (x: EventRow['seats'][number]) => (x.kind === 'NPC' || (x.share_name && !x.gone) ? charName(l, x) : null);
  const end = endingText(l, e.ending_id!, endingNames(l, e, true));
  const core = TEMPLATE[e.template_id].slots.filter((x) => !x.optional), host = e.seats.find((x) => x.character_id === s.creator_id);
  const echo = !!host?.choice_id && !host.gone && core.some((x) => x.id === host.slot_id);
  const other = echo ? core.find((x) => x.id !== host!.slot_id)! : null;
  return {
    public_id, url: `${r.app.baseUrl}/s/${public_id}`, headline: `${end.title} · ${c.title}`.slice(0, 120), outcome_code: e.outcome_code!,
    public_names: e.seats.map(shown).filter((x): x is string => !!x).slice(0, 3), expires_at: iso(s.expires_at),
    template_id: e.template_id, title: end.title, ending_id: e.ending_id!, ending_text: end.text,
    roads: view.participants.map((p) => { const x = seat(p.slot_id); return { slot_name: p.slot_name, name: x ? shown(x) : p.filled_by === 'ECHO' ? PACK[l].someone : null, filled_by: p.filled_by, choice_id: p.choice_id }; }),
    echo_available: echo, slot_id: other?.id ?? null, clue: other ? clueText(l, e.template_id, other.id, e.seed) : null, choices: other ? [...other.choices] : [],
  };
}

export const QUERIES = {
  async open_world(call: Call) {
    const { app, locale: l } = call, now = app.now();
    const [w] = await app.db.q(`SELECT w.id,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT c.*, ${CHAR_EXTRA} FROM pw.characters c WHERE c.world_id=w.id AND c.deleted_at IS NULL AND ${VISIBLE.replace('$NOW', '$1')} ORDER BY c.kind, c.last_seen_at DESC LIMIT 40) x) AS chars,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (${MARKS} WHERE m.world_id=w.id) x) AS marks,
      (SELECT count(*)::int FROM pw.world_events e WHERE e.world_id=w.id AND e.state IN ('OPEN','ACTIVE')) AS stories
      FROM pw.worlds w ORDER BY w.created_at LIMIT 1`, [ts(now)]);
    return {
      world_name: PACK[l].town, locations: [...LOCATIONS], templates: [...TEMPLATES], preview_only: true, tagline: PACK[l].tagline, server_time: iso(now), ...clock(now),
      characters: ((w?.chars ?? []) as CharRow[]).map((c: any) => publicChar(l, c, c, true)), marks: (w?.marks ?? []).map((m: any) => markView(l, m, true)), open_stories: w?.stories ?? 0,
    };
  },
  get_invitation: (call: Call, i: Input) => invitationView(call, call.app.db.q, i.public_id),
  get_public_story: (call: Call, i: Input) => publicStory(call, call.app.db.q, i.public_id),
  async get_character(call: Call, i: Input) { const c = await mine(call, i.character_id); return privateChar(call.locale, c, c as any, call.app.now()); },

  /** One statement, one MVCC view: the cursor and everything it describes agree. */
  async get_world_snapshot(call: Call, i: Input) {
    const { app, locale: l } = call, now = app.now(), me = await mine(call, i.character_id);
    const [s] = await app.db.q(`SELECT w.id, w.seq,
      (SELECT to_jsonb(x) FROM (SELECT c.*, ${CHAR_PRIVATE} FROM pw.characters c WHERE c.id=$2) x) AS me,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT c.*, ${CHAR_EXTRA} FROM pw.characters c WHERE c.world_id=w.id AND c.deleted_at IS NULL AND (c.id=$2 OR ${VISIBLE.replace('$NOW', '$3')}) ORDER BY (c.id=$2) DESC, c.kind, c.last_seen_at DESC LIMIT 100) x) AS chars,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (SELECT ${eventCols('$2::uuid', '$3::timestamptz')} FROM pw.world_events e
         WHERE (e.world_id=w.id AND e.state IN ('OPEN','ACTIVE') AND e.deadline > $3)
            OR e.id IN (SELECT p.event_id FROM pw.participants p WHERE p.character_id=$2 AND p.status <> 'LEFT' ORDER BY p.joined_at DESC LIMIT 5)
         ORDER BY EXISTS (SELECT 1 FROM pw.participants p WHERE p.event_id=e.id AND p.character_id=$2) DESC, e.created_at DESC LIMIT 20) x) AS events,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (${MARKS} WHERE m.world_id=w.id) x) AS marks,
      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (${GIFTS} WHERE g.status='OPEN' AND g.expires_at > $3 AND (g.to_id=$2 OR g.from_id=$2) LIMIT 20) x) AS gifts
      FROM pw.worlds w WHERE w.id=$1`, [me.world_id, me.id, ts(now)]);
    return {
      world_id: s.id, server_time: iso(now), revision: s.seq, cursor: s.seq, characters: s.chars.map((c: any) => publicChar(l, c, c)), my_character: privateChar(l, s.me, s.me, now),
      events: s.events.map((e: any) => eventView(l, e, me.id)), ...clock(now), marks: s.marks.map((m: any) => markView(l, m)), gifts: s.gifts.map((g: any) => giftView(l, g, now)),
    };
  },

  /**
   * Incremental feed. Entries the caller may not see are skipped but still advance the cursor. Repeated changes to one
   * entity collapse into its latest state, read fresh and filtered for this viewer.
   */
  async get_world_updates(call: Call, i: Input) {
    const { app, locale: l } = call, { q } = app.db, now = app.now(), me = await mine(call, i.character_id), max = i.limit ?? 100;
    const rows = await q('SELECT seq, type, entity_id, version, owner_id, payload, occurred_at FROM pw.event_log WHERE world_id=$1 AND seq > $2 ORDER BY seq LIMIT $3', [me.world_id, i.after_cursor, max]);
    const first = rows[0];
    if ((first && first.seq !== i.after_cursor + 1) || (first && now - ms(first.occurred_at) > RULES.cursorTtlMs)) return fail('cursor');
    if (!first) { const [w] = await q('SELECT seq FROM pw.worlds WHERE id=$1', [me.world_id]); if (w.seq !== i.after_cursor) return fail('cursor'); }
    const seen = rows.filter((r) => !r.owner_id || r.owner_id === me.id);
    const last = new Map<string, number>();
    for (const r of seen) if (r.type !== 'scene_played' && r.type !== 'action_changed') last.set(`${r.type}:${r.entity_id}`, r.seq);
    const keep = seen.filter((r) => r.type === 'scene_played' || r.type === 'action_changed' || last.get(`${r.type}:${r.entity_id}`) === r.seq);
    const ids = (...t: string[]) => [...new Set(keep.filter((r) => t.includes(r.type)).map((r) => r.entity_id))];
    const chars = new Map((ids('character_changed').length ? await q(`SELECT c.*, ${CHAR_EXTRA} FROM pw.characters c WHERE c.id=ANY($1::uuid[]) AND c.world_id=$2 AND c.deleted_at IS NULL`, [ids('character_changed'), me.world_id]) : []).map((c: any) => [c.id, c]));
    const events = new Map((ids('event_changed').length ? await loadEvents(q, me.id, 'e.id=ANY($1::uuid[]) AND (e.world_id=$2 OR (e.echo->>\'character_id\')::uuid=$3)', [ids('event_changed'), me.world_id, me.id], now) : []).map((e) => [e.id, e]));
    const gifts = new Map((ids('gift_changed').length ? await q(`${GIFTS} WHERE g.id=ANY($1::uuid[])`, [ids('gift_changed')]) : []).map((g: any) => [g.id, g]));
    const marks = new Map((ids('mark_changed').length ? await q(`${MARKS} WHERE m.world_id=$1`, [me.world_id]) : []).map((m: any) => [m.event_id, m]));
    const data = (r: any) => {
      switch (r.type) {
        case 'character_changed': case 'mode_changed': {
          if (r.entity_id === me.id && !r.payload?.gone) return privateChar(l, me, me as any, now);
          const c = chars.get(r.entity_id);
          return c ? publicChar(l, c, c) : { entity_id: r.entity_id, gone: true };
        }
        case 'event_changed': { const e = events.get(r.entity_id); return e ? eventView(l, e, me.id) : null; }
        case 'gift_changed': { const g = gifts.get(r.entity_id); return g ? giftView(l, g, now) : null; }
        case 'mark_changed': { const m = marks.get(r.entity_id); return m ? markView(l, m) : null; }
        case 'scene_played': return r.payload ? sceneView(l, r.payload as SceneLog) : null;
        case 'action_changed': return r.payload ? { ...r.payload, event_cursor: r.seq } : null;
        default: return r.payload;
      }
    };
    const changes = keep.map((r) => ({ seq: r.seq, type: r.type, entity_id: r.entity_id, version: r.entity_id === me.id ? Math.max(r.version, me.version) : r.version, occurred_at: iso(r.occurred_at), data: data(r) })).filter((c) => c.data);
    return { changes, next_cursor: rows.length ? rows[rows.length - 1].seq : i.after_cursor, has_more: rows.length === max, server_time: iso(now) };
  },
  async list_my_characters(call: Call) {
    const { app, actor } = call;
    if (!actor.accountId) return fail('need_account');
    if (!actor.scopes?.includes('player:read')) return fail('scope', { scope: 'player:read' });
    const rows = await app.db.q(`SELECT c.*, ${CHAR_PRIVATE} FROM pw.characters c WHERE c.account_id=$1 AND c.deleted_at IS NULL ORDER BY c.created_at LIMIT 20`, [actor.accountId]);
    return { characters: rows.map((c) => privateChar(call.locale, c, c, app.now())) };
  },
  async get_diary(call: Call, i: Input) {
    const { app, locale: l } = call, { q } = app.db, me = await mine(call, i.character_id);
    const [entries, friends, stamps] = await Promise.all([
      q('SELECT * FROM pw.memories WHERE character_id=$1 ORDER BY occurred_at DESC, ordinal DESC LIMIT $2', [me.id, i.limit ?? 40]),
      q(`SELECT c.id, c.nickname, c.kind, c.npc_role, c.appearance_id, c.look_seed, c.trait, r.affinity, r.stories FROM pw.relationships r JOIN pw.characters c ON c.id = CASE WHEN r.a_id=$1 THEN r.b_id ELSE r.a_id END
         WHERE (r.a_id=$1 OR r.b_id=$1) AND c.deleted_at IS NULL ORDER BY r.affinity DESC, r.updated_at DESC LIMIT 50`, [me.id]),
      q('SELECT DISTINCT ON (ending_id) ending_id, event_id, created_at FROM pw.event_stamps WHERE character_id=$1 ORDER BY ending_id, created_at', [me.id]),
    ]);
    const evs = new Map((stamps.length ? await loadEvents(q, me.id, 'e.id=ANY($1::uuid[])', [stamps.map((s) => s.event_id)], app.now()) : []).map((e) => [e.id, e]));
    return {
      character_id: me.id, server_time: iso(app.now()),
      entries: entries.map((m) => ({ memory_id: m.id, kind: m.kind, text: diaryText(l, m.kind, me.trait, m.params, m.seed) || PACK[l].someone, occurred_at: iso(m.occurred_at), event_id: m.event_id })),
      friends: friends.map((f) => ({ character_id: f.id, name: charName(l, f), kind: f.kind, npc_role: f.npc_role, appearance_id: f.appearance_id, look_seed: f.look_seed, trait: f.trait, closeness: f.affinity >= 10 ? 'close' : f.affinity >= 3 ? 'familiar' : 'new', stories_together: f.stories })),
      endings: stamps.map((s) => { const e = evs.get(s.event_id)!; const t = endingText(l, s.ending_id as EndingId, endingNames(l, e)); return { ending_id: s.ending_id, title: t.title, text: t.text, event_id: s.event_id, earned_at: iso(s.created_at) }; }),
      endings_total: ALL_ENDINGS.length,
    };
  },
};
