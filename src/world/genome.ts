import { ELEMENT, ELEMENTS, tension, type Axis, type Biome, type Climate, type Element, type Text, BIOME, AXES } from './elements.ts';
import type { Rarity } from './rules.ts';

/**
 * A creature is a small sentence in a bounded grammar: up to ten part groups, each one shape repeated around the part it
 * grows from. Whoever writes the sentence (a model, a person, or the free rules) shapes the creature; the engine only
 * accepts words from these lists, so no design can carry code, claims or numbers out of range.
 */
export const SHAPES = ['orb', 'drop', 'bell', 'trunk', 'spire', 'shard', 'tendril', 'ribbon', 'petal', 'leaf', 'frond', 'wing', 'horn', 'shell', 'ring', 'eye', 'lantern'] as const;
export type Shape = (typeof SHAPES)[number];
export interface Part {
  shape: Shape;
  /** Index of the earlier part it grows from, or -1 for the heart of the creature. */
  on: number;
  /** Copies spread evenly around the parent. */
  count: number;
  size: number;
  /** Length against width. */
  stretch: number;
  /** Where along the parent, 0 at its base and 1 at its tip. */
  at: number;
  /** Degrees: 90 grows on along the parent, 0 straight out, -90 back down. */
  tilt: number;
  turn: number;
  curl: number;
  /** Space the copies along the parent, like legs or a ridge, instead of around it. */
  along: boolean;
  tint: 0 | 1 | 2;
  glow: number;
  /** A colour of its own, for the red cap of a mushroom or a black hat. Otherwise `tint` picks from the palette. */
  color?: string;
}
export const FORMS = ['tree', 'medusa', 'serpent', 'strider', 'moth', 'bloom', 'spire', 'shell', 'choir', 'whale', 'wisp', 'crawler'] as const;
export type Form = (typeof FORMS)[number];
export const OBJECT_FORMS = ['beacon', 'arch', 'bell', 'well', 'nest', 'obelisk'] as const;
export type ObjectForm = (typeof OBJECT_FORMS)[number];
export const SKINS = ['jelly', 'glass', 'bark', 'stone', 'velvet', 'metal', 'plume', 'ember', 'cloud', 'scale'] as const;
export type Skin = (typeof SKINS)[number];
export const SKIN_NAME: Record<Skin, Text> = { jelly: { zh: '果冻', en: 'jelly' }, glass: { zh: '玻璃', en: 'glass' }, bark: { zh: '树皮', en: 'bark' }, stone: { zh: '石头', en: 'stone' }, velvet: { zh: '丝绒', en: 'velvet' }, metal: { zh: '金属', en: 'metal' }, plume: { zh: '羽毛', en: 'plumes' }, ember: { zh: '余烬', en: 'embers' }, cloud: { zh: '云', en: 'cloud' }, scale: { zh: '鳞片', en: 'scales' } };
export const MOTIONS = ['drift', 'pulse', 'flutter', 'sway', 'orbit', 'stride', 'coil', 'still'] as const;
export type Motion = (typeof MOTIONS)[number];
export const AURAS = ['none', 'sparks', 'petals', 'bubbles', 'ash', 'snow', 'motes', 'rings'] as const;
export type Aura = (typeof AURAS)[number];

