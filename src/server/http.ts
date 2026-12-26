import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { ts } from '../core/app.ts';
import { sha256, token } from '../core/secrets.ts';
import { GUEST_ACCESS_PREFIX, InvalidToken, OAUTH_PREFIX, SECRET, accountHash, agentKey, homeOf, identify, issueGuestAccess, limit, newWorldKey, type Actor } from '../game/auth.ts';
import { drain, ensureMaintenance } from '../game/jobs.ts';
import type { Call } from '../game/play.ts';
import { previewGift, viewDiscovery, replayOf, isId } from '../game/social.ts';
import { count, readWorld } from '../game/store.ts';
import { executeTool, keepWorld, type Service } from '../game/tools.ts';
import type { Locale } from '../world/elements.ts';
import { Refusal } from '../world/refuse.ts';
import { asset } from './assets.ts';
import { eggCard, lifeCard, siteCard } from './cards.ts';
import type { Config } from './config.ts';
import { mcpHandler, type McpAuth } from './mcp.ts';
import { mountOAuth } from './oauth.ts';
import { mountLogin } from './oidc.ts';
import { esc } from './pages.ts';

export type Env = { Variables: { ip: string; locale: Locale; rid: string }; Bindings: { ip?: string } };
const GUEST_COOKIE_S = 8 * 86400;
export const pickLocale = (v: string | undefined | null): Locale => (/^\s*zh/i.test(v ?? '') ? 'zh' : 'en');
export const SITE = { zh: { name: 'Pocket World · 口袋星球', line: '一颗会自己活下去的小星球。说出你想象的生命，它就开始呼吸。' }, en: { name: 'Pocket World', line: 'A tiny planet that lives on its own. Describe a creature and it starts to breathe.' } };

