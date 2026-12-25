import type { Biome, Climate } from '../world/elements.ts';
import type { Genome, Part, Skin } from '../world/genome.ts';
import { mulberry } from '../world/sketch.ts';
import { add, linear, mul, smooth, unit, type V } from './body.ts';
import { noise3 } from './raster.ts';

/** Radius of every planet in scene units. Heights are measured from here. */
export const R = 10;
export const dirOf = (lat: number, lon: number): V => { const a = (lat * Math.PI) / 180, b = (lon * Math.PI) / 180; return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)]; };
const angle = (a: V, b: V) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
export interface Place { id: string; lat: number; lon: number }
/** Everything the light needs to know. Colours are linear. */
export interface Mood { sky: [V, V, V]; sun: V; sunAt: [elevation: number, turn: number]; ambient: V; bounce: V; rim: V; air: V; airAmount: number; sea: { level: number; deep: V; shallow: V; glow: V; kind: 0 | 1 | 2 } ; cloud: V; clouds: number; stars: number }
const c = (hex: string, k = 1): V => mul(linear(hex), k), mixV = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Four planets that could not be mistaken for each other even as blurred thumbnails: a night sea, a lilac dawn, a furnace, an afternoon. */
const MOOD: Record<Biome, Mood> = {
  ocean: { sky: [c('#040a24'), c('#12466e'), c('#ff9a72', 0.75)], sun: c('#ffb684', 2.7), sunAt: [7, 18], ambient: c('#3f86c8', 0.95), bounce: c('#0f5a6a', 0.9), rim: c('#6ff5e6', 1.5), air: c('#2f8fb4', 0.9), airAmount: 0.85, sea: { level: 0, deep: c('#04305a'), shallow: c('#14b4b4'), glow: c('#3dffe0'), kind: 0 }, cloud: c('#a9c4e0'), clouds: 0.5, stars: 1 },
  crystal: { sky: [c('#171b4a'), c('#5f62b8'), c('#ffab9f', 0.85)], sun: c('#ffcf9e', 2.7), sunAt: [11, -21], ambient: c('#7488e8', 0.85), bounce: c('#7a6fd0', 0.5), rim: c('#ffd0e4', 1.1), air: c('#a99ae6', 0.85), airAmount: 0.65, sea: { level: -0.28, deep: c('#1f5fa8'), shallow: c('#7fe6e6'), glow: c('#d8fff8'), kind: 1 }, cloud: c('#ffe0ea'), clouds: 0.75, stars: 0.6 },
  volcanic: { sky: [c('#05061a'), c('#261a45'), c('#e2562a', 0.8)], sun: c('#ff9a5c', 2.3), sunAt: [7, -19], ambient: c('#7f86d8', 1.5), bounce: c('#c4421a', 0.75), rim: c('#ff8a4a', 1.4), air: c('#a5432f', 0.75), airAmount: 0.75, sea: { level: -0.34, deep: c('#8f1502'), shallow: c('#ff5a0c'), glow: c('#ff7a1c'), kind: 2 }, cloud: c('#6a4a5c'), clouds: 0.85, stars: 0.7 },
  garden: { sky: [c('#123a78'), c('#5488c8'), c('#ffb98a', 0.85)], sun: c('#ffe0a8', 2.4), sunAt: [22, 38], ambient: c('#7fb4d8', 0.72), bounce: c('#c7a45a', 0.5), rim: c('#ffe6b0', 0.8), air: c('#7fc4cc', 0.8), airAmount: 0.6, sea: { level: -0.22, deep: c('#0b5a86'), shallow: c('#4fd0c0'), glow: c('#eafff0'), kind: 0 }, cloud: c('#fff3e2'), clouds: 0.9, stars: 0.12 },
};
/** The weather everybody argues about is visible: heat warms the light, water lifts the sea, dark skies bring out the glow. */
export function moodOf(b: Biome, w: Climate): Mood {
  const m = MOOD[b], heat = (w.heat - 50) / 50, light = (w.light - 50) / 50, warm: V = [1 + 0.16 * heat, 1 - 0.02 * Math.abs(heat), 1 - 0.18 * heat], k = 1 + 0.3 * light, tint = (v: V, f = 1): V => [v[0] * warm[0] * f, v[1] * warm[1] * f, v[2] * warm[2] * f];
  return { ...m, sky: m.sky.map((x) => tint(x, 1 + 0.25 * light)) as [V, V, V], sun: tint(m.sun, k), ambient: tint(m.ambient, 1 + 0.2 * light), air: tint(m.air), sea: { ...m.sea, level: m.sea.level + (w.water - 50) * 0.0042 }, clouds: Math.min(1, m.clouds * (0.7 + w.water / 170)), stars: Math.min(1, m.stars * (1.3 - 0.6 * light)) };
}

