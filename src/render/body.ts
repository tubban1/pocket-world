import type { Genome, Part, Shape, Skin } from '../world/genome.ts';
import { mulberry } from '../world/sketch.ts';

/**
 * Turns a genome into triangles. Pure arithmetic with no graphics library, so the browser and the share-card renderer
 * build the very same animal from the very same numbers.
 */
export type V = [number, number, number];
export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k], dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: V) => Math.hypot(a[0], a[1], a[2]), unit = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** `v` with everything along `n` removed; falls back to any perpendicular when they coincide. */
const perp = (v: V, n: V): V => { const p = add(v, n, -dot(v, n)); return len(p) > 0.05 ? unit(p) : unit(cross(n, Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1])); };
const turnAbout = (v: V, k: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a); return add(add(mul(v, c), cross(k, v), s), k, dot(k, v) * (1 - c)); };
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Per vertex: position, normal, linear colour, [glow, opacity, birth order, sway weight], [around, along], root it unfolds from. */
export interface Body { position: Float32Array; normal: Float32Array; color: Float32Array; info: Float32Array; tex: Float32Array; root: Float32Array; index: Uint32Array; count: number; radius: number; low: number; high: number; heart: V; /** Compass angle its eyes look towards, or null when it has none or they look everywhere. */ gaze: number | null }
interface Frame { c: V; t: V; n: V; b: V; r: number }
/** What a grown part offers to the parts that grow from it. */
interface Limb { at: (t: number, az: number) => { p: V; out: V; along: V }; length: number }

const toLinear = (hex: string): V => { const n = parseInt(hex.slice(1), 16), f = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return [f(n >> 16), f((n >> 8) & 255), f(n & 255)]; };
export const linear = toLinear;
const OPACITY: Partial<Record<Skin, number>> = { jelly: 0.62, glass: 0.6, cloud: 0.82 };
const SOLID = new Set<Shape>(['lantern', 'eye', 'ring']);

class Clay {
  p: number[] = []; n: number[] = []; c: number[] = []; i: number[] = []; uv: number[] = []; r: number[] = []; idx: { a: number; tri: number[] }[] = []; tris: number[] = []; softs: number[] = []; /** Vertex ranges of the eyes. */ eyes: [number, number][] = [];
  get size() { return this.p.length / 3; }
  vertex(p: V, n: V, c: V, info: [number, number, number, number], uv: [number, number], root: V) { this.p.push(...p); this.n.push(...n); this.c.push(...c); this.i.push(...info); this.uv.push(...uv); this.r.push(...root); return this.size - 1; }
  tri(a: number, b: number, c: number, soft: boolean) { (soft ? this.softs : this.tris).push(a, b, c); }
}
export interface Look { detail?: 0 | 1 | 2 }
/** Light has to keep its colour: the third colour, made deeper, so it glows instead of burning out. */
export function glowOf(g: Pick<Genome, 'palette'>): V { const c = toLinear(g.palette[2]), hi = Math.max(...c), lo = Math.min(...c) * 0.82; return c.map((x) => Math.max(0.02, (x - lo) / Math.max(0.05, hi - lo)) * 0.9 + 0.04) as V; }

/** Radius along a round body, 0 at its base and 1 at its tip. */
const PROFILE: Partial<Record<Shape, (t: number) => number>> = {
  trunk: (t) => (1.16 - 0.52 * t + 0.42 * (1 - t) ** 7) * Math.min(1, ((1 - t) * 14) ** 0.5),
  tendril: (t) => 0.44 * (1 - t) ** 0.75 + 0.03, horn: (t) => 0.66 * (1 - t) ** 0.8 + 0.02, spire: (t) => 0.78 * (1 - t) + 0.01,
  orb: (t) => Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.5 * 1.0, lantern: (t) => Math.sin(Math.PI * t) ** 0.52,
  drop: (t) => 1.62 * t ** 0.62 * (1 - t) ** 0.44 + 0.015, eye: (t) => Math.sin(Math.PI * t) ** 0.5,
};
const PLATES: Partial<Record<Shape, (t: number) => [number, number]>> = {
  petal: (t) => { const w = 1.25 * t ** 0.55 * (1 - t) ** 0.36 + 0.03; return [w, w]; }, leaf: (t) => { const w = 1.5 * t ** 0.6 * (1 - t) ** 0.85 + 0.015; return [w, w]; },
  ribbon: (t) => { const w = 0.34 * (0.55 + 0.45 * Math.sin(t * 9)) * (1 - t * 0.75) + 0.05; return [w, w]; },
  wing: (t) => [0.34 * t ** 0.4 * (1 - t) ** 0.5 + 0.03, (1.55 * t ** 0.42 * (1 - t) ** 0.4) * (0.86 + 0.14 * Math.abs(Math.cos(t * 9.4)))],
  frond: (t) => { const w = (1.35 * t ** 0.5 * (1 - t) ** 0.7 + 0.02) * (0.3 + 0.7 * Math.abs(((t * 9) % 1) - 0.0) ** 0.7); return [w, w]; },
};

