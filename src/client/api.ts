import type { Locale } from '../domain/types.ts';

export class Refusal extends Error {
  readonly code: string; readonly retryable: boolean; readonly latest?: number;
  constructor(e: { code: string; message: string; retryable: boolean; latest_version?: number }) { super(e.message); this.code = e.code; this.retryable = e.retryable; this.latest = e.latest_version; }
}
export class Unreachable extends Error {}
export interface Me { signed_in: boolean; guest: boolean; characters: any[]; features: { login: boolean; ai: boolean } }
/** The view never knows which door it is using: a browser on our own site, or a frame inside an AI client. */
export interface Transport {
  kind: 'web' | 'app'; origin: string;
  tool(name: string, input: Record<string, unknown>): Promise<any>;
  me(): Promise<Me>;
  /** Make sure there is a private identity to create a character with. */
  prepare(): Promise<void>;
  track(type: 'invite_open' | 'share_intent', event_id?: string): void;
  open(url: string): void;
  /** Move the guest character into the signed-in account. */
  save(c: { character_id: string; version: number }): Promise<any>;
  signOut?(): Promise<void>;
  /** Where signing in starts, when this door has its own sign-in page. */
  loginUrl?: string;
  locale: Locale;
}
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Same request, same idempotency key, a few patient attempts. Only transport trouble is retried here. */
export async function send(url: string, init: RequestInit, tries = 3): Promise<any> {
  for (let n = 1; ; n++) {
    let r: Response;
    try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); } catch { if (n < tries) { await pause(400 * n * n); continue; } throw new Unreachable(); }
    if (r.status >= 500 && n < tries) { await pause(500 * n * n); continue; }
    const body = await r.json().catch(() => null); if (!body) throw new Unreachable();
    if (body.status !== 'ok') throw r.status >= 500 ? new Unreachable() : new Refusal(body.error); return body.data;
  }
}
export function webTransport(locale: Locale): Transport {
  const headers = () => ({ 'content-type': 'application/json', 'x-pocket': '1', 'x-pocket-locale': t.locale });
  const post = (path: string, body: unknown = {}) => send(path, { method: 'POST', headers: headers(), body: JSON.stringify(body), credentials: 'same-origin' });
  const t: Transport = {
    kind: 'web', origin: location.origin, locale, tool: (name, input) => post(`/api/tools/${name}`, input), me: () => send('/api/me', { headers: headers(), credentials: 'same-origin' }),
    prepare: () => post('/api/session'), track: (type, event_id) => void post('/api/track', { type, event_id }).catch(() => {}), open: (url) => { window.open(url, '_blank', 'noopener'); },
    save: () => post('/api/account/claim'), signOut: () => post('/api/account/logout'), loginUrl: '/auth/login?return_to=%2F%3Fsave%3D1',
  };
  return t;
}
