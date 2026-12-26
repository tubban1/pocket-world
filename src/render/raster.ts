import type { Genome, Skin } from '../world/genome.ts';
import { add, cross, dot, glowOf, linear, mul, smooth, unit, type Body, type V } from './body.ts';

/** A small software renderer, so a share card shows the real animal on a server with no graphics card. */
export interface Placed { body: Body; genome: Genome; at: V; scale: number; yaw: number; up?: V }
export interface Shot { width: number; height: number; eye: V; target: V; fov: number; sun: V; sunColor: V; sky: V; ground: V; rim: V }
export interface Film { width: number; height: number; /** Linear light, 4 floats: rgb and coverage. */ light: Float32Array; depth: Float32Array; /** Samples along one side of a finished pixel. Neighbouring samples of one surface share their shading. */ fine: number; memo: { of: Int32Array; z: Float32Array; rgb: Float32Array }; serial: number }

const GLOSS: Record<Skin, [spec: number, power: number, rim: number, wrap: number]> = { jelly: [0.9, 60, 1.25, 0.6], glass: [1.6, 120, 1.5, 0.35], bark: [0.08, 8, 0.25, 0.25], stone: [0.14, 12, 0.25, 0.15], velvet: [0.05, 6, 0.95, 0.45], metal: [1.5, 48, 0.7, 0.1], plume: [0.15, 10, 0.7, 0.5], ember: [0.3, 20, 0.6, 0.25], cloud: [0, 4, 0.8, 0.85], scale: [0.8, 36, 0.55, 0.25] };
/** Cheap value noise, the same recipe the shader uses. */
export const hashAt = (a: number, b: number, c: number): number => { let n = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1440662683)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = hashAt(xi, yi, zi), b = hashAt(xi, yi + 1, zi), c = hashAt(xi, yi, zi + 1), d = hashAt(xi, yi + 1, zi + 1), e = a + (hashAt(xi + 1, yi, zi) - a) * u, f = b + (hashAt(xi + 1, yi + 1, zi) - b) * u, g = c + (hashAt(xi + 1, yi, zi + 1) - c) * u, h = d + (hashAt(xi + 1, yi + 1, zi + 1) - d) * u, i = e + (f - e) * v;
  return i + (g + (h - g) * v - i) * w;
}
function pattern(skin: Skin, u: number, v: number, p: V): { shade: number; heat: number } {
  if (skin === 'bark') { const n = noise3(u * 22, v * 3.2, p[1] * 1.5); return { shade: 0.62 + 0.6 * n, heat: 0 }; } if (skin === 'stone') return { shade: 0.66 + 0.55 * noise3(p[0] * 4, p[1] * 4, p[2] * 4), heat: 0 };
  if (skin === 'scale') { const a = u * 18 + (Math.floor(v * 26) % 2) * 0.5, d = Math.abs((a % 1) - 0.5) + ((v * 26) % 1) * 0.7; return { shade: 1.12 - 0.5 * smooth(0.5, 0.95, d), heat: 0 }; } if (skin === 'ember') { const n = noise3(p[0] * 3.4, p[1] * 3.4, p[2] * 3.4), c = 1 - Math.abs(n * 2 - 1); return { shade: 0.45 + 0.4 * n, heat: smooth(0.86, 1, c) }; }
  if (skin === 'plume') return { shade: 0.78 + 0.36 * noise3(u * 40, v * 5, 1), heat: 0 }; if (skin === 'velvet') return { shade: 0.86 + 0.24 * noise3(p[0] * 9, p[1] * 9, p[2] * 9), heat: 0 }; return { shade: 1, heat: 0 };
}
export const newFilm = (width: number, height: number, fine = 1): Film => { const n = fine > 1 ? Math.ceil(width / fine) * Math.ceil(height / fine) : 0; return { width, height, fine, serial: 0, memo: { of: new Int32Array(n), z: new Float32Array(n), rgb: new Float32Array(n * 4) }, light: new Float32Array(width * height * 4), depth: new Float32Array(width * height).fill(1e9) }; };

