import { reserve, settleUsage } from '../ai/budget.ts';
import type { Observation, Proposal, Provider } from '../ai/provider.ts';
import { PACK, clueText, diaryText } from '../content/index.ts';
import { TEMPLATE, slotOf } from '../domain/events.ts';
import { worldClock } from '../domain/map.ts';
import { decide, opportunity, type Intent, type Mind, type Scene } from '../domain/mind.ts';
import { RULES, npcByRole } from '../domain/rules.ts';
import { TEMPLATES, type ItemId, type TemplateId } from '../domain/types.ts';
import * as act from './acts.ts';
import type { Q } from '../../core/db.ts';
import { Tx, charName, freeSlots, loadEvents, lockChars, ms, settle, terminal, ts, type App, type CharRow, type EventRow } from './store.ts';

interface Context { mind: Mind; scene: Scene; event: EventRow | null; people: { id: string; name: string; kind: string }[] }

export async function look(q: Q, c: CharRow, now: number): Promise<Context> {
  const people = await q(`SELECT t.id, t.kind, t.npc_role, t.nickname, t.trait, coalesce(r.affinity, 0) AS affinity, r.last_chat_at,
      (t.kind='NPC' OR ((t.policy->>'allow_social')::boolean AND (t.last_seen_at > $4::timestamptz - interval '3 minutes' OR (t.mode <> 'MANUAL' AND NOT t.paused)))) AS open,
      (t.kind='PLAYER' AND coalesce(r.affinity,0) >= 3 AND ((t.mode='MANUAL' AND t.last_seen_at > $4::timestamptz - interval '2 minutes') OR (t.mode <> 'MANUAL' AND (t.policy->>'allow_gift')::boolean))
        AND NOT EXISTS (SELECT 1 FROM pw.gift_offers g WHERE g.from_id=$1 AND g.to_id=t.id AND g.created_at > $4::timestamptz - interval '6 hours')) AS wants_gift
    FROM pw.characters t LEFT JOIN pw.relationships r ON r.a_id=least(t.id,$1::uuid) AND r.b_id=greatest(t.id,$1::uuid)
    WHERE t.world_id=$2 AND t.location_id=$3 AND t.id<>$1 AND t.deleted_at IS NULL AND t.travel IS NULL AND (t.kind='NPC' OR t.last_seen_at > $4::timestamptz - interval '20 minutes' OR t.mode <> 'MANUAL')
      AND NOT EXISTS (SELECT 1 FROM pw.blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=t.id) OR (b.blocker_id=t.id AND b.blocked_id=$1)) LIMIT 20`, [c.id, c.world_id, c.location_id, ts(now)]);
  const events = await loadEvents(q, c.id, "e.world_id=$1 AND e.state IN ('OPEN','ACTIVE') AND e.deadline > $2", [c.world_id, ts(now)], now);
  const bag = Object.fromEntries((await q('SELECT item_id, quantity FROM pw.inventory WHERE character_id=$1 AND quantity > 0', [c.id])).map((r) => [r.item_id, r.quantity])) as Partial<Record<ItemId, number>>;
  const mine = events.find((e) => e.seats.some((s) => s.character_id === c.id)) ?? null, seat = mine?.seats.find((s) => s.character_id === c.id);
  const host = (e: EventRow) => e.seats.find((s) => s.character_id === e.created_by);
  const joinable = events.filter((e) => e !== mine && !e.reserved && !e.echo && host(e)?.kind === 'NPC' && ms(e.deadline) - now > 30_000)
    .flatMap((e) => { const s = freeSlots(e).find((x) => !x.optional); return s ? [{ id: e.id, slot_id: s.id, waitedMs: now - ms(e.created_at) }] : []; });
  const recent = c.kind === 'PLAYER' ? (await q('SELECT template_id FROM pw.world_events WHERE created_by=$1 AND created_at > $2', [c.id, ts(now - RULES.templateCooldownMs)])).map((r) => r.template_id) : [];
  return {
    event: mine, people: people.map((p) => ({ id: p.id, name: charName(c.locale, p), kind: p.kind })),
    mind: { id: c.id, role: c.npc_role, trait: c.trait, location: c.location_id, energy: c.energy, bag, gatherReady: (c.gather_ready[c.location_id] ?? 0) <= now, policy: c.policy, tick: c.tick, hour: worldClock(now).hour },
    scene: {
      nearby: people.map((p) => ({ id: p.id, role: p.npc_role, affinity: p.affinity, sinceChatMs: p.last_chat_at ? now - ms(p.last_chat_at) : null, open: p.open, wantsGift: p.wants_gift })),
      event: mine && seat ? { id: mine.id, template: mine.template_id, slot_id: seat.slot_id, chosen: seat.choice_id !== null, msLeft: ms(mine.deadline) - now, eligible: [...slotOf(mine.template_id, seat.slot_id)!.choices] } : null,
      joinable, startable: TEMPLATES.filter((t) => TEMPLATE[t].location === c.location_id && !recent.includes(t)),
    },
  };
}
export async function perform(tx: Tx, c: CharRow, i: Intent) {
  switch (i.kind) {
    case 'wait': return;
    case 'move': return act.move(tx, c, i.to);
    case 'rest': return act.rest(tx, c);
    case 'gather': return act.gather(tx, c, i.item);
    case 'craft': return act.craft(tx, c, i.recipe);
    case 'chat': return act.chat(tx, c, i.target_id, null);
    case 'start_event': return void (await act.startEvent(tx, c, i.template));
    case 'join_event': return act.joinEvent(tx, c, i.event_id, { slot_id: i.slot_id });
    case 'choose': return act.choose(tx, c, i.event_id, i.choice_id);
    case 'offer_gift': {
      const [t] = await tx.q<CharRow>('SELECT * FROM pw.characters WHERE id=$1 AND deleted_at IS NULL FOR UPDATE SKIP LOCKED', [i.target_id]);
      return t ? void (await act.offerGift(tx, c, t, i.item)) : undefined;
    }
  }
}
/** Next look: soon while someone is around to see it, slower for a character whose person has been away for long. */
export const cadence = (c: CharRow, now: number, jitter: number) => {
  const away = c.kind === 'PLAYER' ? now - ms(c.last_seen_at) : 0;
  return (away > 2 * 3600_000 ? 5 : 1) * RULES.tickMs * (0.75 + 0.5 * jitter);
};

