import pg from 'pg';

pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, (s) => s);

export interface Q { <T = any>(text: string, params?: unknown[]): Promise<T[]> }
export interface Db { q: Q; tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; end(): Promise<void>; schema: string }

/** SQL is written against the logical schema `pw`; tests map it to isolated physical schemas. */
export const bindSchema = (sql: string, schema: string) => {
  if (!/^[a-z][a-z0-9_]{0,50}$/.test(schema)) throw new Error('Invalid schema name');
  return sql.replace(/\bpw\./g, `${schema}.`);
};
/** Neon terminates TLS with a public CA, so ask pg for full verification explicitly. */
export const strictTls = (url: string) => url.replace('sslmode=require', 'sslmode=verify-full');

/** The connection went away, as it does when Neon sleeps, restarts or moves. */
const lost = (e: any) => ['ECONNRESET', 'EPIPE', 'ETIMEDOUT', '57P01', '57P02', '57P03', '08006', '08003'].includes(e?.code) || /^Connection terminated|Client has encountered a connection error/.test(String(e?.message));

export function openDb(url: string, schema = 'pocket', max = 10, waitMs = 15_000): Db {
  const pool = new pg.Pool({ connectionString: strictTls(url), max, idleTimeoutMillis: 20_000, connectionTimeoutMillis: waitMs });
  pool.on('error', () => { /* idle client dropped by the pooler; the next query reconnects */ });
  const wrap = (c: { query: (t: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Q =>
    async (text, params) => (await c.query(bindSchema(text, schema), params)).rows;
  const once = wrap(pool as any), reads = /^\s*SELECT\b(?![\s\S]*\b(FOR UPDATE|nextval|pg_advisory)\b)/i;
  return {
    // Asking again is only safe when nothing can have been written.
    schema, q: async (text, params) => { try { return await once(text, params); } catch (e) { if (lost(e) && reads.test(text)) return once(text, params); throw e; } }, end: () => pool.end(),
    async tx(fn) {
      for (let attempt = 0; ; attempt++) {
        const c = await pool.connect();
        let broken: Error | undefined, committing = false; const quiet = () => { /* reported by the query that was running */ }; c.on('error', quiet);
        try {
          await c.query('BEGIN');
          const out = await fn(wrap(c as any));
          committing = true; await c.query('COMMIT');
          return out;
        } catch (e: any) {
          await c.query('ROLLBACK').catch((x) => { broken = x; });
          // Before COMMIT is sent nothing can have been kept, so a lost connection may simply start over on a new one.
          if ((e.code === '40P01' || e.code === '40001' || (lost(e) && !committing)) && attempt < 3) continue;
          throw e;
        } finally { c.off('error', quiet); c.release(broken); }
      }
    },
  };
}
