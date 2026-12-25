import './exit.ts';
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import pgClient from 'pg';
import { migrate } from '../../scripts/migrate.ts';
import { strictTls } from '../core/db.ts';
import { readConfig } from '../server/config.ts';
import { start } from '../server/main.ts';
import { openService } from '../server/service.ts';
import { devIdp } from './idp.ts';

/** Read KEY=value lines without printing them or overriding what the shell already set. */
export function loadEnv(file = '.env.local') { if (!existsSync(file)) return; for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); } }

/** Everything a laptop needs: PostgreSQL 18, the application with its scheduler, and a local sign-in provider. */
export async function stack(o: { port: number; publicPort?: number; pgPort: number; idpPort: number; neon?: boolean; schema?: string; login?: boolean; fresh?: boolean; quiet?: boolean; keep?: boolean; now?: () => number; worker?: boolean }) {
  let url = '', admin = '', pg: EmbeddedPostgres | null = null;
  if (o.neon) { loadEnv(); url = process.env.DATABASE_URL!; admin = process.env.DATABASE_URL_UNPOOLED!; if (!url || !admin) throw new Error('DATABASE_URL and DATABASE_URL_UNPOOLED are needed'); }
  else {
    const dir = join(process.cwd(), '.scratch', `pg-${o.pgPort}`); if (o.fresh) rmSync(dir, { recursive: true, force: true }); const made = existsSync(join(dir, 'PG_VERSION'));
    pg = new EmbeddedPostgres({ databaseDir: dir, user: 'pocket', password: 'local-only', port: o.pgPort, persistent: true, onLog: () => {}, onError: () => {}, initdbFlags: ['--encoding=UTF8', '--locale=C'] } as any);
    if (!made) await pg.initialise(); await pg.start(); if (!made) await pg.createDatabase('pocket_dev'); url = admin = `postgresql://pocket:local-only@127.0.0.1:${o.pgPort}/pocket_dev`;
  }
  const schema = o.schema ?? 'pocket'; await migrate(admin, schema);
  const issuer = `http://localhost:${o.idpPort}`, idp = o.login === false ? null : serve({ port: o.idpPort, hostname: '127.0.0.1', fetch: (await devIdp(issuer, 'pocket-dev')).fetch });
  const cfg = readConfig({ DATABASE_URL: url, DB_SCHEMA: schema, APP_BASE_URL: `http://localhost:${o.publicPort ?? o.port}`, SESSION_SECRET: process.env.SESSION_SECRET || 'local-development-secret-local-development', PORT: String(o.port), CRON_SECRET: 'local-cron', ...(idp ? { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: 'pocket-dev' } : {}) } as any);
  const service = openService(cfg, { now: o.now, ...(o.quiet ? { log: (e: any) => { if (e.level === 'error') console.error(JSON.stringify(e)); } } : {}) }), run = start(cfg, service, { worker: o.worker ?? true });
  return { cfg, service, /** A remote schema made for one run goes away with it. `pocket` never does. */
    async close() { await run.close(); if (o.neon && schema !== 'pocket' && !o.keep) { const c = new pgClient.Client({ connectionString: strictTls(admin) }); await c.connect(); await c.query(`DROP SCHEMA ${schema} CASCADE`); await c.end(); } idp?.close(); (idp as any)?.closeAllConnections?.(); await pg?.stop(); } };
}