export function createWeb(s: Service, cfg: Config) {
  const { app } = s, web = new Hono<Env>(), secure = cfg.baseUrl.startsWith('https:'), ours = (o: string | undefined) => !!o && cfg.origins.includes(o), hosts = new Set([...cfg.hosts, ...(cfg.production ? [] : [`localhost:${cfg.port}`, `127.0.0.1:${cfg.port}`])]);
  const path = (c: Context) => c.req.path.replace(/[A-Za-z0-9_-]{16,}/g, ':id');
  web.onError((e, c) => {
    if (e instanceof Refusal) return c.json(e.envelope(c.var.locale ?? 'en'), 400);
    if (e instanceof InvalidToken) return c.json(new Refusal('key_expired').envelope(c.var.locale ?? 'en'), 401);
    app.log({ level: 'error', msg: 'http_failed', path: path(c), rid: c.var.rid, error: `${(e as any).code ?? ''} ${e.message}`.trim().slice(0, 200) }); return c.json(new Refusal('internal').envelope(c.var.locale ?? 'en'), 500);
  });
  web.use('*', async (c, next) => {
    const started = performance.now(), rid = token(9); c.set('rid', rid);
    c.set('ip', sha256(`${cfg.sessionSecret}:${cfg.trustProxy ? c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? '' : c.env?.ip ?? ''}`).slice(0, 24)); // keyed hash: the raw address goes no further
    c.set('locale', pickLocale(c.req.query('lang') ?? c.req.header('x-pocket-locale') ?? getCookie(c, 'pw_lang') ?? c.req.header('accept-language'))); await next();
    c.res.headers.set('x-request-id', rid); c.res.headers.set('x-content-type-options', 'nosniff'); c.res.headers.set('referrer-policy', 'strict-origin-when-cross-origin'); if (secure) c.res.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (c.res.headers.get('content-type')?.startsWith('text/html')) { if (!c.res.headers.has('content-security-policy')) c.res.headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'`); c.res.headers.set('cache-control', c.res.headers.get('cache-control') ?? 'no-store'); }
    if (!c.req.path.startsWith('/assets/')) app.log({ level: 'info', msg: 'http', rid, method: c.req.method, path: path(c), status: c.res.status, ms: Math.round(performance.now() - started) });
  });

  // ── MCP ───────────────────────────────────────────────────────────────────────────────────────
  const auths = new WeakMap<Request, McpAuth>(), byKey = new Map<string, McpAuth>(), mcp = mcpHandler(s, { auth: (r) => auths.get(r) ?? byKey.get(r.headers.get('x-pocket-rid') ?? '') });
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-expose-headers': 'www-authenticate, mcp-session-id, mcp-protocol-version, x-request-id', 'access-control-max-age': '86400' };
  web.use('/mcp', bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Too large' } }, 413) }));
  web.all('/mcp', async (c) => {
    // No cookie is ever read here, so foreign origins gain nothing; the Host check stops DNS rebinding.
    if (c.req.method === 'OPTIONS') return c.body(null, 204, { ...CORS, 'access-control-allow-headers': c.req.header('access-control-request-headers') ?? '*' });
    if (!hosts.has(c.req.header('host') ?? new URL(c.req.url).host)) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Unknown host' } }, 403);
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1], header = c.req.header('x-pocket-guest'), session = c.req.header('mcp-session-id'); let actor: Actor = {};
    try { if (bearer || header) actor = await identify(app, bearer ? { accessToken: bearer } : { guestSecret: header }); else if (session && SECRET.test(session)) actor = await identify(app, { guestSecret: session }).catch((e) => { if (e instanceof InvalidToken) return {}; throw e; }); } catch (e) {
      if (!(e instanceof InvalidToken)) throw e;
      return c.json({ error: 'invalid_token', error_description: 'The access token is invalid or has expired' }, 401, { ...CORS, 'www-authenticate': `Bearer resource_metadata="${cfg.baseUrl}/.well-known/oauth-protected-resource/mcp", error="invalid_token", scope="world:read world:write"` });
    }
    const said = c.req.header('x-pocket-locale') ?? c.req.header('accept-language'), auth: McpAuth = { actor, ip: c.var.ip, locale: said && said !== '*' ? pickLocale(said) : undefined }, body = c.req.method === 'POST' ? await c.req.raw.arrayBuffer() : undefined;
    // The SDK may rebuild the Request it hands to the factory, so the binding also travels by a one-time key set here (any inbound value is overwritten).
    const headers = new Headers(c.req.raw.headers); headers.set('x-pocket-rid', c.var.rid); headers.delete('x-pocket-guest'); headers.delete('mcp-session-id');
    const request = new Request(c.req.url, { method: c.req.method, headers, body }); auths.set(request, auth); byKey.set(c.var.rid, auth);
    // A client that keeps sessions gets its private channel for free: the session id is a fresh secret that only its transport ever sees.
    let first = false; if (body && !bearer && !header && !session) try { const m = JSON.parse(new TextDecoder().decode(body)); first = (Array.isArray(m) ? m : [m]).some((x) => x?.method === 'initialize'); } catch { /* the handler answers malformed JSON */ }
    try {
      const r = await mcp.fetch(request), out = new Response((await r.clone().arrayBuffer()).byteLength ? await r.arrayBuffer() : null, { status: r.status, headers: r.headers }); for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
      if (first && r.ok) out.headers.set('mcp-session-id', newWorldKey()); return out;
    } finally { byKey.delete(c.var.rid); }
  });
  web.use('/oauth/*', bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: 'invalid_request' }, 413) })); mountOAuth(web, app); mountLogin(web, app, cfg);

  // ── Web and MCP App API ───────────────────────────────────────────────────────────────────────
  web.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json(new Refusal('invalid', { detail: 'too large' }).envelope('en'), 413) }));
  web.options('/api/*', (c) => c.body(null, 204, { ...CORS, 'access-control-allow-headers': 'authorization, content-type, x-pocket-guest, x-pocket-locale' }));
  /**
   * Two separate doors. A caller that brings its own credential header is served cross-origin and its cookies are ignored.
   * A cookie caller must be this site: right Origin plus a header that no plain cross-site form can send.
   */
  async function caller(c: Context<Env>, write: boolean): Promise<Actor> {
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1], guest = c.req.header('x-pocket-guest'); c.header('access-control-allow-origin', '*');
    if (bearer || guest) return identify(app, bearer ? { accessToken: bearer } : { guestSecret: guest });
    const guestSecret = getCookie(c, 'pw_guest'), accountSession = getCookie(c, 'pw_account'); if (write && (guestSecret || accountSession) && (!ours(c.req.header('origin')) || c.req.header('x-pocket') !== '1')) throw new Refusal('invalid', { detail: 'origin' });
    return identify(app, { guestSecret, accountSession });
  }
  const guestCookie = (c: Context, secret: string) => setCookie(c, 'pw_guest', secret, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: GUEST_COOKIE_S }), call = (c: Context<Env>, actor: Actor = {}): Call => ({ app, actor, locale: c.var.locale, origin: 'web', ip: c.var.ip });
  /** What this browser already has. A plain read: it creates nothing. */
  web.get('/api/me', async (c) => {
    const actor = await caller(c, false), home = await homeOf(app.db.q, actor), w = home ? await readWorld(app.db.q, home) : null; if (actor.guestId && getCookie(c, 'pw_guest')) guestCookie(c, getCookie(c, 'pw_guest')!); // sliding expiry
    const [show] = home ? [] : await app.db.q("SELECT id FROM pw.planets WHERE house AND kind='home' AND deleted_at IS NULL ORDER BY md5(id::text || $1) LIMIT 1", [String(Math.floor(app.now() / 3_600_000))]); // someone without a planet watches one of ours meanwhile
    return c.json({ status: 'ok', data: { signed_in: !!actor.accountId, guest: !!actor.guestId, world_id: home, showcase: show?.id ?? null, mcp_url: `${cfg.baseUrl}/mcp`, saved: !!w?.owner_account, features: { login: !!cfg.oidc, ai: !!s.provider } } });
  });
  /** Give this browser a private secret. Nothing is stored until a planet is made with it. */
  web.post('/api/session', async (c) => {
    if (!ours(c.req.header('origin')) || c.req.header('x-pocket') !== '1') throw new Refusal('invalid', { detail: 'origin' });
    const old = getCookie(c, 'pw_guest'), actor = old ? await identify(app, { guestSecret: old }) : {}; guestCookie(c, old && SECRET.test(old) && (actor.guestId || actor.bootstrap) ? old : token(32)); return c.json({ status: 'ok', data: {} });
  });
  /** For a view that holds the private secret itself (the MCP App): trade it for a short-lived token. */
  web.post('/api/guest/token', async (c) => { const guest = c.req.header('x-pocket-guest') ?? ''; await limit(app, `gtoken:${c.var.ip}`, 60, 60_000); return c.json({ status: 'ok', data: await issueGuestAccess(app, await identify(app, { guestSecret: guest })) }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); });
  /** Let the visitor's own agent act on this planet without giving away the browser's secret. */
  web.post('/api/agent/key', async (c) => { const actor = await caller(c, true), b: any = await c.req.json().catch(() => ({})); await limit(app, `agentkey:${c.var.ip}`, 20, 3600_000); return c.json({ status: 'ok', data: await agentKey(app, actor, b.revoke === true) }, 200, { 'cache-control': 'no-store' }); });
  /** Both proofs live in this same browser: the guest secret and the signed-in session. */
  web.post('/api/account/keep', async (c) => { const actor = await caller(c, true); if (!actor.accountId) throw new Refusal('need_account'); if (!actor.guestId) throw new Refusal('no_world'); const r = await keepWorld(app, actor.guestId, actor); setCookie(c, 'pw_guest', '', { path: '/', maxAge: 0 }); return c.json({ status: 'ok', data: r }); });
  web.post('/api/account/logout', async (c) => { await caller(c, true); await app.db.q('UPDATE pw.account_sessions SET revoked_at=$2 WHERE secret_hash=$1', [accountHash(getCookie(c, 'pw_account') ?? ''), ts(app.now())]); setCookie(c, 'pw_account', '', { path: '/', maxAge: 0 }); return c.json({ status: 'ok', data: {} }); });
  /** Same tools, same envelope as /mcp. Refusals are HTTP 200 with status "error"; only transport problems use 4xx/5xx. */
  web.post('/api/tools/:name', async (c) => {
    const spec = s.contracts.get(c.req.param('name')); if (!spec) return c.json(new Refusal('not_found').envelope(c.var.locale), 404);
    const actor = await caller(c, !spec.annotations.readOnlyHint), input = await c.req.json().catch(() => null), bearer = c.req.header('authorization') ?? '', where = bearer.includes(GUEST_ACCESS_PREFIX) || bearer.includes(OAUTH_PREFIX) || c.req.header('x-pocket-guest') ? 'app' : 'web';
    return c.json(await executeTool(s, spec.name, input, { actor, locale: c.var.locale, ip: c.var.ip, origin: where }), 200, { 'cache-control': 'no-store' });
  });
  web.get('/api/replay/:id', async (c) => { const id = c.req.param('id'); if (!isId(id)) throw new Refusal('not_found'); return c.json({ status: 'ok', data: await replayOf(app, id, c.var.locale) }, 200, { 'access-control-allow-origin': '*' }); });
  /** Moments the server cannot see by itself. A share intent is only an intent: it never claims anything was sent. */
  web.post('/api/track', async (c) => {
    const actor = await caller(c, true), b: any = await c.req.json().catch(() => ({})); await limit(app, `track:${c.var.ip}`, 30, 60_000); if (!['landing', 'egg_open', 'share_open', 'share_intent'].includes(b.type)) throw new Refusal('invalid', { detail: 'type' });
    await count(app, app.db.q, b.type, (await homeOf(app.db.q, actor)) ?? `${c.var.ip}:${ts(app.now()).toISOString().slice(0, 10)}`, 'human'); return c.json({ status: 'ok', data: {} });
  });
  /** Keeps planets alive without a long-running worker. Overlapping runs are safe: jobs are leased. */
  web.on(['GET', 'POST'], '/api/cron/tick', async (c) => {
    if (!cfg.cronSecret || !app.vault.same(c.req.header('authorization') ?? '', `Bearer ${cfg.cronSecret}`)) return c.json({ status: 'error' }, 401);
    const started = Date.now(), budget = Math.min(50_000, Math.max(0, Number(c.req.query('ms') ?? 50_000))), total = { processed: 0, failed: 0, max_lag_ms: 0, rounds: 0 }; await ensureMaintenance(app);
    do { const r = await drain(app, { worker: 'cron', provider: s.provider, contracts: s.contracts, limit: 40 }); total.processed += r.processed; total.failed += r.failed; total.max_lag_ms = Math.max(total.max_lag_ms, r.maxLagMs); total.rounds++; if (!r.processed && !r.failed) { const left = budget - (Date.now() - started); if (left > 3_000) await new Promise((ok) => setTimeout(ok, 3_000)); } } while (Date.now() - started < budget);
    return c.json({ status: 'ok', ...total });
  });
  web.get('/healthz', async (c) => {
    try { const [r] = await app.db.q("SELECT (SELECT count(*)::int FROM pw.jobs WHERE status='DEAD') AS dead, (SELECT extract(epoch FROM $1::timestamptz - min(due_at))::int FROM pw.jobs WHERE status='QUEUED' AND due_at < $1) AS lag", [ts(app.now())]); return c.json({ ok: true, release: cfg.release, scheduler_lag_s: Math.max(0, r.lag ?? 0), dead_jobs: r.dead }, 200, { 'cache-control': 'no-store' }); } catch { return c.json({ ok: false, release: cfg.release }, 503); }
  });

  // ── Pages that travel ─────────────────────────────────────────────────────────────────────────
  function shell(c: Context<Env>, o: { title: string; description: string; image: string; url: string }, status: 200 | 404 | 410 = 200) {
    const l = c.var.locale, abs = (p: string) => (p.startsWith('http') ? p : cfg.baseUrl + p), tags = [`<title>${esc(o.title)}</title>`, `<meta name="description" content="${esc(o.description)}">`, `<meta name="robots" content="noindex">`,
      ...Object.entries({ 'og:type': 'website', 'og:site_name': SITE[l].name, 'og:title': o.title, 'og:description': o.description, 'og:url': abs(o.url), 'og:image': abs(o.image), 'og:image:width': '1200', 'og:image:height': '630', 'og:locale': l === 'zh' ? 'zh_CN' : 'en_US' }).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`), `<meta name="twitter:card" content="summary_large_image">`].join('\n');
    const html = asset('web/index.html').toString('utf8').replace(/<title>[\s\S]*?<\/title>/, '').replace(/<meta (name="description"|property="og:|name="twitter:)[^>]*>\s*/g, '').replace('</head>', () => `${tags}\n</head>`).replace(/<html lang="[^"]*"/, `<html lang="${l === 'zh' ? 'zh-CN' : 'en'}" data-lang="${l}"`);
    return c.html(html, status, { 'content-security-policy': PAGE_CSP, 'cache-control': 'no-store', vary: 'accept-language' });
  }
  const gone = (c: Context<Env>, e: unknown) => { if (!(e instanceof Refusal)) throw e; const l = c.var.locale; return shell(c, { title: SITE[l].name, description: SITE[l].line, image: '/og/planet.png', url: '/' }, e.reason === 'not_found' ? 404 : 410); };
  /** Opening the link shows the egg. Nothing hatches until someone asks for it with a POST. */
  web.get('/e/:id', async (c) => {
    const id = c.req.param('id'), l = c.var.locale;
    try { const g = await previewGift(call(c), id), zh = l === 'zh'; if (g.status !== 'open') return shell(c, { title: zh ? '这枚卵已经不在这里了' : 'This egg is no longer here', description: SITE[l].line, image: '/og/planet.png', url: '/' }, 410); return shell(c, { title: zh ? `${g.parent.name}给你留了一枚卵` : `${g.parent.name} left you an egg`, description: zh ? `它来自${g.from.name}。里面是谁，要看它落在哪颗星球上。` : `It comes from ${g.from.name}. Who is inside depends on the planet it lands on.`, image: `/card/e/${id}.png?lang=${l}`, url: `/e/${id}` }); } catch (e) { return gone(c, e); }
  });
  web.get('/s/:id', async (c) => { const id = c.req.param('id'), l = c.var.locale; try { const v = await viewDiscovery(call(c), id); return shell(c, { title: l === 'zh' ? `${v.entity.name}，住在${v.planet.name}` : `${v.entity.name}, of ${v.planet.name}`, description: v.entity.story, image: `/card/s/${id}.png?lang=${l}`, url: `/s/${id}` }); } catch (e) { return gone(c, e); } });
  web.get('/v/:id', async (c) => { const id = c.req.param('id'), l = c.var.locale, w = isId(id) ? await readWorld(app.db.q, id) : null; if (!w || (!w.open && !w.house)) return gone(c, new Refusal('not_found')); return shell(c, { title: w.p.name[l], description: SITE[l].line, image: '/og/planet.png', url: `/v/${id}` }); });
  const png = (c: Context, b: Uint8Array, cache: string) => c.body(b as any, 200, { 'content-type': 'image/png', 'cache-control': cache, 'access-control-allow-origin': '*' });
  web.get('/og/planet.png', async (c) => png(c, await siteCard(c.var.locale), 'public, max-age=86400'));
  web.get('/card/:kind{[es]}/:file{[A-Za-z0-9_-]+\\.png}', async (c) => {
    const id = c.req.param('file').slice(0, -4), l = c.var.locale; await limit(app, `card:${c.var.ip}`, 60, 60_000);
    try { if (c.req.param('kind') === 'e') { const g = await previewGift(call(c), id); if (g.status !== 'open') throw new Refusal('egg_gone'); return png(c, await eggCard(l, g), 'public, max-age=300'); } return png(c, await lifeCard(l, await viewDiscovery(call(c), id)), 'public, max-age=300'); } catch (e) { if (e instanceof Refusal) return c.json(e.envelope(l), e.reason === 'not_found' ? 404 : 410); throw e; }
  });
  return web;
}
export const PAGE_CSP = `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
