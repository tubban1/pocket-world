import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { GUEST_ACCESS_PREFIX, InvalidToken, OAUTH_PREFIX, accountHash, identify, issueClaimCode, issueGuestAccess, type Actor } from '../app/auth.ts';
import { limit } from '../app/commands.ts';
import { GameError } from '../app/errors.ts';
import { drain, ensureMaintenance } from '../app/jobs.ts';
import { publicStory, invitationView } from '../app/queries.ts';
import { sha256, token } from '../app/secrets.ts';
import { CHAR_PRIVATE, Tx, privateChar, ts } from '../app/store.ts';
import { executeTool, type Service } from '../app/tools.ts';
import { PACK } from '../content/index.ts';
import type { Locale } from '../domain/types.ts';
import { asset } from './assets.ts';
import { card, townCard } from './cards.ts';
import type { Config } from './config.ts';
import { mcpHandler, type McpAuth } from './mcp.ts';
import { mountOAuth } from './oauth.ts';
import { mountLogin } from './oidc.ts';
import { esc } from './pages.ts';

export type Env = { Variables: { ip: string; locale: Locale; rid: string }; Bindings: { ip?: string } };
const GUEST_COOKIE_S = 8 * 86400, SECRET = /^[A-Za-z0-9_-]{43,128}$/, PUBLIC_ID = /^[A-Za-z0-9_-]{16,128}$/;
export const pickLocale = (v: string | undefined | null): Locale => (/^\s*zh/i.test(v ?? '') ? 'zh' : 'en');

