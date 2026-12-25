import { deflateSync } from 'node:zlib';
import { figure, type Look } from '../client/scene/figures.ts';

/**
 * Draws one resident without a GPU: the same clay model as in town, the same camera angle, and the light that was
 * measured where they stand in the picture. A card therefore shows the actual character, whatever their coat, scarf or hat.
 */
export type RGB = [number, number, number];
export interface Light { sun: { c: RGB; d: RGB }; sky: RGB; ground: RGB; lamps: { p: RGB; c: RGB; reach: number; decay: number }[] }
export interface Likeness { png: Buffer; w: number; h: number; foot: [number, number] }
const PITCH = 0.72, YAW = 0.16, SS = 3;
const fwd: RGB = [Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)], right: RGB = [Math.cos(YAW), 0, -Math.sin(YAW)], up: RGB = [-Math.sin(YAW) * Math.sin(PITCH), Math.cos(PITCH), -Math.cos(YAW) * Math.sin(PITCH)];
const dot = (a: RGB, x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z, srgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Khronos neutral tone mapping, as the town itself uses. */
function tone(c: RGB): RGB { const x = Math.min(...c), o = x < 0.08 ? x - 6.25 * x * x : 0.04, r: RGB = [c[0] - o, c[1] - o, c[2] - o], p = Math.max(...r); if (p < 0.76) return r; const d = 0.24, q = 1 - (d * d) / (p + d - 0.76), k = q / p, g = 1 - 1 / (0.15 * (p - q) + 1); return r.map((v) => v * k * (1 - g) + q * g) as RGB; }

/** `unit` is how many pixels one world unit measures at the spot. `blank` leaves an unfilled place: a paper silhouette. */
export function likeness(look: Look, light: Light, unit: number, turn = 0, blank = false): Likeness {
  const f = figure(look); f.root.rotation.y = turn; f.arms[0].rotation.z = -0.14; f.arms[1].rotation.z = 0.14; f.head.rotation.set(-0.12, 0, 0); f.root.updateMatrixWorld(true);
  const s = unit * 1.12 * SS, W = Math.ceil((f.height * 1.5 * s) / SS) * SS, H = Math.ceil((f.height * 1.35 * s) / SS) * SS, ox = W / 2, oy = H - 0.42 * s, z = new Float32Array(W * H).fill(-1e9), px = new Float32Array(W * H * 3), on = new Uint8Array(W * H);
  const lamp = light.lamps.map((l) => ({ ...l, p: l.p.map((v) => v / 1.12) as RGB })), K = 1 / Math.PI;
  const shade = (n: RGB, w: RGB, a: RGB): RGB => {
    const k = Math.max(0, dot(n, ...light.sun.d)), h = n[1] * 0.5 + 0.5, e: RGB = [0, 0, 0]; for (let i = 0; i < 3; i++) e[i] = light.sun.c[i] * k + light.ground[i] + (light.sky[i] - light.ground[i]) * h;
    for (const l of lamp) { const x = l.p[0] - w[0], y = l.p[1] - w[1], q = l.p[2] - w[2], d = Math.hypot(x, y, q), t = Math.max(0, (n[0] * x + n[1] * y + n[2] * q) / d), fall = (Math.max(0, 1 - (d / l.reach) ** 4) ** 2) / Math.max(d ** l.decay, 0.01); for (let i = 0; i < 3; i++) e[i] += l.c[i] * t * fall; }
    const rim = (1 - Math.min(1, Math.max(0, dot(n, ...fwd)))) ** 3 * 0.1; return [a[0] * (e[0] * K + rim), a[1] * (e[1] * K + rim), a[2] * (e[2] * K + rim)];
  };
  f.root.traverse((o: any) => {
    if (!o.isMesh || !o.visible) return; const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, C = o.geometry.attributes.color, m = o.matrixWorld.elements, eye = o.material.roughness === 0.25;
    for (let i = 0; i < P.count; i += 3) {
      const X: number[] = [], Y: number[] = [], Z: number[] = [], L: RGB[] = []; let face = 0;
      for (let j = 0; j < 3; j++) {
        const x = P.getX(i + j), y = P.getY(i + j), q = P.getZ(i + j), wx = m[0] * x + m[4] * y + m[8] * q + m[12], wy = m[1] * x + m[5] * y + m[9] * q + m[13], wz = m[2] * x + m[6] * y + m[10] * q + m[14];
        const a = N.getX(i + j), b = N.getY(i + j), c = N.getZ(i + j); let nx = m[0] * a + m[4] * b + m[8] * c, ny = m[1] * a + m[5] * b + m[9] * c, nz = m[2] * a + m[6] * b + m[10] * c; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        X.push(ox + dot(right, wx, wy, wz) * s); Y.push(oy - dot(up, wx, wy, wz) * s); Z.push(dot(fwd, wx, wy, wz)); face += dot(fwd, nx, ny, nz); L.push(shade([nx, ny, nz], [wx, wy, wz], [C.getX(i + j), C.getY(i + j), C.getZ(i + j)]));
      }
      if (face < -0.6) continue; const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]); if (Math.abs(area) < 1e-6) continue;
      const x0 = Math.max(0, Math.floor(Math.min(...X))), x1 = Math.min(W - 1, Math.ceil(Math.max(...X))), y0 = Math.max(0, Math.floor(Math.min(...Y))), y1 = Math.min(H - 1, Math.ceil(Math.max(...Y)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((X[1] - x) * (Y[2] - y) - (X[2] - x) * (Y[1] - y)) / area, v = ((X[2] - x) * (Y[0] - y) - (X[0] - x) * (Y[2] - y)) / area, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue;
        const d = u * Z[0] + v * Z[1] + w * Z[2] + (eye ? 0.004 : 0), k = y * W + x; if (d <= z[k]) continue; z[k] = d; on[k] = 1; for (let c = 0; c < 3; c++) px[k * 3 + c] = u * L[0][c] + v * L[1][c] + w * L[2][c];
      }
    }
  });
  const w = W / SS, h = H / SS, out = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0; const c: RGB = [0, 0, 0]; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const k = (y * SS + j) * W + x * SS + i; if (on[k]) { n++; const t = tone([px[k * 3], px[k * 3 + 1], px[k * 3 + 2]]); c[0] += t[0]; c[1] += t[1]; c[2] += t[2]; } }
    const p = y * (w * 4 + 1) + 1 + x * 4; if (!n) continue; out[p + 3] = (n / (SS * SS)) * (blank ? 214 : 255); for (let i = 0; i < 3; i++) out[p + i] = blank ? [252, 243, 222][i] : Math.min(255, Math.max(0, srgb(Math.max(0, c[i] / n))));
  }
  return { png: png(out, w, h), w, h, foot: [ox / SS, oy / SS] };
}
const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** Rows arrive with their filter byte already in place. */
function png(rows: Buffer, w: number, h: number) {
  const part = (type: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(type), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; }, head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows, { level: 6 })), part('IEND', Buffer.alloc(0))]);
}
