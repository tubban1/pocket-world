import { createHmac, createHash } from 'node:crypto';
import { RULE_VERSION } from './rules.ts';

/** Named draws in [0,1). The same seed, draw number and label always give the same value. */
export type Roll = (label: string) => number;

/**
 * Each accepted action owns one numbered draw of its planet. The number only moves when an action commits, so a repeated or
 * refused request can never reroll. The seed stays on the server; its fingerprint is public from the first minute.
 */
export const rolls = (seed: string, index: number, version = RULE_VERSION): Roll => (label) =>
  createHmac('sha256', seed).update(`${version}\0${index}\0${label}`).digest().readUIntBE(0, 6) / 2 ** 48;
export const commitment = (seed: string) => createHash('sha256').update(`pocket-world-seed\0${seed}`).digest('hex');
/** A stable id that belongs to one draw, so replaying a planet gives byte-identical receipts. */
export function rollId(seed: string, scope: string, label: string): string {
  const h = createHmac('sha256', seed).update(`id\0${scope}\0${label}`).digest().subarray(0, 16); h[6] = (h[6] & 0x0f) | 0x80; h[8] = (h[8] & 0x3f) | 0x80;
  const s = h.toString('hex'); return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
export const pick = <T>(roll: number, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(roll * list.length))];
export function weighted<T>(roll: number, list: readonly (readonly [T, number])[]): T {
  let left = roll * list.reduce((n, [, w]) => n + w, 0);
  for (const [v, w] of list) { left -= w; if (left < 0) return v; }
  return list[list.length - 1][0];
}
export const int32 = (roll: number) => Math.floor(roll * 0x7fffffff);