export const POWERS = ['bear', 'conduct', 'shelter', 'pollinate', 'sing', 'glow', 'drink', 'warm', 'cool', 'dream', 'mend', 'wander'] as const;
export type Power = (typeof POWERS)[number];
export const POWER: Record<Power, { name: Text; does: Text; push?: Partial<Climate> }> = {
  bear: { name: { zh: '挂果', en: 'Bears fruit' }, does: { zh: '舒服的时候，每二十分钟结出一份自己的原质。', en: 'While thriving, ripens one of its own essences every twenty minutes.' } },
  conduct: { name: { zh: '引导', en: 'Conducts' }, does: { zh: '能把过量的电与热引走。', en: 'Leads excess charge and heat away.' }, push: { charge: -1 } },
  shelter: { name: { zh: '庇护', en: 'Shelters' }, does: { zh: '同一片地区的邻居更耐得住天气。', en: 'Neighbours in its region mind the weather less.' } },
  pollinate: { name: { zh: '授粉', en: 'Pollinates' }, does: { zh: '身边的生命更快彼此熟悉。', en: 'Lives around it grow close faster.' } },
  sing: { name: { zh: '歌唱', en: 'Sings' }, does: { zh: '让整颗星球更响。', en: 'Raises the song of the whole planet.' }, push: { song: 3 } },
  glow: { name: { zh: '照明', en: 'Lights up' }, does: { zh: '让黑暗的地方亮起来。', en: 'Lights dark places.' }, push: { light: 3 } },
  drink: { name: { zh: '汲水', en: 'Drinks' }, does: { zh: '把多余的水收进身体。', en: 'Takes up spare water.' }, push: { water: -3 } },
  warm: { name: { zh: '发热', en: 'Warms' }, does: { zh: '让空气变暖。', en: 'Warms the air.' }, push: { heat: 3 } },
  cool: { name: { zh: '降温', en: 'Cools' }, does: { zh: '让空气变凉。', en: 'Cools the air.' }, push: { heat: -3 } },
  dream: { name: { zh: '织梦', en: 'Dreams' }, does: { zh: '把光收走，换成低低的鸣响。', en: 'Trades light for a low hum.' }, push: { light: -2, song: 2 } },
  mend: { name: { zh: '安抚', en: 'Mends' }, does: { zh: '能调解邻居间的争执。', en: 'Settles quarrels between neighbours.' } },
  wander: { name: { zh: '漫游', en: 'Wanders' }, does: { zh: '会自己换地方住。', en: 'Moves from region to region by itself.' } },
};

export const TRAITS = [
  'luminous', 'colossal', 'tiny', 'winged', 'rooted', 'aquatic', 'conductive', 'singing', 'armored', 'translucent', 'many_eyed', 'spiral',
  'nocturnal', 'gentle', 'fierce', 'blooming', 'frozen', 'molten', 'floating', 'swarming', 'ancient', 'mirrored', 'fruiting', 'wandering',
] as const;
export type Trait = (typeof TRAITS)[number];

export const MUTATIONS = [
  'hue_drift', 'long_limbs', 'thick_limbs', 'curled', 'speckled', // small
  'halo', 'embers', 'veins', 'extra_crown', 'lanterns', // ornaments
  'twin_body', 'many_eyes', 'orbiters', 'giant', 'inverted', 'glass_flesh', 'spiral_body', // structural
  'starlit', 'second_sun', 'weightless', 'prismatic', // singular
] as const;
export type Mutation = (typeof MUTATIONS)[number];
export const MUTATION: Record<Mutation, { tier: 0 | 1 | 2 | 3; name: Text }> = {
  hue_drift: { tier: 0, name: { zh: '颜色偏移', en: 'drifted colours' } }, long_limbs: { tier: 0, name: { zh: '肢体变长', en: 'longer limbs' } }, thick_limbs: { tier: 0, name: { zh: '肢体变粗', en: 'heavier limbs' } },
  curled: { tier: 0, name: { zh: '开始卷曲', en: 'a new curl' } }, speckled: { tier: 0, name: { zh: '长出斑点', en: 'speckles' } },
  halo: { tier: 1, name: { zh: '光环', en: 'a halo' } }, embers: { tier: 1, name: { zh: '散落的光屑', en: 'a trail of sparks' } }, veins: { tier: 1, name: { zh: '发光的脉络', en: 'glowing veins' } },
  extra_crown: { tier: 1, name: { zh: '多一层冠', en: 'a second crown' } }, lanterns: { tier: 1, name: { zh: '身上的灯', en: 'lanterns of its own' } },
  twin_body: { tier: 2, name: { zh: '双生之躯', en: 'a twin body' } }, many_eyes: { tier: 2, name: { zh: '许多眼睛', en: 'many eyes' } }, orbiters: { tier: 2, name: { zh: '绕身的卫星', en: 'moons of its own' } },
  giant: { tier: 2, name: { zh: '巨大化', en: 'giant growth' } }, inverted: { tier: 2, name: { zh: '倒着生长', en: 'upside-down growth' } }, glass_flesh: { tier: 2, name: { zh: '玻璃之躯', en: 'glass flesh' } }, spiral_body: { tier: 2, name: { zh: '螺旋之躯', en: 'a spiral body' } },
  starlit: { tier: 3, name: { zh: '体内有星空', en: 'a night sky inside' } }, second_sun: { tier: 3, name: { zh: '怀抱一颗小太阳', en: 'a small sun at its heart' } }, weightless: { tier: 3, name: { zh: '不受重力约束', en: 'free of gravity' } }, prismatic: { tier: 3, name: { zh: '全身虹彩', en: 'prismatic all over' } },
};