export interface Ground { h: number; color: V; /** Light of its own, sheen, and how rough it looks up close. */ glow: number; sheen: number; grain: number }
export interface Placement { species: number; dir: V; size: number; turn: number; tint: number }
export interface Species { parts: Partial<Part>[]; palette: [string, string, string]; skin: Skin; sway: number; size: number; lift?: number; keep: (g: Ground, d: V) => number }
export interface Statue { parts: Partial<Part>[]; palette: [string, string, string]; skin: Skin; dir: V; size: number; turn: number; sink?: number; lift?: number }
export interface Land { ground: (d: V) => Ground; species: Species[]; statues: Statue[]; clear: V[] }

const fbm = (x: number, y: number, z: number, o: number) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * (noise3(x * f, y * f, z * f) * 2 - 1); a *= 0.5; f *= 2.03; } return s; };
const ridge = (x: number, y: number, z: number, o: number) => { let s = 0, a = 0.55, f = 1; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(noise3(x * f, y * f, z * f) * 2 - 1)) ** 2; a *= 0.48; f *= 2.1; } return s; };
const bump = (d: number, r: number) => (d >= r ? 0 : (1 - (d / r) ** 2) ** 2);

type Shape = (d: number, az: number, n: (f: number) => number, g: Ground) => void;
/** What makes each named place recognisable from orbit. `d` is the angle from its centre in radians. */
const REGION: Record<string, Shape> = {
  reef: (d, az, n, g) => { const ring = Math.exp(-(((d - 0.27 - 0.03 * Math.sin(az * 3)) / 0.055) ** 2)); g.h = Math.max(g.h * (1 - bump(d, 0.5)) - 0.1 * bump(d, 0.24), ring * (0.3 + 0.16 * n(9)) - 0.1); g.color = mixV(g.color, c('#ff8f7a'), ring * 0.75); g.glow = Math.max(g.glow, 0.3 * bump(d, 0.24)); },
  trench: (d, _a, n, g) => { const k = bump(d, 0.46); g.h -= 1.5 * k ** 1.4; g.color = mixV(g.color, c('#120a3a'), k); g.glow = Math.max(g.glow, k * smooth(0.55, 0.8, n(7)) * 0.9); },
  mirror: (d, _a, n, g) => { const k = smooth(0.46, 0.34, d); g.h = g.h * (1 - k) + (0.12 + 0.015 * n(16)) * k; g.color = mixV(g.color, c('#dfeef2'), k * 0.9); g.sheen = Math.max(g.sheen, k); },
  stormhead: (d, az, n, g) => { const k = smooth(0.34, 0.2, d + 0.05 * Math.sin(az * 5) + 0.06 * n(5)); g.h = Math.max(g.h, k * (1.25 + 0.4 * n(8))); g.color = mixV(g.color, c('#3b4560'), k * 0.85); },
  singing: (d, az, n, g) => { const w = Math.sin(d * 34 - az) * bump(d, 0.5); g.h = g.h * (1 - 0.7 * bump(d, 0.42)) + 0.1 * w - 0.06 * bump(d, 0.4) + 0.05 * n(6) * bump(d, 0.4); g.color = mixV(g.color, c('#c86a8f'), 0.55 * smooth(0.2, 0.9, w)); },
  kelp: (d, _a, n, g) => { const k = bump(d, 0.44); g.h = g.h * (1 - k * 0.6) + k * (0.1 + 0.14 * n(6)); g.color = mixV(g.color, c('#1c6b4a'), k * 0.85); },
  choir: (d, _a, _n, g) => { const k = smooth(0.42, 0.3, d); g.h = g.h * (1 - k) + 0.3 * k + 0.05 * k * Math.cos(d * 70); g.color = mixV(g.color, c('#8f7fc9'), k * 0.55); },
  frost: (d, _a, n, g) => { const k = smooth(0.5, 0.3, d); g.h = g.h * (1 - k * 0.85) + k * (0.1 + 0.05 * n(4)); g.color = mixV(g.color, c('#f7fbff'), k * 0.9); g.sheen = Math.max(g.sheen, k * 0.35); },
  prism: (d, _a, n, g) => { const k = bump(d, 0.42); g.h -= 0.9 * k; g.color = mixV(g.color, mixV(c('#ff9ad5'), c('#7fe9ff'), n(5)), k * 0.8); g.glow = Math.max(g.glow, k * 0.3); },
  thaw: (d, az, n, g) => { const s = Math.abs(Math.sin(az * 2.5 + d * 9 + n(3) * 2)); g.h -= 0.42 * bump(d, 0.45) * (1 - 0.75 * smooth(0.1, 0.5, s)); g.color = mixV(g.color, c('#8fd3a2'), bump(d, 0.5) * 0.7); },
  aurora: (d, az, n, g) => { const k = smooth(0.38, 0.32, d) * smooth(-0.7, 0.1, Math.cos(az)); g.h = Math.max(g.h, k * (1.35 + 0.15 * n(8))); g.color = mixV(g.color, c('#5a4f96'), k * 0.6); },
  geode: (d, _a, n, g) => { const wall = Math.exp(-(((d - 0.28) / 0.07) ** 2)), k = smooth(0.27, 0.18, d); g.h += 0.85 * wall - 0.75 * k; g.color = mixV(mixV(g.color, c('#4b3e6e'), wall), c('#c04fe0'), k * (0.6 + 0.4 * n(12))); g.glow = Math.max(g.glow, k * 0.55); },
  caldera: (d, az, n, g) => { const cone = Math.max(0, 1 - d / 0.55) ** 1.5 * 3, pit = smooth(0.2, 0.12, d + 0.02 * Math.sin(az * 4)); g.h = Math.max(g.h, cone * (1 - pit) + (0.75 + 0.05 * n(12)) * pit); g.color = mixV(g.color, c('#2a1c20'), smooth(0.55, 0.2, d) * 0.7); g.glow = Math.max(g.glow, pit * (0.75 + 0.5 * n(8)), smooth(0.93, 0.985, 1 - Math.abs(Math.sin(az * 2.5 + n(4) * 2.4))) * smooth(0.6, 0.2, d) * 0.9); },
  glass: (d, _a, n, g) => { const k = smooth(0.48, 0.34, d); g.h = g.h * (1 - k) + (0.06 + 0.03 * n(5)) * k; g.color = mixV(g.color, c('#0b0912'), k); g.sheen = Math.max(g.sheen, k); g.glow *= 1 - k; },
  ashfall: (d, az, n, g) => { const k = bump(d, 0.5); g.h = g.h * (1 - k) + k * (0.42 + 0.14 * Math.sin(d * 26 + az * 2 + n(3) * 3)); g.color = mixV(g.color, c('#a79a94'), k); g.glow *= 1 - k; },
  vents: (d, az, n, g) => { const k = bump(d, 0.46), h = Math.max(0, Math.sin(d * 24) * Math.cos(az * 4 + d * 7)); g.h += k * (0.1 + 0.55 * h ** 3); g.color = mixV(g.color, mixV(c('#d9b23c'), c('#3f8f86'), n(5)), k * 0.75); },
  columns: (d, az, n, g) => { const k = smooth(0.42, 0.34, d + 0.03 * n(6)); g.h = Math.max(g.h, k * (0.5 + 0.18 * Math.floor(4 * n(4)) + 0.25 * Math.max(0, Math.cos(az)))); g.color = mixV(g.color, c('#2b2a38'), k * 0.8); g.glow *= 1 - k; },
  oasis: (d, _a, n, g) => { const k = bump(d, 0.44); g.h = g.h * (1 - k) - 0.02 * k + 0.12 * k * n(4); g.color = mixV(g.color, mixV(c('#1f8a6a'), c('#6fcf5a'), n(6)), smooth(0.12, 0.6, k)); g.glow *= 1 - smooth(0, 0.3, k); },
  meadow: (d, _a, n, g) => { const k = bump(d, 0.52), v = n(7); g.h = g.h * (1 - k * 0.7) + k * (0.28 + 0.12 * n(3)); g.color = mixV(g.color, v > 0.62 ? c('#ff7fb0') : v > 0.5 ? c('#ffd35a') : c('#7cc65a'), k * 0.85); },
  islets: (d, _a, n, g) => { const k = bump(d, 0.42); g.h -= 0.95 * k; g.color = mixV(g.color, mixV(c('#e9d9b4'), c('#58b2a8'), n(5)), k * 0.8); },
  falls: (d, az, n, g) => { const k = smooth(0.42, 0.36, d), step = Math.floor((0.42 - d) * 9) * 0.34; g.h = Math.max(g.h, k * (0.25 + step)); g.color = mixV(g.color, c('#f1e4c6'), k * 0.45 * n(9)); if (Math.cos(az * 3) > 0.955) { g.color = mixV(g.color, c('#eafffb'), k); g.sheen = Math.max(g.sheen, k); } },
  roots: (d, az, n, g) => { const k = bump(d, 0.5), w = 1 - Math.abs(Math.sin(az * 4 + Math.sin(d * 13) * 1.6 + n(3) * 2)); g.h += k * 0.55 * w ** 3; g.color = mixV(g.color, mixV(c('#3d5a34'), c('#7a5538'), w), k * 0.85); },
  sunwell: (d, _a, _n, g) => { const wall = Math.exp(-(((d - 0.24) / 0.05) ** 2)), k = smooth(0.24, 0.15, d); g.h = g.h * (1 - bump(d, 0.42)) + 0.65 * wall + 0.1 * bump(d, 0.42) - 0.5 * k; g.color = mixV(mixV(g.color, c('#f2dfb2'), wall), c('#ffb52e'), k); g.glow = Math.max(g.glow, k * 0.9); },
  orchard: (d, _a, n, g) => { const k = bump(d, 0.48); g.h = g.h * (1 - k * 0.6) + k * (0.3 + 0.2 * n(4)); g.color = mixV(g.color, mixV(c('#5b7f3a'), c('#c9a53a'), n(8)), k * 0.8); },
};
type S = Partial<Part> & { shape: Part['shape'] };
const st = (parts: S[], palette: [string, string, string], skin: Skin, size: number, o: Partial<Statue> & { off?: [number, number] } = {}) => ({ parts, palette, skin, size, ...o });
/** Structures a place is known by. Built from the same grammar as the animals. */
const STATUES: Record<string, (r: () => number) => ReturnType<typeof st>[]> = {
  reef: (r) => Array.from({ length: 7 }, (_, i) => st([{ shape: 'frond', size: 1.4, stretch: 1.1, curl: 0.2, tint: 1, glow: 0.35 }, { shape: 'frond', on: -1, count: 5, at: 0, tilt: 48, size: 1, stretch: 1.2, tint: i % 2 ? 0 : 1, glow: 0.3 }], ['#e8466f', '#ff9a62', '#ffe08a'], 'velvet', 0.55 + r() * 0.5, { off: [0.27, i * 0.9 + r() * 0.3] })),
  trench: (r) => Array.from({ length: 5 }, (_, i) => st([{ shape: 'tendril', size: 1.6, stretch: 4.5, curl: 0.5 }, { shape: 'lantern', on: 0, at: 1, tilt: 90, size: 0.5, tint: 2, glow: 1 }], ['#1a1550', '#4438c0', '#7df0ff'], 'jelly', 1.1 + r() * 0.8, { off: [0.12 + r() * 0.2, i * 1.3] })),
  mirror: (r) => Array.from({ length: 6 }, (_, i) => st([{ shape: 'shard', size: 1, stretch: 1.1 }, { shape: 'shard', on: -1, count: 4, at: 0, tilt: 40, size: 0.7, stretch: 1 }], ['#eef8fb', '#bfe2ee', '#ffffff'], 'glass', 0.28 + r() * 0.3, { off: [0.1 + r() * 0.26, i * 1.05] })),
  stormhead: () => [st([{ shape: 'spire', size: 1.8, stretch: 4.6, tint: 0 }, { shape: 'ring', on: 0, at: 0.86, tilt: 90, size: 0.9, tint: 2, glow: 1 }, { shape: 'spire', on: -1, count: 5, at: 0, tilt: 66, size: 1.2, stretch: 3.6, tint: 0 }], ['#46506e', '#8094c8', '#ffe56a'], 'stone', 1.9, { off: [0.02, 0] })],
  singing: () => [0, 1, 2].map((i) => st([{ shape: 'trunk', size: 2, stretch: 4.6, curl: 1, tilt: 82 }], ['#d8b9b0', '#c86a8f', '#ffd9c0'], 'stone', 1.9 - i * 0.45, { off: [0.14 + i * 0.09, 0.5 + i * 0.35], turn: 0.7 + i * 0.35 })),
  kelp: (r) => Array.from({ length: 9 }, (_, i) => st([{ shape: 'tendril', size: 1.8, stretch: 5, curl: 0.25 }, { shape: 'leaf', on: 0, count: 9, along: true, at: 0.1, turn: 40, tilt: 30, size: 0.8, stretch: 2.4, curl: 0.3, tint: 1 }, { shape: 'leaf', on: 0, count: 8, along: true, at: 0.14, turn: -110, tilt: 30, size: 0.8, stretch: 2.4, curl: 0.3, tint: 1 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 0.3, tint: 2, glow: 0.9 }], ['#0f5a45', '#2fb37a', '#b8ff9a'], 'jelly', 1.1 + r() * 1.1, { off: [0.05 + r() * 0.3, i * 0.72] })),
  choir: () => Array.from({ length: 9 }, (_, i) => st([{ shape: 'shard', size: 1.2, stretch: 4 }], ['#8d80d6', '#cfc4ff', '#ffd4f4'], 'stone', i ? 1.05 : 1.8, { off: [i ? 0.24 : 0, i * 0.785] })),
  frost: (r) => Array.from({ length: 5 }, (_, i) => st([{ shape: 'shard', size: 1, stretch: 2.4, tilt: 62 }, { shape: 'shard', on: -1, count: 3, at: 0, tilt: 50, size: 0.6, stretch: 2 }], ['#cfeaff', '#ffffff', '#e8fbff'], 'glass', 0.5 + r() * 0.5, { off: [0.12 + r() * 0.24, i * 1.25] })),
  prism: (r) => Array.from({ length: 6 }, (_, i) => st([{ shape: 'shard', size: 1.2, stretch: 3, glow: 0.35, tilt: 78 }, { shape: 'shard', on: -1, count: 5, at: 0, tilt: 46, size: 0.9, stretch: 2, tint: 1, glow: 0.3 }], [['#ff7fd0', '#7fe9ff', '#fff2a8'], ['#7fe9ff', '#b48bff', '#ffc4ec'], ['#ffd27f', '#ff8fc4', '#c9fff2']][i % 3] as [string, string, string], 'glass', 0.9 + r() * 0.9, { off: [0.08 + r() * 0.24, i * 1.05] })),
  thaw: () => [], aurora: () => [st([{ shape: 'ring', size: 2.2, tilt: 0, stretch: 1.4, tint: 2, glow: 0.9 }, { shape: 'shard', on: -1, count: 5, at: 0, tilt: 60, size: 0.9, stretch: 2.4 }], ['#6a5cc0', '#b9a6ff', '#8affd9'], 'glass', 1.5, { off: [0.12, 0], turn: 0.4 })],
  geode: (r) => Array.from({ length: 10 }, (_, i) => st([{ shape: 'shard', size: 1, stretch: 2.2, glow: 0.5 }, { shape: 'shard', on: -1, count: 4, at: 0, tilt: 52, size: 0.7, stretch: 1.8, glow: 0.4 }], ['#b84ce0', '#ff9af0', '#ffd6ff'], 'glass', 0.45 + r() * 0.7, { off: [0.06 + r() * 0.13, i * 0.63] })),
  caldera: () => [], glass: (r) => Array.from({ length: 6 }, (_, i) => st([{ shape: 'shard', size: 1.2, stretch: 2.8, tilt: 60 + r() * 25 }, { shape: 'shard', on: -1, count: 3, at: 0, tilt: 42, size: 0.8, stretch: 2.2 }], ['#17131f', '#4a3f66', '#ff8a4a'], 'metal', 0.7 + r() * 0.8, { off: [0.1 + r() * 0.25, i * 1.05] })),
  ashfall: (r) => Array.from({ length: 6 }, (_, i) => st([{ shape: 'trunk', size: 1.2, stretch: 4.4, curl: 0.3 }, { shape: 'horn', on: 0, count: 5, at: 0.62, tilt: 38, size: 1, stretch: 3.4, curl: 0.3 }], ['#4f4642', '#8a7d76', '#ff9a5a'], 'bark', 0.8 + r() * 0.8, { off: [0.08 + r() * 0.28, i * 1.05] })),
  vents: (r) => Array.from({ length: 7 }, (_, i) => st([{ shape: 'trunk', size: 1, stretch: 2.2 }, { shape: 'ring', on: 0, at: 1, tilt: 90, size: 0.62, stretch: 2, tint: 1 }, { shape: 'orb', on: 0, at: 0.98, tilt: 90, size: 0.42, stretch: 0.5, tint: 2, glow: 0.9 }], ['#a98a4a', '#e0c04a', '#ffcf6a'], 'stone', 0.5 + r() * 0.7, { off: [0.06 + r() * 0.3, i * 0.9] })),
  columns: () => Array.from({ length: 26 }, (_, i) => st([{ shape: 'spire', size: 1.6, stretch: 3 }, ], ['#34323f', '#5b5870', '#8f8ab0'], 'stone', 0.5 + ((i * 7) % 5) * 0.16, { off: [0.05 + (i % 5) * 0.07, i * 0.62], sink: 0.5 })),
  oasis: (r) => Array.from({ length: 8 }, (_, i) => st([{ shape: 'trunk', size: 1, stretch: 4.6, curl: 0.35 }, { shape: 'leaf', on: 0, count: 8, at: 0.98, tilt: 24, size: 1.3, stretch: 2.8, curl: -0.45, tint: 1 }], ['#7a5a3a', '#3fae6a', '#b6f27a'], 'bark', 0.7 + r() * 0.7, { off: [0.06 + r() * 0.26, i * 0.8] })),
  meadow: () => [], islets: (r) => Array.from({ length: 6 }, (_, i) => st([{ shape: 'orb', size: 1.7, stretch: 0.42, tint: 1 }, { shape: 'shard', on: 0, at: 0.12, count: 1, tilt: -90, size: 1.35, stretch: 0.95, tint: 0 }, { shape: 'trunk', on: 0, count: 2, at: 0.93, tilt: 80, size: 0.5, stretch: 3, tint: 0 }, { shape: 'orb', on: 2, at: 1, tilt: 90, size: 0.75, stretch: 0.8, tint: 2 }], ['#c9ad84', '#79c25c', '#ff9fc0'], 'velvet', 0.9 + r() * 0.9, { off: [0.08 + r() * 0.34, i * 1.05], lift: 1.1 + r() * 1.3 })),
  falls: () => [], roots: (r) => [st([{ shape: 'trunk', size: 1.7, stretch: 1.8, curl: 0.12 }, { shape: 'trunk', on: 0, count: 7, at: 0.12, tilt: -4, size: 1.6, stretch: 4.6, curl: -0.5 }, { shape: 'horn', on: 0, count: 6, at: 0.86, tilt: 34, size: 1.5, stretch: 2.2, curl: 0.25 }, { shape: 'orb', on: 2, at: 0.9, count: 1, tilt: 90, size: 1.35, stretch: 0.62, tint: 1 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 2, stretch: 0.6, tint: 1 }], ['#6a4a30', '#4f9a4a', '#d8f08a'], 'bark', 2.5 + r() * 0.3, { off: [0.04, 1] })],
  sunwell: () => Array.from({ length: 8 }, (_, i) => st([{ shape: 'shard', size: 1.1, stretch: 2.6 }], ['#f2dfb2', '#ffd27a', '#fff2c0'], 'stone', 0.75, { off: [0.27, i * 0.785] })),
  orchard: (r) => Array.from({ length: 8 }, (_, i) => st([{ shape: 'trunk', size: 1, stretch: 3, curl: r() - 0.5 }, { shape: 'horn', on: 0, count: 5, at: 0.7, tilt: 38, size: 1, stretch: 2.8, curl: 0.4 }, { shape: 'orb', on: 1, at: 0.95, tilt: 90, size: 0.62, stretch: 0.8, tint: 1 }, { shape: 'lantern', on: 1, count: 2, at: 0.6, tilt: -80, size: 0.2, tint: 2, glow: 1 }], ['#5a4334', '#c7b23a', '#ffe56a'], 'bark', 0.75 + r() * 0.55, { off: [0.06 + r() * 0.3, i * 0.8] })),
};
const land = (lo: number, hi = 9) => (g: Ground) => (g.h > lo && g.h < hi && g.glow < 0.3 ? 1 : 0);
const FLORA: Record<Biome, Species[]> = {
  ocean: [
    { parts: [{ shape: 'frond', size: 1, stretch: 1.4, curl: 0.2 }, { shape: 'frond', on: -1, count: 3, at: 0, tilt: 46, size: 0.8, stretch: 1.4, tint: 1 }], palette: ['#7a3fa8', '#e0578f', '#ffb0c8'], skin: 'velvet', sway: 0.5, size: 0.34, keep: land(0.03) },
    { parts: [{ shape: 'orb', size: 0.7, stretch: 0.6 }, { shape: 'tendril', on: 0, count: 7, at: 0.75, tilt: 62, size: 0.8, stretch: 3, tint: 2, glow: 0.6 }], palette: ['#2a4f9a', '#3fa8c9', '#8affea'], skin: 'jelly', sway: 0.9, size: 0.26, keep: land(-0.06, 0.4) },
    { parts: [{ shape: 'tendril', size: 1.1, stretch: 4.5, curl: 0.4 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 0.32, tint: 2, glow: 1 }, { shape: 'tendril', on: -1, count: 3, at: 0, tilt: 62, size: 0.8, stretch: 4, curl: 0.3 }], palette: ['#1c5f6a', '#2f9fa0', '#5dffd8'], skin: 'jelly', sway: 1, size: 0.3, keep: land(-0.1, 0.5) },
  ],
  crystal: [
    { parts: [{ shape: 'spire', size: 0.9, stretch: 2.4 }, { shape: 'horn', on: 0, count: 6, at: 0.2, tilt: 14, size: 0.7, stretch: 2, curl: -0.3, tint: 1 }, { shape: 'horn', on: 0, count: 5, at: 0.5, turn: 30, tilt: 18, size: 0.5, stretch: 2, curl: -0.3, tint: 1 }], palette: ['#6d74b8', '#dfe9ff', '#ffffff'], skin: 'velvet', sway: 0.15, size: 0.42, keep: land(-0.05, 1.1) },
    { parts: [{ shape: 'shard', size: 0.9, stretch: 2.4, glow: 0.2, tilt: 80 }, { shape: 'shard', on: -1, count: 3, at: 0, tilt: 52, size: 0.6, stretch: 1.9, tint: 1, glow: 0.2 }], palette: ['#b98cff', '#8fe0ff', '#fff0ff'], skin: 'glass', sway: 0, size: 0.32, keep: land(-0.4) },
    { parts: [{ shape: 'frond', size: 0.9, stretch: 1.8, curl: 0.5 }, { shape: 'frond', on: -1, count: 4, at: 0, tilt: 50, size: 0.8, stretch: 1.8, curl: 0.4, tint: 1 }], palette: ['#e59ac8', '#ffd3ea', '#ffffff'], skin: 'plume', sway: 0.6, size: 0.26, keep: land(-0.1, 0.8) },
  ],
  volcanic: [
    { parts: [{ shape: 'shard', size: 0.8, stretch: 1.5, tilt: 74 }, { shape: 'shard', on: -1, count: 3, at: 0, tilt: 38, size: 0.6, stretch: 1.3 }], palette: ['#241a20', '#4a3a48', '#8a6a78'], skin: 'stone', sway: 0, size: 0.3, keep: land(-0.2) },
    { parts: [{ shape: 'tendril', size: 1, stretch: 5, curl: 0.35 }, { shape: 'lantern', on: 0, at: 1, tilt: 90, size: 0.24, tint: 2, glow: 1 }, { shape: 'tendril', on: -1, count: 4, at: 0, tilt: 66, size: 0.8, stretch: 4.6, curl: 0.3 }], palette: ['#4a1f24', '#c2452a', '#ffb048'], skin: 'velvet', sway: 0.8, size: 0.3, keep: land(-0.1, 1) },
    { parts: [{ shape: 'trunk', size: 0.5, stretch: 2.6 }, { shape: 'bell', on: 0, at: 1, tilt: 90, size: 0.9, stretch: 0.6, tint: 1, glow: 0.12 }], palette: ['#6a5a58', '#d8583a', '#ffc27a'], skin: 'velvet', sway: 0.1, size: 0.28, keep: land(-0.1, 0.9) },
  ],
  garden: [
    { parts: [{ shape: 'trunk', size: 0.7, stretch: 3, curl: 0.15 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 0.95, stretch: 0.85, tint: 1 }, { shape: 'orb', on: 0, count: 3, at: 0.82, tilt: 25, size: 0.66, stretch: 0.9, tint: 1 }], palette: ['#6b4a34', '#ff9dba', '#ffe3ea'], skin: 'velvet', sway: 0.25, size: 0.42, keep: land(-0.05, 1.4) },
    { parts: [{ shape: 'leaf', size: 0.8, stretch: 3, curl: 0.4 }, { shape: 'leaf', on: -1, count: 5, at: 0, tilt: 54, size: 0.8, stretch: 3.2, curl: 0.4 }], palette: ['#4f9a3f', '#7cc65a', '#d8f08a'], skin: 'velvet', sway: 0.8, size: 0.2, keep: land(-0.1) },
    { parts: [{ shape: 'tendril', size: 0.8, stretch: 4.4 }, { shape: 'petal', on: 0, count: 5, at: 1, tilt: 20, size: 0.42, stretch: 1.3, tint: 1 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 0.2, tint: 2, glow: 0.4 }], palette: ['#5aa84a', '#ff6f8f', '#ffd84a'], skin: 'velvet', sway: 0.9, size: 0.22, keep: land(-0.1, 1) },
    { parts: [{ shape: 'trunk', size: 0.7, stretch: 2.4 }, { shape: 'orb', on: 0, at: 1, tilt: 90, size: 1.1, stretch: 1.5, tint: 1 }], palette: ['#7a5a3a', '#5fb06a', '#c8f0a0'], skin: 'velvet', sway: 0.2, size: 0.34, keep: land(0.1, 1.6) },
  ],
};