export function draw(film: Film, shot: Shot, bodies: Placed[]) {
  const { width: W, height: H, light, depth } = film, f = unit(add(shot.target, shot.eye, -1)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = H / 2 / Math.tan((shot.fov * Math.PI) / 360), sun = unit(shot.sun);
  const { fine, memo } = film, across = Math.ceil(W / fine);
  for (const o of bodies) {
    const mine = ++film.serial;
    const { body: b, genome: g } = o, n = b.count, c = Math.cos(o.yaw) * o.scale, s = Math.sin(o.yaw) * o.scale, up = unit(o.up ?? [0, 1, 0]), east = unit(cross(Math.abs(up[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], up)), south = cross(east, up);
    const wx = new Float32Array(n * 3), sx = new Float32Array(n * 3), wn = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const x = b.position[i * 3], y = (b.position[i * 3 + 1] - b.low) * o.scale, z = b.position[i * 3 + 2], a = x * c + z * s, d = -x * s + z * c, p = add(add(add(o.at, east, a), up, y), south, d), nx = b.normal[i * 3], ny = b.normal[i * 3 + 1], nz = b.normal[i * 3 + 2], na = (nx * c + nz * s) / o.scale, nd = (-nx * s + nz * c) / o.scale, q = add(add(mul(east, na), up, ny), south, nd); wx.set(p, i * 3); wn.set(q, i * 3); const e = add(p, shot.eye, -1), zc = dot(e, f); sx[i * 3] = W / 2 + (dot(e, r) / zc) * k; sx[i * 3 + 1] = H / 2 - (dot(e, u) / zc) * k; sx[i * 3 + 2] = zc; }
    const [spec, power, rimK, wrap] = GLOSS[g.skin], veins = g.mutations.includes('veins'), prism = g.mutations.includes('prismatic'), stars = g.mutations.includes('starlit'), specks = g.mutations.includes('speckled'), light2 = linear(g.palette[2]), ember = glowOf(g);
    for (let t = 0; t < b.index.length; t += 3) {
      const A = b.index[t], B = b.index[t + 1], C = b.index[t + 2], ax = sx[A * 3], ay = sx[A * 3 + 1], az = sx[A * 3 + 2], bx = sx[B * 3], by = sx[B * 3 + 1], bz = sx[B * 3 + 2], cx = sx[C * 3], cy = sx[C * 3 + 1], cz = sx[C * 3 + 2]; if (az < 0.05 || bz < 0.05 || cz < 0.05) continue;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-6) continue; const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5, w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area, w2 = 1 - w0 - w1; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * az + w1 * bz + w2 * cz, at = y * W + x; if (z >= depth[at]) continue; depth[at] = z;
        const cell = fine > 1 ? ((y / fine) | 0) * across + ((x / fine) | 0) : -1; if (cell >= 0 && memo.of[cell] === mine && Math.abs(memo.z[cell] - z) < z * 0.004) { const c4 = cell * 4, cv = memo.rgb[c4 + 3]; for (let i = 0; i < 3; i++) light[at * 4 + i] = light[at * 4 + i] * (1 - cv) + memo.rgb[c4 + i] * cv; light[at * 4 + 3] = 1; continue; }
        const m = (a: Float32Array, st: number, off: number) => a[A * st + off] * w0 + a[B * st + off] * w1 + a[C * st + off] * w2, p: V = [m(wx, 3, 0), m(wx, 3, 1), m(wx, 3, 2)], view = unit(add(shot.eye, p, -1)); let nn = unit([m(wn, 3, 0), m(wn, 3, 1), m(wn, 3, 2)]); if (dot(nn, view) < 0) nn = mul(nn, -1);
        const q: V = [m(b.position, 3, 0), m(b.position, 3, 1), m(b.position, 3, 2)], tu = m(b.tex, 2, 0), tv = m(b.tex, 2, 1), { shade, heat } = pattern(g.skin, tu, tv, q), seen = m(b.info, 4, 1), op = seen > 0.998 ? 1 : seen; let glow = m(b.info, 4, 0) + heat * 0.9; const fres = (1 - Math.max(0, dot(nn, view))) ** 2.6, nl = dot(nn, sun), dif = Math.max(0, (nl + wrap) / (1 + wrap)), hv = unit(add(sun, view)), sp = spec * Math.max(0, dot(nn, hv)) ** power, sky = nn[1] * 0.5 + 0.5, thru = op < 1 ? 0.35 * Math.max(0, -nl) + 0.2 : 0;
        if (veins && op <= 1) { const l = 1 - Math.abs(noise3(q[0] * 2.6, q[1] * 1.6, q[2] * 2.6) * 2 - 1); glow += smooth(0.88, 0.98, l) * 1.1; } const spot = specks && noise3(q[0] * 7, q[1] * 7, q[2] * 7) > 0.68 ? 0.45 : 0, star = stars && noise3(q[0] * 26, q[1] * 26, q[2] * 26) > 0.86 ? 1.6 : 0;
        const cover = op < 1 ? Math.min(1, op + fres * 0.7 + glow * 0.4) : 1;
        for (let i = 0; i < 3; i++) { let al = m(b.color, 3, i) * shade; al += (light2[i] - al) * spot; if (prism) al = al * 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(6.28 * (fres * 1.3 + tv * 0.7 + i / 3))); if (stars) al *= 0.25; const hemi = shot.ground[i] + (shot.sky[i] - shot.ground[i]) * sky, v = al * (hemi + shot.sunColor[i] * (dif + thru)) + (sp + 0) * shot.sunColor[i] + fres * rimK * (shot.rim[i] * 0.55 + al * 0.6) + (al * 0.5 + ember[i] * (0.85 + 0.9 * (1 - fres) ** 3 * glow)) * glow + star; light[at * 4 + i] = light[at * 4 + i] * (1 - cover) + v * cover; if (cell >= 0) memo.rgb[cell * 4 + i] = v; } light[at * 4 + 3] = 1; if (cell >= 0) { memo.of[cell] = mine; memo.z[cell] = z; memo.rgb[cell * 4 + 3] = cover; }
      }
    }
  }
}
/** Spread light from bright places, then fold it down to something a screen can show. `scale` is how many samples make one pixel. */
export function develop(film: Film, scale: number, back: (x: number, y: number) => V, bloom = 0.34): { width: number; height: number; rgba: Uint8Array } {
  const w = film.width / scale, h = film.height / scale, px = new Float32Array(w * h * 3), hot = new Float32Array(w * h * 3), s2 = scale * scale;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const bg = back((x + 0.5) / w, (y + 0.5) / h), o = (y * w + x) * 3; let r = 0, g = 0, b = 0; for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) { const a = ((y * scale + j) * film.width + x * scale + i) * 4, k = film.light[a + 3]; r += film.light[a] + (k ? 0 : bg[0]); g += film.light[a + 1] + (k ? 0 : bg[1]); b += film.light[a + 2] + (k ? 0 : bg[2]); } px[o] = r / s2; px[o + 1] = g / s2; px[o + 2] = b / s2; const top = Math.max(px[o], px[o + 1], px[o + 2]), keep = Math.max(0, top - 0.75) / Math.max(top, 1e-4); for (let i = 0; i < 3; i++) hot[o + i] = Math.min(4, px[o + i]) * keep; }
  // Glow is soft, so it is spread at a third of the size and laid back smoothly.
  const F = 3, lw = Math.ceil(w / F), lh = Math.ceil(h / F), small = new Float32Array(lw * lh * 3), much = new Float32Array(lw * lh * 3);
  for (let y = 0; y < lh * F; y++) for (let x = 0; x < lw * F; x++) { const a = (Math.min(h - 1, y) * w + Math.min(w - 1, x)) * 3, b = (((y / F) | 0) * lw + ((x / F) | 0)) * 3; for (let c = 0; c < 3; c++) small[b + c] += hot[a + c] / (F * F); }
  for (const radius of [1, 3, 9]) { const soft = blur(small, lw, lh, radius); for (let i = 0; i < much.length; i++) much[i] += soft[i] * bloom; }
  for (let y = 0; y < h; y++) { const gy = Math.max(0, Math.min(lh - 1.001, (y + 0.5) / F - 0.5)), y0 = gy | 0, fy = gy - y0, up = Math.min(lh - 1, y0 + 1) * lw; for (let x = 0; x < w; x++) { const gx = Math.max(0, Math.min(lw - 1.001, (x + 0.5) / F - 0.5)), x0 = gx | 0, fx = gx - x0, x1 = Math.min(lw - 1, x0 + 1), o = (y * w + x) * 3; for (let c = 0; c < 3; c++) px[o + c] += (much[(y0 * lw + x0) * 3 + c] * (1 - fx) + much[(y0 * lw + x1) * 3 + c] * fx) * (1 - fy) + (much[(up + x0) * 3 + c] * (1 - fx) + much[(up + x1) * 3 + c] * fx) * fy; } }
  const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) rgba[i * 4 + c] = tone(px[i * 3 + c]); rgba[i * 4 + 3] = 255; } return { width: w, height: h, rgba };
}
const TONE = Uint8Array.from({ length: 4096 }, (_, i) => { const x = (i / 4095) * 8, y = Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)); return Math.round(255 * (y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055)); }), tone = (x: number) => TONE[Math.min(4095, Math.max(0, Math.round((x * 0.82 * 4095) / 8)))];
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array { // two box passes each way look close enough to a lens
  let a = src, b = new Float32Array(src.length); for (let pass = 0; pass < 2; pass++) { for (const [n, m, sn, sm] of [[w, h, 3, w * 3], [h, w, w * 3, 3]] as const) { b = new Float32Array(src.length); const k = 1 / (2 * r + 1); for (let j = 0; j < m; j++) for (let c = 0; c < 3; c++) { let sum = 0; const o = j * sm + c; for (let i = -r; i <= r; i++) sum += a[o + Math.min(n - 1, Math.max(0, i)) * sn]; for (let i = 0; i < n; i++) { b[o + i * sn] = sum * k; sum += a[o + Math.min(n - 1, i + r + 1) * sn] - a[o + Math.max(0, i - r) * sn]; } } a = b; } } return a;
}
