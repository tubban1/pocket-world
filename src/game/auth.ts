import type { Q } from '../core/db.ts';
import { sha256, token } from '../core/secrets.ts';
import { ms, ts, type App } from '../core/app.ts';
import { refuse } from '../world/refuse.ts';
import { RULES } from '../world/rules.ts';

/** Who is calling. `bootstrap` is a private secret nobody has used yet: all it can do is create one world. */
export interface Actor { guestId?: string; guestExpires?: number; bootstrap?: string; accountId?: string; scopes?: string[] }
export interface Credentials { guestSecret?: string; accessToken?: string; accountSession?: string }
export const SCOPES = ['world:read', 'world:write', 'world:claim', 'ai:manage'] as const;
export const GUEST_ACCESS_PREFIX = 'pwg_', OAUTH_PREFIX = 'pwo_', WORLD_KEY_PREFIX = 'pwk_';
export const guestHash = (secret: string) => sha256(`guest:${secret}`);
export const accountHash = (secret: string) => sha256(`account:${secret}`);
/** The same 256-bit secret whether it arrives in a cookie, a private header, an MCP session id or a world key. */
export const SECRET = /^(?:pwk_)?[A-Za-z0-9_-]{43,128}$/;
export const newWorldKey = () => WORLD_KEY_PREFIX + token(32);
export class InvalidToken extends Error { constructor() { super('invalid_token'); } }

