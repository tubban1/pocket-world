import type { IncomingMessage, ServerResponse } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { drain } from '../game/jobs.ts';
import { readConfig } from './config.ts';
import { createWeb } from './http.ts';
import { openService } from './service.ts';

/**
 * Production entry on Vercel: one function behind the static files. Nothing here keeps the town alive on its own;
 * that is the job of the standalone worker or of /api/cron/tick. While people play, each instance also lends a hand after
 * answering, so a late scheduler never freezes what they see. Overlap is safe because jobs are leased.
 */
const cfg = readConfig(), s = openService(cfg, { pool: Number(process.env.DB_POOL || 3) }), web = createWeb(s, cfg);
let last = 0;
const after = (p: Promise<unknown>) => { const ctx = (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.(); ctx?.waitUntil?.(p); };
const listen = getRequestListener(async (r, env: any) => {
  const res = await web.fetch(r, { ip: env?.incoming?.headers?.['x-real-ip'] ?? env?.incoming?.socket?.remoteAddress ?? '' }), path = new URL(r.url).pathname;
  if ((path.startsWith('/api/tools/') || path === '/mcp') && Date.now() - last > 2_000) { last = Date.now(); after(drain(s.app, { worker: 'request', provider: s.provider, contracts: s.contracts, limit: 12, concurrency: 2 }).catch((e) => s.app.log({ level: 'error', msg: 'drain_failed', error: String(e.message).slice(0, 200) }))); }
  return res;
});
export default (req: IncomingMessage, res: ServerResponse) => listen(req, res);
