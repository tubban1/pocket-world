import '../src/dev/exit.ts';
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

declare module 'vitest' { export interface ProvidedContext { databaseUrl: string; database: string } }
const freePort = () => new Promise<number>((ok) => { const s = createServer().listen(0, () => { const { port } = s.address() as any; s.close(() => ok(port)); }); });

/** TEST_DATABASE_URL points the same suite at a remote server (Neon). Otherwise a real local PostgreSQL 18 is started. */
export default async function setup(project: TestProject) {
  if (process.env.TEST_DATABASE_URL) { project.provide('databaseUrl', process.env.TEST_DATABASE_URL); project.provide('database', 'remote'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'pocket-pg-')), port = await freePort();
  const pg = new EmbeddedPostgres({ databaseDir: join(dir, 'data'), user: 'pocket', password: 'local-test-only', port, persistent: false, onLog: () => {}, onError: () => {}, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'fsync=off', '-c', 'max_connections=300'] } as any);
  await pg.initialise(); await pg.start(); await pg.createDatabase('pocket_test');
  project.provide('databaseUrl', `postgresql://pocket:local-test-only@127.0.0.1:${port}/pocket_test`); project.provide('database', 'embedded');
  return async () => { await pg.stop(); rmSync(dir, { recursive: true, force: true }); };
}
