import { AXES, AXIS, BIOMES, type Axis, type Biome, type Text } from './elements.ts';
import { pick, rolls } from './random.ts';
import { RULES } from './rules.ts';
import { awake, genesis, type Planet } from './state.ts';

/** One measurable goal. `progress` is 0..1 and depends on nothing but the planet as it stands. */
export type Objective =
  | { is: 'raise' | 'lower'; axis: Axis; value: number; from: number }
  | { is: 'thriving'; count: number }
  | { is: 'forms'; count: number }
  | { is: 'balance'; within: number };
export interface Score { total: number; objective: number; efficiency: number; diversity: number }
export const ARENA_STEP_MS = 5 * 60_000;

export function challengeOf(seed: string): { biome: Biome; objective: Objective; title: Text; ask: Text } {
  const r = rolls(seed, 0, 'challenge'), biome = pick(r('biome'), BIOMES), p = genesis({ id: '00000000-0000-8000-8000-000000000000', seed, now: 0, kind: 'arena', biome, units: RULES.arenaUnits }), kind = pick(r('kind'), ['raise', 'lower', 'thriving', 'forms', 'raise', 'balance'] as const);
  const n = RULES.arenaActions;
  if (kind === 'raise' || kind === 'lower') {
    const up = kind === 'raise', open = AXES.filter((a) => (up ? p.climate[a] <= 66 : p.climate[a] >= 34)), axis = pick(r('axis'), open.length ? open : AXES), from = Math.round(p.climate[axis]), value = up ? Math.min(92, from + 26) : Math.max(8, from - 24);
    return { biome, objective: { is: kind, axis, value, from }, title: { zh: `让${AXIS[axis].name.zh}${up ? '升到' : '降到'} ${value}`, en: `${up ? 'Raise' : 'Lower'} ${AXIS[axis].name.en} to ${value}` }, ask: { zh: `同一颗星球，同样 ${n} 次行动。现在的${AXIS[axis].name.zh}是 ${from}。`, en: `The same planet and the same ${n} moves for everyone. ${AXIS[axis].name.en} starts at ${from}.` } };
  }
  if (kind === 'thriving') return { biome, objective: { is: 'thriving', count: 3 }, title: { zh: '让三个生命同时安好', en: 'Three lives, all thriving' }, ask: { zh: `同一颗星球，同样 ${n} 次行动。留意它们各自喜欢的天气。`, en: `The same planet and the same ${n} moves for everyone. Mind what weather each one likes.` } };
  if (kind === 'forms') return { biome, objective: { is: 'forms', count: 4 }, title: { zh: '四种身形，都安好', en: 'Four different bodies, all at ease' }, ask: { zh: `同一颗星球，同样 ${n} 次行动。让四种不同身形的生命同时活着，而且都受得了这里的天气。`, en: `The same planet and the same ${n} moves for everyone. Have four living creatures with different bodies at once, each of them at ease in the weather.` } };
  return { biome, objective: { is: 'balance', within: 10 }, title: { zh: '让整颗星球平静下来', en: 'Bring the whole planet to rest' }, ask: { zh: `同一颗星球，同样 ${n} 次行动。五种天气都靠近 50。`, en: `The same planet and the same ${n} moves for everyone. Bring all five weathers close to 50.` } };
}
export const openArena = (id: string, seed: string): Planet => genesis({ id, seed, now: 0, kind: 'arena', biome: challengeOf(seed).biome, units: RULES.arenaUnits, moves: RULES.arenaActions });
/** Time inside an arena is counted in moves, so waiting never helps and every replay is exact. */
export const arenaNow = (p: Planet) => (RULES.arenaActions - (p.moves ?? 0)) * ARENA_STEP_MS;

export function progress(p: Planet, o: Objective): number {
  const xs = awake(p), part = (n: number) => Math.max(0, Math.min(1, n));
  if (o.is === 'thriving') return part(xs.filter((b) => b.kind === 'life').reduce((n, b) => n + part(b.comfort / 70), 0) / o.count);
  if (o.is === 'forms') { const best = new Map<string, number>(); for (const b of xs) if (b.kind === 'life') best.set(b.genome.form, Math.max(best.get(b.genome.form) ?? 0, part(b.comfort / 60))); return part([...best.values()].sort((a, b) => b - a).slice(0, o.count).reduce((n, v) => n + v, 0) / o.count); }
  if (o.is === 'balance') return part(AXES.reduce((n, a) => n + part((50 - Math.abs(p.climate[a] - 50)) / (50 - o.within)), 0) / AXES.length);
  return part(o.is === 'raise' ? (p.climate[o.axis] - o.from) / (o.value - o.from) : (o.from - p.climate[o.axis]) / (o.from - o.value));
}
/** Published formula: 60 for the goal, 20 for what you did not use, 20 for variety. No opinion, no randomness. */
export function score(p: Planet, o: Objective): Score {
  const xs = awake(p), objective = Math.round(60 * progress(p, o) * 10) / 10, made = xs.length ? 1 : 0;
  const efficiency = Math.round(made * progress(p, o) * 20 * (0.5 * ((p.moves ?? 0) / RULES.arenaActions) + 0.5 * Math.min(1, p.units.length / RULES.arenaUnits)) * 10) / 10;
  const diversity = Math.round(20 * Math.min(1, (new Set(xs.map((b) => b.genome.form)).size + new Set(xs.flatMap((b) => b.genome.elements)).size) / 9) * 10) / 10;
  return { objective, efficiency, diversity, total: Math.round((objective + efficiency + diversity) * 10) / 10 };
}
