export const LOCATIONS = ['home', 'square', 'cafe', 'garden', 'woods'] as const;
export type LocationId = (typeof LOCATIONS)[number];

export const APPEARANCES = ['fox', 'rabbit', 'cat', 'otter', 'bear', 'hedgehog', 'badger', 'bird'] as const;
export type AppearanceId = (typeof APPEARANCES)[number];

export const TRAITS = ['curious', 'social', 'quiet'] as const;
export type Trait = (typeof TRAITS)[number];

export const NPC_ROLES = ['shopkeeper', 'gardener', 'repairer', 'postman', 'explorer', 'host'] as const;
export type NpcRole = (typeof NPC_ROLES)[number];

export const TEMPLATES = ['moon_lantern', 'treehouse', 'mystery_parcel'] as const;
export type TemplateId = (typeof TEMPLATES)[number];

export const CHOICES = [
  'woods', 'cafe', 'verify', 'backup', 'canopy', 'ground', 'wood', 'reeds',
  'flags', 'flowers', 'square', 'garden', 'open_clue', 'ask_postman',
] as const;
export type ChoiceId = (typeof CHOICES)[number];

export const OUTCOMES = [
  'FOUND', 'REPAIRED', 'CANDLE_FEST', 'TREEHOUSE', 'GARDEN_HIDEOUT', 'DELIVERED', 'RETURNED_SAFE',
] as const;
export type OutcomeCode = (typeof OUTCOMES)[number];
export type EndingId = `${OutcomeCode}.${Trait}`;

export type EventState = 'OPEN' | 'ACTIVE' | 'RESOLVED' | 'EXPIRED' | 'CANCELLED';
export type Mode = 'MANUAL' | 'RULE' | 'AI';
export type Locale = 'zh' | 'en';

export const ITEMS = [
  'wood', 'reeds', 'souvenir_lantern',
  'honey_bread', 'pressed_flower', 'odd_screw', 'blank_stamp', 'wrong_map', 'velvet_ribbon',
] as const;
export type ItemId = (typeof ITEMS)[number];

/** Places in town that keep a visible trace of how stories ended. */
export const SPOTS = ['square_lantern', 'pond_candles', 'garden_tree', 'garden_hut', 'cafe_mail'] as const;
export type SpotId = (typeof SPOTS)[number];

export interface Travel { path: LocationId[]; started_at: number; arrive_at: number }
export type ActivityKind = 'rest' | 'gather';
export interface Activity { kind: ActivityKind; started_at: number; ends_at: number; item_id?: ItemId }

export interface Policy {
  allow_social: boolean;
  allow_public_events: boolean;
  allow_gift: boolean;
  allowed_locations: LocationId[];
  fallback_mode: 'RULE' | 'PAUSED';
}

export const DEFAULT_POLICY: Policy = {
  allow_social: true, allow_public_events: true, allow_gift: false,
  allowed_locations: [...LOCATIONS], fallback_mode: 'RULE',
};
