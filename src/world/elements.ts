export type Locale = 'zh' | 'en';
export type Text = Record<Locale, string>;

/**
 * Eight essences on a ring. Neighbours agree, opposites clash. A clash makes wilder mutations and fussier creatures,
 * a pure pair makes calm, strong ones. That is the whole table a player ever needs to feel out.
 */
export const ELEMENTS = ['seed', 'tide', 'moon', 'wind', 'crystal', 'ember', 'bolt', 'echo'] as const;
export type Element = (typeof ELEMENTS)[number];
export const ringDistance = (a: Element, b: Element) => { const d = Math.abs(ELEMENTS.indexOf(a) - ELEMENTS.indexOf(b)); return Math.min(d, 8 - d); };
export type Tension = 'pure' | 'harmony' | 'mix' | 'clash';
export function tension(kinds: Element[]): Tension {
  let d = 0; for (const a of kinds) for (const b of kinds) d = Math.max(d, ringDistance(a, b));
  return d === 0 ? 'pure' : d === 1 ? 'harmony' : d < 4 ? 'mix' : 'clash';
}

export const AXES = ['heat', 'water', 'light', 'charge', 'song'] as const;
export type Axis = (typeof AXES)[number];
export type Climate = Record<Axis, number>;

export interface ElementSpec {
  name: Text; color: string; bright: string;
  /** What a creature made of it does to the air around it. */
  push: Partial<Climate>;
  /** Where on each axis it feels at home. */
  likes: Partial<Climate>;
}
export const ELEMENT: Record<Element, ElementSpec> = {
  seed: { name: { zh: '种子', en: 'Seed' }, color: '#5fbf4a', bright: '#c9f27a', push: { water: -1, light: -1, song: 1 }, likes: { water: 60, light: 60 } },
  tide: { name: { zh: '潮水', en: 'Tide' }, color: '#0fa7c9', bright: '#7ff3ee', push: { water: 3, heat: -1 }, likes: { water: 78, heat: 42 } },
  moon: { name: { zh: '月影', en: 'Moon' }, color: '#5a4fd6', bright: '#b9b3ff', push: { light: -2, water: 1, song: 1 }, likes: { light: 24, song: 55 } },
  wind: { name: { zh: '长风', en: 'Wind' }, color: '#7fc4dd', bright: '#e8fbff', push: { heat: -2, water: -1, song: 1 }, likes: { heat: 34, water: 42 } },
  crystal: { name: { zh: '晶石', en: 'Crystal' }, color: '#a970e8', bright: '#f0d4ff', push: { light: 3, charge: -1 }, likes: { light: 72, heat: 28 } },
  ember: { name: { zh: '余烬', en: 'Ember' }, color: '#f0502a', bright: '#ffc061', push: { heat: 3, light: 1, water: -1 }, likes: { heat: 78, water: 24 } },
  bolt: { name: { zh: '雷光', en: 'Bolt' }, color: '#f2b705', bright: '#fff3a6', push: { charge: 3, light: 1 }, likes: { charge: 72 } },
  echo: { name: { zh: '回声', en: 'Echo' }, color: '#e8559c', bright: '#ffc4e1', push: { song: 3, charge: 1 }, likes: { song: 74 } },
};
export const AXIS: Record<Axis, { name: Text; high: Text; low: Text; element: Element }> = {
  heat: { name: { zh: '热', en: 'Heat' }, high: { zh: '灼热', en: 'scorching' }, low: { zh: '冰冷', en: 'freezing' }, element: 'ember' },
  water: { name: { zh: '水', en: 'Water' }, high: { zh: '丰沛', en: 'flooded' }, low: { zh: '干渴', en: 'parched' }, element: 'tide' },
  light: { name: { zh: '光', en: 'Light' }, high: { zh: '通明', en: 'dazzling' }, low: { zh: '幽暗', en: 'dark' }, element: 'crystal' },
  charge: { name: { zh: '电', en: 'Charge' }, high: { zh: '带电', en: 'crackling' }, low: { zh: '沉静', en: 'still' }, element: 'bolt' },
  song: { name: { zh: '鸣', en: 'Song' }, high: { zh: '齐鸣', en: 'resounding' }, low: { zh: '寂静', en: 'silent' }, element: 'echo' },
};

