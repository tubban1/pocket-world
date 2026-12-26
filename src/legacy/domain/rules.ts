import type { AppearanceId, ItemId, LocationId, NpcRole, Trait } from './types.ts';

/** Single source for tunable numbers. docs/02 mirrors this table. */
export const RULES = {
  edgeMs: 10_000,
  moveEnergyPerEdge: 2,
  startEnergy: 80,
  maxEnergy: 100,
  restMs: 30_000,
  restEnergy: 15,
  gatherMs: 10_000,
  gatherEnergy: 5,
  gatherCooldownMs: 120_000,
  craftEnergy: 5,
  recoverMs: 60_000,
  recoverEnergy: 2,
  /** Idle recovery stops here; a real rest is needed to go higher. */
  recoverCap: 60,
  bagSlots: 8,
  stackSize: 10,
  giftTtlMs: 120_000,
  eventMs: 10 * 60_000,
  /** Creating an invitation keeps the door open for an asynchronous friend. */
  invitedEventMs: 2 * 3600_000,
  invitationTtlMs: 7 * 86400_000,
  storyTtlMs: 30 * 86400_000,
  templateCooldownMs: 60 * 60_000,
  maxOpenEvents: 3,
  maxActiveInvitations: 3,
  maxPlayers: 50,
  invitedOverflow: 10,
  guestTtlMs: 7 * 86400_000,
  guestAccessMs: 30 * 60_000,
  claimCodeMs: 5 * 60_000,
  tickMs: 60_000,
  opportunityMs: 5 * 60_000,
  /** One day in town lasts 48 real minutes: a work session sees dusk at least once. */
  dayMs: 48 * 60_000,
  roomIdleMs: 15 * 60_000,
  cursorTtlMs: 24 * 3600_000,
} as const;

export const EDGES: ReadonlyArray<readonly [LocationId, LocationId]> = [
  ['home', 'square'], ['square', 'cafe'], ['square', 'garden'], ['garden', 'woods'],
];
export const REST_PLACES: readonly LocationId[] = ['home', 'cafe'];
export const RESOURCES: Partial<Record<LocationId, ItemId>> = { woods: 'wood', garden: 'reeds' };
export const RECIPES: Record<string, { cost: Partial<Record<ItemId, number>>; gives: ItemId }> = {
  lantern_ornament: { cost: { wood: 1, reeds: 1 }, gives: 'souvenir_lantern' },
};

export interface NpcSpec {
  role: NpcRole; name: string; appearance: AppearanceId; trait: Trait;
  home: LocationId; haunts: LocationId[]; gift: ItemId;
}
export const NPCS: readonly NpcSpec[] = [
  { role: 'shopkeeper', name: 'Barley', appearance: 'bear', trait: 'social', home: 'cafe', haunts: ['cafe'], gift: 'honey_bread' },
  { role: 'gardener', name: 'Moss', appearance: 'hedgehog', trait: 'quiet', home: 'garden', haunts: ['garden'], gift: 'pressed_flower' },
  { role: 'repairer', name: 'Cog', appearance: 'badger', trait: 'curious', home: 'square', haunts: ['square', 'home'], gift: 'odd_screw' },
  { role: 'postman', name: 'Pip', appearance: 'bird', trait: 'quiet', home: 'cafe', haunts: ['cafe', 'square', 'garden'], gift: 'blank_stamp' },
  { role: 'explorer', name: 'Juniper', appearance: 'otter', trait: 'curious', home: 'woods', haunts: ['woods', 'garden'], gift: 'wrong_map' },
  { role: 'host', name: 'Saffron', appearance: 'cat', trait: 'social', home: 'square', haunts: ['square', 'cafe'], gift: 'velvet_ribbon' },
];
export const npcByRole = (r: NpcRole) => NPCS.find((n) => n.role === r)!;
