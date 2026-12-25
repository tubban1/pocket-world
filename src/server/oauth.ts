import { randomUUID, createHash } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { OAUTH_PREFIX, accountHash } from '../app/auth.ts';
import { limit } from '../app/commands.ts';
import { GameError } from '../app/errors.ts';
import { sha256, token } from '../app/secrets.ts';
import { ms, ts, type App } from '../app/store.ts';
import type { Env } from './http.ts';
import { page, esc } from './pages.ts';

export const SCOPES = ['player:read', 'player:write', 'player:claim', 'ai:manage'] as const;
const CODE_MS = 5 * 60_000, ACCESS_MS = 60 * 60_000, REFRESH_MS = 30 * 86400_000;
const SCOPE_TEXT: Record<string, [string, string]> = {
  'player:read': ['查看你的角色、日记和它眼中的小镇', 'See your character, its diary and the town around it'],
  'player:write': ['替你行动：走动、说话、参加故事', 'Act for you: walk, talk and take part in stories'],
  'player:claim': ['把访客角色保存到你的账号', 'Save a guest character to your account'],
  'ai:manage': ['在你设定的每日上限内管理智能托管', 'Manage AI autopilot within the daily limit you set'],
};
const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
/** https, loopback http for native apps, or an app's own scheme. Never a scheme a browser would execute. */
export function validRedirect(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 500) return false;
  let u: URL; try { u = new URL(raw); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:' || loopback(u)) return true;
  return u.protocol !== 'http:' && /^[a-z][a-z0-9+.-]{2,}:$/.test(u.protocol) && !/^(javascript|data|vbscript|file|blob|about|view-source|ws|wss|ftp|mailto):$/.test(u.protocol);
}
/** Exact match, except that a native app may use any port on its own loopback address (RFC 8252). */
export function redirectMatches(registered: string[], given: string) {
  if (registered.includes(given)) return true;
  let g: URL; try { g = new URL(given); } catch { return false; }
  return loopback(g) && registered.some((r) => { const u = new URL(r); return loopback(u) && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search; });
}
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url');
const oauthError = (c: Context, status: 400 | 401 | 429, error: string, error_description: string) => c.json({ error, error_description }, status, { 'cache-control': 'no-store' });

