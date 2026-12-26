import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { serve } from '@hono/node-server';
import { readConfig, type Config } from './config.ts';
import { PAGE_CSP, createWeb } from './http.ts';
import { openService } from './service.ts';
import { runWorker } from '../game/jobs.ts';
import type { Service } from '../game/tools.ts';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
/** Same routing as production: built static files first, then the application. */
export function start(cfg: Config, s: Service, o: { worker?: boolean; root?: string } = {}) {
  const web = createWeb(s, cfg), root = o.root ?? join(process.env.ASSET_DIR ?? join(process.cwd(), 'dist'), 'web'), stop = new AbortController();
  const server = serve({
    port: cfg.port, hostname: process.env.HOST || '127.0.0.1',
    fetch: (r, env: any) => {
      let path = '/'; try { path = decodeURIComponent(new URL(r.url).pathname); } catch { return new Response('Bad request', { status: 400 }); } const file = normalize(join(root, path === '/' ? 'index.html' : path));
      if ((r.method === 'GET' || r.method === 'HEAD') && file.startsWith(root) && extname(file) && existsSync(file)) {
        const type = TYPES[extname(file)] ?? 'application/octet-stream';
        return new Response(new Uint8Array(readFileSync(file)), { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', ...(/^\/(fonts|art|sky)\//.test(path) ? { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=604800' } : {}), ...(type.startsWith('text/html') ? { 'content-security-policy': PAGE_CSP } : {}) } });
      }
      return web.fetch(r, { ip: env?.incoming?.socket?.remoteAddress ?? '' });
    },
  });
  // Longer than any client keeps an idle connection, so nobody writes into one that is just being closed.
  (server as any).keepAliveTimeout = 75_000; (server as any).headersTimeout = 80_000;
  const worker = o.worker ? runWorker(s.app, { worker: `web-${process.pid}`, provider: s.provider, contracts: s.contracts, signal: stop.signal }) : null;
  return { server, close: async () => { stop.abort(); await worker; await new Promise<void>((ok) => { server.close(() => ok()); (server as any).closeAllConnections?.(); }); await s.app.db.end(); } };
}
if (/server\/main\.(ts|mjs)$/.test(process.argv[1]?.replaceAll('\\', '/') ?? '')) {
  const cfg = readConfig(), run = start(cfg, openService(cfg), { worker: process.env.EMBEDDED_WORKER !== 'false' });
  console.log(`Pocket World on ${cfg.baseUrl}`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void run.close().then(() => process.exit(0)); });
}
