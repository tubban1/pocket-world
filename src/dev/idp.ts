import { randomBytes, createHash } from 'node:crypto';
import { Hono } from 'hono';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

/**
 * A tiny, real OpenID Connect provider for local development and tests, so the actual sign-in code path runs.
 * It accepts any name as an account and must never be deployed: only src/dev imports it.
 */
export async function devIdp(issuer: string, clientId: string) {
  const { publicKey, privateKey } = await generateKeyPair('RS256'), jwk = { ...(await exportJWK(publicKey)), kid: 'dev', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { sub: string; nonce: string; challenge: string; redirect: string }>(), web = new Hono();
  web.get('/.well-known/openid-configuration', (c) => c.json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'] }));
  web.get('/jwks', (c) => c.json({ keys: [jwk] }));
  web.get('/authorize', (c) => {
    const q = c.req.query() as Record<string, string>, who = q.as;
    if (!who) return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Local test sign-in</title><body style="font:18px/1.6 Georgia;max-width:26rem;margin:15vh auto;padding:0 20px"><h1>Local test sign-in</h1><p>This page exists only on your own machine.</p><form>${Object.entries(q).map(([k, v]) => `<input type="hidden" name="${k}" value="${v.replace(/[&"<>]/g, '')}">`).join('')}<label>Account name <input name="as" value="tester" style="font:inherit;padding:8px"></label> <button style="font:inherit;padding:8px 16px">Sign in</button></form>`);
    const code = randomBytes(16).toString('hex'); codes.set(code, { sub: who, nonce: q.nonce, challenge: q.code_challenge, redirect: q.redirect_uri });
    const u = new URL(q.redirect_uri); u.searchParams.set('code', code); u.searchParams.set('state', q.state); return c.redirect(u.toString());
  });
  web.post('/token', async (c) => {
    const b = await c.req.parseBody() as Record<string, string>, k = codes.get(b.code); codes.delete(b.code);
    if (!k || b.client_id !== clientId || b.redirect_uri !== k.redirect || createHash('sha256').update(b.code_verifier ?? '').digest('base64url') !== k.challenge) return c.json({ error: 'invalid_grant' }, 400);
    const id_token = await new SignJWT({ nonce: k.nonce }).setProtectedHeader({ alg: 'RS256', kid: 'dev' }).setIssuer(issuer).setAudience(clientId).setSubject(k.sub).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return c.json({ access_token: 'unused', token_type: 'Bearer', id_token });
  });
  return web;
}