export function mountOAuth(web: Hono<Env>, app: App) {
  const issuer = app.baseUrl, resource = `${issuer}/mcp`;
  const guarded = async (c: Context<Env>, key: string, max: number, window: number) => {
    try { await limit(app, `${key}:${c.var.ip}`, max, window); return null; } catch (e) { if (e instanceof GameError) return oauthError(c, 429, 'temporarily_unavailable', 'Too many requests'); throw e; }
  };
  const protectedResource = (c: Context) => c.json({ resource, authorization_servers: [issuer], scopes_supported: SCOPES, bearer_methods_supported: ['header'], resource_name: 'Pocket World' }, 200, { 'access-control-allow-origin': '*' });
  web.get('/.well-known/oauth-protected-resource', protectedResource);
  web.get('/.well-known/oauth-protected-resource/mcp', protectedResource);
  web.get('/.well-known/oauth-authorization-server', (c) => c.json({
    issuer, authorization_endpoint: `${issuer}/oauth/authorize`, token_endpoint: `${issuer}/oauth/token`, registration_endpoint: `${issuer}/oauth/register`, revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: SCOPES, authorization_response_iss_parameter_supported: true,
  }, 200, { 'access-control-allow-origin': '*' }));

  web.post('/oauth/register', async (c) => {
    const busy = await guarded(c, 'register', 20, 3600_000); if (busy) return busy;
    const b: any = await c.req.json().catch(() => null), uris = b?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(validRedirect)) return oauthError(c, 400, 'invalid_redirect_uri', 'redirect_uris must be https, loopback http or an app scheme');
    if (b.token_endpoint_auth_method && b.token_endpoint_auth_method !== 'none') return oauthError(c, 400, 'invalid_client_metadata', 'Only public clients using PKCE are supported');
    const client_id = `pwc_${token(18)}`, client_name = String(b.client_name ?? 'An MCP client').replace(/[\p{C}<>]/gu, '').trim().slice(0, 60) || 'An MCP client';
    await app.db.q('INSERT INTO pw.oauth_clients (client_id, client_name, redirect_uris) VALUES ($1,$2,$3)', [client_id, client_name, uris]);
    return c.json({ client_id, client_name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], client_id_issued_at: Math.floor(app.now() / 1000) }, 201, { 'cache-control': 'no-store' });
  });

  /** Everything that must hold before we may redirect anywhere, then everything that is reported by redirect. */
  async function parse(p: URLSearchParams) {
    const [client] = await app.db.q('SELECT * FROM pw.oauth_clients WHERE client_id=$1', [p.get('client_id') ?? '']);
    const redirect_uri = p.get('redirect_uri') ?? (client?.redirect_uris.length === 1 ? client.redirect_uris[0] : '');
    if (!client || !redirectMatches(client.redirect_uris, redirect_uri)) return { fatal: true as const };
    const scopes = [...new Set((p.get('scope') || 'player:read player:write').split(/\s+/).filter((s) => s && s !== 'offline_access'))];
    const wanted = (p.get('resource') || resource).replace(/\/+$/, '');
    const error = p.get('response_type') !== 'code' ? 'unsupported_response_type' : p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(p.get('code_challenge') ?? '') ? 'invalid_request'
      : !scopes.length || scopes.some((s) => !SCOPES.includes(s as never)) ? 'invalid_scope' : wanted !== resource && wanted !== issuer ? 'invalid_target' : null;
    return { fatal: false as const, client, redirect_uri, scopes, error, state: p.get('state'), challenge: p.get('code_challenge') ?? '' };
  }
  const back = (uri: string, params: Record<string, string | null>) => { const u = new URL(uri); for (const [k, v] of Object.entries({ ...params, iss: issuer })) if (v !== null) u.searchParams.set(k, v); return u.toString(); };
  const session = async (c: Context) => {
    const raw = getCookie(c, 'pw_account'); if (!raw) return null;
    const [a] = await app.db.q('SELECT account_id FROM pw.account_sessions WHERE secret_hash=$1 AND revoked_at IS NULL AND expires_at > $2', [accountHash(raw), ts(app.now())]);
    return a ? { account: a.account_id as string, raw } : null;
  };
  const proof = (raw: string, query: string) => app.vault.mac('consent', `${sha256(raw)}\0${query}`);

  web.get('/oauth/authorize', async (c) => {
    const url = new URL(c.req.url), r = await parse(url.searchParams), l = c.var.locale;
    if (r.fatal) return c.html(page(l, { title: l === 'zh' ? '这个连接请求不完整' : 'This connection request is incomplete', body: `<p>${l === 'zh' ? '请求来源没有登记过，所以没有继续。请回到你的应用重新连接。' : 'We do not recognise where this came from, so nothing was shared. Go back to your app and connect again.'}</p>` }), 400);
    if (r.error) return c.redirect(back(r.redirect_uri, { error: r.error, state: r.state }));
    const me = await session(c);
    if (!me) return c.redirect(`/auth/login?return_to=${encodeURIComponent(url.pathname + url.search)}`);
    const names = await app.db.q("SELECT nickname FROM pw.characters WHERE account_id=$1 AND deleted_at IS NULL ORDER BY created_at LIMIT 3", [me.account]);
    const i = l === 'zh' ? 0 : 1, host = new URL(r.redirect_uri).host || new URL(r.redirect_uri).protocol;
    return c.html(page(l, {
      title: l === 'zh' ? `让 ${r.client.client_name} 走进灯下镇？` : `Let ${r.client.client_name} into Underlamp?`,
      body: `<p class="soft">${l === 'zh' ? '连接后会回到' : 'You will return to'} <b>${esc(host)}</b>${names.length ? ` · ${l === 'zh' ? '你的角色' : 'Your character'}: <b>${esc(names.map((n) => n.nickname).join(', '))}</b>` : ''}</p>
        <ul>${r.scopes.map((s) => `<li>${esc(SCOPE_TEXT[s][i])}</li>`).join('')}</ul>
        <p class="soft">${l === 'zh' ? '它看不到你的邮箱，也不能替你付费。你可以随时断开。' : 'It cannot see your email or spend money for you. You can disconnect at any time.'}</p>
        <form method="post" action="/oauth/authorize"><input type="hidden" name="q" value="${esc(url.search.slice(1))}"><input type="hidden" name="proof" value="${proof(me.raw, url.search.slice(1))}">
        <div class="row"><button name="allow" value="1" class="primary">${l === 'zh' ? '允许' : 'Allow'}</button><button name="allow" value="0">${l === 'zh' ? '不了' : 'Not now'}</button></div></form>`,
      formAction: r.redirect_uri,
    }));
  });
  web.post('/oauth/authorize', async (c) => {
    const b = await c.req.parseBody(), query = String(b.q ?? ''), me = await session(c);
    if (!me || !app.vault.same(String(b.proof ?? ''), proof(me.raw, query))) return c.text('This page has expired. Please start again from your app.', 400);
    const r = await parse(new URLSearchParams(query));
    if (r.fatal) return c.text('Bad request', 400);
    if (r.error) return c.redirect(back(r.redirect_uri, { error: r.error, state: r.state }));
    if (b.allow !== '1') return c.redirect(back(r.redirect_uri, { error: 'access_denied', state: r.state }));
    const code = token(32);
    await app.db.q('INSERT INTO pw.oauth_codes (code_hash, client_id, account_id, redirect_uri, code_challenge, scopes, resource, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [sha256(code), r.client.client_id, me.account, r.redirect_uri, r.challenge, r.scopes, resource, ts(app.now() + CODE_MS)]);
    return c.redirect(back(r.redirect_uri, { code, state: r.state }));
  });

  async function issue(q: App['db']['q'], o: { family: string; client: string; account: string; scopes: string[] }) {
    const access = OAUTH_PREFIX + token(32), refresh = `pwr_${token(32)}`, now = app.now();
    await q(`INSERT INTO pw.oauth_tokens (kind, token_hash, family_id, client_id, account_id, scopes, resource, expires_at) VALUES ('access',$1,$3,$4,$5,$6,$7,$8), ('refresh',$2,$3,$4,$5,$6,$7,$9)`,
      [sha256(access), sha256(refresh), o.family, o.client, o.account, o.scopes, resource, ts(now + ACCESS_MS), ts(now + REFRESH_MS)]);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: o.scopes.join(' ') };
  }
  web.post('/oauth/token', async (c) => {
    const busy = await guarded(c, 'token', 120, 60_000); if (busy) return busy;
    const b = await c.req.parseBody() as Record<string, string>, now = app.now();
    if (b.resource && ![resource, issuer].includes(b.resource.replace(/\/+$/, ''))) return oauthError(c, 400, 'invalid_target', 'Unknown resource');
    // Replaying a spent code or refresh token means it leaked: the whole family is revoked, so this must commit rather than roll back.
    const out = await app.db.tx(async (q) => {
      if (b.grant_type === 'authorization_code') {
        const [k] = await q('SELECT * FROM pw.oauth_codes WHERE code_hash=$1 FOR UPDATE', [sha256(b.code ?? '')]);
        if (!k || k.client_id !== b.client_id) return null;
        if (k.used_at) { await q('UPDATE pw.oauth_tokens SET revoked_at=$2 WHERE client_id=$1 AND account_id=$3 AND revoked_at IS NULL', [k.client_id, ts(now), k.account_id]); return null; }
        if (ms(k.expires_at) <= now || (b.redirect_uri && b.redirect_uri !== k.redirect_uri) || !b.code_verifier || !app.vault.same(s256(b.code_verifier), k.code_challenge)) return null;
        await q('UPDATE pw.oauth_codes SET used_at=$2 WHERE code_hash=$1', [k.code_hash, ts(now)]);
        return issue(q, { family: randomUUID(), client: k.client_id, account: k.account_id, scopes: k.scopes });
      }
      const [t] = await q("SELECT * FROM pw.oauth_tokens WHERE token_hash=$1 AND kind='refresh' FOR UPDATE", [sha256(b.refresh_token ?? '')]);
      if (!t || t.client_id !== b.client_id) return null;
      if (t.revoked_at) { await q('UPDATE pw.oauth_tokens SET revoked_at=$2 WHERE family_id=$1 AND revoked_at IS NULL', [t.family_id, ts(now)]); return null; }
      if (ms(t.expires_at) <= now) return null;
      const asked = b.scope ? b.scope.split(/\s+/).filter(Boolean) : t.scopes; if (asked.some((s: string) => !t.scopes.includes(s))) return null;
      await q('UPDATE pw.oauth_tokens SET revoked_at=$2 WHERE family_id=$1 AND revoked_at IS NULL', [t.family_id, ts(now)]);
      return issue(q, { family: t.family_id, client: t.client_id, account: t.account_id, scopes: asked });
    });
    if (!['authorization_code', 'refresh_token'].includes(b.grant_type)) return oauthError(c, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token');
    return out ? c.json(out, 200, { 'cache-control': 'no-store' }) : oauthError(c, 400, 'invalid_grant', 'The grant is invalid, expired or already used');
  });
  web.post('/oauth/revoke', async (c) => {
    const b = await c.req.parseBody();
    await app.db.q('UPDATE pw.oauth_tokens SET revoked_at=$2 WHERE revoked_at IS NULL AND family_id = (SELECT family_id FROM pw.oauth_tokens WHERE token_hash=$1)', [sha256(String(b.token ?? '')), ts(app.now())]);
    return c.body(null, 200);
  });
}
