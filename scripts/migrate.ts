import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { bindSchema, strictTls } from '../src/core/db.ts';

const DIR = new URL('../db/migrations/', import.meta.url);

/** Forward-only, checksum-guarded and serialised by an advisory lock. Each file is one transaction. */
export async function migrate(url: string, schema = 'pocket', log: (s: string) => void = () => {}) {
  const c = new pg.Client({ connectionString: strictTls(url) });
  await c.connect();
  const run = (sql: string, p?: unknown[]) => c.query(bindSchema(sql, schema), p);
  try {
    await c.query('SELECT pg_advisory_lock(hashtext($1))', [`pocket-migrate:${schema}`]);
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await run('CREATE TABLE IF NOT EXISTS pw.schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Map((await run('SELECT name, checksum FROM pw.schema_migrations')).rows.map((r) => [r.name, r.checksum]));
    const applied: string[] = [];
    for (const name of readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(new URL(name, DIR), 'utf8').replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (done.has(name)) {
        if (done.get(name) !== checksum) throw new Error(`Migration ${name} was edited after being applied. Add a new file instead.`);
        continue;
      }
      await c.query('BEGIN');
      try {
        await run(sql);
        await run('INSERT INTO pw.schema_migrations (name, checksum) VALUES ($1,$2)', [name, checksum]);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK'); throw e; }
      applied.push(name); log(`applied ${name}`);
    }
    return applied;
  } finally { await c.end(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error('DATABASE_URL_UNPOOLED is required');
  const schema = process.env.DB_SCHEMA || 'pocket';
  const applied = await migrate(url, schema, console.log);
  console.log(applied.length ? `${applied.length} migration(s) applied to schema ${schema}` : `schema ${schema} is up to date`);
}