/** Free autopilot and townsfolk. Runs inside the caller's transaction, with the character row locked. */
export async function ruleTurn(tx: Tx, c: CharRow): Promise<Intent> {
  const s = await look(tx.q, c, tx.now), intent = decide(s.mind, s.scene);
  await perform(tx, c, intent);
  return intent;
}

// ── Paid autopilot (off unless AI_ENABLED and an account has authorised a budget) ───────────────

export function options(s: Context): Observation['options'] {
  const { mind: m, scene: v } = s, o: Observation['options'] = [{ action: 'wait', target_id: null, choice_id: null, note: 'stay and watch' }];
  if (v.event && !v.event.chosen) for (const c of v.event.eligible) o.push({ action: 'choose', target_id: v.event.id, choice_id: c, note: 'decide in the current story' });
  for (const l of m.policy.allowed_locations) if (l !== m.location && m.energy >= 8) o.push({ action: 'move', target_id: l, choice_id: null, note: 'walk there' });
  if ((m.location === 'home' || m.location === 'cafe') && m.energy < 100) o.push({ action: 'rest', target_id: null, choice_id: null, note: 'recover energy' });
  if (m.policy.allow_social) for (const n of v.nearby) if (n.open) o.push({ action: 'chat', target_id: n.id, choice_id: null, note: 'talk' });
  if (m.policy.allow_public_events && !v.event) for (const j of v.joinable) o.push({ action: 'join_event', target_id: j.id, choice_id: null, note: 'join an open story' });
  return o;
}
export function toIntent(p: Proposal, s: Context): Intent | null {
  const legal = options(s).some((o) => o.action === p.action && o.target_id === p.target_id && o.choice_id === p.choice_id);
  if (!legal) return null;
  switch (p.action) {
    case 'choose': return { kind: 'choose', event_id: p.target_id!, choice_id: p.choice_id as never };
    case 'move': return { kind: 'move', to: p.target_id as never };
    case 'rest': return { kind: 'rest' };
    case 'chat': return { kind: 'chat', target_id: p.target_id! };
    case 'join_event': return { kind: 'join_event', event_id: p.target_id!, slot_id: s.scene.joinable.find((j) => j.id === p.target_id)!.slot_id };
    default: return { kind: 'wait' };
  }
}
/** A model is only consulted when there is a real decision to make. */
export const worthThinking = (s: Context) => !!(s.scene.event && !s.scene.event.chosen) || (!s.scene.event && s.scene.joinable.length > 0) || s.mind.tick % 10 === 0;

