import * as THREE from 'three';
import type { LocationId } from '../../domain/types.ts';
import { Kit, clay, col, mix, rng, type V3 } from './kit.ts';

/** Where people stand in each place. Buildings sit behind these. */
export const PLACE: Record<LocationId, { x: number; z: number; r: number }> = {
  home: { x: -8.3, z: -3.7, r: 1.9 }, square: { x: 0, z: 0.5, r: 2.9 }, cafe: { x: 8.3, z: -1.7, r: 2.1 }, garden: { x: -5.7, z: 6.4, r: 2.2 }, woods: { x: 7.6, z: 7.5, r: 2.0 },
};
const ROADS: [LocationId, LocationId, [number, number][]][] = [
  ['home', 'square', [[-6.1, -2.2], [-3.1, -1.1]]], ['square', 'cafe', [[3.2, -0.2], [5.9, -1.3]]], ['square', 'garden', [[-1.3, 3.1], [-3.2, 5.2]]], ['garden', 'woods', [[-2.1, 7.9], [2.7, 8.3]]],
];
export const roads = new Map<string, THREE.CatmullRomCurve3>();
for (const [a, b, via] of ROADS) {
  const p = [[PLACE[a].x, PLACE[a].z], ...via, [PLACE[b].x, PLACE[b].z]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  roads.set(`${a}>${b}`, new THREE.CatmullRomCurve3(p)); roads.set(`${b}>${a}`, new THREE.CatmullRomCurve3([...p].reverse()));
}
export const POND = { x: 4.1, z: 3.7, rx: 2.05, rz: 1.55 };
const C = { x: 0.2, z: 1.1 }, HILL = { x: -10.2, z: -7.0 };
const wob = (a: number) => 1 + 0.045 * Math.sin(a * 3 + 0.6) + 0.03 * Math.sin(a * 5 + 2) + 0.018 * Math.sin(a * 9 + 1);
export const rim = (a: number, inset = 0): [number, number] => { const k = wob(a), c = Math.cos(a), s = Math.sin(a), e = 0.86; return [C.x + Math.sign(c) * Math.abs(c) ** e * (15.6 - inset) * k, C.z + Math.sign(s) * Math.abs(s) ** e * (12.2 - inset) * k]; };
export function height(x: number, z: number) {
  const g = (cx: number, cz: number, r: number, h: number) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
  const pond = Math.max(0, 1 - ((x - POND.x) / (POND.rx + 0.25)) ** 2 - ((z - POND.z) / (POND.rz + 0.25)) ** 2);
  return g(HILL.x, HILL.z, 3.4, 1.7) + g(11, 10, 3, 0.5) + g(-12, 5, 2.6, 0.35) + 0.05 * Math.sin(x * 0.9) * Math.cos(z * 0.8) - Math.min(0.42, pond * 0.9);
}

const W = { x0: -18, z0: -14, w: 37, h: 31 };
/**
 * Smaller copies for distant ground, made here instead of by the driver. With a GPU-backed canvas 5 of 85 uploads
 * came back with black copies (Edge, Intel UHD), so the far half of the town, or all of it in a small frame, turned black.
 */
function shrink(from: HTMLCanvasElement) {
  const all = [from]; for (let s = from; s.width > 1 || s.height > 1; ) { const d = document.createElement('canvas'); d.width = Math.max(1, s.width >> 1); d.height = Math.max(1, s.height >> 1); d.getContext('2d', { willReadFrequently: true })!.drawImage(s, 0, 0, d.width, d.height); all.push(d); s = d; } return all;
}
/** The ground is one painting: washes, brush strokes, worn paths and hand-laid cobbles. */
function paint(size: number) {
  const cv = document.createElement('canvas'); cv.width = size; cv.height = Math.round(size * W.h / W.w); const c = cv.getContext('2d', { willReadFrequently: true })!, k = size / W.w, f = rng(20261225);
  c.setTransform(k, 0, 0, k, -W.x0 * k, -W.z0 * k); c.fillStyle = '#aec28c'; c.fillRect(W.x0, W.z0, W.w, W.h);
  const wash = (x: number, z: number, r: number, color: string, a: number) => { const g = c.createRadialGradient(x, z, 0, x, z, r), q = col(color); const s = `${q.r * 0}`; void s; const h = `#${q.getHexString()}`; g.addColorStop(0, h + Math.round(a * 255).toString(16).padStart(2, '0')); g.addColorStop(1, h + '00'); c.fillStyle = g; c.fillRect(x - r, z - r, r * 2, r * 2); };
  for (let i = 0; i < 260; i++) wash(W.x0 + f() * W.w, W.z0 + f() * W.h, 1 + f() * 3, ['#c3d09a', '#98b27e', '#b9c987', '#9dba93', '#cfd4a0'][(f() * 5) | 0], 0.35);
  for (let i = 0; i < 26; i++) wash(8 + (f() - 0.4) * 9, 9 + (f() - 0.5) * 7, 1.6 + f() * 2, ['#7f9b6b', '#8a9a63', '#74906e'][(f() * 3) | 0], 0.5);
  for (let i = 0; i < 14; i++) wash(-6.5 + (f() - 0.5) * 7, 6.5 + (f() - 0.5) * 5, 1 + f() * 1.5, '#d3d59a', 0.45);
  c.lineCap = 'round'; for (let i = 0; i < 15000; i++) { const x = W.x0 + f() * W.w, z = W.z0 + f() * W.h, a = -1.2 - f() * 0.8, l = 0.08 + f() * 0.2; c.strokeStyle = ['#86a06c', '#cbd9a2', '#9db67c', '#d9dfae'][(f() * 4) | 0] + '66'; c.lineWidth = 0.02 + f() * 0.03; c.beginPath(); c.moveTo(x, z); c.lineTo(x + Math.cos(a) * l, z + Math.sin(a) * l); c.stroke(); }
  const line = (curve: THREE.Curve<THREE.Vector3>, w: number, color: string, jitter: number) => { c.fillStyle = color; for (const p of curve.getPoints(150)) { c.beginPath(); c.ellipse(p.x + (f() - 0.5) * jitter, p.z + (f() - 0.5) * jitter, w * (0.92 + f() * 0.16), w * 0.86, f(), 0, 7); c.fill(); } };
  const yard = (x: number, z: number, rx: number, rz: number, color: string) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI * 2, q = 1 + 0.05 * Math.sin(a * 5 + x) + 0.03 * Math.sin(a * 11); c.lineTo(x + Math.cos(a) * rx * q, z + Math.sin(a) * rz * q); } c.fill(); };
  const each = [...roads].filter((_, i) => i % 2 === 0).map(([, v]) => v);
  for (const r of each) line(r, 0.78, '#93a16b55', 0.14); yard(PLACE.home.x, PLACE.home.z, 2.4, 1.6, '#93a16b66'); yard(PLACE.woods.x, PLACE.woods.z, 2.5, 1.75, '#7f8a5a66'); yard(PLACE.garden.x, PLACE.garden.z, 2.75, 1.85, '#93a16b55');
  for (const r of each) line(r, 0.62, '#d8c596', 0.1); yard(PLACE.home.x, PLACE.home.z, 2.2, 1.42, '#d8c596'); yard(PLACE.woods.x, PLACE.woods.z, 2.3, 1.58, '#c4b083'); yard(PLACE.garden.x, PLACE.garden.z, 2.55, 1.68, '#d8c596');
  for (const r of each) line(r, 0.47, '#ecdcb5', 0.12); yard(PLACE.home.x, PLACE.home.z, 1.95, 1.2, '#ecdcb5'); yard(PLACE.woods.x, PLACE.woods.z, 2.0, 1.34, '#d6c496'); yard(PLACE.garden.x, PLACE.garden.z, 2.3, 1.45, '#e9dab2');
  for (let i = 0; i < 900; i++) { const r = each[(f() * each.length) | 0], p = r.getPoint(f()); c.fillStyle = f() > 0.5 ? '#c9b48688' : '#fbf1d6aa'; c.beginPath(); c.ellipse(p.x + (f() - 0.5) * 0.9, p.z + (f() - 0.5) * 0.9, 0.03 + f() * 0.05, 0.02 + f() * 0.03, f() * 3, 0, 7); c.fill(); }
  for (let i = 0; i < 520; i++) { const a = f() * 6.3, q = 1.6 + f() * 1.3; c.fillStyle = ['#b98a55', '#d9a35f', '#8e8a55', '#c97b52'][(f() * 4) | 0] + 'aa'; c.beginPath(); c.ellipse(PLACE.woods.x + Math.cos(a) * q * 1.7, PLACE.woods.z + Math.sin(a) * q * 1.15, 0.07, 0.035, f() * 3, 0, 7); c.fill(); }
  // The square: rings of cobbles around the lamp post.
  yard(0, 0.4, 4.0, 3.35, '#c9b88f'); yard(0, 0.4, 3.8, 3.16, '#d3c29b');
  for (let ring = 0; ring < 10; ring++) { const rr = 0.32 + ring * 0.37, n = Math.max(5, Math.round((rr * 6.28) / 0.46)); for (let i = 0; i < n; i++) { const a = ((i + (ring % 2) * 0.5) / n) * 6.283, q = f(); c.save(); c.translate(Math.cos(a) * rr, 0.4 + Math.sin(a) * rr * 0.84); c.rotate(Math.atan2(Math.sin(a) * 0.84, Math.cos(a)) + Math.PI / 2); c.fillStyle = mix(q > 0.86 ? '#d9b9a0' : q > 0.7 ? '#c3cbb8' : '#eee0c0', '#d6c5a2', f() * 0.7); c.beginPath(); c.roundRect(-0.205, -0.15, 0.4, 0.3, 0.09); c.fill(); c.restore(); } }
  // Pond bank.
  c.fillStyle = '#cdbd8b'; yard(POND.x, POND.z, POND.rx + 0.42, POND.rz + 0.36, '#c9ba88'); yard(POND.x, POND.z, POND.rx + 0.2, POND.rz + 0.16, '#a99f74'); yard(POND.x, POND.z, POND.rx, POND.rz, '#5d8590');
  // Café terrace: planks laid slightly out of true.
  c.save(); c.translate(PLACE.cafe.x + 0.15, PLACE.cafe.z); c.rotate(-0.12); c.fillStyle = '#a77f57'; c.beginPath(); c.roundRect(-2.95, -1.55, 5.9, 3.0, 0.2); c.fill(); for (let i = 0; i < 15; i++) { c.fillStyle = mix('#d5ab7a', '#c0946a', f()); c.beginPath(); c.roundRect(-2.85 + i * 0.383, -1.47 + f() * 0.05, 0.35, 2.82, 0.05); c.fill(); } c.restore();
  for (let i = 0; i < 900; i++) { const x = W.x0 + f() * W.w, z = W.z0 + f() * W.h; if (each.some((r) => r.getPoints(14).some((p) => Math.hypot(p.x - x, p.z - z) < 1)) || Math.hypot(x, z) < 4.3) continue; c.fillStyle = ['#f6e7b4', '#e9b7a0', '#ffffff', '#d9b6cf', '#f2c879'][(f() * 5) | 0]; c.beginPath(); c.arc(x, z, 0.035 + f() * 0.03, 0, 7); c.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = false; t.mipmaps = shrink(cv); return t;
}
export function buildLand(size = 2048) {
  const g = new THREE.Group(), rings = 64, seg = 176, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= seg; j++) { const t = i / rings, a = (j / seg) * Math.PI * 2, [ex, ez] = rim(a), x = C.x + (ex - C.x) * t, z = C.z + (ez - C.z) * t, lip = t > 0.97 ? -0.22 * ((t - 0.97) / 0.03) ** 2 : 0; pos.push(x, height(x, z) * Math.min(1, (1 - t) * 9) + lip, z); uv.push((x - W.x0) / W.w, 1 - (z - W.z0) / W.h); }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  const top = new THREE.Mesh(geo, clay({ map: paint(size), grain: 0.14 })); top.receiveShadow = true; g.add(top);
  // Layered card under the turf, each sheet cut by a slightly different hand.
  const sheets: [number, number, number, string][] = [[-0.2, -0.62, -0.02, '#8ba36f'], [-0.6, -1.0, 0.16, '#d9bd88'], [-0.98, -1.3, 0.06, '#c49f6f'], [-1.28, -1.75, 0.28, '#a77f5b'], [-1.72, -2.15, 0.5, '#8a674e']], k = new Kit();
  sheets.forEach(([y0, y1, inset, color], n) => {
    const p: number[] = [], at = (a: number): [number, number] => rim(a, inset + 0.05 * Math.sin(a * 13 + n * 2) + 0.03 * Math.sin(a * 29 + n));
    for (let j = 0; j < seg; j++) { const [x0, z0] = at((j / seg) * 6.28319), [x1, z1] = at(((j + 1) / seg) * 6.28319); p.push(x0, y0, z0, x1, y0, z1, x0, y1, z0, x0, y1, z0, x1, y0, z1, x1, y1, z1); const q = 0.86; p.push(x0, y0, z0, C.x + (x0 - C.x) * q, y0, C.z + (z0 - C.z) * q, x1, y0, z1); p.push(x1, y0, z1, C.x + (x0 - C.x) * q, y0, C.z + (z0 - C.z) * q, C.x + (x1 - C.x) * q, y0, C.z + (z1 - C.z) * q); }
    const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); s.computeVertexNormals(); k.add(s, color, { ao: 0.3 });
  });
  g.add(k.mesh(clay({ grain: 0.3 }))); return g;
}
export function buildPond() {
  const s = new THREE.Shape(); for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI * 2, q = 1 + 0.05 * Math.sin(a * 5 + POND.x) + 0.03 * Math.sin(a * 11); s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * (POND.rx + 0.05) * q, -Math.sin(a) * (POND.rz + 0.05) * q); }
  const m = new THREE.MeshStandardMaterial({ color: '#7fa9b5', roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.93 });
  m.onBeforeCompile = (x) => { Object.assign(x.uniforms, shared); x.vertexShader = x.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position.xy;'); x.fragmentShader = x.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;uniform float uTime,uGlow;').replace('#include <color_fragment>', '#include <color_fragment>\nfloat e=length(vP/vec2(2.05,1.55));float w=sin(vP.x*5.+uTime*.7+sin(vP.y*4.+uTime*.5)*1.4)*sin(vP.y*7.-uTime*.6);diffuseColor.rgb=mix(diffuseColor.rgb*.78,diffuseColor.rgb*1.22,smoothstep(.2,1.,e));diffuseColor.rgb+=smoothstep(.82,.98,w)*.16;'); };
  const o = new THREE.Mesh(new THREE.ShapeGeometry(s, 24), m); o.rotation.x = -Math.PI / 2; o.position.set(POND.x, -0.09, POND.z); o.receiveShadow = true; return o;
}
import { uniforms as shared } from './kit.ts';
export type Spot = V3;
/** Stable standing places, a little apart, inside a location. The first is where you stand yourself. */
const SPOTS: Record<LocationId, [number, number][]> = {
  square: [[0.55, 2.35], [-1.55, 1.75], [1.75, 0.75], [-2.35, 0.55], [1.35, -1.35], [-1.35, -0.75], [-0.55, 3.35], [2.55, -0.55], [-3.1, 1.75], [0.6, 0.45]],
  cafe: [[-1.2, 0.85], [0.95, 0.8], [-0.15, -0.4], [2.35, 0.55], [-2.45, 0.25], [1.15, -0.85], [-0.1, 1.5]],
  garden: [[0.45, 0.75], [-1.15, 0.45], [1.45, -0.35], [-0.2, -0.75], [-2.0, -0.3], [2.1, 0.7], [-0.8, 1.35]],
  woods: [[-0.35, 0.75], [-1.65, 0.25], [0.95, 0.35], [0.1, -0.75], [-1.2, -0.7], [1.55, -0.55], [0.5, 1.4]],
  home: [[0.35, 0.6], [-1.15, 0.3], [1.55, 0.1], [0.2, -0.65], [-0.6, 1.1], [-1.9, -0.2]],
};
export function standing(l: LocationId, i: number): [number, number] {
  if (i < SPOTS[l].length) return [PLACE[l].x + SPOTS[l][i][0], PLACE[l].z + SPOTS[l][i][1]];
  const p = PLACE[l]; if (l === 'square') { const a = 0.35 + i * 2.399, r = 1.25 + ((i * 0.618) % 1) * (p.r - 1.2); return [p.x + Math.cos(a) * r, p.z + 0.35 + Math.sin(a) * r * 0.72]; }
  const a = 0.9 + i * 2.399, r = 0.35 + Math.sqrt((i + 0.4) / 9) * (p.r * 0.72); return [p.x + Math.cos(a) * r, p.z + Math.sin(a) * r * 0.6];
}
