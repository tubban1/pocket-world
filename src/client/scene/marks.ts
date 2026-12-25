import * as THREE from 'three';
import type { ChoiceId, OutcomeCode, SpotId, TemplateId } from '../../domain/types.ts';
import { Kit, ball, box, clay, cone, cyl, gable, lathe, lump, paper, torus, tube, type V3 } from './kit.ts';
import { POND, height } from './land.ts';

export interface MarkLook { spot: SpotId; outcome_code: OutcomeCode; ending_id: string; decor: ChoiceId | null }
export const MARK_AT: Record<SpotId, V3> = { square_lantern: [1.12, 4.1, -0.68], pond_candles: [POND.x, 0, POND.z], garden_tree: [-11.1, 2.9, 3.9], garden_hut: [-8.75, 0, 9.35], cafe_mail: [6.95, 0.6, -4.0] };
/** How each ending stays visible in town until the next one takes its place. */
export function markFigure(m: MarkLook) {
  const g = new THREE.Group(), k = new Kit(), glow = new Kit(), at = MARK_AT[m.spot]; let light: { p: V3; size: number } | null = null; const spin: THREE.Object3D[] = [];
  if (m.spot === 'square_lantern') {
    const fixed = m.outcome_code === 'REPAIRED'; glow.add(lump(0.52, 2, 0.02, 18), fixed ? '#ffd693' : '#ffe6a6', { ao: 0 }); for (const [x, y, z, r] of [[0.2, 0.18, 0.44, 0.09], [-0.18, -0.1, 0.46, 0.12], [0.1, -0.26, 0.42, 0.07]]) glow.add(ball(r, 8), fixed ? '#f2b863' : '#f5cf80', { p: [x, y, z], s: [1, 1, 0.3], ao: 0 });
    k.add(cyl(0.16, 0.2, 0.09, 12), '#c99b52', { p: [0, 0.48, 0] }); k.add(torus(0.09, 0.02), '#c99b52', { p: [0, 0.64, 0] }); k.add(cyl(0.12, 0.09, 0.07, 12), '#c99b52', { p: [0, -0.58, 0] }); k.add(cyl(0.012, 0.012, 0.3, 4), '#c65b4f', { p: [0, -0.86, 0] }); k.add(cone(0.05, 0.16, 8), '#c65b4f', { p: [0, -0.98, 0] });
    if (fixed) for (const pts of [[[-0.3, 0.4, 0.2], [-0.1, 0.2, 0.5], [0.12, 0.06, 0.53], [0.2, -0.2, 0.49], [0.34, -0.36, 0.2]], [[-0.1, 0.2, 0.5], [-0.32, 0.02, 0.43]], [[0.12, 0.06, 0.53], [0.36, 0.16, 0.36]]] as V3[][]) k.add(tube(pts, 0.019, 14, 5), '#c98a2f', { ao: 0 });
    light = { p: [0, 0, 0], size: 4.4 };
  } else if (m.spot === 'pond_candles') {
    for (let i = 0; i < 8; i++) { const a = i * 2.4, r = Math.sqrt((i + 0.5) / 8) * 0.8, x = Math.cos(a) * r * POND.rx * 0.86, z = Math.sin(a) * r * POND.rz * 0.84, b = new THREE.Group(), kk = new Kit(), gg = new Kit(); kk.add(paper([[-0.24, 0.12], [0.24, 0.12], [0.13, 0], [-0.13, 0]], 0.2), ['#f7ecd6', '#e8a08a', '#f3c56b', '#dfeaf0'][i % 4]); kk.add(paper([[-0.12, 0.1], [0.12, 0.1], [0, 0.24]], 0.03), '#fff8ea', { p: [0, 0, 0.08] }); kk.add(cyl(0.035, 0.035, 0.15, 7), '#fffaf0', { p: [0, 0.08, 0] }); gg.add(lathe([[0, 0], [0.035, 0.03], [0.03, 0.07], [0, 0.14]], 8), '#ffd27a', { p: [0, 0.24, 0], ao: 0 }); b.add(kk.mesh(clay()), gg.mesh(clay({ glow: true }), false)); b.position.set(x, -0.06, z); b.rotation.y = a; g.add(b); spin.push(b); }
    light = { p: [0, 0.35, 0], size: 4.2 };
  } else if (m.spot === 'garden_tree') {
    k.add(box(1.9, 0.12, 1.5, 0.05), '#b98a5c', { p: [0.35, -0.62, 0.95] }); k.add(box(1.35, 1.0, 1.1, 0.06), '#e2bd86', { p: [0.35, -0.5, 0.85] }); k.at([0.35, -0.02, 0.85]); gable(k, 1.35, 1.1, 0.62, 0.5, '#c8775a', 4, 8, 0.2); k.at([0, 0, 0]); k.add(box(0.36, 0.62, 0.06, 0.12), '#6f9a94', { p: [0.1, -0.5, 1.42] }); glow.add(box(0.3, 0.3, 0.05, 0.03), '#ffd38a', { p: [0.68, -0.15, 1.42], ao: 0 }); for (const x of [0.12, 0.44]) k.add(tube([[x, -0.56, 1.66], [x, -1.7, 1.86], [x, -2.85, 2.05]], 0.022, 8, 5), '#e9dcc0'); for (let i = 0; i < 8; i++) k.add(cyl(0.02, 0.02, 0.36, 5), '#b98a5c', { p: [0.46, -0.85 - i * 0.27, 1.72 + i * 0.046], r: [0, 0, 1.57] }); for (const x of [-0.5, 1.2]) k.add(cyl(0.045, 0.045, 2.3, 6), '#8d6a50', { p: [x, -2.85, 1.5] });
    adorn(k, m.decor, [0.35, -0.62, 0.95], 1.0, 0.8, 0.12); light = { p: [0.68, 0, 1.6], size: 1.8 };
  } else if (m.spot === 'garden_hut') {
    const y = height(at[0], at[2]); k.at([0, y, 0], 0.5); glow.at([0, y, 0], 0.5); k.add(cyl(0.82, 0.88, 0.95, 18), '#d8b878', {}); for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283; k.add(cyl(0.03, 0.035, 0.98, 5), i % 2 ? '#c9a562' : '#e6cc92', { p: [Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86] }); } for (let i = 0; i < 3; i++) k.add(lathe([[0.02, 0.62], [0.5, 0.3], [0.98, -0.06], [0.9, -0.1]], 22), ['#b9934f', '#c9a562', '#d8b878'][i], { p: [0, 0.98 + i * 0.26, 0], s: [1.1 - i * 0.26, 0.9, 1.1 - i * 0.26] }); k.add(box(0.46, 0.7, 0.1, 0.2), '#6d4a38', { p: [0, 0, 0.84] }); glow.add(lathe([[0, 0], [0.13, 0], [0.13, 0.05], [0, 0.05]], 14), '#ffd38a', { p: [0.48, 0.62, 0.72], r: [1.57, 0, -0.5], ao: 0 }); k.at([0, 0, 0]); glow.at([0, 0, 0]);
    adorn(k, m.decor, [0, y, 0], 1.25, 1.05, y); light = { p: [0.5, y + 0.6, 0.8], size: 1.7 };
  } else {
    const home = m.outcome_code === 'DELIVERED'; k.at([0, 0, 0], 0.25); glow.at([0, 0, 0], 0.25); k.add(box(0.9, 0.08, 0.6, 0.04), '#b98a5c', { p: [0, -0.02, 0] }); for (const x of [-0.38, 0.38]) k.add(cyl(0.03, 0.04, 0.6, 6), '#6d4a38', { p: [x, -0.6, 0] });
    if (home) { k.add(box(0.5, 0.36, 0.05, 0.02), '#efdcb8', { p: [-0.12, 0.08, 0], r: [-0.18, 0, 0] }); k.add(box(0.36, 0.24, 0.03, 0.01), '#9dba93', { p: [-0.12, 0.14, 0.035], r: [-0.18, 0, 0], ao: 0 }); k.add(cyl(0.09, 0.07, 0.15, 10), '#b9714f', { p: [0.3, 0.06, 0.05] }); k.add(cyl(0.012, 0.015, 0.2, 5), '#7f9f63', { p: [0.3, 0.2, 0.05], sway: 0.6 }); for (const d of [-1, 1]) k.add(paper([[0, 0], [d * 0.09, 0.04], [d * 0.12, 0.12], [d * 0.02, 0.08]], 0.02, true), '#8fb36f', { p: [0.3, 0.38, 0.05] }); }
    else { k.add(box(0.5, 0.38, 0.4, 0.05), '#d3a873', { p: [-0.1, 0.06, 0] }); k.add(box(0.52, 0.4, 0.06, 0.02), '#c65b4f', { p: [-0.1, 0.055, 0], ao: 0 }); k.add(box(0.06, 0.4, 0.42, 0.02), '#c65b4f', { p: [-0.1, 0.055, 0], ao: 0 }); for (const d of [-1, 1]) k.add(torus(0.08, 0.025, 6.3, 12), '#c65b4f', { p: [-0.1 + d * 0.08, 0.5, 0], r: [0, 0.4 * d, 0.5 * d], ao: 0 }); k.add(cyl(0.05, 0.06, 0.13, 8), '#fffaf0', { p: [0.32, 0.06, 0.05] }); }
    glow.add(lathe([[0, 0], [0.035, 0.03], [0.03, 0.07], [0, 0.14]], 8), '#ffd27a', { p: [home ? 0.1 : 0.32, 0.19, 0.1], ao: 0 }); light = { p: [0.2, 0.3, 0.1], size: 1.6 };
  }
  if (!k.empty) g.add(k.mesh(clay())); if (!glow.empty) g.add(glow.mesh(clay({ glow: true }), false)); g.position.set(at[0], at[1], at[2]); return { group: g, light, spin };
}
function adorn(k: Kit, d: ChoiceId | null, c: V3, rx: number, rz: number, y: number) {
  if (d === 'flags') for (let i = 0; i < 9; i++) { const t = i / 8, x = c[0] - rx + t * rx * 2; k.add(paper([[-0.1, 0], [0.1, 0], [0, -0.22]], 0.015), ['#d9825b', '#d6a55b', '#6c91ad', '#c98aa8'][i % 4], { p: [x, c[1] + 1.32 - Math.sin(t * Math.PI) * 0.22, c[2] + rz * 0.75], sway: -0.8, ao: 0 }); }
  if (d === 'flowers') for (let i = 0; i < 26; i++) { const a = i * 2.399, x = c[0] + Math.cos(a) * rx * 1.02, z = c[2] + Math.sin(a) * rz * 1.02; if (z < c[2] - rz * 0.4) continue; k.add(cyl(0.012, 0.014, 0.2, 4), '#7f9f63', { p: [x, y - (y > 1 ? 0 : 0.02) + (c[1] < 0 ? c[1] + 0.1 - y : 0), z], sway: 0.5 }); k.add(ball(0.07, 6), ['#e98f73', '#f3c56b', '#fff3df', '#c98aa8'][i % 4], { p: [x, (c[1] < 0 ? c[1] + 0.1 : y) + 0.2, z], s: [1, 0.7, 1], sway: 0.2 }); }
}
/** Something that wants attention: a folded letter, a bundle of plans or a parcel, hovering a little. */
export function storyFigure(t: TemplateId) {
  const k = new Kit(), glow = new Kit();
  if (t === 'moon_lantern') { glow.add(paper(Array.from({ length: 14 }, (_, i) => { const a = -1.9 + (i / 13) * 3.8; return [Math.cos(a) * 0.42, Math.sin(a) * 0.42] as [number, number]; }).concat(Array.from({ length: 10 }, (_, i) => { const a = 1.5 - (i / 9) * 3; return [-0.12 + Math.cos(a) * 0.36, Math.sin(a) * 0.34] as [number, number]; })), 0.16), '#ffdf95', { r: [0, 0, 0.4], ao: 0 }); }
  if (t === 'treehouse') { k.add(cyl(0.1, 0.1, 0.8, 10), '#f3e3bd', { p: [0.3, -0.25, 0], r: [0, 0, 0.6] }); k.add(box(0.72, 0.54, 0.03, 0.02), '#7fa3bb', { p: [-0.05, -0.26, 0.06], r: [0, 0, -0.08] }); for (const [a, b, w, h] of [[-0.05, 0.0, 0.34, 0.03], [-0.05, -0.18, 0.34, 0.03], [-0.21, -0.18, 0.03, 0.2], [0.11, -0.18, 0.03, 0.2]]) k.add(box(w, h, 0.02, 0.005), '#fff8ea', { p: [a, b, 0.09], r: [0, 0, -0.08], ao: 0 }); k.add(paper([[-0.23, 0], [0.23, 0], [0, 0.18]], 0.02), '#fff8ea', { p: [-0.04, 0.03, 0.09], r: [0, 0, -0.08], ao: 0 }); }
  if (t === 'mystery_parcel') { k.add(box(0.62, 0.48, 0.46, 0.05), '#d3a873', { p: [0, -0.26, 0] }); k.add(box(0.64, 0.5, 0.07, 0.02), '#5f86a3', { p: [0, -0.27, 0], ao: 0 }); k.add(box(0.07, 0.5, 0.48, 0.02), '#5f86a3', { p: [0, -0.27, 0], ao: 0 }); for (const d of [-1, 1]) k.add(torus(0.1, 0.03, 6.3, 12), '#5f86a3', { p: [d * 0.1, 0.3, 0], r: [0, 0.4 * d, 0.5 * d], ao: 0 }); }
  const g = new THREE.Group(); if (!k.empty) g.add(k.mesh(clay({ local: true }))); if (!glow.empty) g.add(glow.mesh(clay({ glow: true, local: true }))); return g;
}