export async function identify(app: App, cred: Credentials): Promise<Actor> {
  const now = app.now(), actor: Actor = {};
  if (cred.accessToken?.startsWith(OAUTH_PREFIX)) {
    const [t] = await app.db.q("SELECT account_id, scopes, resource FROM pw.oauth_tokens WHERE token_hash=$1 AND kind='access' AND revoked_at IS NULL AND expires_at > $2", [sha256(cred.accessToken), ts(now)]);
    if (!t || t.resource !== `${app.baseUrl}/mcp`) throw new InvalidToken();
    return { accountId: t.account_id, scopes: t.scopes };
  }
  if (cred.accessToken?.startsWith(GUEST_ACCESS_PREFIX)) {
    const [g] = await app.db.q('SELECT s.id, s.expires_at FROM pw.guest_access a JOIN pw.guest_sessions s ON s.id = a.guest_id WHERE a.token_hash=$1 AND a.revoked_at IS NULL AND a.expires_at > $2 AND s.revoked_at IS NULL AND s.expires_at > $2', [sha256(cred.accessToken), ts(now)]);
    if (!g) throw new InvalidToken();
    return { guestId: g.id, guestExpires: ms(g.expires_at) };
  }
  if (cred.accessToken && !cred.accessToken.startsWith(WORLD_KEY_PREFIX)) throw new InvalidToken();
  if (cred.accountSession && SECRET.test(cred.accountSession)) {
    const [a] = await app.db.q('SELECT account_id FROM pw.account_sessions WHERE secret_hash=$1 AND revoked_at IS NULL AND expires_at > $2', [accountHash(cred.accountSession), ts(now)]);
    if (a) { actor.accountId = a.account_id; actor.scopes = [...SCOPES]; }
  }
  const secret = cred.guestSecret ?? cred.accessToken;
  if (secret && SECRET.test(secret)) {
    const [g] = await app.db.q('SELECT id, expires_at, revoked_at FROM pw.guest_sessions WHERE secret_hash=$1', [guestHash(secret)]);
    if (!g) actor.bootstrap = secret;
    else if (!g.revoked_at && ms(g.expires_at) > now) {
      actor.guestId = g.id; actor.guestExpires = ms(g.expires_at);
      if (ms(g.expires_at) - now < RULES.guestTtlMs - 3600_000) {
        actor.guestExpires = now + RULES.guestTtlMs;
        await app.db.q('UPDATE pw.guest_sessions SET expires_at=$2 WHERE id=$1', [g.id, ts(actor.guestExpires)]);
        await app.db.q('UPDATE pw.jobs SET due_at=$2 WHERE unique_key=$1', [`expire:${g.id}`, ts(actor.guestExpires)]);
      }
    } else if (secret.startsWith(WORLD_KEY_PREFIX) || cred.accessToken) throw new InvalidToken();
  }
  return actor;
}
export const scopeOf = (a: Actor) => (a.accountId && !a.guestId ? `account:${a.accountId}` : `guest:${a.guestId}`);
export const owns = (w: { owner_guest: string | null; owner_account: string | null }, a: Actor) => (!!a.guestId && w.owner_guest === a.guestId) || (!!a.accountId && w.owner_account === a.accountId);
/** A person signed in on the web owns both doors at once; an OAuth client owns only what it was granted. */
export function allow(a: Actor, scope: (typeof SCOPES)[number]) {
  if (!a.guestId && !a.accountId) refuse('no_world');
  if (a.accountId && !a.guestId && !a.scopes?.includes(scope)) refuse('scope', { scope });
}
export async function homeOf(q: Q, a: Actor): Promise<string | null> {
  if (!a.guestId && !a.accountId) return null;
  const [r] = await q("SELECT id FROM pw.planets WHERE kind='home' AND deleted_at IS NULL AND ((owner_guest IS NOT NULL AND owner_guest=$1) OR (owner_account IS NOT NULL AND owner_account=$2)) ORDER BY (owner_guest IS NOT NULL) DESC LIMIT 1", [a.guestId ?? null, a.accountId ?? null]);
  return r?.id ?? null;
}
/** At most 30 minutes, revocable, for a view that must not send its long secret with every request. */
export async function issueGuestAccess(app: App, a: Actor) {
  if (!a.guestId) return refuse('no_world');
  const t = GUEST_ACCESS_PREFIX + token(32), expires = app.now() + RULES.guestAccessMs;
  await app.db.q('INSERT INTO pw.guest_access (guest_id, token_hash, scopes, expires_at) VALUES ($1,$2,$3,$4)', [a.guestId, sha256(t), ['world:read', 'world:write'], ts(expires)]);
  return { access_token: t, expires_at: new Date(expires).toISOString() };
}
/** A key the owner hands to their own agent. One at a time: a new key, or taking it back, ends the old one. It never shows the browser's own secret. */
export async function agentKey(app: App, a: Actor, revoke: boolean) {
  if (!a.guestId) return refuse('no_world'); const now = app.now(), t = GUEST_ACCESS_PREFIX + token(32), expires = Math.min(now + RULES.agentKeyMs, a.guestExpires ?? now + RULES.guestTtlMs);
  return app.db.tx(async (q) => { await q("UPDATE pw.guest_access SET revoked_at=$2 WHERE guest_id=$1 AND revoked_at IS NULL AND 'agent'=ANY(scopes)", [a.guestId, ts(now)]); if (revoke) return { revoked: true }; await q('INSERT INTO pw.guest_access (guest_id, token_hash, scopes, expires_at) VALUES ($1,$2,$3,$4)', [a.guestId, sha256(t), ['world:read', 'world:write', 'agent'], ts(expires)]); return { key: t, expires_at: new Date(expires).toISOString() }; });
}
export async function findOrCreateAccount(app: App, issuer: string, subject: string): Promise<string> {
  const [a] = await app.db.q('INSERT INTO pw.accounts (issuer, subject) VALUES ($1,$2) ON CONFLICT (issuer, subject) DO UPDATE SET subject=excluded.subject RETURNING id', [issuer, subject]);
  return a.id;
}
export async function limit(app: App, key: string, max: number, windowMs: number) {
  const now = app.now(), start = Math.floor(now / windowMs) * windowMs;
  const [r] = await app.db.q('INSERT INTO pw.rate_counters (key, window_start) VALUES ($1,$2) ON CONFLICT (key, window_start) DO UPDATE SET n = rate_counters.n + 1 RETURNING n', [app.vault.mac('rate', key), ts(start)]);
  if (r.n > max) refuse('too_fast', { s: Math.ceil((start + windowMs - now) / 1000) });
}