export function build(g: Genome, look: Look = {}): Body {
  const q = look.detail ?? 2, clay = new Clay(), rand = mulberry(g.seed ^ 0x51ab), tint = g.palette.map(toLinear) as [V, V, V], alpha = OPACITY[g.skin] ?? 1, limbs: Limb[][] = [], pieces = g.parts.length;
  const seg = (n: number) => Math.max(3, Math.round(n * [0.55, 0.78, 1][q]));
  const core: Limb = { length: 1, at: (t, az) => { const out: V = [Math.cos(az), 0, Math.sin(az)]; return { p: [out[0] * 0.16 * (1 - t), t, out[2] * 0.16 * (1 - t)], out, along: [0, 1, 0] }; } };

  function grow(part: Part, k: number, base: V, dir: V, ref: V, order: number, root: V, reach: number, parentSway: number, nose: V): Limb {
    const { shape } = part, wide = Math.sqrt(part.stretch), L = part.size * wide, W = (part.size / wide) * 0.5, own = (p: Part): V => (p.color ? toLinear(p.color) : tint[p.tint]), woody = g.skin === 'bark' && !part.color && part.tint === 0 && ['trunk', 'horn', 'tendril', 'spire'].includes(shape), tone: V = woody ? add(mul(tint[0], 0.34), [0.07, 0.04, 0.028]) : own(part), soft = alpha < 1 && !SOLID.has(shape), op = soft ? alpha : 1;
    const wob = 1 + (rand() - 0.5) * 0.16, glow = part.glow, sway = (t: number) => Math.min(1, parentSway + t * reach);
    const shade = (t: number, lift = 0): V => { const tip = part.color ? tone : tint[part.tint === 2 ? 1 : 2], m = (woody ? 0.12 : 0.42) * t * t + lift, d = 0.72 + 0.28 * smooth(0, 0.35, t); return [(tone[0] * (1 - m) + tip[0] * m) * d, (tone[1] * (1 - m) + tip[1] * m) * d, (tone[2] * (1 - m) + tip[2] * m) * d]; };
    const lit = (t: number) => Math.min(1, glow * (0.55 + 0.6 * t));

    /** Follow a bent line from the base. Positive curl leans toward `ref`. */
    const path = (length: number, steps: number, bend: number, snake: boolean): Frame[] => {
      const out: Frame[] = []; let c: V = base, t = unit(dir), n = perp(ref, t); const ds = length / steps;
      for (let i = 0; i <= steps; i++) {
        out.push({ c, t, n, b: cross(t, n), r: 0 }); if (i === steps) break; const s = (i + 0.5) / steps, da = (snake ? bend * Math.cos(Math.PI * 1.36 * s) * 2.2 : bend * (0.55 + 0.9 * s)) / steps, axis = cross(t, n);
        t = unit(turnAbout(t, axis, da)); n = perp(turnAbout(n, axis, da), t); c = add(c, t, ds);
      } return out;
    };
    const frames = (line: Frame[]) => (t: number): Frame => { const x = Math.min(0.9999, Math.max(0, t)) * (line.length - 1), i = Math.floor(x), f = x - i, a = line[i], b = line[Math.min(i + 1, line.length - 1)]; return { c: add(mul(a.c, 1 - f), b.c, f), t: unit(add(mul(a.t, 1 - f), b.t, f)), n: unit(add(mul(a.n, 1 - f), b.n, f)), b: unit(add(mul(a.b, 1 - f), b.b, f)), r: a.r + (b.r - a.r) * f }; };
    const socket = (f: (t: number) => Frame, side = 1): Limb => ({ length: L, at: (t, az) => { const x = f(t), out = unit(add(mul(x.n, Math.cos(az)), x.b, Math.sin(az))); return { p: add(x.c, out, x.r * 0.9 * side), out, along: x.t }; } });
    /** Skin a line of circles. Normals come from the slope of the profile, so tips and shoulders catch light properly. */
    const sweep = (line: Frame[], around: number, o: { squash?: number; flat?: boolean; ripple?: (a: number, t: number) => number; paint?: (t: number, a: number) => { c: V; g: number } } = {}) => {
      const rows = line.length, first = clay.size, m = around + 1;
      const point = (i: number, j: number): V => { const f = line[i], a = (j / around) * Math.PI * 2, r = f.r * (o.ripple?.(a, i / (rows - 1)) ?? 1); return add(add(f.c, f.n, Math.cos(a) * r), f.b, Math.sin(a) * r * (o.squash ?? 1)); };
      if (o.flat) { for (let i = 0; i < rows - 1; i++) for (let j = 0; j < around; j++) { const P = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)], nn = unit(cross(add(P[3], P[0], -1), add(P[1], P[0], -1))), out = dot(nn, add(P[0], line[i].c, -1)) < 0 ? mul(nn, -1) : nn, face = 0.86 + 0.28 * ((Math.sin((j * 12.9 + i * 78.2 + k * 3.1) * 43.7) + 1) / 2), ids = P.map((x, z) => { const t = (i + (z === 1 || z === 2 ? 1 : 0)) / (rows - 1), y = o.paint?.(t, 0) ?? { c: shade(t), g: lit(t) }; return clay.vertex(x, out, mul(y.c, face), [y.g, op, order, sway(t)], [j / around, t], root); }); clay.tri(ids[0], ids[2], ids[1], soft); clay.tri(ids[0], ids[3], ids[2], soft); } return; }
      for (let i = 0; i < rows; i++) { const f = line[i], t = i / (rows - 1), g0 = line[Math.max(0, i - 1)], g1 = line[Math.min(rows - 1, i + 1)], slope = (g1.r - g0.r) / (len(add(g1.c, g0.c, -1)) || 1e-3);
        for (let j = 0; j < m; j++) { const a = (j / around) * Math.PI * 2, dirOut = unit(add(mul(f.n, Math.cos(a)), f.b, Math.sin(a) / (o.squash ?? 1))), y = o.paint?.(t, a) ?? { c: shade(t), g: lit(t) }; clay.vertex(point(i, j), unit(add(dirOut, f.t, -Math.max(-4, Math.min(4, slope)))), y.c, [y.g, op, order, sway(t)], [j / around, t], root); } }
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < around; j++) { const a = first + i * m + j, b = a + m; clay.tri(a, a + 1, b, soft); clay.tri(a + 1, b + 1, b, soft); }
    };

    if (shape === 'trunk' || shape === 'tendril' || shape === 'horn' || shape === 'spire') {
      // A trunk flares where it stands on the ground. As a leg or a neck it starts inside the body and is round at both ends, so no seam shows.
      const limb = shape === 'trunk' && part.on >= 0;
      const snake = part.on < 0 && Math.abs(part.curl) > 0.6 && part.tilt < 60, line = path(L * wob, seg(shape === 'trunk' ? 16 : 11), part.curl * 2.7, snake), prof = limb ? (t: number) => { const cap = (x: number) => (x < 1 ? Math.sqrt(Math.max(0.0004, 1 - (1 - x) ** 2)) : 1); return (1.06 - 0.3 * t + 0.16 * t ** 5) * cap((t * L) / W) * cap(((1 - t) * L) / (W * 0.9)); } : PROFILE[shape]!; line.forEach((f, i) => { f.r = W * prof(i / (line.length - 1)); });
      sweep(line, seg(shape === 'spire' ? 6 : shape === 'trunk' ? 12 : 7), shape === 'spire' ? { flat: true } : shape === 'trunk' && !limb ? { ripple: (a, t) => 1 + 0.07 * Math.sin(a * 5 + k) * (1 - t) } : {}); return socket(frames(line));
    }
    if (shape === 'orb' || shape === 'drop' || shape === 'lantern' || shape === 'eye') {
      const steps = seg(shape === 'eye' ? 16 : 13), sunk = shape === 'eye' ? -0.42 : shape === 'orb' && part.on >= 0 ? -0.1 : 0, line: Frame[] = [], t0 = unit(dir), n0 = perp(ref, t0), b0 = cross(t0, n0), H = shape === 'eye' ? part.size : L * wob, prof = PROFILE[shape]!;
      for (let i = 0; i <= steps; i++) { const t = 0.5 - 0.5 * Math.cos((i / steps) * Math.PI); line.push({ c: add(base, t0, (t + sunk) * H), t: t0, n: n0, b: b0, r: (shape === 'eye' ? part.size * 0.5 : W * (shape === 'orb' || shape === 'lantern' ? 1 : 1.05)) * prof(t) }); }
      const dark: V = [0.004, 0.004, 0.01], white: V = [0.86, 0.9, 0.95];
      const from = clay.size, lid = shape === 'eye' && part.on >= 0 ? mul(own(g.parts[part.on]), 0.7) : dark, inward = Math.sign(dot(b0, nose)) || 1;
      // A spark of light, and lids: heavy when it is sleepy, slanting to the nose when it is cross.
      const look = (t: number, a: number) => { const w = 2 * Math.sqrt(Math.max(0, t * (1 - t))), up = w * Math.cos(a), to = w * Math.sin(a) * inward; if ((part.curl > 0.4 && up > 0.06) || (part.curl < -0.4 && up > 0.36 - 0.55 * to)) return { c: lid, g: 0 }; if (t > 0.6 && Math.hypot(up - 0.4, to + 0.26) < 0.2) return { c: [1, 1, 1] as V, g: 0.6 }; return t > 0.8 ? { c: dark, g: 0 } : t > 0.62 ? { c: mul(tone, 1.1), g: 0.55 } : { c: white, g: 0.05 }; };
      sweep(line, seg(shape === 'eye' ? 18 : 14), shape === 'eye' ? { paint: look } : shape === 'lantern' ? { paint: () => ({ c: tone, g: Math.max(0.8, glow) }) } : {}); if (shape === 'eye') clay.eyes.push([from, clay.size - 1]);
      const f = frames(line); return socket((t) => { const s = Math.min(1, Math.max(0, t)), x = f(Math.acos(1 - 2 * s) / Math.PI); return x; });
    }
    if (shape === 'bell') {
      const hang = part.tilt <= -60, t0 = hang ? mul(unit(dir), -1) : unit(dir), H = L * 0.78, foot = hang ? add(base, t0, -H) : base, n0 = perp(ref, t0), b0 = cross(t0, n0), rows = seg(12), R = W * 1.55, lobes = 5 + Math.floor(rand() * 5);
      const line = (inner: number): Frame[] => Array.from({ length: rows + 1 }, (_, i) => { const t = i / rows, dome = Math.sqrt(Math.max(0, 1 - t ** 2.3)); return { c: add(foot, t0, H * (t * (inner ? 0.92 : 1))), t: t0, n: n0, b: b0, r: R * inner_(inner) * (dome + 0.13 * (1 - t) ** 6) }; }), inner_ = (i: number) => (i ? 0.9 : 1);
      const frill = (a: number, t: number) => 1 + 0.09 * Math.sin(a * lobes) * (1 - t) ** 3, outer = line(0); sweep(line(1), seg(18), { ripple: frill, paint: (t) => ({ c: mul(shade(1 - t), 0.6), g: glow * 0.8 }) }); sweep(outer, seg(18), { ripple: frill, paint: (t, a) => ({ c: shade(1 - t, 0.16 * Math.max(0, Math.sin(a * lobes))), g: lit(1 - t) }) }); return socket(frames(outer));
    }
    if (shape === 'shell') {
      const rows = seg(44), t0 = unit(dir), n0 = perp(ref, t0), b0 = cross(t0, n0), turns = 2.35, S = part.size * 0.62, hub = add(base, t0, S * 0.95), line: Frame[] = [];
      for (let i = 0; i <= rows; i++) { const t = i / rows, a = -t * turns * Math.PI * 2, grow_ = Math.exp(-2.25 * t), rad = S * 0.82 * grow_, dirR = add(mul(n0, Math.cos(a)), t0, Math.sin(a)), tan = unit(add(mul(n0, Math.sin(a)), t0, -Math.cos(a))); line.push({ c: add(add(hub, dirR, rad), b0, S * 0.75 * part.stretch * (1 - grow_) * 0.8), t: tan, n: dirR, b: b0, r: S * 0.6 * grow_ * Math.min(1, 0.35 + ((1 - t) * 30) ** 0.5) }); }
      sweep(line, seg(14), { ripple: (_a, t) => 1 + 0.05 * Math.sin(t * 130), paint: (t) => ({ c: shade(0.5 + 0.5 * Math.sin(t * 62), 0), g: glow + 0.08 * (1 - t) }) }); return socket(frames(line));
    }
    if (shape === 'ring') {
      const n = seg(40), m = seg(7), t0 = unit(dir), n0 = perp(ref, t0), b0 = cross(t0, n0), R = part.size * 0.5, tall = part.size * 0.028 * (0.6 + part.stretch * 0.9), thick = part.size * 0.022 * (0.7 + part.stretch * 0.5), first = clay.size;
      for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, o = add(mul(n0, Math.cos(a)), b0, Math.sin(a)); for (let j = 0; j <= m; j++) { const c = (j / m) * Math.PI * 2; clay.vertex(add(add(base, o, R + Math.cos(c) * thick), t0, Math.sin(c) * tall), unit(add(mul(o, Math.cos(c) / thick), t0, Math.sin(c) / tall)), tone, [glow, 1, order, parentSway], [i / n, j / m], root); } }
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = first + i * (m + 1) + j, b = a + m + 1; clay.tri(a, a + 1, b, false); clay.tri(a + 1, b + 1, b, false); } return { length: L, at: (t, az) => { const o = add(mul(n0, Math.cos(az)), b0, Math.sin(az)); return { p: add(add(base, o, R), t0, (t - 0.5) * tall), out: o, along: t0 }; } };
    }
    if (shape === 'shard') {
      const n = 5 + (rand() < 0.5 ? 1 : 0), t0 = unit(dir), n0 = turnAbout(perp(ref, t0), t0, rand() * 6), b0 = cross(t0, n0), rows: [number, number][] = [[-0.06, 0.62], [0.2, 0.82], [0.7, 0.66], [1, 0.02]], lean = (rand() - 0.5) * 0.22, line = rows.map(([t, r]): Frame => ({ c: add(add(base, t0, t * L * wob), n0, t === 1 ? lean * W * 2 : 0), t: t0, n: n0, b: b0, r: r * W * 1.12 }));
      const cut = Array.from({ length: n }, () => 0.84 + rand() * 0.3); sweep(line, n, { flat: true, ripple: (a) => cut[Math.round((a / (Math.PI * 2)) * n) % n], paint: (t) => ({ c: shade(t, 0.1 * t), g: Math.min(1, glow + 0.1 * t) }) }); return socket(frames(line));
    }
    // Everything else is a sheet: petals and ribbons face the way their parent grows, wings lie along it.
    const edge = PLATES[shape]!, rows = seg(shape === 'frond' ? 27 : shape === 'ribbon' ? 16 : 11), cols = shape === 'ribbon' ? 2 : shape === 'wing' ? 6 : 4, t0 = unit(dir), lying = shape === 'wing' || (shape === 'petal' && part.tilt < -45), line = path(L * wob, rows, part.curl * 1.9, false);
    const width = W * (shape === 'ribbon' ? 1.5 : shape === 'wing' ? 1.55 : 1.25), first = clay.size, m = cols + 1, ph = rand() * 6;
    const spots: V[][] = line.map((f, i) => { const t = i / rows, twist = shape === 'ribbon' ? Math.sin(t * 5 + ph) * 1.1 : 0, side = turnAbout(lying ? f.n : f.b, f.t, twist), up = cross(side, f.t), [lo, hi] = edge(t); return Array.from({ length: m }, (_, j) => { const u = (j / cols) * 2 - 1, e = u < 0 ? u * hi : u * lo, cup = shape === 'leaf' ? Math.abs(u) * 0.3 : u * u * (shape === 'petal' ? 0.42 : 0.12), ruffle = Math.sin(t * 13 + ph + u * 2) * 0.07 * Math.abs(u) * t; return add(add(f.c, side, e * width), up, (cup + ruffle) * width * (hi + lo) * 0.5); }); });
    const face = (i: number, j: number): V => { const a = spots[Math.min(rows, i + 1)][j], b = spots[Math.max(0, i - 1)][j], c = spots[i][Math.min(cols, j + 1)], d = spots[i][Math.max(0, j - 1)]; return unit(cross(add(c, d, -1), add(a, b, -1))); };
    for (let i = 0; i <= rows; i++) for (let j = 0; j < m; j++) { const t = i / rows, u = Math.abs((j / cols) * 2 - 1); clay.vertex(spots[i][j], face(i, j), shade(t, shape === 'wing' ? 0.5 * smooth(0.5, 1, u) * t : 0.18 * smooth(0.6, 1, u)), [lit(t) * (shape === 'wing' ? 0.45 + 0.7 * u : 0.62), op, order, sway(t)], [j / cols + 2, t], root); }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = first + i * m + j, b = a + m; clay.tri(a, a + 1, b, soft); clay.tri(a + 1, b + 1, b, soft); }
    return socket(frames(line));
  }

  const swayBase: number[] = [];
  g.parts.forEach((part, i) => {
    const mine: Limb[] = [], parents = part.on < 0 ? [core] : limbs[part.on], order = pieces > 1 ? i / (pieces - 1) : 0, turn0 = (part.turn * Math.PI) / 180, tilt = (part.tilt * Math.PI) / 180, held = part.on < 0 ? 0 : Math.min(0.8, swayBase[part.on] + 0.12), reach = ['tendril', 'ribbon', 'frond', 'wing', 'petal', 'leaf'].includes(part.shape) ? 0.75 : part.shape === 'trunk' ? 0.22 : 0.3; swayBase[i] = held + reach * 0.5;
    parents.forEach((from, pi) => {
      for (let k = 0; k < part.count; k++) {
        const spread = part.along ? 0 : (k / part.count) * Math.PI * 2, at = part.along ? part.at + (0.97 - part.at) * (part.count > 1 ? k / (part.count - 1) : 0) : part.at, jitter = part.count > 4 && !part.along ? (rand() - 0.5) * 0.18 : 0, pair = part.count === 2 && !part.along && Math.abs(Math.sin(turn0)) > 0.12, az = pair ? (k ? -turn0 : turn0) : turn0 + spread + jitter + (pi ? pi * 0.4 : 0), held_ = from.at(at, az);
        // Something single that grows on along its parent sits on the parent's own line: a hat on a head, a ring around a waist.
        const s = part.on >= 0 && part.tilt >= 84 && (part.count === 1 || part.along) ? { ...held_, p: mul(add(held_.p, from.at(at, az + Math.PI).p), 0.5) } : part.shape === 'trunk' && part.on >= 0 ? { ...held_, p: add(held_.p, held_.out, (-0.42 * part.size) / Math.sqrt(part.stretch)) } : held_, nose = Math.abs(s.along[1]) < 0.62 ? s.along : from.at(at, 0).out;
        const lift = tilt + (part.count > 3 ? (rand() - 0.5) * 0.12 : 0), hangs = part.on >= 0 && part.tilt <= -60 && ['bell', 'lantern', 'drop'].includes(part.shape), dir: V = hangs ? [0, -1, 0] : unit(add(mul(s.out, Math.cos(lift)), s.along, Math.sin(lift)));
        // Low bodies bend against gravity, tall ones along their own stem.
        const ref: V = part.on < 0 ? [0, 1, 0] : part.shape === 'wing' || (part.shape === 'petal' && part.tilt < -45) ? s.along : Math.abs(s.along[1]) < 0.62 ? [0, 1, 0] : s.along;
        const taper = part.along && part.count > 2 ? 0.62 + 0.55 * Math.sin(Math.PI * (0.12 + 0.76 * (k / (part.count - 1)))) : 1;
        mine.push(grow(taper === 1 ? part : { ...part, size: part.size * taper }, k, s.p, part.on < 0 && Math.abs(part.tilt) > 88 ? [0, Math.sign(part.tilt), 0] : dir, ref, order, s.p, reach, held, nose));
      }
    }); limbs.push(mine);
  });
  if (g.mutations.includes('twin_body')) mirrorTwin(clay); if (g.mutations.includes('inverted')) for (let i = 1; i < clay.p.length; i += 3) { clay.p[i] *= -1; clay.n[i] *= -1; clay.r[i] *= -1; clay.p[i + 1] *= -1; clay.n[i + 1] *= -1; clay.r[i + 1] *= -1; }
  let radius = 0, low = 1e9, high = -1e9; const mid: V = [0, 0, 0]; for (let i = 0; i < clay.p.length; i += 3) { const y = clay.p[i + 1]; low = Math.min(low, y); high = Math.max(high, y); radius = Math.max(radius, Math.hypot(clay.p[i], clay.p[i + 2])); mid[0] += clay.p[i]; mid[1] += y; mid[2] += clay.p[i + 2]; }
  const n = clay.size || 1; let gx = 0, gz = 0; for (const [a, b] of clay.eyes) { const x0 = clay.p[a * 3], z0 = clay.p[a * 3 + 2], x1 = clay.p[b * 3], z1 = clay.p[b * 3 + 2]; gx += (x0 - mid[0] / n) / (radius || 1) + (x1 - x0) * 1.5; gz += (z0 - mid[2] / n) / (radius || 1) + (z1 - z0) * 1.5; }
  const gaze = clay.eyes.length && Math.hypot(gx, gz) / clay.eyes.length > 0.12 ? Math.atan2(gx, gz) : null; return { gaze, position: new Float32Array(clay.p), normal: new Float32Array(clay.n), color: new Float32Array(clay.c), info: new Float32Array(clay.i), tex: new Float32Array(clay.uv), root: new Float32Array(clay.r), index: new Uint32Array([...clay.tris, ...clay.softs]), count: clay.size, radius, low, high, heart: [mid[0] / n, mid[1] / n, mid[2] / n] };
}
/** A second, smaller body growing out of the first, leaning away from it. */
function mirrorTwin(c: Clay) {
  const n = c.size, tris = [...c.tris], softs = [...c.softs], lean = (v: number[], i: number, k: number): V => { const a = 0.5, x = -v[i] * k, y = v[i + 1] * k, z = -v[i + 2] * k; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]; };
  let wide = 0; for (let i = 0; i < c.p.length; i += 3) wide = Math.max(wide, Math.abs(c.p[i])); const off: V = [-wide * 0.34, 0, 0];
  for (let i = 0; i < n; i++) c.vertex(add(lean(c.p, i * 3, 0.72), off), lean(c.n, i * 3, 1), [c.c[i * 3 + 2] * 0.5 + c.c[i * 3] * 0.5, c.c[i * 3 + 1], c.c[i * 3] * 0.5 + c.c[i * 3 + 2] * 0.5], [c.i[i * 4], c.i[i * 4 + 1], Math.min(1, c.i[i * 4 + 2] * 0.6 + 0.4), c.i[i * 4 + 3]], [c.uv[i * 2], c.uv[i * 2 + 1]], add(lean(c.r, i * 3, 0.72), off));
  c.tris.push(...tris.map((x) => x + n)); c.softs.push(...softs.map((x) => x + n));
}

