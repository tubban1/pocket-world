import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clean } from '../src/core/moderation.ts';
import { browser, liveServer, type Live } from './server.ts';

/** What the page needs besides the tools, over real HTTP. */
let live: Live; beforeAll(async () => { live = await liveServer({ worker: true }); }); afterAll(() => live.close());
type Person = ReturnType<typeof browser> & { act: (tool: string, input?: any) => Promise<any>; world: string; planet: any };
async function person(lang = 'en'): Promise<Person> {
  const b = browser(live.base, lang); await b.go('/api/session', { json: {} }); const j = await b.tool('join_world', {}); expect(j.status).toBe('ok'); const world = j.data.planet.world_id;
  const act = async (tool: string, input: any = {}) => { const v = (await b.tool('observe_world', { world_id: world })).data.planet, r = await b.tool(tool, { world_id: world, idempotency_key: crypto.randomUUID(), expected_version: v.world_version, control_epoch: v.control_epoch, ...input }); expect(r, tool).toMatchObject({ status: 'ok' }); return r.delta; };
  return Object.assign(b, { act, world, planet: j.data.planet });
}
const wish = (p: Person, concept: string) => p.act('create_life', { resource_ids: p.planet.resources.slice(0, 2).map((u: any) => u.resource_id), concept, traits: [] });
const agent = async (key: string) => { const c = new Client({ name: 'agent', version: '1' }, {}); await c.connect(new StreamableHTTPClientTransport(new URL(`${live.base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } } as any)); return c; };
const size = (b: Buffer) => [b.readUInt32BE(16), b.readUInt32BE(20)];

describe('a key for your own agent', () => {
  it('opens exactly one planet, lets the agent act, and stops working the moment it is taken back or replaced', async () => {
    const p = await person(), r = await p.go('/api/agent/key', { json: {} }), k = (await r.json() as any).data; expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('no-store'); expect(k.key).toMatch(/^pwg_|^pw/); expect(Date.parse(k.expires_at)).toBeGreaterThan(Date.now());
    await p.tool('set_control_mode', { world_id: p.world, idempotency_key: crypto.randomUUID(), control_epoch: p.planet.control_epoch, mode: 'external' });
    const a = await agent(k.key), seen: any = (await a.callTool({ name: 'observe_world', arguments: { world_id: p.world } })).structuredContent; expect(seen.data.owner).toBe(true); expect(seen.data.planet.mode).toBe('external');
    const made: any = (await a.callTool({ name: 'create_life', arguments: { world_id: p.world, idempotency_key: crypto.randomUUID(), expected_version: seen.data.planet.world_version, control_epoch: seen.data.planet.control_epoch, resource_ids: seen.data.planet.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a crane that folds itself out of starlight', traits: [] } })).structuredContent; expect(made.status).toBe('ok');
    // The owner sees the agent's work, takes over, and the agent's next move with what it knew is refused.
    const now = (await p.tool('observe_world', { world_id: p.world })).data.planet; expect(now.entities.map((e: any) => e.entity_id)).toContain(made.delta.entity.entity_id);
    await p.tool('set_control_mode', { world_id: p.world, idempotency_key: crypto.randomUUID(), control_epoch: now.control_epoch, mode: 'manual' });
    const late: any = (await a.callTool({ name: 'discover_resources', arguments: { world_id: p.world, idempotency_key: crypto.randomUUID(), expected_version: now.world_version, control_epoch: now.control_epoch, region_id: now.regions[0].region_id } })).structuredContent; expect(late.status).toBe('error');
    // One key at a time.
    const second = (await (await p.go('/api/agent/key', { json: {} })).json() as any).data.key; expect(second).not.toBe(k.key); await expect(a.callTool({ name: 'observe_world', arguments: { world_id: p.world } })).rejects.toThrow(); const b = await agent(second); expect(((await b.callTool({ name: 'observe_world', arguments: { world_id: p.world } })).structuredContent as any).data.owner).toBe(true);
    await p.go('/api/agent/key', { json: { revoke: true } }); await expect(b.callTool({ name: 'observe_world', arguments: { world_id: p.world } })).rejects.toThrow();
    expect(JSON.stringify(live.logs)).not.toContain(second); expect(JSON.stringify(live.logs)).not.toContain(k.key);
  });
  it('is refused to someone without a planet and to another site', async () => {
    const r = await browser(live.base).go('/api/agent/key', { json: {} }); expect(r.status).toBeGreaterThanOrEqual(400); expect(await r.text()).not.toMatch(/"key"/);
    const p = await person(); expect((await p.go('/api/agent/key', { json: {}, origin: 'https://evil.example' })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('what a page knows about its visitor', () => {
  it('says whether there is a planet, whether it is saved, and which planet to show behind the words', async () => {
    const b = browser(live.base), about = async (x: { go: typeof b.go }) => (await (await x.go('/api/me')).json() as any).data, first = await about(b); expect(first).toMatchObject({ signed_in: false, world_id: null, saved: false, mcp_url: `${live.base}/mcp` });
    const p = await person(), me = await about(p); expect(me).toMatchObject({ guest: true, world_id: p.world, saved: false }); expect(JSON.stringify(me)).not.toMatch(/secret|token|hash/i);
    await p.signIn(`saver-${Date.now()}`); await p.act('claim_world', {}).catch(() => {});
    const shown = first.showcase; if (shown) expect((await b.tool('observe_world', { world_id: shown })).data.planet.house, 'only a house planet stands on the front page').toBe(true);
  });
});

describe('links and their pictures', () => {
  it('an egg link carries its own title and a real picture of that egg, and tells nothing about who sent it', async () => {
    const p = await person(), born = (await wish(p, 'a whale with a garden on its back')).entity, egg = await p.act('create_egg_gift', { entity_id: born.entity_id }), friend = browser(live.base), html = await (await friend.go(`/e/${egg.gift_id}`)).text();
    expect(html).toContain(`${born.name} left you an egg`); expect(html).toContain(`/card/e/${egg.gift_id}.png`); expect(html).not.toContain(p.world);
    const g = (await friend.tool('preview_gift', { gift_id: egg.gift_id })).data; expect(g.from.regions).toHaveLength(5); expect(typeof g.from.look).toBe('number'); expect(JSON.stringify(g)).not.toContain(p.world);
    const pic = await friend.go(`/card/e/${egg.gift_id}.png?lang=en`), bytes = Buffer.from(await pic.arrayBuffer()); expect(pic.status).toBe(200); expect(pic.headers.get('content-type')).toBe('image/png'); expect(size(bytes)).toEqual([1200, 630]); expect(bytes.length).toBeGreaterThan(100_000);
    const again = Date.now(); expect(Buffer.from(await (await friend.go(`/card/e/${egg.gift_id}.png?lang=en`)).arrayBuffer()).equals(bytes)).toBe(true); expect(Date.now() - again).toBeLessThan(1500);
    const mine = await p.act('share_discovery', { entity_id: born.entity_id, visibility: 'unlisted' }), v = (await friend.tool('view_discovery', { share_id: mine.share_id })).data; expect(v.entity.name).toBe(born.name); expect(v.planet.regions).toHaveLength(5); expect(JSON.stringify(v)).not.toContain(p.world);
    const life = Buffer.from(await (await friend.go(`/card/s/${mine.share_id}.png?lang=en`)).arrayBuffer()); expect(size(life)).toEqual([1200, 630]); expect(life.equals(bytes)).toBe(false);
    await p.act('revoke_link', { kind: 'share', link_id: mine.share_id }); expect((await friend.go(`/s/${mine.share_id}`)).status).toBeGreaterThanOrEqual(404); expect((await friend.go(`/card/s/${mine.share_id}.png?lang=en`)).status).toBeGreaterThanOrEqual(404);
    // Hatching uses the link up.
    await friend.go('/api/session', { json: {} }); const h = await friend.tool('claim_egg', { gift_id: egg.gift_id, idempotency_key: crypto.randomUUID() }); expect(h.status).toBe('ok'); expect((await browser(live.base).go(`/e/${egg.gift_id}`)).status).toBe(410);
  }, 180_000);
  it('a missing link answers in the visitor’s own language with a way in', async () => {
    const r = await browser(live.base, 'zh-CN').go('/e/00000000-0000-8000-8000-000000000000'); expect(r.status).toBe(404); const html = await r.text(); expect(html).toContain('lang="zh-CN"'); expect(html).toContain('/og/planet.png');
  });
});

describe('words', () => {
  it('Chinese keeps its own punctuation, and look-alikes still collapse', () => {
    expect(clean('一只会发光的鹤，走到哪里就在哪里扎根！')).toBe('一只会发光的鹤，走到哪里就在哪里扎根！'); expect(clean('ａ\u200bb  c, d')).toBe('a b c, d'); expect(clean('鲸,带着灯')).toBe('鲸，带着灯'); expect(clean('3,000 whales')).toBe('3,000 whales');
  });
});
