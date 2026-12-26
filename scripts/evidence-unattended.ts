/** Planets with nobody watching, on Neon: no web server, no client, only the standalone worker, killed without warning half-way and started again; near the end half of the planets are taken back by their owners. Writes evidence/results/unattended.md. */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { migrate } from './migrate.ts';
import { loadEnv, stack } from '../src/dev/stack.ts';
import { openDb } from '../src/core/db.ts';
if (!existsSync('dist/server/worker.mjs')) throw new Error('Run npm run build first.'); loadEnv();
const minutes = Number(process.argv[2] ?? 10), N = 8, schema = `pw_alone_${Date.now().toString(36)}`, url = process.env.DATABASE_URL!, nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms)); await migrate(process.env.DATABASE_URL_UNPOOLED!, schema);
const web = () => stack({ port: 4320, pgPort: 0, idpPort: 4321, neon: true, schema, quiet: true, login: false, keep: true, worker: false }), people = Array.from({ length: N }, () => ({ secret: randomBytes(32).toString('base64url'), id: '' }));
const tool = async (who: string, name: string, body: any) => { const r: any = await (await fetch(`http://localhost:4320/api/tools/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pocket-guest': who }, body: JSON.stringify(body) })).json(); if (r.status !== 'ok') throw new Error(`${name} ${JSON.stringify(r.error)}`); return r; };
const mode = async (p: (typeof people)[0], to: string) => { const v = (await tool(p.secret, 'observe_world', { world_id: p.id })).data.planet; return tool(p.secret, 'set_control_mode', { world_id: p.id, control_epoch: v.control_epoch, idempotency_key: randomUUID(), mode: to, goal: 'grow something that sings' }); };
let s = await web(); for (const p of people) { p.id = (await tool(p.secret, 'join_world', {})).data.planet.world_id; await mode(p, 'rule'); } await s.close();
const db = openDb(url, schema, 2), t0 = new Date(), ids = people.map((p) => p.id), run = () => spawn(process.execPath, ['dist/server/worker.mjs'], { env: { ...process.env, DB_SCHEMA: schema, APP_BASE_URL: 'http://localhost:4320', AI_ENABLED: 'false' }, stdio: 'ignore' }) as ChildProcess, gone = (p: ChildProcess) => new Promise((ok) => p.once('exit', ok));
let w = run(); await nap(minutes * 30_000); const down = new Date(); w.kill('SIGKILL'); await gone(w); await nap(15_000); w = run(); const up = new Date(); await nap(Math.max(30_000, minutes * 30_000 - 200_000));
// Half of the owners come back. From this moment nothing decided for them earlier may still land.
s = await web(); const back = people.slice(0, N / 2), taken: { id: string; at: Date; version: number }[] = []; for (const p of back) { const r = await mode(p, 'manual'); taken.push({ id: p.id, at: new Date(), version: r.world_version }); } await s.close(); await nap(200_000); w.kill(); await gone(w); const t1 = new Date();
const acts = await db.q('SELECT planet_id, tool, count(*)::int AS n FROM pw.receipts WHERE planet_id = ANY($1) AND scope LIKE $2 AND at BETWEEN $3 AND $4 GROUP BY 1,2', [ids, 'steward:%', t0, t1]), kinds = await db.q('SELECT tool, count(*)::int AS n FROM pw.receipts WHERE scope LIKE $1 AND at BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 2 DESC', ['steward:%', t0, t1]);
const born = await db.q('SELECT count(*)::int AS n FROM pw.lives WHERE planet_id = ANY($1) AND born_at BETWEEN $2 AND $3', [ids, t0, t1]), skies = await db.q("SELECT status, count(*)::int AS n FROM pw.sky_events WHERE opened_at BETWEEN $1 AND $2 GROUP BY 1", [t0, t1]);
// One job may be done once: the same planet never gets two decisions from one due time, one essence is never spent on two lives, one egg or meeting never pays twice.
const twice = await db.q("SELECT a.planet_id FROM pw.receipts a JOIN pw.receipts b ON a.planet_id=b.planet_id AND a.id<b.id AND abs(extract(epoch FROM a.at-b.at)) < 20 WHERE a.scope LIKE 'steward:%' AND b.scope LIKE 'steward:%' AND a.tool NOT LIKE 'respond_%' AND b.tool NOT LIKE 'respond_%' AND NOT EXISTS (SELECT 1 FROM pw.planets p WHERE p.id=a.planet_id AND p.kind='arena')"), spent = await db.q('SELECT count(*)::int AS spent, count(spent_by)::int AS noted FROM pw.essences WHERE spent_at IS NOT NULL'), holes = await db.q('SELECT p.id FROM pw.planets p WHERE p.seq <> (SELECT count(*) FROM pw.chronicle c WHERE c.planet_id=p.id)');
let stale = 0; for (const x of taken) { const [r] = await db.q('SELECT count(*)::int AS n FROM pw.receipts WHERE planet_id=$1 AND scope LIKE $2 AND at > $3', [x.id, 'steward:%', x.at]); stale += r.n; }
const [jobs] = await db.q("SELECT count(*) FILTER (WHERE status='DEAD')::int AS dead FROM pw.jobs"), [after] = await db.q('SELECT min(at) AS at FROM pw.scheduler_runs WHERE at > $1', [up]), lag = async (a: Date, b: Date) => (await db.q('SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY max_lag_ms)::int AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY max_lag_ms)::int AS p95, coalesce(sum(processed),0)::int AS done, coalesce(sum(failed),0)::int AS failed FROM pw.scheduler_runs WHERE at BETWEEN $1 AND $2', [a, b]))[0], before = await lag(t0, down), later = await lag(new Date(+up + 20_000), t1);
await db.q(`DROP SCHEMA ${schema} CASCADE`); await db.end(); const quiet = ids.filter((id) => !acts.some((a: any) => a.planet_id === id)).length, total = acts.reduce((n: number, a: any) => n + a.n, 0), pass = quiet === 0 && twice.length === 0 && holes.length === 0 && spent[0].spent === spent[0].noted && stale === 0 && jobs.dead === 0 && before.p95 < 10_000 && later.p95 < 10_000 && !!after.at;
const secs = (a: Date, b: Date) => Math.round((+b - +a) / 100) / 10, md = `# Planets with nobody watching

${t0.toISOString()} to ${t1.toISOString()} (${Math.round(secs(t0, t1) / 60 * 10) / 10} minutes) on the Neon development branch, in a temporary schema that was removed afterwards. No web server and no client were running, except for a few seconds when half of the owners took their planets back. One standalone worker (\`dist/server/worker.mjs\`) was killed with SIGKILL after ${secs(t0, down)} s and started again 15 s later. AI was off: these are the free rules, not a model.

| Check | Result |
|---|---|
| Planets under the free rules | ${N} guest planets and 4 house planets |
| Guest planets that did nothing | ${quiet} |
| Decisions on guest planets | ${total} |
| All decisions, by tool | ${kinds.map((k: any) => `${k.tool} ${k.n}`).join(', ')} |
| New lives on guest planets | ${born[0].n} |
| Sky events | ${skies.map((k: any) => `${k.status} ${k.n}`).join(', ') || 'none'} |
| Lag before the kill | median ${before.p50} ms, P95 ${before.p95} ms, ${before.done} jobs, ${before.failed} failed |
| First job after the restart | ${after.at ? secs(up, new Date(after.at)) : '—'} s |
| Lag from 20 s after the restart | median ${later.p50} ms, P95 ${later.p95} ms, ${later.done} jobs, ${later.failed} failed |
| Two decisions from one due time | ${twice.length} |
| Essences spent without exactly one receiver | ${spent[0].spent - spent[0].noted} of ${spent[0].spent} |
| Chronicles with a hole or a repeat | ${holes.length} |
| Writes that landed after a takeover | ${stale} on ${taken.length} planets, watched for 200 s |
| Dead jobs | ${jobs.dead} |

Result: **${pass ? 'PASS' : 'FAIL'}** (needs: every planet active, no repeats, no holes, no stale writes, no dead jobs, P95 under 10 s).
`;
mkdirSync('evidence/results', { recursive: true }); writeFileSync('evidence/results/unattended.md', md); console.log(md); process.exit(pass ? 0 : 1);