/** Returns a proposal and the epoch it was made under. The caller must re-check both before committing. */
export async function think(app: App, provider: Provider, c: CharRow): Promise<{ proposal: Proposal | null; reason: string }> {
  const { q } = app.db, now = app.now(), l = c.locale, s = await look(q, c, now);
  if (!worthThinking(s)) return { proposal: null, reason: 'routine' };
  const held = await reserve(app, provider, c.account_id!, c.id, `${c.id}:${c.control_epoch}:${c.tick}`);
  if ('refused' in held) return { proposal: null, reason: held.refused };
  const memories = await q('SELECT kind, params, seed FROM pw.memories WHERE character_id=$1 ORDER BY occurred_at DESC, ordinal DESC LIMIT 20', [c.id]);
  const e = s.event, seat = s.scene.event;
  const o: Observation = {
    locale: l, character: { name: c.nickname, trait: c.trait, location: c.location_id, energy: c.energy }, version: c.version, control_epoch: c.control_epoch,
    recent_memories: memories.map((m) => diaryText(l, m.kind, c.trait, m.params, m.seed)), nearby: s.people,
    story: e && seat ? { title: PACK[l].tpl[e.template_id].title, clue: clueText(l, e.template_id, seat.slot_id, e.seed), choices: seat.eligible.map((id) => ({ id, label: PACK[l].choice[id].label })), seconds_left: Math.round(seat.msLeft / 1000) } : null,
    options: options(s),
  };
  const stop = AbortSignal.timeout(10_000);
  const r = await provider.propose(o, stop).catch(() => ({ ok: false as const, reason: 'provider_error', usage: null, request_id: null }));
  await settleUsage(app, provider, held.id, r);
  if (r.ok) return { proposal: r.proposal, reason: 'ok' };
  const last = await q("SELECT outcome FROM pw.ai_usage WHERE character_id=$1 AND status <> 'RESERVED' ORDER BY started_at DESC, id LIMIT 2", [c.id]);
  return { proposal: null, reason: last.length === 2 && last.every((x) => x.outcome !== 'ok') ? 'failing' : r.reason };
}

// ── The town itself starts stories ──────────────────────────────────────────────────────────────

export async function townOpportunity(tx: Tx, world: string): Promise<TemplateId | null> {
  const [{ total, hosted }] = await tx.q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE c.kind='NPC')::int AS hosted FROM pw.world_events e JOIN pw.characters c ON c.id=e.created_by WHERE e.world_id=$1 AND e.state IN ('OPEN','ACTIVE')`, [world]);
  if (hosted >= 2 || total >= RULES.maxOpenEvents + 20) return null;
  const hosts = await tx.q<CharRow>(`SELECT c.* FROM pw.characters c WHERE c.world_id=$1 AND c.kind='NPC' AND c.travel IS NULL AND NOT EXISTS (SELECT 1 FROM pw.participants p WHERE p.character_id=c.id AND p.status='ACTIVE') ORDER BY c.id`, [world]);
  const recent = (await tx.q('SELECT template_id FROM pw.world_events e JOIN pw.characters c ON c.id=e.created_by WHERE e.world_id=$1 AND c.kind=\'NPC\' ORDER BY e.created_at DESC LIMIT 1', [world])).map((r) => r.template_id);
  const template = opportunity(TEMPLATES.filter((t) => !recent.includes(t) && hosts.some((h) => h.location_id === TEMPLATE[t].location)), world, Math.floor(tx.now / RULES.opportunityMs));
  if (!template) return null;
  const at = hosts.filter((h) => h.location_id === TEMPLATE[template].location).sort((a, b) => Number(npcByRole(b.npc_role!).home === b.location_id) - Number(npcByRole(a.npc_role!).home === a.location_id));
  const c = (await lockChars(tx.q, [at[0].id])).get(at[0].id)!;
  await settle(tx, c);
  // Chosen before the lock: by now they may have walked off, or sat down in somebody else's story.
  if (c.travel || c.location_id !== TEMPLATE[template].location || (await act.seated(tx, c.id))) return null;
  await act.startEvent(tx, c, template);
  return template;
}
export { terminal };
