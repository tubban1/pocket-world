import type { Element } from './elements.ts';
import { fit, type Form, type ObjectForm, type Part, type Shape, type Skin } from './genome.ts';

/** Small fast generator for shapes only. Outcomes that matter to play come from random.ts. */
export const mulberry = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const CROWN: Record<Element, Shape[]> = { seed: ['leaf', 'petal', 'frond'], tide: ['bell', 'orb', 'ribbon'], moon: ['petal', 'bell', 'ring'], wind: ['frond', 'ribbon', 'wing'], crystal: ['shard', 'spire', 'shard'], ember: ['horn', 'drop', 'petal'], bolt: ['spire', 'horn', 'shard'], echo: ['bell', 'ring', 'petal'] };
const LIMB: Record<Element, Shape[]> = { seed: ['tendril', 'trunk'], tide: ['tendril', 'ribbon'], moon: ['ribbon', 'tendril'], wind: ['frond', 'ribbon'], crystal: ['shard', 'spire'], ember: ['horn', 'tendril'], bolt: ['spire', 'horn'], echo: ['tendril', 'ribbon'] };
export const SKIN_OF: Record<Element, Skin[]> = { seed: ['bark', 'velvet'], tide: ['jelly', 'scale'], moon: ['velvet', 'jelly'], wind: ['plume', 'cloud'], crystal: ['glass', 'glass'], ember: ['ember', 'stone'], bolt: ['metal', 'scale'], echo: ['velvet', 'jelly'] };

