import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Everything in town is modelled here in code: soft clay, folded paper and a little brass. */
export type V3 = [number, number, number];
export interface Put { p?: V3; r?: V3; s?: V3 | number; ao?: number; sway?: number; top?: string }
export const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const col = (c: string) => new THREE.Color(c);
export const mix = (a: string, b: string, t: number) => `#${col(a).lerp(col(b), t).getHexString()}`;

/** Collects coloured shapes and fuses them into one mesh, so a whole street costs a single draw call. */
export class Kit {
  private parts: THREE.BufferGeometry[] = []; private frame = new THREE.Matrix4();
  at(p: V3, ry = 0, s = 1) { this.frame.compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s)); return this; }
  add(g: THREE.BufferGeometry, color: string, o: Put = {}) {
    let b = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry; for (const k of Object.keys(b.attributes)) if (k !== 'position' && k !== 'normal') b.deleteAttribute(k);
    b.computeBoundingBox(); const { min, max } = b.boundingBox!, h = Math.max(1e-4, max.y - min.y), n = b.attributes.position.count, c = new Float32Array(n * 3), w = new Float32Array(n), a = col(color), t = col(o.top ?? color), ao = o.ao ?? 0.16, m = new THREE.Color();
    for (let i = 0; i < n; i++) { const y = (b.attributes.position.getY(i) - min.y) / h; m.copy(a).lerp(t, y).multiplyScalar(1 - ao * (1 - y) ** 2); c.set([m.r, m.g, m.b], i * 3); w[i] = (o.sway ?? 0) * y; }
    b.setAttribute('color', new THREE.BufferAttribute(c, 3)); b.setAttribute('sway', new THREE.BufferAttribute(w, 1));
    const s = o.s ?? 1; b.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...(o.p ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r ?? [0, 0, 0]))), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s))).applyMatrix4(this.frame);
    this.parts.push(b); return this;
  }
  get empty() { return !this.parts.length; }
  geometry() { const g = mergeGeometries(this.parts, false)!; for (const p of this.parts) p.dispose(); this.parts = []; return g; }
  mesh(m: THREE.Material, cast = true, receive = true) { const x = new THREE.Mesh(this.geometry(), m); x.castShadow = cast; x.receiveShadow = receive; return x; }
}

