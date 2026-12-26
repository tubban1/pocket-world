import { randomUUID } from 'node:crypto';
import { expect, inject } from 'vitest';
import type { Provider } from '../../src/legacy/ai/provider.ts';
import { identify, type Actor } from '../../src/legacy/app/auth.ts';
import { openDb } from '../../src/core/db.ts';
import { drain } from '../../src/legacy/app/jobs.ts';
import { Vault, token } from '../../src/core/secrets.ts';
import type { App } from '../../src/legacy/app/store.ts';
import { executeTool, type Envelope, type Service } from '../../src/legacy/app/tools.ts';
import { Contracts } from '../../src/contracts/index.ts';
import type { Locale } from '../../src/legacy/domain/types.ts';
import legacySpec from '../../spec/legacy/mcp-tools.v0.3.json' with { type: 'json' };
import { migrate } from '../../scripts/migrate.ts';

export const key = () => randomUUID();
export interface Player { secret: string; id: string; actor: () => Promise<Actor>; call: (tool: string, input?: any) => Promise<Envelope>; ok: (tool: string, input?: any) => Promise<any>; state: () => Promise<any> }

/** A private schema and a controllable clock. Every call goes through the same door as MCP and Web, contract checks on. */
export async function town(opts: { pool?: number } = {}) {
  const url = inject('databaseUrl'), schema = `t_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  await migrate(url, schema);
  const db = openDb(url, schema, opts.pool ?? 12);
  const clock = { at: Date.parse('2026-12-25T04:00:00Z') };
  const errors: any[] = [];
  const app: App = { db, vault: new Vault('test-secret-test-secret-test-secret-test'), baseUrl: 'https://pocket.world2.co', now: () => clock.at, aiEnabled: false, log: (e) => { if (e.level === 'error') errors.push(e); } };
  const service: Service = { app, contracts: new Contracts(app.baseUrl, legacySpec), provider: null, checkOutput: true };
  const as = (secret: string, id = ''): Player => {
    const p: Player = {
      secret, id, actor: () => identify(app, { guestSecret: secret }),
      call: async (tool, input = {}) => {
        const t = service.contracts.get(tool)!, full: any = { ...input }, need: string[] = t.inputSchema.required;
        if (need.includes('character_id')) full.character_id ??= p.id;
        if (need.includes('idempotency_key')) full.idempotency_key ??= key();
        if (need.includes('expected_version') && (full.expected_version === undefined || full.control_epoch === undefined)) {
          const [c] = await db.q('SELECT version, control_epoch FROM pw.characters WHERE id=$1', [p.id]);
          full.expected_version ??= c.version; if (need.includes('control_epoch')) full.control_epoch ??= c.control_epoch;
        }
        if (need.includes('expected_event_version') && full.expected_event_version === undefined) full.expected_event_version = (await db.q('SELECT version FROM pw.world_events WHERE id=$1', [full.event_id]))[0]?.version ?? 0;
        return executeTool(service, tool, full, { actor: await p.actor(), locale: 'en', origin: 'web' });
      },
      ok: async (tool, input) => { const r = await p.call(tool, input); expect(r, `${tool} should succeed`).toMatchObject({ status: 'ok' }); return (r as any).data; },
      state: () => p.ok('get_world_snapshot'),
    };
    return p;
  };
  const join = async (o: Record<string, unknown> = {}) => {
    const p = as(token(32)); const d = await p.ok('create_guest_character', o); p.id = d.character.character_id; return Object.assign(p, { created: d });
  };
  const run = async (o: { provider?: Provider } = {}) => { for (let i = 0; i < 30; i++) { const r = await drain(app, { worker: 'test', limit: 60, ...o }); if (!r.processed && !r.failed) return; } };
  /** Advance time in steps, letting the scheduler work at each one, as a live worker would. */
  const pass = async (msTotal: number, step = 5_000, o: { provider?: Provider } = {}) => { for (let t = 0; t < msTotal; t += step) { clock.at += Math.min(step, msTotal - t); await run(o); } };
  /** Freeze townsfolk so a test only sees what it causes. */
  const hush = () => db.q("DELETE FROM pw.jobs WHERE kind IN ('tick','opportunity')");
  return { app, db, service, clock, errors, as, join, run, pass, hush, schema, close: async () => { await db.q(`DROP SCHEMA ${schema} CASCADE`); await db.end(); } };
}
export type Town = Awaited<ReturnType<typeof town>>;
export const refused = (e: Envelope, code: string) => expect(e).toMatchObject({ status: 'error', error: { code } });
export const say = (l: Locale) => l;