type P = Partial<Part> & { shape: Shape };
/** Finer hints about a body: a deer has antlers, a fox has ears, a crane has a neck, a bear has weight, a dragon has wings. */
export type Cut = 'horned' | 'eared' | 'tall' | 'heavy' | 'dragon' | 'snake' | 'domed';
/** The free rules' own handwriting: a well-proportioned body for each form, varied by seed and flavoured by its essences. */
export function sketch(form: Form | ObjectForm, els: Element[], seed: number, cut: Cut | null = null): Part[] {
  const r = mulberry(seed), n = (a: number, b: number) => a + r() * (b - a), i = (a: number, b: number) => Math.round(n(a, b)), of = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)];
  const [e0, e1 = e0, e2 = e1] = els, crown = of(CROWN[e0]), second = of(CROWN[e1]), limb = of(LIMB[e1]);
  const plans: Record<Form | ObjectForm, () => P[]> = {
    tree: () => {
      const domed = crown === 'bell' || crown === 'orb' || crown === 'ring';
      return [
        { shape: 'trunk', size: 1, stretch: n(3, 4.4), curl: n(-0.4, 0.4), tint: 0 },
        { shape: 'tendril', on: 0, count: i(5, 8), at: 0.03, tilt: -8, size: 0.95, stretch: 2.6, curl: 0.5, tint: 0 },
        { shape: 'horn', on: 0, count: i(5, 7), at: 0.72, tilt: n(24, 44), size: 1.15, stretch: n(2.4, 3.2), curl: n(0.2, 0.6), tint: 0 },
        { shape: crown, on: 2, count: domed ? 1 : i(6, 8), at: 0.94, tilt: domed ? 90 : n(5, 35), size: domed ? 1.15 : 0.72, stretch: domed ? 0.75 : 1.5, curl: 0.3, tint: 1, glow: 0.12 },
        { shape: second, on: 0, count: i(7, 10), at: 0.98, tilt: n(28, 62), size: n(0.95, 1.3), stretch: 1.5, curl: 0.35, tint: 1, glow: 0.1 },
        { shape: 'lantern', on: 2, count: 2, at: 0.62, tilt: -90, size: 0.3, tint: 2, glow: 1 },
      ];
    },
    medusa: () => [
      { shape: 'bell', size: 1.7, stretch: n(0.72, 1.05), tint: 0, glow: 0.18 },
      { shape: 'lantern', on: 0, at: 0.42, tilt: 90, size: 0.55, tint: 2, glow: 1 },
      { shape: 'tendril', on: 0, count: i(9, 12), at: 0.02, tilt: -78, size: n(1.7, 2.3), stretch: 5, curl: n(-0.35, 0.35), tint: 1, glow: 0.35 },
      { shape: 'ribbon', on: 0, count: i(3, 5), at: 0.3, tilt: -90, size: n(1.8, 2.3), stretch: 4, curl: 0.4, tint: 2, glow: 0.3 },
      { shape: of(['petal', 'orb', second]), on: 0, count: 12, at: 0.05, tilt: -20, size: 0.34, stretch: 1.2, tint: 2, glow: 0.5 },
      { shape: 'ring', on: 0, at: 0.55, tilt: 90, size: n(1.7, 2.1), stretch: 1, tint: 2, glow: 0.6 },
    ],
    serpent: () => {
      const winged = cut === 'dragon' || (cut !== 'snake' && r() < 0.35);
      return [
        { shape: 'trunk', size: n(1.55, 1.8), stretch: 5, curl: n(0.74, 0.95), tilt: n(20, 34), tint: 0 },
        { shape: 'horn', on: 0, at: 0.02, turn: 0, tilt: -82, size: n(2, 2.3), stretch: 4.6, curl: n(0.3, 0.62), tint: 0 },
        { shape: 'drop', on: 0, at: 1, tilt: 86, size: 0.86, stretch: 1.55, tint: 0 },
        { shape: 'eye', on: 2, count: 2, at: 0.5, turn: 78, tilt: 14, size: 0.24, tint: 2, glow: 0.9 },
        { shape: of([second === 'ring' ? 'petal' : second, 'petal', 'spire']), on: 0, count: i(9, 12), along: true, at: 0.04, turn: 0, tilt: -14, size: 0.72, stretch: 1.5, tint: 1, glow: 0.25 },
        { shape: 'horn', on: 2, count: 2, at: 0.3, turn: 78, tilt: -44, size: winged ? 0.72 : 0.42, stretch: 4, curl: 0.4, tint: 2, glow: 0.3 },
        winged ? { shape: 'wing', on: 0, count: 2, at: 0.42, turn: 90, tilt: -16, size: 1.75, stretch: 1.4, tint: 1, glow: 0.18 } : { shape: limb === 'shard' ? 'spire' : limb, on: 1, count: i(3, 5), at: 0.93, tilt: 30, size: 0.75, stretch: 2.4, curl: 0.3, tint: 2, glow: 0.45 },
        { shape: 'tendril', on: 2, count: 2, at: 0.86, turn: 90, tilt: -10, size: 0.8, stretch: 5, curl: -0.4, tint: 2, glow: 0.5 },
      ];
    },
    strider: () => {
      const kind = cut === 'horned' || cut === 'eared' || cut === 'tall' || cut === 'heavy' ? cut : of(['horned', 'eared', 'tall', 'heavy'] as const), heavy = kind === 'heavy', tall = kind === 'tall', leg = heavy ? 0.72 : tall ? 1.05 : n(0.78, 0.92), girth = heavy ? 1.5 : 1.12, gear = second === 'ring' || second === 'bell' || second === 'orb' ? 'petal' : second;
      return [
        { shape: 'orb', size: girth * n(1.06, 1.18), stretch: heavy ? 1.55 : n(1.9, 2.3), tilt: heavy ? 4 : n(4, 12), tint: 0 },
        { shape: heavy ? 'trunk' : 'horn', on: 0, count: 2, along: true, at: 0.14, turn: 150, tilt: -2, size: leg, stretch: heavy ? 2.8 : 4.6, curl: -0.08, tint: heavy ? 0 : 1 },
        { shape: heavy ? 'trunk' : 'horn', on: 0, count: 2, along: true, at: 0.14, turn: -150, tilt: -2, size: leg, stretch: heavy ? 2.8 : 4.6, curl: -0.08, tint: heavy ? 0 : 1 },
        { shape: 'trunk', on: 0, at: 0.88, turn: 0, tilt: heavy ? 58 : n(24, 38), size: tall ? 0.92 : heavy ? 0.7 : 0.66, stretch: tall ? 4.6 : heavy ? 1.6 : 2.6, curl: -0.1, tint: 0 },
        { shape: 'drop', on: 3, at: 0.94, turn: 180, tilt: 22, size: heavy ? 0.78 : 0.58, stretch: heavy ? 1.3 : 1.7, tint: 0 },
        { shape: 'eye', on: 4, count: 2, at: 0.5, turn: 80, tilt: 14, size: heavy ? 0.17 : 0.18, tint: 2, glow: 0.9 },
        kind === 'horned' ? { shape: 'horn', on: 4, count: 2, at: 0.34, turn: 82, tilt: -26, size: n(0.72, 0.92), stretch: 4.8, curl: n(0.4, 0.56), tint: 2, glow: 0.15 } : { shape: heavy ? 'petal' : 'leaf', on: 4, count: 2, at: 0.36, turn: 62, tilt: -22, size: heavy ? 0.62 : 0.46, stretch: heavy ? 1.1 : 1.9, curl: 0.4, tint: 1, glow: 0.1 },
        kind === 'horned' ? { shape: gear === 'shard' ? 'shard' : gear === 'horn' || gear === 'spire' ? 'horn' : gear, on: 6, count: 4, along: true, at: 0.3, turn: 0, tilt: 28, size: 0.32, stretch: 2.4, curl: 0.3, tint: 2, glow: 0.4 } : { shape: heavy ? 'trunk' : gear, on: heavy ? 4 : 3, count: heavy ? 1 : i(4, 6), along: !heavy, at: heavy ? 0.8 : 0.12, turn: 0, tilt: heavy ? 80 : -24, size: heavy ? 0.62 : 0.42, stretch: heavy ? 4 : 1.7, curl: heavy ? -0.5 : 0.2, tint: heavy ? 0 : 2, glow: heavy ? 0 : 0.3 },
        { shape: tall || heavy ? 'tendril' : of(['frond', 'drop', 'ribbon']), on: 0, at: 0.05, turn: 0, tilt: -52, size: tall || heavy ? 0.6 : 0.82, stretch: 2.8, curl: -0.4, tint: 1, glow: 0.25 },
      ];
    },
    moth: () => [
      { shape: 'drop', size: 0.75, stretch: 2.1, tilt: n(35, 62), tint: 0 },
      { shape: 'wing', on: 0, count: 1, at: 0.7, turn: 90, tilt: 24, size: n(2, 2.4), stretch: 1.3, curl: 0.2, tint: 1, glow: 0.22 },
      { shape: 'wing', on: 0, count: 1, at: 0.7, turn: -90, tilt: 24, size: n(2, 2.4), stretch: 1.3, curl: -0.2, tint: 1, glow: 0.22 },
      { shape: 'wing', on: 0, count: 1, at: 0.42, turn: 90, tilt: -22, size: 1.55, stretch: 1.5, tint: 2, glow: 0.3 },
      { shape: 'wing', on: 0, count: 1, at: 0.42, turn: -90, tilt: -22, size: 1.55, stretch: 1.5, tint: 2, glow: 0.3 },
      { shape: of(['frond', 'tendril', 'horn']), on: 0, count: 2, at: 0.98, turn: 70, tilt: 48, size: 1, stretch: 3, curl: 0.5, tint: 2, glow: 0.4 },
      { shape: 'ribbon', on: 0, count: i(2, 3), at: 0.02, tilt: -72, size: 2, stretch: 5, curl: 0.4, tint: 2, glow: 0.35 },
      { shape: 'eye', on: 0, count: 2, at: 0.9, turn: 90, tilt: 30, size: 0.22, tint: 2, glow: 0.8 },
    ],
    bloom: () => [
      { shape: 'trunk', size: 0.6, stretch: n(3.6, 5), curl: n(-0.45, 0.45), tint: 0 },
      { shape: second === 'shard' ? 'shard' : 'petal', on: 0, count: i(7, 9), at: 1, tilt: n(6, 18), size: n(1.3, 1.6), stretch: 1.7, curl: -0.4, tint: 1, glow: 0.12 },
      { shape: crown === 'ring' ? 'petal' : crown, on: 0, count: i(6, 8), at: 1, tilt: n(36, 48), turn: 22, size: 1.05, stretch: 1.6, curl: -0.25, tint: 2, glow: 0.25 },
      { shape: 'lantern', on: 0, at: 1, tilt: 90, size: 0.5, tint: 2, glow: 1 },
      { shape: 'tendril', on: 0, count: i(6, 10), at: 1, tilt: 64, size: 0.9, stretch: 4, curl: 0.25, tint: 2, glow: 0.7 },
      { shape: of(['leaf', 'frond']), on: 0, count: i(3, 5), at: 0.2, tilt: 26, size: 1.15, stretch: 2, curl: 0.45, tint: 0 },
    ],
    spire: () => [
      { shape: of(['shard', 'spire']), size: 1.2, stretch: n(3.2, 4.6), tint: 0, glow: 0.12 },
      { shape: 'shard', on: -1, count: i(5, 7), at: 0, tilt: n(46, 62), size: n(1.1, 1.5), stretch: 2.6, tint: 1, glow: 0.18 },
      { shape: of(['shard', 'spire']), on: -1, count: i(5, 8), at: 0, turn: 24, tilt: n(16, 32), size: 0.85, stretch: 2.2, tint: 2, glow: 0.3 },
      { shape: second, on: 0, count: i(4, 6), at: 0.62, tilt: 38, size: 0.6, stretch: 1.6, tint: 2, glow: 0.35 },
      { shape: 'ring', on: 0, at: 0.8, tilt: 90, size: n(1.6, 2.2), stretch: 1, tint: 2, glow: 0.8 },
    ],
    shell: () => [
      { shape: 'shell', size: 1.75, stretch: n(0.9, 1.25), tint: 0 },
      { shape: 'tendril', on: 0, count: i(6, 9), at: 0.08, tilt: -6, size: 1.35, stretch: 3.4, curl: 0.7, tint: 1, glow: 0.3 },
      { shape: 'tendril', on: 0, count: 2, at: 0.28, turn: 70, tilt: 42, size: 1.15, stretch: 4.4, curl: 0.25, tint: 1 },
      { shape: 'eye', on: 2, at: 1, tilt: 90, size: 0.36, tint: 2, glow: 0.9 },
      { shape: second, on: 0, count: i(5, 9), at: 0.7, tilt: 40, size: 0.55, stretch: 1.6, tint: 2, glow: 0.3 },
    ],
    choir: () => [
      { shape: 'orb', size: 1.25, stretch: 0.5, tint: 0 },
      { shape: 'trunk', on: 0, count: i(6, 8), at: 0.72, tilt: n(58, 70), size: 0.85, stretch: 4.6, curl: 0.35, tint: 0 },
      { shape: 'trunk', on: 0, count: i(3, 5), at: 0.9, turn: 30, tilt: 82, size: 1.2, stretch: 5, curl: -0.25, tint: 0 },
      { shape: of(['bell', 'petal', second === 'ring' ? 'bell' : second]), on: 1, count: 1, at: 1, tilt: 90, size: 0.85, stretch: 0.8, tint: 1, glow: 0.3 },
      { shape: 'bell', on: 2, count: 1, at: 1, tilt: 90, size: 1.15, stretch: 0.7, tint: 2, glow: 0.4 },
      { shape: 'lantern', on: 1, count: 1, at: 1, tilt: -60, size: 0.26, tint: 2, glow: 1 },
    ],
    whale: () => [
      { shape: 'drop', size: 1.9, stretch: n(2.1, 2.7), tilt: n(6, 20), tint: 0 },
      { shape: 'wing', on: 0, count: 2, at: 0.6, turn: 90, tilt: -14, size: 1.9, stretch: 1.7, curl: 0.3, tint: 1, glow: 0.1 },
      { shape: 'petal', on: 0, count: 2, at: 0.01, turn: 90, tilt: -52, size: 1.45, stretch: 1.6, curl: 0.4, tint: 1, glow: 0.1 },
      { shape: second === 'ring' ? 'petal' : second, on: 0, count: i(7, 10), along: true, at: 0.22, turn: 0, tilt: 16, size: 0.8, stretch: 1.6, tint: 2, glow: 0.35 },
      { shape: 'eye', on: 0, count: 2, at: 0.82, turn: 98, tilt: 8, size: 0.24, tint: 2, glow: 0.9 },
      { shape: 'tendril', on: 0, count: i(3, 5), along: true, at: 0.62, turn: 180, tilt: -30, size: 1.3, stretch: 4, curl: 0.4, tint: 2, glow: 0.35 },
      { shape: 'lantern', on: 0, count: 4, along: true, at: 0.3, turn: 125, tilt: 0, size: 0.17, tint: 2, glow: 1 },
    ],
    wisp: () => [
      { shape: 'lantern', size: 1, stretch: 1.1, tint: 2, glow: 1 },
      { shape: of(['drop', 'petal', crown === 'ring' ? 'drop' : crown]), on: 0, count: i(5, 7), at: 0.4, tilt: n(48, 66), size: 1.35, stretch: 2.1, curl: -0.35, tint: 1, glow: 0.45 },
      { shape: 'ring', on: 0, at: 0.5, tilt: 90, size: n(2, 2.4), stretch: 1, tint: 2, glow: 0.8 },
      { shape: 'ring', on: 0, at: 0.5, tilt: n(20, 50), size: n(1.4, 1.8), stretch: 1, tint: 1, glow: 0.6 },
      { shape: 'ribbon', on: 0, count: i(3, 5), at: 0.05, tilt: -76, size: 2.1, stretch: 5, curl: 0.5, tint: 1, glow: 0.45 },
    ],
    crawler: () => cut === 'domed' ? [
      { shape: 'bell', size: n(1.75, 1.95), stretch: n(0.62, 0.8), tilt: 90, tint: 1, glow: 0.05 },
      { shape: 'orb', on: -1, at: 0.42, size: 1.55, stretch: 0.42, tilt: 90, tint: 0 },
      { shape: 'trunk', on: 1, count: 4, at: 0.36, turn: 45, tilt: -40, size: n(0.62, 0.72), stretch: 2.1, curl: -0.12, tint: 0 },
      { shape: 'trunk', on: 1, at: 0.56, turn: 0, tilt: 24, size: 0.62, stretch: n(2.6, 3.4), curl: 0.16, tint: 0 },
      { shape: 'drop', on: 3, at: 0.92, turn: 180, tilt: 46, size: 0.66, stretch: 1.35, tint: 0 },
      { shape: 'eye', on: 4, count: 2, at: 0.52, turn: 78, tilt: 14, size: 0.19, tint: 2, glow: 0.9 },
      { shape: 'horn', on: 1, at: 0.5, turn: 180, tilt: -6, size: 0.6, stretch: 3, curl: 0.3, tint: 0 },
      { shape: second === 'ring' || second === 'wing' ? 'petal' : second, on: 0, count: i(6, 8), at: 0.5, tilt: 26, size: 0.46, stretch: 1.2, tint: 2, glow: 0.25 },
    ] : [
      { shape: 'trunk', size: 1.5, stretch: n(2, 2.7), curl: n(0.15, 0.4), tilt: 8, tint: 0 },
      { shape: of(['petal', 'shell', 'leaf', 'shard']), on: 0, count: i(7, 9), along: true, at: 0.05, turn: 0, tilt: 28, size: 1.05, stretch: 1.1, tint: 1, glow: 0.12 },
      { shape: 'horn', on: 0, count: i(5, 7), along: true, at: 0.08, turn: 82, tilt: -8, size: 1.15, stretch: 4, curl: -0.6, tint: 0 },
      { shape: 'horn', on: 0, count: i(5, 7), along: true, at: 0.08, turn: -82, tilt: -8, size: 1.15, stretch: 4, curl: -0.6, tint: 0 },
      { shape: 'orb', on: 0, at: 1, tilt: 88, size: 0.85, tint: 1 },
      { shape: 'eye', on: 4, count: i(2, 4), at: 0.65, turn: 60, tilt: 30, size: 0.28, tint: 2, glow: 0.9 },
      { shape: of(['horn', 'frond', 'spire']), on: 4, count: 2, at: 0.75, turn: 80, tilt: 55, size: 0.95, stretch: 2.8, curl: 0.45, tint: 2, glow: 0.3 },
    ],
    beacon: () => [
      { shape: 'trunk', size: 1.1, stretch: 4.8, curl: n(-0.12, 0.12), tint: 0 },
      { shape: 'lantern', on: 0, at: 1, tilt: 90, size: 1, tint: 2, glow: 1 },
      { shape: crown === 'ring' ? 'petal' : crown, on: 0, count: i(5, 7), at: 0.97, tilt: 30, size: 0.95, stretch: 1.6, curl: -0.4, tint: 1 },
      { shape: 'ring', on: 0, at: 0.7, tilt: 90, size: 1, stretch: 1, tint: 1, glow: 0.2 },
      { shape: 'horn', on: 0, count: 6, at: 0.02, tilt: 18, size: 0.95, stretch: 1.7, tint: 0 },
    ],
    arch: () => [
      { shape: 'trunk', size: 1.5, stretch: 5, curl: 1, tilt: 80, tint: 0 },
      { shape: second, on: 0, count: i(8, 12), along: true, at: 0.1, turn: 180, tilt: 20, size: 0.5, stretch: 1.4, tint: 1, glow: 0.15 },
      { shape: 'lantern', on: 0, count: i(3, 5), along: true, at: 0.35, turn: 0, tilt: -10, size: 0.32, tint: 2, glow: 1 },
    ],
    bell: () => [
      { shape: 'trunk', size: 0.8, stretch: 5, curl: 0.55, tint: 0 },
      { shape: 'bell', on: 0, at: 1, tilt: -90, size: 1.6, stretch: 1.1, tint: 1, glow: 0.15 },
      { shape: 'lantern', on: 1, at: 0, tilt: -90, size: 0.42, tint: 2, glow: 1 },
      { shape: 'ring', on: 0, at: 0.9, tilt: 90, size: 1.2, tint: 2, glow: 0.7 },
      { shape: 'horn', on: 0, count: 5, at: 0.02, tilt: 14, size: 0.9, stretch: 2, tint: 0 },
    ],
    well: () => [
      { shape: 'ring', size: 2.2, stretch: 2, tint: 0 },
      { shape: 'shard', on: -1, count: i(8, 11), at: 0, tilt: 62, size: 1.2, stretch: 1.8, tint: 0 },
      { shape: 'orb', on: -1, at: 0.1, tilt: 90, size: 1.35, stretch: 0.4, tint: 2, glow: 0.9 },
      { shape: 'drop', on: -1, count: i(4, 6), at: 0.8, tilt: 72, size: 0.42, stretch: 1.6, tint: 2, glow: 0.8 },
    ],
    nest: () => [
      { shape: 'orb', size: 1.2, stretch: 0.45, tint: 0 },
      { shape: 'tendril', on: 0, count: 12, at: 0.45, tilt: 22, size: 1.8, stretch: 4, curl: 0.95, tint: 0 },
      { shape: limb, on: 0, count: i(8, 11), at: 0.5, turn: 15, tilt: 36, size: 1.4, stretch: 2.6, curl: 0.6, tint: 1 },
      { shape: 'orb', on: 0, count: i(3, 4), at: 0.95, tilt: 40, size: 0.62, stretch: 1.3, tint: 2, glow: 0.7 },
    ],
    obelisk: () => [
      { shape: 'shard', size: 1.35, stretch: 4.6, tint: 0 },
      { shape: 'ring', on: 0, at: 0.62, tilt: 90, size: 1.9, stretch: 1, tint: 2, glow: 0.9 },
      { shape: 'ring', on: 0, at: 0.8, tilt: 64, size: 1.4, stretch: 1, tint: 1, glow: 0.6 },
      { shape: 'shard', on: -1, count: i(5, 8), at: 0, tilt: 40, size: 0.85, stretch: 1.6, tint: 1 },
      { shape: 'eye', on: 0, count: i(1, 3), at: 0.62, tilt: 0, size: 0.38, tint: 2, glow: 1 },
    ],
  };
  const parts = plans[form](); void e2;
  return fit(parts as Part[]);
}