export interface Genome {
  v: 1; kind: 'life' | 'object'; elements: Element[]; form: Form | ObjectForm; /** Which animal it is, when the wish or the dice named one. See breeds.ts. */ breed?: string; skin: Skin; motion: Motion; aura: Aura;
  /** 1 fits in a hand, 5 is larger than the mountains. */
  stature: number; parts: Part[]; palette: [string, string, string]; powers: Power[]; strength: number;
  traits: Trait[]; mutations: Mutation[]; seed: number; generation: number; stage: number;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const HEX = /^#[0-9a-f]{6}$/i;
export function tidyPart(p: Partial<Part> & { shape: Shape }, i: number): Part {
  const n = (v: unknown, d: number, lo: number, hi: number) => r2(clamp(typeof v === 'number' && Number.isFinite(v) ? v : d, lo, hi));
  return {
    shape: p.shape, on: i === 0 ? -1 : Math.round(clamp(p.on ?? 0, -1, i - 1)), count: Math.round(n(p.count, 1, 1, 12)), size: n(p.size, 0.6, 0.08, 2.4), stretch: n(p.stretch, 1, 0.25, 5),
    at: n(p.at, 0.5, 0, 1), tilt: n(p.tilt, i === 0 ? 90 : 0, -90, 90), turn: n(p.turn, 0, -360, 360), curl: n(p.curl, 0, -1, 1), along: !!p.along, tint: Math.round(clamp(p.tint ?? 0, 0, 2)) as 0 | 1 | 2, glow: n(p.glow, 0, 0, 1), ...(typeof p.color === 'string' && HEX.test(p.color) ? { color: p.color.toLowerCase() } : {}),
  };
}
/** Copies multiply down the branches, so the whole body is counted, not just the list. */
export const MAX_PIECES = 170, MAX_PARTS = 14;
export function pieces(parts: Part[]): number[] { const n: number[] = []; for (const p of parts) n.push(p.count * (p.on < 0 ? 1 : n[p.on])); return n; }
export function fit(parts: Part[]): Part[] {
  const out = parts.slice(0, MAX_PARTS).map((p, i) => tidyPart(p, i));
  for (let guard = 0; guard < 80; guard++) {
    const n = pieces(out), total = n.reduce((a, b) => a + b, 0); if (total <= MAX_PIECES) break;
    let worst = 0; n.forEach((x, i) => { if (out[i].count > 1 && x > (out[worst].count > 1 ? n[worst] : 0)) worst = i; }); out[worst].count = Math.max(1, out[worst].count - 1);
  }
  return out;
}

// ── Colour ──────────────────────────────────────────────────────────────────────────────────────
export function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360; const a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
export function blend(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16), c = (s: number) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t).toString(16).padStart(2, '0');
  return `#${c(16)}${c(8)}${c(0)}`;
}
/** Any colour is welcome, but nothing may vanish into black or burn out to white. */
const wearable = (hex: string, bright = false) => { const [h, s, l] = hexToHsl(hex); return hslToHex(h, clamp(s, 0.28, 0.95), clamp(l, bright ? 0.55 : 0.2, bright ? 0.88 : 0.72)); };
export const paletteOf = (els: Element[], shift = 0): Genome['palette'] => {
  const [a, b = a, c = b] = els, turn = (hex: string, d: number) => { const [h, s, l] = hexToHsl(hex); return hslToHex(h + d, s, l); };
  const second = a === b ? turn(ELEMENT[a].color, 34) : ELEMENT[b].color;
  return [turn(ELEMENT[a].color, shift), turn(second, shift * 0.6), turn(blend(ELEMENT[c].bright, ELEMENT[a].bright, a === c ? 0 : 0.25), shift * 0.4)];
};

