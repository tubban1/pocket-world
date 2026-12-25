import type { Locale } from '../world/elements.ts';

export class Refusal extends Error {
  readonly code: string; readonly reason: string; readonly retryable: boolean;
  constructor(e: { code: string; reason?: string; message: string; retryable: boolean }) { super(e.message); this.code = e.code; this.reason = e.reason ?? ''; this.retryable = e.retryable; }
}
export class Unreachable extends Error {}
export interface Me { signed_in: boolean; guest: boolean; world_id: string | null; saved: boolean; showcase: string | null; mcp_url: string; features: { login: boolean; ai: boolean } }
/** The view never knows which door it is using: a browser on our own site, or a frame inside an AI client. */
export interface Transport {
  kind: 'web' | 'app'; origin: string; locale: Locale;
  tool(name: string, input: Record<string, unknown>): Promise<any>;
  me(): Promise<Me>;
  /** Make sure there is a private identity to make a planet with. */
  prepare(): Promise<void>;
  track(type: 'landing' | 'egg_open' | 'share_open' | 'share_intent'): void;
  open(url: string): void;
  replay(arena: string): Promise<any>;
  /** A separate key for the player's own agent. Null where this door cannot issue one. */
  agentKey: ((revoke: boolean) => Promise<{ key?: string; expires_at?: string }>) | null;
  /** Move the guest planet into the signed-in account. */
  keep?(): Promise<any>;
  signOut?(): Promise<void>;
  loginUrl?: string;
}
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Same request, same idempotency key, a few patient attempts. Only transport trouble is retried here. */
export async function send(url: string, init: RequestInit, tries = 3): Promise<any> {
  for (let n = 1; ; n++) {
    let r: Response;
    try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }); } catch { if (n < tries) { await pause(400 * n * n); continue; } throw new Unreachable(); }
    if (r.status >= 500 && n < tries) { await pause(500 * n * n); continue; }
    const body = await r.json().catch(() => null); if (!body) throw new Unreachable(); return unwrap(body, r.status >= 500);
  }
}
/** Reads answer with `data`; actions answer with their receipt. */
export function unwrap(body: any, broken = false) { if (body?.status === 'ok') return body.data ?? body; if (broken || !body?.error) throw new Unreachable(); throw new Refusal(body.error); }

export function webTransport(locale: Locale): Transport {
  const headers = () => ({ 'content-type': 'application/json', 'x-pocket': '1', 'x-pocket-locale': t.locale });
  const post = (path: string, body: unknown = {}) => send(path, { method: 'POST', headers: headers(), body: JSON.stringify(body), credentials: 'same-origin' });
  const t: Transport = {
    kind: 'web', origin: location.origin, locale, tool: (name, input) => post(`/api/tools/${name}`, input), me: () => send('/api/me', { headers: headers(), credentials: 'same-origin' }),
    prepare: () => post('/api/session'), track: (type) => void post('/api/track', { type }).catch(() => {}), open: (url) => { window.open(url, '_blank', 'noopener'); }, replay: (id) => send(`/api/replay/${id}`, { headers: headers() }),
    agentKey: (revoke) => post('/api/agent/key', { revoke }), keep: () => post('/api/account/keep'), signOut: () => post('/api/account/logout'), loginUrl: '/auth/login?return_to=%2F%3Fkeep%3D1',
  };
  return t;
}