/** Long bodies carry things on their backs; upright ones hold them near the top. */
const BACK: Partial<Record<Form | ObjectForm, number>> = { strider: 0, serpent: 180, moth: 0, whale: 0, crawler: 0, arch: 180 };
/** "A deer with a forest on its back": the second thing named in a wish grows on the first as a real part of the body. */
export function carry(body: Part[], form: Form | ObjectForm, what: Form, seed: number, cut: Cut | null = null): P[] {
  const parts = body.slice(0, 9);
  const r = mulberry(seed ^ 0x2c1b), n = (a: number, b: number) => a + r() * (b - a), long = cut === 'domed' ? undefined : BACK[form], at = parts.length, big = form === 'whale' || form === 'shell' ? 1.25 : 1;
  const root = (p: P, count: number): P => (long === undefined ? { ...p, on: 0, count, at: 0.88, tilt: n(46, 62), turn: n(0, 60) } : { ...p, on: 0, count, along: count > 1, at: count > 1 ? 0.3 : 0.55, turn: long, tilt: 6 }), k = (v: number) => v * big;
  const plans: Record<Form, () => P[]> = {
    tree: () => [root({ shape: 'trunk', size: k(0.7), stretch: 3.4, curl: n(-0.2, 0.2), tint: 0 }, 4), { shape: 'leaf', on: at, count: 7, at: 0.94, tilt: n(22, 46), size: k(0.85), stretch: 1.5, curl: 0.35, tint: 1, glow: 0.12 }, { shape: 'lantern', on: at, count: 1, at: 0.62, tilt: -50, size: 0.2, tint: 2, glow: 1 }],
    bloom: () => [root({ shape: 'tendril', size: k(0.9), stretch: 4, tint: 0 }, 4), { shape: 'petal', on: at, count: 6, at: 1, tilt: 24, size: k(0.62), stretch: 1.5, curl: -0.3, tint: 1, glow: 0.15 }, { shape: 'lantern', on: at, at: 1, tilt: 90, size: 0.22, tint: 2, glow: 1 }],
    medusa: () => [root({ shape: 'tendril', size: k(1.1), stretch: 5, tint: 1, glow: 0.3 }, 3), { shape: 'bell', on: at, at: 1, tilt: 90, size: k(0.95), stretch: 0.8, tint: 1, glow: 0.35 }, { shape: 'ribbon', on: at + 1, count: 4, at: 0.05, tilt: -80, size: 0.8, stretch: 4, curl: 0.3, tint: 2, glow: 0.35 }],
    serpent: () => [root({ shape: 'trunk', size: k(0.62), stretch: 5, curl: 0.95, tint: 0 }, 2), { shape: 'drop', on: at, at: 1, tilt: 90, size: 0.5, stretch: 1.3, tint: 0 }, { shape: 'eye', on: at + 1, count: 2, at: 0.55, turn: 90, tilt: 12, size: 0.17, tint: 2, glow: 0.9 }],
    strider: () => [{ shape: 'horn', on: 0, count: 2, at: 0.95, turn: 62, tilt: 44, size: k(1.45), stretch: 5, curl: 0.35, tint: 1 }, { shape: 'horn', on: at, count: 3, along: true, at: 0.35, turn: 0, tilt: 34, size: 0.7, stretch: 4, curl: 0.4, tint: 1 }, { shape: 'lantern', on: at + 1, at: 1, tilt: 90, size: 0.12, tint: 2, glow: 1 }],
    moth: () => [{ shape: 'wing', on: 0, count: 1, at: 0.62, turn: 78, tilt: 34, size: k(2), stretch: 1.4, curl: 0.2, tint: 1, glow: 0.25 }, { shape: 'wing', on: 0, count: 1, at: 0.62, turn: -78, tilt: 34, size: k(2), stretch: 1.4, curl: -0.2, tint: 1, glow: 0.25 }],
    spire: () => [root({ shape: 'shard', size: k(1.05), stretch: 2.8, tint: 2, glow: 0.35 }, 5), { shape: 'shard', on: at, count: 2, at: 0.1, tilt: 48, size: k(0.6), stretch: 2.4, tint: 1, glow: 0.25 }],
    shell: () => [root({ shape: 'shell', size: k(1.35), stretch: 1, tint: 1, glow: 0.08 }, 1)],
    choir: () => [root({ shape: 'trunk', size: k(0.6), stretch: 3.6, curl: n(-0.3, 0.3), tint: 0 }, 5), { shape: 'bell', on: at, at: 1, tilt: 90, size: k(0.78), stretch: 0.7, tint: 1, glow: 0.35 }, { shape: 'lantern', on: at, at: 0.9, tilt: -60, size: 0.15, tint: 2, glow: 1 }],
    whale: () => [{ shape: 'wing', on: 0, count: 2, at: 0.45, turn: 90, tilt: -10, size: k(1.5), stretch: 1.7, curl: 0.3, tint: 1, glow: 0.12 }, { shape: 'petal', on: 0, count: 2, at: 0.02, turn: 90, tilt: -50, size: k(1.1), stretch: 1.7, curl: 0.4, tint: 1, glow: 0.12 }],
    wisp: () => [root({ shape: 'tendril', size: k(0.95), stretch: 5, curl: 0.3, tint: 0 }, 5), { shape: 'lantern', on: at, at: 1, tilt: 90, size: k(0.42), tint: 2, glow: 1 }, { shape: 'petal', on: at, count: 4, at: 0.96, tilt: 52, size: 0.38, stretch: 2, curl: -0.3, tint: 2, glow: 0.6 }],
    crawler: () => [root({ shape: 'shell', size: k(0.8), stretch: 0.7, tint: 0 }, 4), { shape: 'horn', on: at, count: 2, at: 0.5, turn: 90, tilt: 20, size: 0.6, stretch: 3, curl: -0.4, tint: 1 }],
  };
  return [...parts, ...plans[what]()];
}
