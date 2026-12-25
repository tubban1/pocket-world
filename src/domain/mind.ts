import { neighbours } from './map.ts';
import { hash32, roll, weighted } from './rng.ts';
import { RESOURCES, REST_PLACES, RULES, npcByRole } from './rules.ts';
import { TEMPLATE } from './events.ts';
import type { ChoiceId, ItemId, LocationId, NpcRole, Policy, TemplateId, Trait } from './types.ts';

/**
 * Pure behaviour policy shared by townsfolk and free (RULE) autopilot. It only ranks legal actions;
 * the application layer re-validates and commits. Same inputs + seed always give the same intent.
 */
export type Intent =
  | { kind: 'wait' }
  | { kind: 'move'; to: LocationId }
  | { kind: 'rest' }
  | { kind: 'gather'; item: ItemId }
  | { kind: 'craft'; recipe: 'lantern_ornament' }
  | { kind: 'chat'; target_id: string }
  | { kind: 'start_event'; template: TemplateId }
  | { kind: 'join_event'; event_id: string; slot_id: string }
  | { kind: 'choose'; event_id: string; choice_id: ChoiceId }
  | { kind: 'offer_gift'; target_id: string; item: ItemId };

export interface Mind {
  id: string; role: NpcRole | null; trait: Trait; location: LocationId; energy: number;
  bag: Partial<Record<ItemId, number>>; gatherReady: boolean; policy: Policy; tick: number; hour: number;
}
export interface Neighbour {
  id: string; role: NpcRole | null; affinity: number; sinceChatMs: number | null; open: boolean; wantsGift: boolean;
}
export interface Scene {
  nearby: Neighbour[];
  event: { id: string; template: TemplateId; slot_id: string; chosen: boolean; msLeft: number; eligible: ChoiceId[] } | null;
  joinable: { id: string; slot_id: string; waitedMs: number }[];
  startable: TemplateId[];
}

const TRAIT_PLACE: Record<Trait, Partial<Record<LocationId, number>>> = {
  curious: { woods: 5, garden: 3, square: 2, cafe: 1, home: 0.5 },
  social: { square: 5, cafe: 4, garden: 2, woods: 0.5, home: 0.5 },
  quiet: { garden: 5, woods: 3, home: 2.5, cafe: 1.5, square: 1 },
};
const TRAIT_CHOICE: Record<Trait, Partial<Record<ChoiceId, number>>> = {
  curious: { woods: 3, verify: 3, canopy: 3, open_clue: 3 },
  social: { cafe: 2, backup: 2, flags: 3, square: 3, wood: 2 },
  quiet: { verify: 2, ground: 2, reeds: 2, flowers: 3, garden: 3, ask_postman: 2 },
};

export function leaningChoice(trait: Trait, eligible: readonly ChoiceId[], ...seed: Array<string | number>): ChoiceId {
  return weighted(eligible.map((c) => [c, 2 + (TRAIT_CHOICE[trait][c] ?? 0)] as const), 'choice', ...seed) ?? eligible[0];
}

function placeWeights(m: Mind): Array<readonly [LocationId, number]> {
  const night = m.hour < 6 || m.hour >= 21;
  const dusk = m.hour >= 17.5 && m.hour < 21;
  const allowed = m.policy.allowed_locations;
  if (m.role) {
    const spec = npcByRole(m.role);
    return (['home', 'square', 'cafe', 'garden', 'woods'] as LocationId[]).map((l) => {
      let w = spec.haunts.includes(l) ? 4 : 0.35;
      if (night && l === spec.home) w += 4;
      if (dusk && l === 'square') w += 6;
      return [l, w] as const;
    });
  }
  return allowed.map((l) => [l, (TRAIT_PLACE[m.trait][l] ?? 1) + (night && l === 'home' ? 5 : 0) + (dusk && l === 'square' ? 3 : 0)] as const);
}

export function decide(m: Mind, s: Scene): Intent {
  const seed = [m.id, m.tick] as const;

  // A promise to someone else comes first. NPCs answer quickly; an autopilot waits for its person.
  if (s.event && !s.event.chosen && s.event.eligible.length) {
    const act = m.role ? true : m.policy.allow_public_events && s.event.msLeft < 90_000;
    if (act) return { kind: 'choose', event_id: s.event.id, choice_id: leaningChoice(m.trait, s.event.eligible, s.event.id, m.id) };
  }
  const canRest = REST_PLACES.includes(m.location);
  if (m.energy < 20) {
    if (canRest) return { kind: 'rest' };
    const near = REST_PLACES.filter((l) => m.policy.allowed_locations.includes(l) || m.role);
    if (near.length && m.energy >= RULES.moveEnergyPerEdge * 3) return { kind: 'move', to: m.role === 'gardener' || m.role === 'explorer' ? 'home' : near[hash32('rest', ...seed) % near.length] };
    return { kind: 'wait' };
  }

  const options: Array<readonly [Intent, number]> = [[{ kind: 'wait' }, m.role ? 5 : 3]];
  if (m.policy.allow_social) {
    for (const n of s.nearby) {
      if (!n.open || (n.sinceChatMs !== null && n.sinceChatMs < 4 * 60_000)) continue;
      options.push([{ kind: 'chat', target_id: n.id }, (m.trait === 'social' ? 6 : m.trait === 'curious' ? 4 : 2.5) + Math.min(3, n.affinity * 0.3) + (n.role ? 0 : 2)]);
    }
  }
  if (m.role) {
    for (const n of s.nearby) {
      if (n.wantsGift && roll('gift', ...seed, n.id) < 0.5) options.push([{ kind: 'offer_gift', target_id: n.id, item: npcByRole(m.role).gift }, 9]);
    }
  }
  if (m.policy.allow_public_events && !s.event) {
    for (const j of s.joinable) if (!m.role || j.waitedMs > 240_000) options.push([{ kind: 'join_event', event_id: j.id, slot_id: j.slot_id }, m.role ? 2 : 3]);
    if (!m.role) for (const t of s.startable) if (TEMPLATE[t].location === m.location) options.push([{ kind: 'start_event', template: t }, 0.8]);
  }
  const item = RESOURCES[m.location];
  if (item && m.gatherReady && m.energy >= 30 && (m.bag[item] ?? 0) < 4) options.push([{ kind: 'gather', item }, m.role ? 1.5 : 4]);
  if (!m.role && (m.bag.wood ?? 0) >= 1 && (m.bag.reeds ?? 0) >= 1 && !(m.bag.souvenir_lantern ?? 0)) options.push([{ kind: 'craft', recipe: 'lantern_ornament' }, 6]);
  if (canRest && m.energy < 70) options.push([{ kind: 'rest' }, (70 - m.energy) / 8]);

  const goal = weighted(placeWeights(m), 'goal', m.id, Math.floor(m.tick / 3));
  if (goal && goal !== m.location && neighbours(m.location).length) options.push([{ kind: 'move', to: goal }, m.role ? 5 : 6]);
  return weighted(options, 'act', ...seed) ?? { kind: 'wait' };
}

/** Which story could plausibly begin now. Seeded, legal and never decided by a model. */
export function opportunity(startable: TemplateId[], ...seed: Array<string | number>): TemplateId | null {
  if (!startable.length || roll('opportunity', ...seed) > 0.6) return null;
  return startable[hash32('opp', ...seed) % startable.length];
}
