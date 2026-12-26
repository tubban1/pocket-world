import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { inject } from 'vitest';
import { migrate } from '../scripts/migrate.ts';
import { openDb } from '../src/core/db.ts';
import { devIdp } from '../src/dev/idp.ts';
import { readConfig } from '../src/server/config.ts';
import { start } from '../src/server/main.ts';
import { openService } from '../src/server/service.ts';

export const freePort = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as any; s.close(() => ok(port)); }); });
/** A real server on a real port, with its scheduler, a private schema and a local sign-in provider. */
export async function liveServer(o: { worker?: boolean; login?: boolean } = {}) {
  if (!process.env.ASSET_DIR && !existsSync('dist/app/planet.html')) {
    const d = mkdtempSync(join(tmpdir(), 'pocket-assets-')); mkdirSync(join(d, 'app')); mkdirSync(join(d, 'web'));
    writeFileSync(join(d, 'app/planet.html'), '<!doctype html><title>stub</title>__POCKET_ORIGIN__'); writeFileSync(join(d, 'web/index.html'), '<!doctype html><html lang="en"><head><title>x</title></head><body></body></html>');
    process.env.ASSET_DIR = d;
  }
  const url = inject('databaseUrl'), schema = `t_${randomUUID().replaceAll('-', '').slice(0, 16)}`; await migrate(url, schema);
  const port = await freePort(), idpPort = await freePort(), base = `http://localhost:${port}`, issuer = `http://localhost:${idpPort}`;
  const idp = o.login === false ? null : serve({ port: idpPort, hostname: '127.0.0.1', fetch: (await devIdp(issuer, 'pocket-dev')).fetch });
  const cfg = readConfig({ DATABASE_URL: url, DB_SCHEMA: schema, APP_BASE_URL: base, SESSION_SECRET: 's'.repeat(40), PORT: String(port), CRON_SECRET: 'cron-test-secret', ...(idp ? { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: 'pocket-dev' } : {}) } as any);
  const logs: any[] = [], s = openService(cfg, { pool: 12, waitMs: 50_000, log: (e) => logs.push(e) }), run = start(cfg, s, { worker: o.worker });
  return { base, port, s, cfg, logs, db: s.app.db, close: async () => {
    idp?.close(); (idp as any)?.closeAllConnections?.(); await run.close(); // the scheduler first: it still holds locks in the schema
    const db = openDb(url, schema, 1); await db.q(`DROP SCHEMA ${schema} CASCADE`); await db.end();
  } };
}
export type Live = Awaited<ReturnType<typeof liveServer>>;
/** A browser-like client: keeps cookies, sends Origin, follows nothing by itself. */
export function browser(base: string, lang = 'en') {
  const jar = new Map<string, string>();
  const go = async (path: string, init: RequestInit & { json?: unknown; form?: Record<string, string>; origin?: string | null } = {}) => {
    const url = path.startsWith('http') ? path : base + path, h = new Headers(init.headers), mine = url.startsWith(base);
    if (mine && jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    h.set('accept-language', lang);
    let body = init.body, method = init.method;
    if (init.json !== undefined) { body = JSON.stringify(init.json); h.set('content-type', 'application/json'); method ??= 'POST'; h.has('x-pocket') || h.set('x-pocket', '1'); }
    if (init.form) { body = new URLSearchParams(init.form); method ??= 'POST'; }
    if (method === 'POST' && init.origin !== null) h.set('origin', init.origin ?? base);
    const r = await fetch(url, { ...init, method, headers: h, body, redirect: 'manual' });
    if (mine) for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'), i = kv.indexOf('='); if (/max-age=0/i.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    return r;
  };
  /** Follow redirects through the local sign-in provider as account `who`. */
  const signIn = async (who: string, start = '/auth/login') => {
    let r = await go(start);
    for (let i = 0; i < 8 && r.status >= 300 && r.status < 400; i++) { let to = new URL(r.headers.get('location')!, r.url || base).toString(); if (to.includes('/authorize?') && !to.startsWith(base)) to += `&as=${who}`; r = await go(to); }
    return r;
  };
  const tool = async (name: string, input: unknown) => (await (await go(`/api/tools/${name}`, { json: input })).json()) as any;
  return { jar, go, signIn, tool };
}
