/** Five pairs of independent agents on Neon, each a separate MCP client that is told nothing but the address. Every pair does an egg, a trade, a duel and a collision; five clients race for one more egg. Writes evidence/results/agent-pairs.md. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { stack } from '../src/dev/stack.ts';
const neon = !process.argv.includes('--local'), schema = `pw_pairs_${Date.now().toString(36)}`, s = await stack({ port: 4330, pgPort: 54390, idpPort: 4331, neon, schema, fresh: !neon, quiet: true, login: false }), base = 'http://localhost:4330', lines: string[] = [], took: number[] = [];
const must = (x: unknown, what: string) => { if (!x) throw new Error(what); };
async function agent(name: string) {
  const c = new Client({ name, version: '1' }, { versionNegotiation: { mode: 'auto' } } as any); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`))); let key: string | undefined, id = '';
  const call = async (tool: string, args: any = {}) => { const t = performance.now(), r: any = await c.callTool({ name: tool, arguments: { ...args, ...(key ? { world_key: key } : {}) } }); took.push(performance.now() - t); const e = r.structuredContent; if (e?.world_key ?? e?.data?.world_key) key = e.world_key ?? e.data.world_key; return e; };
  const see = async (w = id) => (await call('observe_world', { world_id: w })).data.planet;
  /** Look, then act on what was seen. Asked again only when somebody else moved the planet in between. */
  const act = async (tool: string, args: any = {}) => { for (let i = 0; ; i++) { const p = await see(args.world_id ?? id), r = await call(tool, { world_id: id, expected_version: p.world_version, control_epoch: p.control_epoch, idempotency_key: randomUUID(), ...args }); if (r.status === 'ok') return r.delta; if (r.error.reason === 'settling' && i < 6) { await new Promise((ok) => setTimeout(ok, 5_200)); continue; } if (r.error.reason !== 'stale' || i > 4) throw new Error(`${name} ${tool}: ${JSON.stringify(r.error)}`); } };
  const join = async (x: any = {}) => { const r = await call('join_world', x); must(r.status === 'ok', `${name} join ${JSON.stringify(r.error)}`); id = r.data.planet.world_id; return r.data; };
  const make = async (concept: string) => { const p = await see(); return act('create_life', { resource_ids: p.resources.slice(0, 2).map((u: any) => u.resource_id), concept, traits: [] }); };
  return { name, call, see, act, join, make, get id() { return id; }, close: () => c.close() };
}
type A = Awaited<ReturnType<typeof agent>>;
async function play(a: A, arena: string) { let moves = 0, stopped = 'out of moves'; for (let i = 0; i < 12; i++) { const r = await a.call('observe_world', { world_id: arena }), p = r.data?.planet; if (!p.arena.moves_left) break; const n = r.next_actions?.[0] ?? r.data.next_actions?.[0]; if (!n || n.tool === 'finish_challenge') { stopped = 'nothing better to do'; break; } const x = await a.call(n.tool, { ...n.arguments, world_id: arena, expected_version: p.world_version, control_epoch: p.control_epoch, idempotency_key: randomUUID() }); if (x.status !== 'ok') { stopped = x.error.reason ?? x.error.code; break; } moves++; } const r = await a.call('finish_challenge', { world_id: arena }); return { ...r.data, moves, stopped }; }
const wishes = [['a heron folded from moonlit paper', 'a whale with a lighthouse'], ['a beetle that carries a small sun', 'a jellyfish that rings like a bell'], ['an old turtle with a garden', 'a fox made of smoke'], ['a stag with crystal antlers', 'a coral city that hums'], ['a moth that eats thunder', 'a slow lantern snail']];
async function pair(n: number) {
  const a = await agent(`north-${n}`), b = await agent(`south-${n}`), did: string[] = []; await a.join(); const la = await a.make(wishes[n - 1][0]), egg = await a.act('create_egg_gift', { entity_id: la.entity.entity_id }), got = await b.join({ invite_id: egg.gift_id }); must(got.gift?.status === 'ok' && got.planet.entities.length === 1, `pair ${n} egg`); did.push(`egg → ${got.planet.entities[0].name}`);
  await b.make(wishes[n - 1][1]); const gather = async (x: A, ask: number) => { for (let i = 0; i < 4; i++) { const p = await x.see(); if (p.resources.length >= ask) return p; await x.act('discover_resources', { region_id: p.regions[i % p.regions.length].region_id }); } return x.see(); };
  const pa = await gather(a, 1), pb = await gather(b, 1), give = pa.resources[0], want = pb.resources[0], offer = await a.act('offer_trade', { target_world_id: b.id, offered_ids: [give.resource_id], requested_ids: [want.resource_id] }); must((await b.act('respond_trade', { offer_id: offer.offer_id, accept: true })).accepted, `pair ${n} trade`); must((await a.see()).resources.some((u: any) => u.resource_id === want.resource_id) && (await b.see()).resources.some((u: any) => u.resource_id === give.resource_id), `pair ${n} trade moved both ways`); did.push(`trade ${give.element} ↔ ${want.element}`);
  const duel = await b.act('challenge_agent', { target_world_id: a.id, challenge_id: 'new' }), yes = await a.act('respond_challenge', { invitation_id: duel.invitation_id, accept: true }), mine = await b.act('play_challenge', { challenge_id: duel.challenge_id }), [sa, sb] = await Promise.all([play(a, yes.arena_id), play(b, mine.arena_id)]); must(sa.score?.total >= 0 && sb.score?.total >= 0, `pair ${n} duel ${JSON.stringify([sa, sb]).slice(0, 300)}`); must(sa.moves > 0 && sb.moves > 0, `pair ${n} duel was never played: ${sa.stopped}, ${sb.stopped}`); did.push(`duel ${sa.score.total} : ${sb.score.total}, ${sa.moves} and ${sb.moves} moves (${sa.stopped}; ${sb.stopped})`);
  // The first creature rests after laying an egg, so somebody else goes to the collision.
  await gather(a, 2); await a.make('a lantern that learned to walk'); const ask = await a.act('collaborate', { target_world_id: b.id, proposal: 'let us make something neither of us could make alone' }), met = await b.act('respond_collaboration', { request_id: ask.request_id, accept: true }), [fa, fb] = [await a.see(), await b.see()]; must(met.accepted && [fa, fb].every((p) => p.entities.some((e: any) => e.name === met.entity.name)), `pair ${n} collision`); did.push(`collision → ${met.entity.name}, on both`);
  const v = await a.see(), steal = await b.call('discover_resources', { world_id: a.id, idempotency_key: randomUUID(), expected_version: v.world_version, control_epoch: v.control_epoch, region_id: v.regions[0].region_id }); must(steal.error?.code === 'FORBIDDEN', `pair ${n} stranger refused`); did.push('acting on the other planet: refused'); lines.push(`| ${n} | ${did.join(' | ')} |`); return { a, b };
}
const t0 = new Date(), rows = await Promise.allSettled([1, 2, 3, 4, 5].map(pair)), failed = rows.flatMap((r, i) => (r.status === 'rejected' ? [`pair ${i + 1}: ${r.reason.message}`] : [])); let race = 'not reached';
if (!failed.length) { const [{ a }] = rows.map((r) => (r as any).value), p = await a.see(), egg = await a.act('create_egg_gift', { entity_id: p.entities.at(-1).entity_id }).catch(async () => a.act('create_egg_gift', { entity_id: p.entities[0].entity_id })), rivals = await Promise.all([1, 2, 3, 4, 5].map((i) => agent(`rival-${i}`))), all = await Promise.all(rivals.map((r) => r.call('claim_egg', { gift_id: egg.gift_id, idempotency_key: randomUUID() }))), won = all.filter((r) => r.status === 'ok').length; race = `${won} of ${all.length} won; the others were told ${[...new Set(all.filter((r) => r.status !== 'ok').map((r) => r.error.reason ?? r.error.code))].join(', ')}`; if (won !== 1) failed.push(`race: ${race}`); await Promise.all(rivals.map((r) => r.close())); }
for (const r of rows) if (r.status === 'fulfilled') { await r.value.a.close(); await r.value.b.close(); }
const db = s.service.app.db, [spent] = await db.q('SELECT count(*)::int AS spent, count(spent_by)::int AS noted FROM pw.essences WHERE spent_at IS NOT NULL'), holes = await db.q('SELECT p.id FROM pw.planets p WHERE p.seq <> (SELECT count(*) FROM pw.chronicle c WHERE c.planet_id=p.id)'); if (spent.spent !== spent.noted) failed.push('an essence was spent without exactly one receiver'); if (holes.length) failed.push('a chronicle has a hole'); 
await s.close(); took.sort((x, y) => x - y); const at = (q: number) => Math.round(took[Math.floor(took.length * q)]), md = `# Five pairs of independent agents

${t0.toISOString()}, ${neon ? 'Neon development branch, in a temporary schema that was removed afterwards' : 'local PostgreSQL 18'}. Ten separate MCP clients (scripted, no model behind them) against one real server, all five pairs at the same time. No client was given anything but the address; identities were made on the first call.

| Pair | Egg | Trade | Duel (north : south) | Collision | Stranger |
|---|---|---|---|---|---|
${lines.sort().join('\n')}

- Five clients claiming one egg at the same moment: ${race}.
- Essences spent without exactly one receiver: ${spent.spent - spent.noted} of ${spent.spent}. Chronicles with a hole: ${holes.length}.
- ${took.length} tool calls, median ${at(0.5)} ms, P95 ${at(0.95)} ms, from this laptop to the database's region.

Result: **${failed.length ? 'FAIL' : 'PASS'}**${failed.length ? `\n\n${failed.map((f) => `- ${f}`).join('\n')}` : ''}
`;
mkdirSync('evidence/results', { recursive: true }); writeFileSync(`evidence/results/agent-pairs${neon ? '' : '-local'}.md`, md); console.log(md); process.exit(failed.length ? 1 : 0);
