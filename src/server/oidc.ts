import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { accountHash, findOrCreateAccount } from '../game/auth.ts';
import { sha256, token } from '../core/secrets.ts';
import { ms, ts, type App } from '../core/app.ts';
import type { Config } from './config.ts';
import type { Env } from './http.ts';
import { page } from './pages.ts';

const SESSION_MS = 30 * 86400_000;
/** Only paths on this site. Backslashes and double slashes would let a browser leave it. */
export const safeReturn = (p: string | undefined) => (p && /^\/(?![/\\])[^\\\s]*$/.test(p) && p.length < 2000 ? p : '/');

/** Sign-in through any standard OpenID Connect provider. We keep the issuer and subject, never the email or profile. */
export function mountLogin(web: Hono<Env>, app: App, cfg: Config) {
  const secure = cfg.baseUrl.startsWith('https:'), redirect_uri = `${cfg.baseUrl}/auth/callback`;
  let meta: Promise<{ authorization_endpoint: string; token_endpoint: string; issuer: string; keys: ReturnType<typeof createRemoteJWKSet> }> | null = null;
  const discover = () => (meta ??= (async () => {
    const r = await fetch(`${cfg.oidc!.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5_000) });
    if (!r.ok) throw new Error(`OIDC discovery failed: ${r.status}`);
    const d: any = await r.json();
    if (String(d.issuer).replace(/\/+$/, '') !== cfg.oidc!.issuer) throw new Error('OIDC issuer mismatch');
    return { authorization_endpoint: d.authorization_endpoint, token_endpoint: d.token_endpoint, issuer: d.issuer, keys: createRemoteJWKSet(new URL(d.jwks_uri)) };
  })().catch((e) => { meta = null; throw e; }));

  web.get('/auth/login', async (c) => {
    const l = c.var.locale, return_to = safeReturn(c.req.query('return_to'));
    if (!cfg.oidc) return c.html(page(l, { title: l === 'zh' ? '账号登录还没有开放' : 'Sign-in is not open yet', body: `<p>${l === 'zh' ? '你仍然可以用访客身份继续玩，星球会在你最后一次来访后保留七天。' : 'You can keep playing as a guest. Your planet stays for seven days after your last visit.'}</p><p><a class="button primary" href="/">${l === 'zh' ? '回到星球' : 'Back to your planet'}</a></p>` }), 503);
    const d = await discover(), state = token(24), browser = token(24), nonce = token(24), verifier = token(48);
    await app.db.q('INSERT INTO pw.login_states (state_hash, browser_hash, nonce, code_verifier, return_to, expires_at) VALUES ($1,$2,$3,$4,$5,$6)', [sha256(state), sha256(browser), nonce, verifier, return_to, ts(app.now() + 10 * 60_000)]);
    setCookie(c, 'pw_login', browser, { httpOnly: true, secure, sameSite: 'Lax', path: '/auth', maxAge: 600 });
    const u = new URL(d.authorization_endpoint);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: cfg.oidc.clientId, redirect_uri, scope: 'openid', state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })) u.searchParams.set(k, v);
    return c.redirect(u.toString());
  });
  web.get('/auth/callback', async (c) => {
    const l = c.var.locale;
    const sorry = () => c.html(page(l, { title: l === 'zh' ? '这次登录没有完成' : 'That sign-in did not finish', body: `<p>${l === 'zh' ? '没有任何改变，你的星球还在。' : 'Nothing changed and your planet is safe.'}</p><p><a class="button primary" href="/">${l === 'zh' ? '回到星球' : 'Back to your planet'}</a></p>` }), 400);
    const [s] = await app.db.q('DELETE FROM pw.login_states WHERE state_hash=$1 RETURNING *', [sha256(c.req.query('state') ?? '')]);
    if (!cfg.oidc || !s || ms(s.expires_at) <= app.now() || s.browser_hash !== sha256(getCookie(c, 'pw_login') ?? '') || !c.req.query('code')) return sorry();
    try {
      const d = await discover();
      const r = await fetch(d.token_endpoint, { method: 'POST', signal: AbortSignal.timeout(8_000), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: c.req.query('code')!, redirect_uri, client_id: cfg.oidc.clientId, code_verifier: s.code_verifier, ...(cfg.oidc.clientSecret ? { client_secret: cfg.oidc.clientSecret } : {}) }) });
      const t: any = await r.json();
      const { payload } = await jwtVerify(t.id_token, d.keys, { issuer: d.issuer, audience: cfg.oidc.clientId, algorithms: ['RS256', 'ES256', 'PS256', 'EdDSA'], clockTolerance: 60 });
      if (payload.nonce !== s.nonce || !payload.sub) return sorry();
      const account = await findOrCreateAccount(app, d.issuer, payload.sub), secret = token(32);
      await app.db.q('INSERT INTO pw.account_sessions (secret_hash, account_id, expires_at) VALUES ($1,$2,$3)', [accountHash(secret), account, ts(app.now() + SESSION_MS)]);
      setCookie(c, 'pw_account', secret, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: SESSION_MS / 1000 });
      setCookie(c, 'pw_login', '', { path: '/auth', maxAge: 0 });
      return c.redirect(s.return_to);
    } catch (e: any) { app.log({ level: 'warn', msg: 'login_failed', error: String(e.code ?? e.name) }); return sorry(); }
  });
}
