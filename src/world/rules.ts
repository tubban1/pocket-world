/** Every tunable number of the game. A receipt names the version it was decided under, so change the version with the numbers. */
export const RULE_VERSION = 'w4.1';

export const RARITIES = ['common', 'uncommon', 'rare', 'exceptional'] as const;
export type Rarity = (typeof RARITIES)[number];
/** Published odds, in percent. They are the same for everyone and nothing bought or asked for changes them. */
export const ODDS: Record<Rarity, number> = { common: 70, uncommon: 23, rare: 6, exceptional: 1 };

export const RULES = {
  startEnergy: 10,
  maxEnergy: 10,
  energyMs: 60_000,
  startUnits: 3,
  bag: 12,
  cost: { discover: 1, create: 2, evolve: 2, propose: 2, lay: 1, catch: 1 },
  /** Lives and objects awake on one planet. Beyond this the quietest one goes to the sky to dream; nothing is deleted. */
  capacity: 20,
  /** Between two accepted creations or evolutions on one planet. */
  mutationGapMs: 5_000,
  maxStage: 5,
  fruitMs: 20 * 60_000,
  climateMs: 10 * 60_000,
  tickMs: 60_000,
  idleTickMs: 10 * 60_000,
  /** With nobody around and nobody in charge, a planet sleeps and catches up when someone returns. */
  sleepMs: 24 * 3600_000,
  attendedMs: 15 * 60_000,
  eventMs: 30 * 60_000,
  maxOpenEvents: 2,
  eventGapMs: 4 * 60_000,
  eggTtlMs: 7 * 86400_000,
  eggRestMs: 60 * 60_000,
  maxOpenEggs: 6,
  tradeTtlMs: 30 * 60_000,
  maxOpenOffers: 5,
  inviteTtlMs: 24 * 3600_000,
  encounterMs: 30 * 60_000,
  arenaActions: 8,
  arenaUnits: 6,
  shareTtlMs: 90 * 86400_000,
  guestTtlMs: 7 * 86400_000,
  guestAccessMs: 30 * 60_000,
  agentKeyMs: 30 * 86400_000,
  claimCodeMs: 5 * 60_000,
  cursorTtlMs: 7 * 86400_000,
  /** Planets a guest or account may own besides arenas. */
  homes: 1,
} as const;

/** `roll` is any number in [0,1). */
export function rarityOf(roll: number): Rarity {
  let edge = 0;
  for (const r of RARITIES) { edge += ODDS[r] / 100; if (roll < edge) return r; }
  return 'exceptional';
}
export const rank = (r: Rarity) => RARITIES.indexOf(r);

export function recover(energy: number, at: number, now: number): { energy: number; at: number; nextAt: number | null } {
  if (energy >= RULES.maxEnergy) return { energy: RULES.maxEnergy, at: now, nextAt: null };
  const gained = Math.max(0, Math.floor((now - at) / RULES.energyMs)), next = Math.min(RULES.maxEnergy, energy + gained);
  if (next >= RULES.maxEnergy) return { energy: RULES.maxEnergy, at: now, nextAt: null };
  const start = at + gained * RULES.energyMs;
  return { energy: next, at: start, nextAt: start + RULES.energyMs };
}
