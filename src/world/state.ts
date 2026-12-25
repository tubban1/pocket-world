import { AXES, BIOME, BIOMES, REGION_COUNT, type Axis, type Biome, type Climate, type Element, type Text } from './elements.ts';
import type { Genome } from './genome.ts';
import { int32, pick, rollId, rolls } from './random.ts';
import { RULES, RULE_VERSION, type Rarity } from './rules.ts';

export interface Region { id: string; name: Text; leans: [Element, Element, Element]; lat: number; lon: number }
export interface Unit { id: string; element: Element; from: string; at: number }
export interface Being {
  id: string; kind: 'life' | 'object'; title: Text; story: Text; genome: Genome; key: string; region: string;
  /** Where it stands inside its region, as offsets from the centre in degrees. */
  spot: [number, number]; comfort: number; rarity: Rarity; status: 'awake' | 'dreaming'; origin: 'made' | 'egg' | 'visitor' | 'twin'; parents: string[];
  fruit_at: number | null; rest_until: number; born_at: number; version: number;
}
/** A condition the engine can check by looking. Nothing here is a story outcome; it is a fact about the planet that is true or not. */
export type Wish =
  | { is: 'above' | 'below'; axis: Axis; value: number }
  | { is: 'power_in'; power: Genome['powers'][number]; region: string }
  | { is: 'element_in'; element: Element; region: string }
  | { is: 'form'; form: string }
  | { is: 'thriving'; count: number }
  | { is: 'close'; a: string; b: string };
export type Effect =
  | { do: 'essence'; element: Element; n: number }
  | { do: 'mutate'; who: string; tier: 0 | 1 | 2 }
  | { do: 'climate'; axis: Axis; by: number }
  | { do: 'visitor'; elements: Element[] }
  | { do: 'bond'; a: string; b: string; by: number }
  | { do: 'mark'; region: string; mark: Mark }
  | { do: 'stir'; who: string };
export const MARKS = ['crater', 'glassfield', 'flowerbed', 'spring', 'totem', 'aurora'] as const;
export type Mark = (typeof MARKS)[number];
export const SKIES = ['storm', 'bloom', 'eclipse', 'starfall', 'tide', 'frost', 'heatwave', 'aurora', 'hush', 'chorus', 'comet', 'quake'] as const;
export type Sky = (typeof SKIES)[number];
export interface SkyEvent {
  id: string; cause: string; facts: Record<string, string | number>; sky: Sky; region: string; title: Text; story: Text; wish: Wish; met: Effect[]; missed: Effect[];
  status: 'open' | 'met' | 'passed'; author: 'world' | 'agent'; opened_at: number; deadline: number; closed_at: number | null; result: string[];
}
export interface Fact { kind: string; refs: string[]; params: Record<string, unknown> }
export type Mode = 'manual' | 'external' | 'rule' | 'hosted';
export interface Landmark { region: string; mark: Mark; at: number }
export interface Planet {
  id: string; kind: 'home' | 'arena'; name: Text; biome: Biome; seed: string; rule: string; look: number;
  /** Player draws and world draws are counted apart, so weather can never shift the luck of the next creation. */
  draws: number; skies: number; energy: number; energy_at: number; climate: Climate; climate_at: number; regions: Region[]; units: Unit[]; beings: Being[];
  bonds: Record<string, number>; events: SkyEvent[]; marks: Landmark[]; version: number; epoch: number; mode: Mode; goal: string; moves: number | null;
  mutated_at: number; next_event_at: number; ticked_at: number; created_at: number;
}
export const bondKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);
export const awake = (p: Planet) => p.beings.filter((b) => b.status === 'awake');

