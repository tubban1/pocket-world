import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export class Vault {
  private key: string;
  constructor(key: string) {
    if (!key || key.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
    this.key = key;
  }
  mac(domain: string, value: string) { return createHmac('sha256', this.key).update(`${domain}\0${value}`).digest('base64url'); }
  same(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
}
/** Stable JSON so the same request always hashes the same, whatever the key order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