// ── What it wants from the world ────────────────────────────────────────────────────────────────
export function likes(g: Pick<Genome, 'elements'>): Partial<Climate> {
  const out: Partial<Climate> = {};
  for (const a of AXES) { const v = g.elements.map((e) => ELEMENT[e].likes[a]).filter((x): x is number => x !== undefined); if (v.length) out[a] = Math.round(v.reduce((x, y) => x + y, 0) / v.length); }
  return out;
}
const HARDY: Partial<Record<Skin, number>> = { stone: 8, metal: 6, scale: 5, bark: 4, ember: 2, jelly: -3, plume: -2, cloud: -2 };
export function comfort(g: Genome, climate: Climate, sheltered = false): number {
  if (g.kind === 'object') return 100;
  const want = likes(g), slack = 9 + (HARDY[g.skin] ?? 0) + (sheltered ? 8 : 0) + g.stage * 2 - (tension(g.elements) === 'clash' ? 4 : 0) + (tension(g.elements) === 'pure' ? 4 : 0);
  const gaps = (Object.entries(want) as [Axis, number][]).map(([a, v]) => Math.max(0, Math.abs(climate[a] - v) - slack));
  return Math.round(clamp(100 - (gaps.reduce((x, y) => x + y, 0) / Math.max(1, gaps.length)) * 2.3, 0, 100));
}
export type Mood = 'thriving' | 'content' | 'restless' | 'dormant';
export const mood = (c: number): Mood => (c >= 70 ? 'thriving' : c >= 40 ? 'content' : c >= 16 ? 'restless' : 'dormant');
/** How it changes the air: every body matters, bigger ones more, sleeping ones not at all. */
export function push(g: Genome, comfortNow = 100): Partial<Climate> {
  if (g.kind === 'life' && mood(comfortNow) === 'dormant') return {};
  const k = [0.6, 0.8, 1, 1.5, 2.1][clamp(g.stature, 1, 5) - 1] * (g.kind === 'object' ? 1.35 : 0.65 + comfortNow / 250), out: Partial<Climate> = {};
  const add = (p: Partial<Climate> | undefined, w: number) => { for (const [a, v] of Object.entries(p ?? {}) as [Axis, number][]) out[a] = (out[a] ?? 0) + v * w; };
  for (const e of g.elements) add(ELEMENT[e].push, k / g.elements.length * 1.6);
  for (const p of g.powers) add(POWER[p].push, k * (0.7 + 0.3 * g.strength));
  return out;
}
export function climateTarget(base: Climate, bodies: { genome: Genome; comfort: number }[]): Climate {
  const sum: Climate = { heat: 0, water: 0, light: 0, charge: 0, song: 0 };
  for (const b of bodies) for (const [a, v] of Object.entries(push(b.genome, b.comfort)) as [Axis, number][]) sum[a] += v;
  return Object.fromEntries(AXES.map((a) => [a, Math.round(clamp(base[a] + 46 * Math.tanh(sum[a] / 17), 0, 100) * 10) / 10])) as Climate;
}
export const nativeOf = (b: Biome) => BIOME[b].native;

/** What makes two creatures "the same discovery": build, not words. Text, colour and size do not count. */
export function traitKey(g: Genome): string {
  const shapes = [...new Set(g.parts.map((p) => p.shape))].sort().join('+');
  const odd = g.mutations.filter((m) => MUTATION[m].tier >= 2).sort().join('+');
  return [g.kind, [...g.elements].sort((a, b) => ELEMENTS.indexOf(a) - ELEMENTS.indexOf(b)).join('+'), g.breed ? `${g.form}:${g.breed}` : g.form, g.skin, g.motion, [...g.powers].sort().join('+'), shapes, odd].join('|');
}
export { wearable };
