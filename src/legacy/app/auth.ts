import { RULES } from '../domain/rules.ts';
import { fail } from './errors.ts';
import { sha256, token } from '../../core/secrets.ts';
import { ms, ts, type App } from './store.ts';

/** Who is calling. `bootstrap` is a private secret that has not (yet) been stored: it can only create a guest. */
export interface Actor { guestId?: string; guestExpires?: number; cohort?: string; bootstrap?: string; accountId?: string; scopes?: string[] }
export interface Credentials { guestSecret?: string; accessToken?: string; accountSession?: string }
export const GUEST_ACCESS_PREFIX = 'pwg_', OAUTH_PREFIX = 'pwo_';
export const guestHash = (secret: string) => sha256(`guest:${secret}`);
export const accountHash = (secret: string) => sha256(`account:${secret}`);
const SECRET = /^[A-Za-z0-9_-]{43,128}$/;

export async function identify(app: App, cred: Credentials): Promise<Actor> {
  const now = app.now(), actor: Actor = {};
  if (cred.accessToken?.startsWith(OAUTH_PREFIX)) {
    const [t] = await app.db.q("SELECT account_id, scopes, resource FROM pw.oauth_tokens WHERE token_hash=$1 AND kind='access' AND revoked_at IS NULL AND expires_at > $2", [sha256(cred.accessToken), ts(now)]);
    if (!t || t.resource !== `${app.baseUrl}/mcp`) throw new InvalidToken();
    return { accountId: t.account_id, scopes: t.scopes };
  }
  if (cred.accessToken) {
    const [g] = cred.accessToken.startsWith(GUEST_ACCESS_PREFIX)
      ? await app.db.q('SELECT s.id, s.expires_at, s.cohort FROM pw.guest_access a JOIN pw.guest_sessions s ON s.id = a.guest_id WHERE a.token_hash=$1 AND a.revoked_at IS NULL AND a.expires_at > $2 AND s.revoked_at IS NULL AND s.expires_at > $2', [sha256(cred.accessToken), ts(now)])
      : [];
    if (!g) throw new InvalidToken();
    return { guestId: g.id, guestExpires: ms(g.expires_at), cohort: g.cohort };
  }
  if (cred.accountSession && SECRET.test(cred.accountSession)) {
    const [a] = await app.db.q('SELECT account_id FROM pw.account_sessions WHERE secret_hash=$1 AND revoked_at IS NULL AND expires_at > $2', [accountHash(cred.accountSession), ts(now)]);
    if (a) { actor.accountId = a.account_id; actor.scopes = ['player:read', 'player:write', 'player:claim', 'ai:manage']; }
  }
  if (cred.guestSecret && SECRET.test(cred.guestSecret)) {
    const [g] = await app.db.q('SELECT id, expires_at, revoked_at, cohort FROM pw.guest_sessions WHERE secret_hash=$1', [guestHash(cred.guestSecret)]);
    if (!g) actor.bootstrap = cred.guestSecret;
    else if (!g.revoked_at && ms(g.expires_at) > now) {
      actor.guestId = g.id; actor.guestExpires = ms(g.expires_at); actor.cohort = g.cohort;
      if (ms(g.expires_at) - now < RULES.guestTtlMs - 3600_000) {
        actor.guestExpires = now + RULES.guestTtlMs;
        await app.db.q('UPDATE pw.guest_sessions SET expires_at=$2 WHERE id=$1', [g.id, ts(actor.guestExpires)]);
        await app.db.q("UPDATE pw.jobs SET due_at=$2 WHERE unique_key=$1", [`guest_expire:${g.id}`, ts(actor.guestExpires)]);
      }
    }
  }
  return actor;
}
export class InvalidToken extends Error { constructor() { super('invalid_token'); } }

/** A ≤30 minute, revocable token for clients that must not hold the seven-day secret in every request. */
export async function issueGuestAccess(app: App, actor: Actor) {
  if (!actor.guestId) return fail('no_identity');
  const t = GUEST_ACCESS_PREFIX + token(32), expires = app.now() + RULES.guestAccessMs;
  await app.db.q('INSERT INTO pw.guest_access (guest_id, token_hash, scopes, expires_at) VALUES ($1,$2,$3,$4)', [actor.guestId, sha256(t), ['player:read', 'player:write'], ts(expires)]);
  return { access_token: t, expires_at: new Date(expires).toISOString() };
}
/** One-time code proving control of the guest role. Only ever returned to the same private web session. */
export async function issueClaimCode(app: App, actor: Actor) {
  if (!actor.guestId) return fail('no_identity');
  const [c] = await app.db.q('SELECT id FROM pw.characters WHERE guest_id=$1 AND deleted_at IS NULL', [actor.guestId]);
  if (!c) return fail('no_identity');
  const code = token(24), expires = app.now() + RULES.claimCodeMs;
  await app.db.tx(async (q) => {
    await q('DELETE FROM pw.claim_codes WHERE guest_id=$1 AND used_at IS NULL', [actor.guestId]);
    await q('INSERT INTO pw.claim_codes (code_hash, guest_id, character_id, expires_at) VALUES ($1,$2,$3,$4)', [sha256(`claim:${code}`), actor.guestId, c.id, ts(expires)]);
  });
  return { claim_code: code, character_id: c.id as string, expires_at: new Date(expires).toISOString() };
}
export async function findOrCreateAccount(app: App, issuer: string, subject: string): Promise<string> {
  const [a] = await app.db.q('INSERT INTO pw.accounts (issuer, subject) VALUES ($1,$2) ON CONFLICT (issuer, subject) DO UPDATE SET subject=excluded.subject RETURNING id', [issuer, subject]);
  return a.id;
}
