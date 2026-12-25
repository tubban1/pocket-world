/** Five independent pairs on the real Neon branch. Ten separate MCP clients, ten identities; in each story only the friend's choice differs. Writes evidence/results/five-pairs-neon.md. */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { stack } from '../src/dev/stack.ts';
const schema = `pw_pairs_${Date.now().toString(36)}`, s = await stack({ port: 4310, pgPort: 0, idpPort: 4311, neon: true, schema, quiet: true }), base = 'http://localhost:4310', started = new Date();
async function agent(name: string) {
  const client = new Client({ name: `pair-${name}`, version: '1' }, {}); await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { 'x-pocket-guest': randomBytes(32).toString('base64url') } } })); let me: any;
  const call = async (tool: string, args: any = {}) => { const r: any = await client.callTool({ name: tool, arguments: args }); if (r.isError) throw Object.assign(new Error(`${tool}: ${r.structuredContent?.error?.code}`), { code: r.structuredContent?.error?.code }); return r.structuredContent.data; };
  const act = async (tool: string, args: any = {}): Promise<any> => { for (let i = 0; ; i++) { me = await call('get_character', { character_id: me.character_id }); try { return await call(tool, { character_id: me.character_id, expected_version: me.version, control_epoch: me.control_epoch, idempotency_key: randomUUID(), ...args }); } catch (e: any) { if (!['conflict', 'busy', 'resource_unavailable'].includes(e.code) || i > 8) throw e; await new Promise((ok) => setTimeout(ok, 1500)); } } };
  const look = async () => (me = await call('get_character', { character_id: me.character_id }));
  return { call, act, look, arrive: async (x: any = {}) => { me = (await call('create_guest_character', { idempotency_key: randomUUID(), ...x })).character; return me; }, close: () => client.close() };
}
const PAIRS = [['moon_lantern', 'square', 'woods', 'verify', 'FOUND'], ['moon_lantern', 'square', 'woods', 'backup', 'CANDLE_FEST'], ['mystery_parcel', 'cafe', 'square', 'open_clue', 'DELIVERED'], ['mystery_parcel', 'cafe', 'square', 'ask_postman', 'RETURNED_SAFE'], ['treehouse', 'garden', 'canopy', 'wood', 'TREEHOUSE']] as const, rows: string[] = []; let ok = 0;
process.on("unhandledRejection", (e) => { console.error(e); process.exit(2); });
await Promise.all(PAIRS.map(async ([template, place, first, second, want], i) => {
  const a = await agent(`${i}a`), b = await agent(`${i}b`); try {
    await a.arrive(); if (place !== 'square') { await a.act('move_character', { location_id: place }); for (let t = 0; t < 40; t++) { const c = await a.look(); if (!c.travel && c.location_id === place) break; await new Promise((r) => setTimeout(r, 1500)); } }
    const e = (await a.act('start_event', { template_id: template })).event, chosen = await a.act('submit_choice', { event_id: e.event_id, expected_event_version: e.version, choice_id: first }), v = (chosen.event ?? chosen).version, inv = await a.act('create_invitation', { event_id: e.event_id, expected_event_version: v });
    const seen = await b.call('get_invitation', { public_id: inv.public_id }); await b.arrive({ invitation_id: inv.public_id }); const joined = (await b.act('join_event', { event_id: e.event_id, expected_event_version: seen.event.version, invitation_id: inv.public_id })).event, t0 = Date.now(), done = await b.act('submit_choice', { event_id: e.event_id, expected_event_version: joined.version, choice_id: second });
    let theirs: any = null, ms = 0; for (let t = 0; t < 30 && !theirs; t++) { const diary = await a.call('get_diary', { character_id: (await a.look()).character_id }), hit = JSON.stringify(diary).includes(want); if (hit) { theirs = want; ms = Date.now() - t0; } else await new Promise((r) => setTimeout(r, 800)); }
    const got = (done.event ?? done).outcome_code, pass = got === want && theirs === want; if (pass) ok++; rows.push(`| ${i + 1} | ${template} | ${first} | ${second} | ${got} | ${theirs ?? '—'} (${ms} ms) | ${pass ? 'PASS' : 'FAIL'} |`);
  } catch (err: any) { rows.push(`| ${i + 1} | ${template} | ${first} | ${second} | ${err.message} | — | FAIL |`); } finally { await a.close(); await b.close(); }
}));
const [n] = await s.service.app.db.q("SELECT count(*)::int AS stories, count(DISTINCT p.character_id)::int AS players FROM pw.world_events e JOIN pw.participants p ON p.event_id=e.id JOIN pw.characters c ON c.id=p.character_id AND c.kind='PLAYER' WHERE e.state='RESOLVED'");
await s.close();
const md = `# 五对独立玩家，真实 Neon，经 /mcp\n\n时间 ${started.toISOString()}；数据库 Neon development 分支，临时 schema，跑完已删除。每行是两个独立的 MCP 客户端、两个独立身份。1/2 与 3/4 中发起者的选择完全相同，只有朋友的选择不同。这是自动化玩家，不是真实好友试玩（A15 仍为 NOT_RUN）。\n\n| # | 故事 | 发起者选 | 朋友选 | 朋友看到 | 发起者随后读到 | 结果 |\n|---|---|---|---|---|---|---|\n${rows.sort().join('\n')}\n\n数据库核对：已结算故事 ${n.stories > 0 ? n.stories / 2 : 0} 个，玩家 ${n.players} 位。\n`;
mkdirSync('evidence/results', { recursive: true }); writeFileSync('evidence/results/five-pairs-neon.md', md); console.log(md); process.exit(ok === PAIRS.length ? 0 : 1);
