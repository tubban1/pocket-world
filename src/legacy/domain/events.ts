import { hash32, pick } from './rng.ts';
import type { ChoiceId, EndingId, LocationId, OutcomeCode, SpotId, TemplateId, Trait } from './types.ts';
import { TRAITS } from './types.ts';

export interface SlotSpec { id: string; choices: readonly ChoiceId[]; fallback: ChoiceId | null; optional?: boolean }
export interface TemplateSpec {
  id: TemplateId; version: string; location: LocationId; slots: readonly SlotSpec[];
  outcome(c: Record<string, ChoiceId | null | undefined>): OutcomeCode;
}
export const TEMPLATE_VERSION = '2';

export const TEMPLATE: Record<TemplateId, TemplateSpec> = {
  moon_lantern: {
    id: 'moon_lantern', version: TEMPLATE_VERSION, location: 'square',
    slots: [
      { id: 'investigator', choices: ['woods', 'cafe'], fallback: 'woods' },
      { id: 'observer', choices: ['verify', 'backup'], fallback: 'backup' },
    ],
    outcome: (c) => (c.observer === 'backup' ? 'CANDLE_FEST' : c.investigator === 'woods' ? 'FOUND' : 'REPAIRED'),
  },
  treehouse: {
    id: 'treehouse', version: TEMPLATE_VERSION, location: 'garden',
    slots: [
      { id: 'designer', choices: ['canopy', 'ground'], fallback: 'ground' },
      { id: 'materials', choices: ['wood', 'reeds'], fallback: 'reeds' },
      { id: 'decorator', choices: ['flags', 'flowers'], fallback: null, optional: true },
    ],
    outcome: (c) => (c.designer === 'canopy' && c.materials === 'wood' ? 'TREEHOUSE' : 'GARDEN_HIDEOUT'),
  },
  mystery_parcel: {
    id: 'mystery_parcel', version: TEMPLATE_VERSION, location: 'cafe',
    slots: [
      { id: 'seeker', choices: ['square', 'garden'], fallback: 'square' },
      { id: 'decoder', choices: ['open_clue', 'ask_postman'], fallback: 'ask_postman' },
    ],
    outcome: (c) =>
      (c.seeker === 'square' && c.decoder === 'open_clue') || (c.seeker === 'garden' && c.decoder === 'ask_postman')
        ? 'DELIVERED' : 'RETURNED_SAFE',
  },
};

export interface Seat { slot_id: string; choice_id: ChoiceId | null; trait: Trait }
export interface Resolution { outcome: OutcomeCode; ending: EndingId; frozen: Record<string, ChoiceId | null>; decor: ChoiceId | null }

/** Resolve frozen seats. Null means nobody made a valid choice: the event expires. */
export function resolve(template: TemplateId, seats: readonly Seat[], seed: number): Resolution | null {
  const t = TEMPLATE[template];
  const chosen = seats.filter((s) => s.choice_id !== null);
  if (!chosen.length) return null;
  const frozen: Record<string, ChoiceId | null> = {};
  for (const s of t.slots) frozen[s.id] = seats.find((x) => x.slot_id === s.id)?.choice_id ?? s.fallback;
  const outcome = t.outcome(frozen);
  return { outcome, ending: `${outcome}.${blend(chosen.map((s) => s.trait), seed)}`, frozen, decor: frozen.decorator ?? null };
}

/**
 * Who you play with colours how the story closes. The outcome itself never depends on this:
 * the majority temperament wins, and an even split is settled by the event seed.
 */
export function blend(traits: readonly Trait[], seed: number): Trait {
  const count = (t: Trait) => traits.filter((x) => x === t).length;
  const top = Math.max(...TRAITS.map(count));
  return pick(TRAITS.filter((t) => count(t) === top), 'blend', seed);
}

/** Core seats decide the end; an optional seat only delays it while someone sits there undecided. */
export function readyToResolve(template: TemplateId, seats: readonly Seat[]): boolean {
  const t = TEMPLATE[template];
  return t.slots.every((s) => {
    const seat = seats.find((x) => x.slot_id === s.id);
    return seat ? seat.choice_id !== null : !!s.optional;
  });
}
export const slotOf = (t: TemplateId, id: string) => TEMPLATE[t].slots.find((s) => s.id === id);
export const clueIndex = (seed: number, slot: string, n: number) => hash32('clue', seed, slot) % n;

export const OUTCOME_SPOT: Record<OutcomeCode, SpotId> = {
  FOUND: 'square_lantern', REPAIRED: 'square_lantern', CANDLE_FEST: 'pond_candles',
  TREEHOUSE: 'garden_tree', GARDEN_HIDEOUT: 'garden_hut', DELIVERED: 'cafe_mail', RETURNED_SAFE: 'cafe_mail',
};
/** The opening line remembers how the last one ended, so stories chain instead of resetting. */
export function hookIndex(template: TemplateId, last: OutcomeCode | null): number {
  if (!last) return 0;
  const order: Record<TemplateId, OutcomeCode[]> = {
    moon_lantern: ['FOUND', 'REPAIRED', 'CANDLE_FEST'],
    treehouse: ['TREEHOUSE', 'GARDEN_HIDEOUT'],
    mystery_parcel: ['DELIVERED', 'RETURNED_SAFE'],
  };
  return order[template].indexOf(last) + 1;
}
export const ALL_ENDINGS: EndingId[] = (Object.keys(OUTCOME_SPOT) as OutcomeCode[])
  .flatMap((o) => TRAITS.map((t) => `${o}.${t}` as EndingId));
