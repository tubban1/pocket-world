/** Deterministic seeded randomness. The engine never calls Math.random for rules. */
export function hash32(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  const s = parts.join('\u0001');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
export const roll = (...parts: Array<string | number>) => hash32(...parts) / 0x1_0000_0000;
export function pick<T>(xs: readonly T[], ...parts: Array<string | number>): T {
  return xs[hash32(...parts) % xs.length];
}
export function weighted<T>(xs: ReadonlyArray<readonly [T, number]>, ...parts: Array<string | number>): T | null {
  const total = xs.reduce((a, [, w]) => a + Math.max(0, w), 0);
  if (total <= 0) return null;
  let r = roll(...parts) * total;
  for (const [x, w] of xs) { r -= Math.max(0, w); if (r < 0) return x; }
  return xs[xs.length - 1][0];
}