export const box = (w: number, h: number, d: number, r = 0.08) => {
  r = Math.min(r, w / 2 - 1e-3, d / 2 - 1e-3, h / 2 - 1e-3); const s = new THREE.Shape(), x = w / 2 - r, y = d / 2 - r;
  s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.absarc(x, -y, r, -Math.PI / 2, 0); s.lineTo(w / 2, y); s.absarc(x, y, r, 0, Math.PI / 2); s.lineTo(-x, d / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.lineTo(-w / 2, -y); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  const b = Math.min(r, 0.06), big = Math.max(w, h, d) > 1.2, g = new THREE.ExtrudeGeometry(s, { depth: h - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: big ? 2 : 1, curveSegments: big ? 4 : 2 });
  g.translate(0, 0, b); g.rotateX(-Math.PI / 2); return g;
};
export const cyl = (rt: number, rb: number, h: number, seg = 18) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0);
export const cone = (r: number, h: number, seg = 18) => cyl(0.001, r, h, seg);
export const ball = (r: number, detail = 14) => new THREE.SphereGeometry(r, detail + 4, detail);
/** Profiles may be drawn either way up; clay always faces outwards. */
export const lathe = (pts: [number, number][], seg = 22) => new THREE.LatheGeometry((pts[0][1] > pts[pts.length - 1][1] ? [...pts].reverse() : pts).map(([x, y]) => new THREE.Vector2(x, y)), seg);
export const torus = (r: number, t: number, arc = Math.PI * 2, seg = 28) => new THREE.TorusGeometry(r, t, 8, seg, arc);
export const tube = (pts: V3[], r: number, seg = 20, radial = 7) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, radial, false);
/** A sphere pressed by thumbs. */
export function lump(r: number, seed: number, amount = 0.12, detail = 12) {
  const g = ball(r, detail), p = g.attributes.position, f = rng(seed), k = [f() * 6, f() * 6, f() * 6], q = [2 + f() * 1.5, 2 + f() * 1.5, 2 + f() * 1.5];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r, d = 1 + amount * (Math.sin(x * q[0] + k[0]) * Math.cos(z * q[2] + k[1]) + 0.5 * Math.sin(y * q[1] * 1.7 + k[2])); p.setXYZ(i, x * r * d, y * r * d, z * r * d); }
  g.computeVertexNormals(); return g;
}
/** Flat paper cut from an outline, given a little thickness. */
export function paper(pts: [number, number][], depth = 0.05, round = false) {
  const s = new THREE.Shape(); if (round) { s.setFromPoints(new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), true).getPoints(pts.length * 6).map((v) => new THREE.Vector2(v.x, v.y))); } else s.setFromPoints(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 10 }).translate(0, 0, -depth / 2);
}
/** Two folded sheets with overhang: a gable roof whose ridge runs along x. */
export function gable(k: Kit, w: number, d: number, h: number, y: number, color: string, tiles: number, seed = 1, over = 0.35) {
  const run = d / 2 + over, slope = Math.atan2(h, d / 2), len = Math.hypot(run, run * Math.tan(slope)), f = rng(seed);
  for (const side of [1, -1]) for (let i = 0; i < tiles; i++) {
    const t = (i + 0.5) / tiles, z = side * run * (1 - t), yy = y + h - (run * (1 - t)) * Math.tan(slope) + 0.06, n = Math.round(w / 0.62);
    for (let j = 0; j < n; j++) { const tw = (w + over * 2) / n; k.add(box(tw * 0.97, 0.085, (len / tiles) * 1.32, 0.05), mix(color, f() > 0.5 ? '#fff1d8' : '#5a3a35', f() * 0.2), { p: [-(w / 2 + over) + tw * (j + 0.5), yy + f() * 0.012, z], r: [side * slope, (f() - 0.5) * 0.03, 0], ao: 0.1 }); }
  }
  k.add(cyl(0.085, 0.085, w + over * 2, 10), mix(color, '#5a3a35', 0.25), { p: [w / 2 + over, y + h + 0.1, 0], r: [0, 0, Math.PI / 2], ao: 0 });
}
export const gableWall = (w: number, d: number, h: number) => { const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2); };

/** Paper tooth, kept in a small tiling volume so a pixel costs three lookups instead of arithmetic. */
const GRAIN = (() => { const n = 32, f = rng(99), d = new Uint8Array(n ** 3); for (let i = 0; i < d.length; i++) d[i] = f() * 255; const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return t; })();
export const uniforms = { uTime: { value: 0 }, uGlow: { value: 0 }, uWind: { value: 1 }, uGrain: { value: GRAIN } };
/** Unglazed clay and paper: matte, with a visible tooth and a faint soft rim. */
export function clay(o: { glow?: boolean; map?: THREE.Texture; grain?: number; local?: boolean } = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: !o.map, map: o.map ?? null });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vGrain;uniform float uTime,uWind;${o.map ? '' : 'attribute float sway;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.map ? '' : 'vec3 wp=(modelMatrix*vec4(position,1.)).xyz;float ph=uTime*1.3+wp.x*.45+wp.z*.3;transformed.x+=sin(ph)*sway*.09*uWind;transformed.z+=cos(ph*.8)*sway*.05*uWind;'}vGrain=${o.local ? 'position' : '(modelMatrix*vec4(position,1.)).xyz'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGrain;uniform float uGlow;uniform mediump sampler3D uGrain;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat gr=texture(uGrain,vGrain*.28).r*.45+texture(uGrain,vGrain*.97).r*.35+texture(uGrain,vGrain*2.6).r*.2;diffuseColor.rgb*=1.+(gr-.5)*${(o.grain ?? 0.2).toFixed(2)};`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.glow ? 'totalEmissiveRadiance+=vColor.rgb*(.12+uGlow*1.5);' : `float rim=pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.);totalEmissiveRadiance+=diffuseColor.rgb*rim*.10;`}`);
  };
  m.customProgramCacheKey = () => `clay${o.glow ? 'g' : ''}${o.map ? 'm' : ''}${o.local ? 'l' : ''}${o.grain ?? ''}`;
  return m;
}