export function createWeb(s: Service, cfg: Config) {
  const { app } = s, web = new Hono<Env>(), secure = cfg.baseUrl.startsWith('https:'), ours = (o: string | undefined) => !!o && cfg.origins.includes(o);
  const hosts = new Set([...cfg.hosts, ...(cfg.production ? [] : [`localhost:${cfg.port}`, `127.0.0.1:${cfg.port}`])]);

  web.onError((e, c) => {
    if (e instanceof GameError) return c.json(e.envelope(c.var.locale ?? 'en'), 400);
    if (e instanceof InvalidToken) return c.json(new GameError('guest_expired').envelope(c.var.locale ?? 'en'), 401);
    app.log({ level: 'error', msg: 'http_failed', path: c.req.path.replace(/[A-Za-z0-9_-]{16,}/g, ':id'), rid: c.var.rid, error: `${(e as any).code ?? ''} ${e.message}`.trim().slice(0, 200) });
    return c.json(new GameError('internal').envelope(c.var.locale ?? 'en'), 500);
  });
  web.use('*', async (c, next) => {
    const started = performance.now(), rid = token(9);
    c.set('rid', rid);
    c.set('ip', sha256(`${cfg.sessionSecret}:${cfg.trustProxy ? c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? '' : c.env?.ip ?? ''}`).slice(0, 24)); // keyed hash: the raw address goes no further
    c.set('locale', pickLocale(c.req.query('lang') ?? c.req.header('x-pocket-locale') ?? getCookie(c, 'pw_lang') ?? c.req.header('accept-language')));
    await next();
    c.res.headers.set('x-request-id', rid); c.res.headers.set('x-content-type-options', 'nosniff'); c.res.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    if (secure) c.res.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (c.res.headers.get('content-type')?.startsWith('text/html')) {
      if (!c.res.headers.has('content-security-policy')) c.res.headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'`);
      c.res.headers.set('cache-control', c.res.headers.get('cache-control') ?? 'no-store');
    }
    if (!c.req.path.startsWith('/assets/')) app.log({ level: 'info', msg: 'http', rid, method: c.req.method, path: c.req.path.replace(/[A-Za-z0-9_-]{16,}/g, ':id'), status: c.res.status, ms: Math.round(performance.now() - started) });
  });

  // ── MCP ───────────────────────────────────────────────────────────────────────────────────────
  const auths = new WeakMap<Request, McpAuth>(), byKey = new Map<string, McpAuth>();
  const mcp = mcpHandler(s, { oauth: true, auth: (r) => auths.get(r) ?? byKey.get(r.headers.get('x-pocket-rid') ?? '') });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'www-authenticate, mcp-session-id, mcp-protocol-version, x-request-id', 'access-control-max-age': '86400' };
  web.all('/mcp', async (c) => {
    // No cookie is ever read here, so foreign origins gain nothing; the Host check stops DNS rebinding.
    if (c.req.method === 'OPTIONS') return c.body(null, 204, { ...CORS, 'access-control-allow-headers': c.req.header('access-control-request-headers') ?? '*' });
    if (!hosts.has(c.req.header('host') ?? new URL(c.req.url).host)) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Unknown host' } }, 403);
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1], guestSecret = c.req.header('x-pocket-guest');
    let actor: Actor = {};
    try { if (bearer || guestSecret) actor = await identify(app, bearer ? { accessToken: bearer } : { guestSecret }); } catch (e) {
      if (!(e instanceof InvalidToken)) throw e;
      return c.json({ error: 'invalid_token', error_description: 'The access token is invalid or has expired' }, 401, { ...CORS, 'www-authenticate': `Bearer resource_metadata="${cfg.baseUrl}/.well-known/oauth-protected-resource/mcp", error="invalid_token", scope="player:read player:write"` });
    }
    const [own] = actor.guestId || actor.accountId ? await app.db.q('SELECT locale FROM pw.characters WHERE (guest_id=$1 OR account_id=$2) AND deleted_at IS NULL LIMIT 1', [actor.guestId ?? null, actor.accountId ?? null]) : [];
    const said = c.req.header('x-pocket-locale') ?? c.req.header('accept-language');
    const auth: McpAuth = { actor, ip: c.var.ip, locale: said ? pickLocale(said) : own?.locale, hadCredentials: !!(bearer || guestSecret) };
    // The SDK may rebuild the Request it hands to the factory, so the binding also travels by a one-time key set here (any inbound value is overwritten).
    const headers = new Headers(c.req.raw.headers); headers.set('x-pocket-rid', c.var.rid); headers.delete('x-pocket-guest');
    const request = new Request(c.req.raw, { headers }); auths.set(request, auth); byKey.set(c.var.rid, auth);
    try {
      const r = await mcp.fetch(request), body = await r.arrayBuffer(); // tools never stream, so the binding can end with the call
      const out = new Response(body.byteLength ? body : null, { status: r.status, headers: r.headers });
      for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
      return out;
    } finally { byKey.delete(c.var.rid); }
  });
  web.use('/oauth/*', bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: 'invalid_request' }, 413) }));
  mountOAuth(web, app);
  mountLogin(web, app, cfg);

  // ── Web and MCP App API ───────────────────────────────────────────────────────────────────────
  web.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ status: 'error', error: { code: 'invalid_input', message: 'Too large', retryable: false } }, 413) }));
  web.options('/api/*', (c) => c.body(null, 204, { ...CORS, 'access-control-allow-headers': 'authorization, content-type, x-pocket-guest, x-pocket-locale' }));
  /**
   * Two separate doors. A caller that brings its own credential header is served cross-origin and its cookies are ignored.
   * A cookie caller must be this site: right Origin plus a header that no plain cross-site form can send.
   */
  async function caller(c: Context<Env>, write: boolean): Promise<Actor> {
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1], guest = c.req.header('x-pocket-guest');
    c.header('access-control-allow-origin', '*');
    if (bearer || guest) return identify(app, bearer ? { accessToken: bearer } : { guestSecret: guest });
    const from = c.req.header('origin');
    const guestSecret = getCookie(c, 'pw_guest'), accountSession = getCookie(c, 'pw_account');
    if (write && (guestSecret || accountSession) && (!ours(from) || c.req.header('x-pocket') !== '1')) throw new GameError('invalid_input', { detail: 'origin' });
    return identify(app, { guestSecret, accountSession });
  }
  const guestCookie = (c: Context, secret: string) => setCookie(c, 'pw_guest', secret, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: GUEST_COOKIE_S });

  /** What this browser already has. A plain read: it creates nothing. */
  web.get('/api/me', async (c) => {
    const actor = await caller(c, false), now = app.now();
    const rows = actor.guestId || actor.accountId ? await app.db.q(`SELECT c.*, ${CHAR_PRIVATE} FROM pw.characters c WHERE (c.guest_id=$1 OR c.account_id=$2) AND c.deleted_at IS NULL ORDER BY (c.guest_id IS NOT NULL) DESC, c.last_seen_at DESC LIMIT 10`, [actor.guestId ?? null, actor.accountId ?? null]) : [];
    if (actor.guestId && getCookie(c, 'pw_guest')) guestCookie(c, getCookie(c, 'pw_guest')!); // sliding expiry
    return c.json({ status: 'ok', data: { signed_in: !!actor.accountId, guest: !!actor.guestId, characters: rows.map((r) => ({ ...privateChar(c.var.locale, r, r, now), saved: !!r.account_id })), features: { login: !!cfg.oidc, ai: app.aiEnabled } } });
  });
  /** Give this browser a private secret. Nothing is stored until a character is created with it. */
  web.post('/api/session', async (c) => {
    if (!ours(c.req.header('origin')) || c.req.header('x-pocket') !== '1') throw new GameError('invalid_input', { detail: 'origin' });
    const old = getCookie(c, 'pw_guest'), actor = old ? await identify(app, { guestSecret: old }) : {};
    if (!old || !SECRET.test(old) || (!actor.guestId && !actor.bootstrap)) guestCookie(c, token(32)); else guestCookie(c, old);
    return c.json({ status: 'ok', data: {} });
  });
  /** For clients that present the private secret by header (the MCP App view): trade it for a short-lived token. */
  web.post('/api/guest/token', async (c) => {
    const guest = c.req.header('x-pocket-guest') ?? ''; await limit(app, `gtoken:${c.var.ip}`, 60, 60_000);
    return c.json({ status: 'ok', data: await issueGuestAccess(app, await identify(app, { guestSecret: guest })) }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
  });
  web.post('/api/guest/claim-code', async (c) => {
    const actor = await caller(c, true); await limit(app, `claim:${actor.guestId ?? c.var.ip}`, 10, 60_000);
    return c.json({ status: 'ok', data: await issueClaimCode(app, actor) }, 200, { 'cache-control': 'no-store' });
  });
  /** Both proofs live in this same browser: the guest secret and the signed-in session. */
  web.post('/api/account/claim', async (c) => {
    const actor = await caller(c, true);
    if (!actor.accountId) throw new GameError('need_account');
    const code = await issueClaimCode(app, actor), [v] = await app.db.q('SELECT version FROM pw.characters WHERE id=$1', [code.character_id]);
    const r = await executeTool(s, 'claim_character', { character_id: code.character_id, claim_code: code.claim_code, expected_version: v.version, idempotency_key: crypto.randomUUID() }, { actor: { accountId: actor.accountId, scopes: actor.scopes }, locale: c.var.locale, ip: c.var.ip, origin: 'web' });
    if (r.status === 'ok') setCookie(c, 'pw_guest', '', { path: '/', maxAge: 0 });
    return c.json(r);
  });
  web.post('/api/account/logout', async (c) => {
    await caller(c, true);
    await app.db.q('UPDATE pw.account_sessions SET revoked_at=$2 WHERE secret_hash=$1', [accountHash(getCookie(c, 'pw_account') ?? ''), ts(app.now())]);
    setCookie(c, 'pw_account', '', { path: '/', maxAge: 0 });
    return c.json({ status: 'ok', data: {} });
  });
  /** Same tools, same envelope as /mcp. Business refusals are HTTP 200 with status "error"; only transport problems use 4xx/5xx. */
  web.post('/api/tools/:name', async (c) => {
    const spec = s.contracts.get(c.req.param('name')); if (!spec) return c.json(new GameError('not_found').envelope(c.var.locale), 404);
    const actor = await caller(c, !spec.annotations.readOnlyHint), input = await c.req.json().catch(() => null);
    const bearer = c.req.header('authorization') ?? '', where = bearer.includes(GUEST_ACCESS_PREFIX) || bearer.includes(OAUTH_PREFIX) || c.req.header('x-pocket-guest') ? 'app' : 'web';
    return c.json(await executeTool(s, spec.name, input, { actor, locale: c.var.locale, ip: c.var.ip, origin: where }), 200, { 'cache-control': 'no-store' });
  });
  /** Two moments the server cannot see by itself. A share intent is only an intent: it never claims anything was sent. */
  web.post('/api/track', async (c) => {
    const actor = await caller(c, true), b: any = await c.req.json().catch(() => ({})); await limit(app, `track:${c.var.ip}`, 30, 60_000);
    if (!['invite_open', 'share_intent'].includes(b.type)) throw new GameError('invalid_input', { detail: 'type' });
    const subject = sha256(actor.guestId ?? actor.accountId ?? app.vault.mac('visitor', `${c.var.ip}:${ts(app.now()).toISOString().slice(0, 10)}`)).slice(0, 16);
    await new Tx(app.db.q, app.now()).grow(b.type, subject, /^[0-9a-f-]{36}$/.test(b.event_id) ? b.event_id : null, actor.cohort ?? 'A');
    return c.json({ status: 'ok', data: {} });
  });
  /** Keeps the town alive without a long-running worker. Overlapping runs are safe: jobs are leased. */
  web.on(['GET', 'POST'], '/api/cron/tick', async (c) => {
    if (!cfg.cronSecret || !app.vault.same(c.req.header('authorization') ?? '', `Bearer ${cfg.cronSecret}`)) return c.json({ status: 'error' }, 401);
    const started = Date.now(), budget = Math.min(50_000, Math.max(0, Number(c.req.query('ms') ?? 50_000))), total = { processed: 0, failed: 0, max_lag_ms: 0, rounds: 0 };
    await ensureMaintenance(app);
    do {
      const r = await drain(app, { worker: 'cron', provider: s.provider, limit: 40 });
      total.processed += r.processed; total.failed += r.failed; total.max_lag_ms = Math.max(total.max_lag_ms, r.maxLagMs); total.rounds++;
      if (!r.processed && !r.failed) { const left = budget - (Date.now() - started); if (left > 3_000) await new Promise((ok) => setTimeout(ok, 3_000)); }
    } while (Date.now() - started < budget);
    return c.json({ status: 'ok', ...total });
  });
  web.get('/healthz', async (c) => {
    try {
      const [r] = await app.db.q("SELECT (SELECT count(*)::int FROM pw.jobs WHERE status='DEAD') AS dead, (SELECT extract(epoch FROM $1::timestamptz - min(due_at))::int FROM pw.jobs WHERE status='QUEUED' AND due_at < $1) AS lag", [ts(app.now())]);
      return c.json({ ok: true, release: cfg.release, scheduler_lag_s: Math.max(0, r.lag ?? 0), dead_jobs: r.dead }, 200, { 'cache-control': 'no-store' });
    } catch { return c.json({ ok: false, release: cfg.release }, 503); }
  });

  // ── Pages that travel ─────────────────────────────────────────────────────────────────────────
  const reader = (locale: Locale) => ({ app, locale });
  function shell(c: Context<Env>, o: { title: string; description: string; image: string; url: string }, status: 200 | 404 | 410 = 200) {
    const l = c.var.locale, abs = (p: string) => (p.startsWith('http') ? p : cfg.baseUrl + p);
    const tags = [`<title>${esc(o.title)}</title>`, `<meta name="description" content="${esc(o.description)}">`, `<meta name="robots" content="noindex">`,
      ...Object.entries({ 'og:type': 'website', 'og:site_name': PACK[l].town, 'og:title': o.title, 'og:description': o.description, 'og:url': abs(o.url), 'og:image': abs(o.image), 'og:image:width': '1200', 'og:image:height': '630', 'og:locale': l === 'zh' ? 'zh_CN' : 'en_US' }).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`),
      `<meta name="twitter:card" content="summary_large_image">`].join('\n');
    const html = asset('web/index.html').toString('utf8').replace(/<title>[\s\S]*?<\/title>/, '').replace(/<meta (name="description"|property="og:|name="twitter:)[^>]*>\s*/g, '').replace('</head>', () => `${tags}\n</head>`).replace(/<html lang="[^"]*"/, `<html lang="${l === 'zh' ? 'zh-CN' : 'en'}" data-lang="${l}"`);
    return c.html(html, status, { 'content-security-policy': PAGE_CSP, 'cache-control': 'no-store', vary: 'accept-language' });
  }
  const gone = (c: Context<Env>, e: unknown) => {
    if (!(e instanceof GameError)) throw e;
    const l = c.var.locale;
    return shell(c, { title: PACK[l].town, description: PACK[l].tagline, image: '/og/town.png', url: '/' }, e.reason === 'not_found' ? 404 : 410);
  };
  web.get('/i/:id', async (c) => {
    const id = c.req.param('id'), l = c.var.locale;
    try {
      const v = await invitationView(reader(l), app.db.q, PUBLIC_ID.test(id) ? id : ''), who = v.event.public_character_name;
      const title = v.event.ending_title ? (l === 'zh' ? `${v.event.title}：另一条路会怎样？` : `${v.event.title}: what if you had been there?`) : who ? (l === 'zh' ? `${who}在等你做决定 · ${v.event.title}` : `${who} is waiting for your decision · ${v.event.title}`) : v.event.title;
      return shell(c, { title, description: v.event.hook, image: `/card/i/${id}.png?lang=${l}`, url: `/i/${id}` });
    } catch (e) { return gone(c, e); }
  });
  web.get('/s/:id', async (c) => {
    const id = c.req.param('id'), l = c.var.locale;
    try { const v = await publicStory(reader(l), app.db.q, PUBLIC_ID.test(id) ? id : ''); return shell(c, { title: v.headline, description: v.ending_text, image: `/card/s/${id}.png?lang=${l}`, url: `/s/${id}` }); } catch (e) { return gone(c, e); }
  });
  web.get('/og/town.png', async (c) => c.body((await townCard(c.var.locale)) as any, 200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' }));
  web.get('/card/:kind{[is]}/:file{[A-Za-z0-9_-]+\\.png}', async (c) => {
    const id = c.req.param('file').slice(0, -4), l = c.var.locale, shape = c.req.query('shape') === 'tall' ? 'tall' as const : 'wide' as const; await limit(app, `card:${c.var.ip}`, 60, 60_000);
    try {
      const png = await card({ app, locale: l, shape, kind: c.req.param('kind') === 'i' ? 'invite' : 'story', public_id: id });
      return c.body(png as any, 200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=300', 'access-control-allow-origin': '*' });
    } catch (e) { if (e instanceof GameError) return c.json(e.envelope(l), e.reason === 'not_found' ? 404 : 410); throw e; }
  });
  return web;
}
export const PAGE_CSP = `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
