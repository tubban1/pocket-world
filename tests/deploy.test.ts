import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { migrate } from '../scripts/migrate.ts';
import { openDb } from '../src/app/db.ts';
import { PACK } from '../src/content/index.ts';
import { headline } from '../src/server/cards.ts';
import { readConfig } from '../src/server/config.ts';
import { browser, freePort } from './server.ts';

/**
 * The finished Vercel output, run the way its config.json says: matching headers, then static files, then the one function.
 * This proves the artifact and its routing table, not Vercel itself. Needs `npm run build:vercel`.
 */
const out = resolve('.vercel/output'), schema = `t_${randomUUID().replaceAll('-', '').slice(0, 16)}`; let server: Server, base = '', db: ReturnType<typeof openDb>;
beforeAll(async () => {
  if (!existsSync(join(out, 'config.json'))) throw new Error('Run npm run build:vercel first.');
  const url = inject('databaseUrl'), port = await freePort(); base = `http://localhost:${port}`; await migrate(url, schema); db = openDb(url, schema, 3);
  Object.assign(process.env, { DATABASE_URL: url, DB_SCHEMA: schema, APP_BASE_URL: base, SESSION_SECRET: 'd'.repeat(40), CRON_SECRET: 'cron-test-secret', AI_ENABLED: 'false', VERCEL_URL: 'pocket-abc123.example.test' }); delete process.env.ASSET_DIR; delete process.env.OIDC_ISSUER;
  const { routes } = JSON.parse(readFileSync(join(out, 'config.json'), 'utf8')), fn = (await import(pathToFileURL(join(out, 'functions/app.func/index.mjs')).href)).default;
  server = createServer((req, res) => {
    const path = decodeURI(new URL(req.url!, base).pathname);
    for (const r of routes) {
      if (r.handle === 'filesystem') { const f = join(out, 'static', path === '/' ? 'index.html' : path); if (f.startsWith(join(out, 'static')) && existsSync(f) && statSync(f).isFile()) { res.setHeader('content-type', ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' } as any)[extname(f)] ?? 'application/octet-stream'); res.end(readFileSync(f)); return; } continue; }
      if (!new RegExp(`^${r.src}$`).test(path)) continue; if (r.continue) { for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v as string); continue; } fn(req, res); return;
    }
  }).listen(port);
}, 120_000);
afterAll(async () => { server?.closeAllConnections(); server?.close(); await db?.q(`DROP SCHEMA ${schema} CASCADE`); await db?.end(); delete process.env.VERCEL_URL; });
const get = (p: string, h: Record<string, string> = {}) => fetch(base + p, { headers: h, redirect: 'manual' });

it('A17 publishes the front page and nothing from the repository', async () => {
  const home = await get('/'); expect(home.status).toBe(200); expect(home.headers.get('content-security-policy')).toContain("default-src 'self'"); expect(await home.text()).toContain('id="town"');
  for (const p of ['/README.md', '/AGENTS.md', '/docs/01-product-vision.md', '/spec/mcp-tools.json', '/.env', '/.env.local', '/.git/config', '/package.json', '/db/migrations/001_identity_world.sql', '/src/server/http.ts', '/vercel.json', '/lab.html', '/host.html', '/index.mjs', '/dist/app/town.html', '/%2e%2e/config.json']) expect((await get(p)).status, p).toBe(404);
});
it('accepts writes from its own addresses only, preview addresses included', async () => {
  const from = async (origin: string) => (await fetch(`${base}/api/session`, { method: 'POST', headers: { origin, 'x-pocket': '1', 'content-type': 'application/json' }, body: '{}' })).status;
  expect(await from(base)).toBe(200); expect(await from('https://pocket-abc123.example.test')).toBe(200);
  for (const o of ['https://evil.test', 'http://pocket-abc123.example.test', 'https://pocket-abc123.example.test.evil.test', 'null', '']) expect(await from(o), o).toBe(400);
  const env = { DATABASE_URL: 'x', SESSION_SECRET: 's'.repeat(40), VERCEL_ENV: 'preview', VERCEL_URL: 'a.example.test', VERCEL_BRANCH_URL: 'b.example.test' };
  expect(readConfig(env)).toMatchObject({ baseUrl: 'https://b.example.test', origins: ['https://b.example.test', 'https://b.example.test', 'https://a.example.test'] }); expect(() => readConfig({ ...env, VERCEL_ENV: 'production' })).toThrow('APP_BASE_URL');
});
it('serves the game, MCP, share pages and pictures through one function', async () => {
  expect(await (await get('/healthz')).json()).toMatchObject({ ok: true, dead_jobs: 0 }); expect((await get('/api/cron/tick')).status).toBe(401);
  expect(await (await get('/api/cron/tick?ms=0', { authorization: 'Bearer cron-test-secret' })).json()).toMatchObject({ status: 'ok', failed: 0 });
  const client = new Client({ name: 'deploy-check', version: '1' }, { capabilities: {} }); await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`))); expect((await client.listTools()).tools).toHaveLength(33);
  const doc = (await client.readResource({ uri: 'ui://pocket-world/town.html' })).contents[0] as any; expect(doc.text).toContain(`${base}/fonts/`); expect(doc.text).not.toContain('__POCKET_ORIGIN__'); await client.close();
  const a = browser(base, 'zh-CN'); await a.go('/api/session', { json: {} }); const made = await a.tool('create_guest_character', { nickname: "灯$'灯", appearance_id: 'fox', look_seed: 4242, idempotency_key: randomUUID() }); expect(made.status, JSON.stringify(made)).toBe('ok'); let me = made.data.character; expect(me.look_seed).toBe(4242);
  const act = async (name: string, x: any, ev?: any) => { me = (await a.tool('get_character', { character_id: me.character_id })).data.character ?? me; const r = await a.tool(name, { character_id: me.character_id, expected_version: me.version, control_epoch: me.control_epoch, idempotency_key: randomUUID(), ...(ev ? { event_id: ev.event_id, expected_event_version: ev.version } : {}), ...x }); expect(r.status, `${name} ${JSON.stringify(r.error ?? '')}`).toBe('ok'); return r.data; };
  let e = (await act('start_event', { template_id: 'moon_lantern' })).event; const d = await act('submit_choice', { choice_id: 'woods' }, e); e = d.event ?? e; const inv = await act('create_invitation', {}, e);
  const page = await (await get(`/i/${inv.public_id}`, { 'accept-language': 'zh-CN' })).text(); expect(page).toContain('<title>灯$&#39;灯在等你做决定'); expect(page.match(/<\/head>/g)).toHaveLength(1); const image = /og:image" content="([^"]+)"/.exec(page)![1].replaceAll('&amp;', '&'); expect(image.startsWith(base)).toBe(true);
  for (const u of [image, `${base}/card/i/${inv.public_id}.png?shape=tall`, `${base}/og/town.png`]) { const r = await fetch(u); expect(r.status, u).toBe(200); expect(r.headers.get('content-type')).toBe('image/png'); const b = Buffer.from(await r.arrayBuffer()); expect(b.subarray(1, 4).toString()).toBe('PNG'); expect(b.length).toBeGreaterThan(60_000); expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual(u.includes('tall') ? [1080, 1350] : [1200, 630]); }
  expect((await get('/i/not-a-real-invitation-id')).status).toBe(404); expect((await get('/card/i/not-a-real-invitation-id.png')).status).toBe(404);
});
it('every opening line fits the shared pictures, in both languages, without a stray last character', () => {
  for (const l of ['zh', 'en'] as const) for (const t of Object.values(PACK[l].tpl)) for (const h of t.hooks) {
    const two = headline(h, 50, 960, 2);
    for (const lines of [two.at(-1)!.endsWith('…') ? headline(h, 44, 960, 3) : two, headline(h, 40, 500, 5)]) { expect(lines.at(-1), h).not.toMatch(/…$/); expect([...lines.at(-1)!].length, h).toBeGreaterThan(3); }
  }
});
