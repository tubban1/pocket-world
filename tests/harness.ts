import { randomUUID } from 'node:crypto';
import { expect, inject } from 'vitest';
import { migrate } from '../scripts/migrate.ts';
import type { Provider } from '../src/ai/provider.ts';
import { Contracts } from '../src/contracts/index.ts';
import { openDb } from '../src/core/db.ts';
import { Vault, token } from '../src/core/secrets.ts';
import { identify, type Actor } from '../src/game/auth.ts';
import { drain } from '../src/game/jobs.ts';
import type { Origin } from '../src/game/play.ts';
import { readWorld, type App } from '../src/game/store.ts';
import { executeTool, type Envelope, type Service } from '../src/game/tools.ts';

export const key = () => randomUUID();
export interface Player { secret: string; id: string; actor: () => Promise<Actor>; call: (tool: string, input?: any) => Promise<any>; ok: (tool: string, input?: any) => Promise<any>; look: () => Promise<any>; born: (o?: any) => Promise<any> }
/** A private schema and a clock the test controls. Every call goes through the same door as MCP and Web, with output contracts enforced. */
export async function cosmos(opts: { pool?: number } = {}) {
  const url = inject('databaseUrl'), schema = `t_${randomUUID().replaceAll('-', '').slice(0, 16)}`; await migrate(url, schema);
  const /* a busy laptop starts only a handful of PostgreSQL backends a second */ db = openDb(url, schema, opts.pool ?? 12, 50_000), clock = { at: Date.parse('2026-12-25T04:00:00Z') }, errors: any[] = [];
  const app: App = { db, vault: new Vault('test-secret-test-secret-test-secret-test'), baseUrl: 'https://pocket.world2.co', now: () => clock.at, log: (e) => { if (e.level === 'error') errors.push(e); } };
  const service: Service = { app, contracts: new Contracts(app.baseUrl), provider: null, checkOutput: true };
  const as = (secret: string, id = '', origin: Origin = 'web'): Player => {
    const p: Player = {
      secret, id, actor: () => identify(app, { guestSecret: secret }),
      call: async (tool, input = {}) => {
        const t = service.contracts.get(tool)!, full: any = { ...input }, need: string[] = t.inputSchema.required;
        if (need.includes('world_id')) full.world_id ??= p.id; if (need.includes('idempotency_key')) full.idempotency_key ??= key();
        if ((need.includes('expected_version') && full.expected_version === undefined) || (need.includes('control_epoch') && full.control_epoch === undefined)) { const [w] = await db.q('SELECT version, epoch FROM pw.planets WHERE id=$1', [full.world_id]); if (need.includes('expected_version')) full.expected_version ??= w?.version ?? 0; full.control_epoch ??= w?.epoch ?? 0; }
        return executeTool(service, tool, full, { actor: await p.actor(), locale: 'en', origin, ip: '10.0.0.1' });
      },
      ok: async (tool, input) => { const r = await p.call(tool, input); expect(r, `${tool} should succeed`).toMatchObject({ status: 'ok' }); return r.delta ?? r.data; },
      look: async () => (await p.ok('observe_world')).planet,
      born: async (o = {}) => { const v = await p.look(); return (await p.ok('create_life', { resource_ids: v.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a small glass whale', traits: [], ...o })).entity; },
    }; return p;
  };
  const join = async (o: { origin?: Origin; goal?: string; invite_id?: string } = {}) => { const { origin, ...i } = o, p = as(token(32), '', origin); const d = await p.ok('join_world', i); p.id = d.planet.world_id; return Object.assign(p, { joined: d }); };
  /** Put a planet in a known condition without going around the engine for anything the test measures. */
  const give = async (p: Player, els: string[], energy = 10) => { for (const [n, e] of els.entries()) await db.q("INSERT INTO pw.essences (id, planet_id, element, origin, made_at) VALUES ($1,$2,$3,'test',$4)", [randomUUID(), p.id, e, new Date(clock.at + n)]); await db.q('UPDATE pw.planets SET energy=$2, energy_at=$3 WHERE id=$1', [p.id, energy, new Date(clock.at)]); };
  const run = async (o: { provider?: Provider } = {}) => { for (let i = 0; i < 40; i++) { const r = await drain(app, { worker: 'test', limit: 60, contracts: service.contracts, ...o }); if (!r.processed && !r.failed) return; } };
  const pass = async (total: number, step = 30_000, o: { provider?: Provider } = {}) => { for (let t = 0; t < total; t += step) { clock.at += Math.min(step, total - t); await run(o); } };
  return { app, db, service, clock, errors, as, join, give, run, pass, schema, world: (id: string) => readWorld(db.q, id), close: async () => { await db.q(`DROP SCHEMA ${schema} CASCADE`); await db.end(); } };
}
export type Cosmos = Awaited<ReturnType<typeof cosmos>>;
export const refused = (e: Envelope | any, code: string, reason?: string) => expect(e).toMatchObject({ status: 'error', error: { code, ...(reason ? { reason } : {}) } });