const ZH_A = ['蜷', '眠', '萤', '烛', '砚', '鲤', '雀', '榴', '盏', '缀', '泊', '栖', '旋', '絮', '砾', '澄', '岚', '霁', '粟', '棠', '苔', '珀', '螺', '鸢', '梧', '沐', '漪', '晷', '蓼', '椿', '琥', '汀', '芦', '杳', '笙', '灯', '麓', '薇', '鹭', '霭'], ZH_B = ['星', '丘', '屿', '壤', '庐', '洲', '塬', '湾', '岫', '谷', '坞', '浦', '原', '汀', '冈', '泽', '墟', '野'];
const EN_A = ['Quill', 'Marrow', 'Thimble', 'Ochre', 'Pith', 'Lumen', 'Sable', 'Wren', 'Tansy', 'Bramble', 'Cobble', 'Juniper', 'Sorrel', 'Vesper', 'Nettle', 'Pollen', 'Amber', 'Finch', 'Clover', 'Saffron', 'Heron', 'Larch', 'Myrtle', 'Otter', 'Pebble', 'Russet', 'Sedge', 'Tallow', 'Umber', 'Yarrow', 'Bracken', 'Cinder', 'Dapple', 'Elder', 'Fennel', 'Gossamer', 'Hazel', 'Indigo', 'Kestrel', 'Lichen'], EN_B = ['hollow', 'reach', 'rest', 'mere', 'fall', 'wake', 'crest', 'haven', 'drift', 'moor', 'bourne', 'dell', 'ford', 'glen', 'heath', 'holm', 'strand', 'tarn'];
const EN_C = ['Far', 'Old', 'Little', 'High', 'Lower', 'Outer', 'Upper', 'New'];

/** The whole planet follows from its seed: biome, places, weather and the three essences in its pocket. */
export function genesis(o: { id: string; seed: string; now: number; kind?: Planet['kind']; biome?: Biome; units?: number; moves?: number | null; mode?: Mode; goal?: string }): Planet {
  const r = rolls(o.seed, 0), biome = o.biome ?? pick(r('biome'), BIOMES), b = BIOME[biome], order = b.regions.map((x, i) => [r(`region:${i}`), x] as const).sort((x, y) => x[0] - y[0]).slice(0, REGION_COUNT).map(([, x]) => x);
  // Five places spread around the small globe: a loose spiral, jittered, so every face of the planet has somewhere to be.
  const spin = r('spin') * 360, regions = order.map((k, i): Region => ({ id: k.key, name: k.name, leans: k.leans, lat: Math.round((44 - 22 * i + (r(`lat:${i}`) - 0.5) * 14) * 10) / 10, lon: Math.round(((spin + i * 137.5 + (r(`lon:${i}`) - 0.5) * 24) % 360) * 10) / 10 }));
  const climate = Object.fromEntries(AXES.map((a) => [a, Math.round(b.climate[a] + (r(`climate:${a}`) - 0.5) * 16)])) as Climate;
  const lean = [...new Set(regions.flatMap((x) => x.leans))], first: Element[] = [b.native];
  for (let i = 0; first.length < Math.min(RULES.startUnits, 3); i++) { const e = pick(r(`start:${i}`), lean); if (!first.includes(e)) first.push(e); }
  for (let i = 0; first.length < (o.units ?? RULES.startUnits); i++) first.push(pick(r(`extra:${i}`), lean));
  const two = r('name') < 0.75;
  return {
    id: o.id, kind: o.kind ?? 'home', biome, seed: o.seed, rule: RULE_VERSION, look: int32(r('look')), draws: 1, skies: 0,
    name: { zh: pick(r('zh:a'), ZH_A) + (two ? pick(r('zh:c'), ZH_A) : '') + pick(r('zh:b'), ZH_B), en: (r('en:c') < 0.4 ? pick(r('en:d'), EN_C) + ' ' : '') + pick(r('en:a'), EN_A) + pick(r('en:b'), EN_B) },
    energy: RULES.startEnergy, energy_at: o.now, climate, climate_at: o.now, regions,
    units: first.map((element, i) => ({ id: rollId(o.seed, o.id, `start:${i}`), element, from: 'start', at: o.now })), beings: [], bonds: {}, events: [], marks: [],
    version: 1, epoch: 1, mode: o.mode ?? 'manual', goal: o.goal ?? '', moves: o.moves ?? null, mutated_at: 0, next_event_at: o.now + RULES.eventGapMs, ticked_at: o.now, created_at: o.now,
  };
}