export const BIOMES = ['ocean', 'crystal', 'volcanic', 'garden'] as const;
export type Biome = (typeof BIOMES)[number];
export interface RegionKind { key: string; name: Text; leans: [Element, Element, Element] }
export const BIOME: Record<Biome, { name: Text; native: Element; climate: Climate; regions: RegionKind[] }> = {
  ocean: {
    name: { zh: '发光海', en: 'Luminous Ocean' }, native: 'tide', climate: { heat: 42, water: 80, light: 38, charge: 36, song: 50 },
    regions: [
      { key: 'reef', name: { zh: '珊瑚浅滩', en: 'Coral Shallows' }, leans: ['tide', 'seed', 'echo'] },
      { key: 'trench', name: { zh: '无光海沟', en: 'Lightless Trench' }, leans: ['moon', 'tide', 'ember'] },
      { key: 'mirror', name: { zh: '盐镜', en: 'Salt Mirror' }, leans: ['crystal', 'wind', 'moon'] },
      { key: 'stormhead', name: { zh: '雷云岬', en: 'Thunder Cape' }, leans: ['bolt', 'wind', 'tide'] },
      { key: 'singing', name: { zh: '鲸歌湾', en: 'Whalesong Bay' }, leans: ['echo', 'tide', 'moon'] },
      { key: 'kelp', name: { zh: '海藻塔林', en: 'Kelp Spires' }, leans: ['seed', 'tide', 'crystal'] },
    ],
  },
  crystal: {
    name: { zh: '晶簇森林', en: 'Crystal Forest' }, native: 'crystal', climate: { heat: 24, water: 40, light: 70, charge: 34, song: 58 },
    regions: [
      { key: 'choir', name: { zh: '共振石阵', en: 'Resonant Choir' }, leans: ['echo', 'crystal', 'bolt'] },
      { key: 'frost', name: { zh: '霜原', en: 'Frost Plain' }, leans: ['wind', 'crystal', 'moon'] },
      { key: 'prism', name: { zh: '棱镜谷', en: 'Prism Hollow' }, leans: ['crystal', 'bolt', 'seed'] },
      { key: 'thaw', name: { zh: '融雪泉', en: 'Thaw Spring' }, leans: ['tide', 'seed', 'crystal'] },
      { key: 'aurora', name: { zh: '极光崖', en: 'Aurora Ledge' }, leans: ['moon', 'bolt', 'wind'] },
      { key: 'geode', name: { zh: '晶洞', en: 'Open Geode' }, leans: ['crystal', 'ember', 'echo'] },
    ],
  },
  volcanic: {
    name: { zh: '熔火之地', en: 'Volcanic Reach' }, native: 'ember', climate: { heat: 80, water: 20, light: 44, charge: 56, song: 36 },
    regions: [
      { key: 'caldera', name: { zh: '沸腾火口', en: 'Boiling Caldera' }, leans: ['ember', 'bolt', 'crystal'] },
      { key: 'glass', name: { zh: '黑曜平原', en: 'Obsidian Flats' }, leans: ['crystal', 'moon', 'ember'] },
      { key: 'ashfall', name: { zh: '落灰坡', en: 'Ashfall Slope' }, leans: ['wind', 'seed', 'ember'] },
      { key: 'vents', name: { zh: '汽笛孔', en: 'Whistling Vents' }, leans: ['echo', 'tide', 'ember'] },
      { key: 'columns', name: { zh: '玄武柱廊', en: 'Basalt Colonnade' }, leans: ['bolt', 'echo', 'crystal'] },
      { key: 'oasis', name: { zh: '烬中绿洲', en: 'Ember Oasis' }, leans: ['seed', 'tide', 'ember'] },
    ],
  },
  garden: {
    name: { zh: '漂浮花园', en: 'Floating Garden' }, native: 'seed', climate: { heat: 54, water: 58, light: 66, charge: 30, song: 46 },
    regions: [
      { key: 'meadow', name: { zh: '花海', en: 'Bloom Sea' }, leans: ['seed', 'echo', 'wind'] },
      { key: 'islets', name: { zh: '悬空群岛', en: 'Hanging Islets' }, leans: ['wind', 'seed', 'crystal'] },
      { key: 'falls', name: { zh: '倒流瀑布', en: 'Rising Falls' }, leans: ['tide', 'moon', 'seed'] },
      { key: 'roots', name: { zh: '古根迷宫', en: 'Root Labyrinth' }, leans: ['seed', 'moon', 'echo'] },
      { key: 'sunwell', name: { zh: '日光井', en: 'Sunwell' }, leans: ['ember', 'crystal', 'bolt'] },
      { key: 'orchard', name: { zh: '雷击果园', en: 'Stormstruck Orchard' }, leans: ['bolt', 'seed', 'wind'] },
    ],
  },
};
export const REGION_COUNT = 5;
