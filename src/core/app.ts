import type { Db } from './db.ts';
import type { Vault } from './secrets.ts';

/** What every part of the server needs: storage, keyed hashing, a clock that tests can turn, and a log. */
export interface App { db: Db; vault: Vault; baseUrl: string; now: () => number; log: (e: Record<string, unknown>) => void }
export const ms = (t: Date | string | number) => (typeof t === 'number' ? t : new Date(t).getTime());
export const iso = (t: Date | string | number) => new Date(t).toISOString();
export const ts = (n: number) => new Date(n);