/** A whole planet's surface from its look number and its five places. Same input, same mountains, on every device. */
export function shapeLand(biome: Biome, look: number, places: Place[]): Land {
  const r = mulberry(look ^ 0x2f1b), ox = r() * 90, oy = r() * 90, oz = r() * 90, at = places.map((p) => { const d = dirOf(p.lat, p.lon), e = unit([d[2], 0, -d[0]]), n: V = [d[1] * e[2] - 0, d[2] * e[0] - d[0] * e[2], -d[1] * e[0]]; return { d, e, n, shape: REGION[p.id] }; });
  const ground = (d: V): Ground => {
    const x = d[0] + ox, y = d[1] + oy, z = d[2] + oz, big = fbm(x * 1.9, y * 1.9, z * 1.9, 4), fine = fbm(x * 7, y * 7, z * 7, 3), rock = ridge(x * 2.6, y * 2.6, z * 2.6, 4), g: Ground = { h: 0, color: [0, 0, 0], glow: 0, sheen: 0, grain: 1 };
    if (biome === 'ocean') { g.h = -0.36 + big * 1.35 + fine * 0.14 + 0.5 * smooth(0.12, 0.5, big) * rock; g.color = mixV(mixV(c('#0c3347'), c('#d8a48f'), smooth(-0.08, 0.05, g.h)), mixV(c('#3f3a78'), c('#8a4f8f'), rock), smooth(0.08, 0.42, g.h)); g.glow = 0.55 * smooth(-0.34, -0.06, g.h) * smooth(0.02, -0.05, g.h) * (0.5 + fine); }
    else if (biome === 'crystal') { const cut = Math.floor((big * 1.1 + rock * 0.55) * 5) / 5; g.h = 0.04 + cut * 0.72 + big * 0.35 + fine * 0.05; g.color = mixV(mixV(mixV(c('#6f9be0'), c('#eee6fb'), smooth(-0.2, 0.2, g.h)), c('#f0a8bd'), smooth(0.45, 0.75, noise3(x * 2.4, y * 2.4, z * 2.4)) * 0.7), c('#5a4fa8'), smooth(0.45, 0.9, rock) * 0.65); g.sheen = 0.18; }
    else if (biome === 'volcanic') { g.h = -0.2 + rock * 0.95 + big * 0.55 + fine * 0.08; const vein = 1 - Math.abs(noise3(x * 4.2, y * 4.2, z * 4.2) * 2 - 1); g.color = mixV(mixV(c('#232038'), c('#5a4a6c'), smooth(-0.1, 0.7, g.h)), c('#a08c94'), smooth(0.7, 1.15, g.h)); g.glow = smooth(0.9, 0.985, vein) * smooth(0.55, 0.0, g.h) * 0.9; }
    else { const step = Math.floor((big * 1.4 + 0.5) * 6) / 6; g.h = 0.02 + (step - 0.5) * 0.5 + big * 0.62 + fine * 0.06; const cliff = smooth(0.35, 0.05, Math.abs(((big * 1.4 + 0.5) * 6) % 1)); g.color = mixV(mixV(c('#e8d6a4'), mixV(mixV(c('#1f5f45'), c('#5c8f3a'), 0.5 + fine), mixV(c('#c98f3a'), c('#c9606a'), smooth(0.35, 0.65, noise3(x * 1.7, y * 1.7, z * 1.7))), smooth(0.5, 0.74, noise3(x * 3.1, y * 3.1, z * 3.1)) * 0.8), smooth(-0.24, -0.12, g.h)), c('#d9bf94'), cliff * 0.35); }
    for (const p of at) { const a = angle(d, p.d); if (a > 0.62) continue; const az = Math.atan2(d[0] * p.e[0] + d[1] * p.e[1] + d[2] * p.e[2], d[0] * p.n[0] + d[1] * p.n[1] + d[2] * p.n[2]); p.shape?.(a, az, (f) => noise3(x * f, y * f, z * f), g); }
    g.h = Math.max(-1.3, Math.min(2.4, g.h)); const top = Math.max(g.color[0], g.color[1], g.color[2]); if (top < 0.06) g.color = add(g.color, [0.02, 0.022, 0.044], 1 - top / 0.06); return g; // even black rock catches a little sky
  };
  const statues: Statue[] = []; places.forEach((p, i) => { for (const s of STATUES[p.id]?.(r) ?? []) { const { off: [o0, o1] = [0, 0], ...rest } = s, off = [0.16 + Math.max(0, o0 - 0.04) * 0.72, o1], a = at[i], // the middle is where creatures live
    d = unit(add(add(mul(a.d, Math.cos(off[0])), a.e, Math.sin(off[0]) * Math.sin(off[1])), a.n, Math.sin(off[0]) * Math.cos(off[1]))); statues.push({ turn: off[1] + r(), ...rest, dir: d } as Statue); } });
  return { ground, species: FLORA[biome], statues, clear: at.map((a) => a.d) };
}
/** Where the small plants stand: in clumps, on ground that suits them, never on top of where creatures live. */
export function sow(l: Land, look: number, amount: number): Placement[] {
  const r = mulberry(look ^ 0x77c1), out: Placement[] = [], n = l.species.length;
  for (let tries = 0; out.length < amount && tries < amount * 9; tries++) {
    const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z), d: V = [q * Math.cos(a), z, q * Math.sin(a)], clump = noise3(d[0] * 3.1 + 5, d[1] * 3.1, d[2] * 3.1), k = Math.min(n - 1, Math.floor((noise3(d[0] * 2.2, d[1] * 2.2 + 9, d[2] * 2.2) * 1.3 - 0.15 + (r() - 0.5) * 0.45) * n)), s = l.species[Math.max(0, k)]; if (r() > smooth(0.34, 0.66, clump)) continue;
    const near = l.clear.reduce((m, x) => Math.min(m, angle(d, x)), 9); if (near < 0.1) continue; const g = l.ground(d); if (!s.keep(g, d)) continue; out.push({ species: Math.max(0, k), dir: d, size: s.size * (0.6 + r() * 0.9), turn: r() * 6.28, tint: r() });
  } return out;
}
export const plantGenome = (s: { parts: Partial<Part>[]; palette: [string, string, string]; skin: Skin }, seed: number, tidy: (p: Partial<Part> & { shape: Part['shape'] }, i: number) => Part): Genome => ({ v: 1, kind: 'object', elements: ['seed'], form: 'nest', skin: s.skin, motion: 'still', aura: 'none', stature: 1, parts: s.parts.map((p, i) => tidy(p as S, i)), palette: s.palette, powers: [], strength: 1, traits: [], mutations: [], seed, generation: 1, stage: 1 });
/** Height of a creature on the ground, by stature: a mouse on this planet, up to something the mountains lean on. */
export const TALL = [0, 0.62, 0.95, 1.4, 2.05, 2.9];