/** The direction from which a body shows the most of itself, looking level. Used for portraits and cards. */
export function bestYaw(b: Body): number {
  const wide = (a: number) => { let lo = 1e9, hi = -1e9; const c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < b.position.length; i += 9) { const x = b.position[i] * c - b.position[i + 2] * s; if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo; }, spans = Array.from({ length: 16 }, (_, k) => wide((k / 16) * Math.PI * 2)), widest = Math.max(...spans, 1e-6);
  let best = 0.7, most = -1; for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, v: V = [Math.sin(a) * 0.96, 0.28, Math.cos(a) * 0.96]; let sum = 0; for (let i = 0; i < b.index.length; i += 9) { const A = b.index[i] * 3, B = b.index[i + 1] * 3, C = b.index[i + 2] * 3, p = (x: number): V => [b.position[x], b.position[x + 1], b.position[x + 2]]; sum += Math.abs(dot(cross(add(p(B), p(A), -1), add(p(C), p(A), -1)), v)); } sum *= (1 + 0.12 * Math.sin(a)) * (0.55 + 0.45 * (spans[k] / widest) ** 2); if (b.gaze !== null) { const c = Math.cos(a - b.gaze); sum *= c < 0 ? 0.6 + 0.4 * c : 0.6 + 1.5 * c * (1.55 - c); /* a face seen from three quarters reads best */ } if (sum > most) { most = sum; best = a; } } return best;
}
