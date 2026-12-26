import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import spec from '../spec/mcp-tools.json' with { type: 'json' };
import { contract } from '../src/contracts/spec.ts';
import { browser, liveServer, type Live } from './server.ts';

let live: Live; beforeAll(async () => { live = await liveServer({ worker: true }); }); afterAll(() => live.close());
const secret = () => randomBytes(32).toString('base64url');
export type Mode = 'legacy' | 'auto' | 'modern';
/** A real MCP client over HTTP. It is told nothing but the URL. */
async function agent(o: { headers?: Record<string, string>; mode?: Mode } = {}) {
  const client = new Client({ name: 'pocket-test-agent', version: '1' }, { versionNegotiation: o.mode === 'modern' ? { mode: { pin: '2026-07-28' } } : { mode: o.mode ?? 'auto' } } as any); await client.connect(new StreamableHTTPClientTransport(new URL(`${live.base}/mcp`), { requestInit: { headers: o.headers ?? {} } }));
  let me: any = null, world_key: string | undefined; const call = async (name: string, args: any = {}) => (await client.callTool({ name, arguments: { ...args, ...(world_key ? { world_key } : {}) } })) as any;
  const ok = async (name: string, args: any = {}) => { const r = await call(name, args); expect(r.isError, `${name}: ${r.content?.[1]?.text}`).toBeFalsy(); const e = r.structuredContent; if (e.world_key ?? e.data?.world_key) world_key = e.world_key ?? e.data.world_key; return e.delta ?? e.data; };
  const act = async (name: string, args: any = {}) => { for (let i = 0; ; i++) { const p = (await ok('observe_world', { world_id: args.world_id ?? me.world_id })).planet, r = await call(name, { world_id: me.world_id, expected_version: p.world_version, control_epoch: p.control_epoch, idempotency_key: randomUUID(), ...args }); if (r.isError && r.structuredContent.error.reason === 'stale' && i < 3) continue; expect(r.isError, `${name}: ${r.content[1].text}`).toBeFalsy(); return r.structuredContent.delta; } };
  return { client, call, ok, act, arrive: async (x: any = {}) => { const d = await ok('join_world', x); me = d.planet; return d; }, me: () => me, key: () => world_key };
}

describe('the MCP endpoint, spoken to by real MCP clients', () => {
  it('declares each tool on its own with exact schemas, hints and a view, and the file matches its source', async () => {
    expect(JSON.parse(JSON.stringify(contract))).toEqual(spec); const { client } = await agent(), { tools } = await client.listTools(); expect(tools.map((t) => t.name).sort()).toEqual(spec.tools.map((t) => t.name).sort()); expect(tools.some((t) => /^(execute|interact|run|play)$/.test(t.name))).toBe(false);
    for (const t of spec.tools as any[]) { const d: any = tools.find((x) => x.name === t.name); expect(d.annotations).toMatchObject(t.annotations); expect(d.inputSchema).toEqual(t.inputSchema); expect(d.inputSchema.additionalProperties).toBe(false); expect(d.outputSchema.additionalProperties).toBe(false); expect(d._meta.securitySchemes).toEqual(t.securitySchemes); if (t.ui) expect(d._meta.ui.resourceUri).toBe('ui://pocket-world/planet.html'); }
    const r: any = await client.readResource({ uri: 'ui://pocket-world/planet.html' }); expect(r.contents[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app', _meta: { ui: { csp: { connectDomains: [live.base] } } } }); expect(client.getInstructions()).toContain('join_world');
  });
  it('a host may open the view before anyone has a planet: that is an invitation, not an error', async () => {
    const { call } = await agent(), r = await call('open_world'); expect(r.isError).toBeFalsy(); expect(r.structuredContent).toMatchObject({ status: 'ok', data: { planet: null, owner: false, next_actions: [{ tool: 'join_world' }] } }); expect(r.content).toHaveLength(1); expect(r.content[0].text).toMatch(/No planet here yet/);
  });
  it.each(['legacy', 'auto', 'modern'] as Mode[])('G1 %s client: no key, no account, a life of its own on the third call', async (mode) => {
    const a = await agent({ mode }), d = await a.arrive({ goal: 'a planet of singing glass' }); expect(d.planet.mode).toBe('external'); const born = await a.act('create_life', { resource_ids: d.planet.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'A heron made of thin blue glass that rings when it walks', traits: ['singing'], design: { form: 'moth', palette: ['#9fd8ff', '#22306b', '#ffffff'], powers: ['sing'] } }); expect(born.entity.name).toBeTruthy(); expect((await a.ok('open_world')).planet.entities).toHaveLength(1);
    if (mode === 'legacy') expect(a.key(), 'a client that keeps sessions has a private channel').toBeUndefined(); else if (a.key()) expect(a.key()).toMatch(/^pwk_/);
  });
  it('agents A and B on separate connections: egg, collision and trade', async () => {
    const a = await agent({ headers: { 'x-pocket-guest': secret() } }), b = await agent({ mode: 'legacy' }), da = await a.arrive(), la = await a.act('create_life', { resource_ids: da.planet.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a slow lantern whale', traits: [] });
    const egg = await a.act('create_egg_gift', { entity_id: la.entity.entity_id }); expect(egg.url).toBe(`${live.base}/e/${egg.gift_id}`); expect((await b.ok('preview_gift', { gift_id: egg.gift_id })).parent.name).toBe(la.entity.name); const db = await b.arrive({ invite_id: egg.gift_id }); expect(db.gift).toMatchObject({ status: 'ok', new_world: false }); expect(db.planet.entities).toHaveLength(1);
    const ra = (await a.ok('observe_world', { world_id: a.me().world_id })).planet.resources[0], rb = db.planet.resources[0], t = await b.act('offer_trade', { target_world_id: a.me().world_id, offered_ids: [rb.resource_id], requested_ids: [ra.resource_id] }); expect(await a.act('respond_trade', { offer_id: t.offer_id, accept: true })).toMatchObject({ accepted: true });
    const steal = await b.call('discover_resources', { world_id: a.me().world_id, idempotency_key: randomUUID(), expected_version: 1, control_epoch: 1, region_id: a.me().regions[0].region_id }); expect(steal.structuredContent.error.code).toBe('FORBIDDEN');
  });
  it('no secret ever appears in anything a model could read, except the key it was given on purpose', async () => {
    const s = secret(), a = await agent({ headers: { 'x-pocket-guest': s } }), all: string[] = [JSON.stringify(await a.arrive())]; for (const n of ['observe_world', 'get_world_events', 'find_neighbours']) all.push(JSON.stringify(await a.call(n, { world_id: a.me().world_id }))); all.push(JSON.stringify(live.logs)); expect(all.join()).not.toContain(s); expect(all.join()).not.toMatch(/pwk_|pwg_|pwo_|pwr_|secret_hash|postgres(ql)?:\/\//);
    const b = await agent({ mode: 'modern' }); await b.arrive(); if (b.key()) { expect(JSON.stringify(live.logs)).not.toContain(b.key()); expect(JSON.stringify(await b.call('observe_world', { world_id: b.me().world_id }))).not.toContain(b.key()!); }
  });
  it('bad tokens get a standard challenge; a stranger host is refused; unknown tools are protocol errors', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, bad = await fetch(`${live.base}/mcp`, { method: 'POST', headers: { ...h, authorization: 'Bearer pwo_nope' }, body }); expect(bad.status).toBe(401); expect(bad.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource/mcp');
    const { request } = await import('node:http'), status = await new Promise((ok) => { const r = request({ host: '127.0.0.1', port: live.port, path: '/mcp', method: 'POST', headers: { ...h, host: 'evil.example' } }, (x) => { x.resume(); ok(x.statusCode); }); r.end(body); }); expect(status).toBe(403); const { client } = await agent(); await expect(client.callTool({ name: 'execute', arguments: {} })).rejects.toThrow(/Unknown tool/);
  });
});

describe('web: one egg, two devices', () => {
  it('the link opens on a second device, previews never hatch it, one claim wins', async () => {
    const a = browser(live.base), b = browser(live.base, 'zh-CN'); await a.go('/api/session', { json: {} }); const d = (await a.tool('join_world', {})).data, env = (p: any) => ({ world_id: p.world_id, expected_version: p.world_version, control_epoch: p.control_epoch, idempotency_key: randomUUID() }), born = await a.tool('create_life', { ...env(d.planet), resource_ids: d.planet.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a kite', traits: [] });
    const egg = await a.tool('create_egg_gift', { ...env({ ...d.planet, world_version: born.world_version }), entity_id: born.delta.entity.entity_id }), path = new URL(egg.delta.url).pathname; for (let n = 0; n < 20; n++) { const r = await b.go(path); expect(r.status).toBe(200); if (!n) { const html = await r.text(); expect(html).toContain('og:image'); expect(html).toContain('留了一枚卵'); expect(r.headers.get('content-security-policy')).toContain("script-src 'self'"); } }
    expect((await b.tool('preview_gift', { gift_id: egg.delta.gift_id })).data.status).toBe('open'); await b.go('/api/session', { json: {} }); const r = await b.tool('claim_egg', { gift_id: egg.delta.gift_id, idempotency_key: randomUUID() }); expect(r).toMatchObject({ status: 'ok', delta: { kind: 'hatched', new_world: true } }); expect((await browser(live.base).go(path)).status).toBe(410);
    const share = await b.tool('share_discovery', { ...env({ world_id: r.world_id, world_version: r.world_version, control_epoch: r.control_epoch }), entity_id: r.delta.entity.entity_id, visibility: 'public' }), page = await (await browser(live.base).go(new URL(share.delta.url).pathname)).text(); expect(page).toContain('/card/s/'); expect(page).not.toContain(r.world_id);
  });
  it('a cookie alone cannot write: cross-site origins and missing headers are refused', async () => {
    const b = browser(live.base); await b.go('/api/session', { json: {} }); expect((await b.go('/api/tools/join_world', { json: {}, origin: 'https://evil.example' })).status).toBe(400); expect((await b.go('/api/tools/join_world', { json: {}, headers: { 'x-pocket': '0' } })).status).toBe(400); expect((await fetch(`${live.base}/api/cron/tick`)).status).toBe(401); expect(await (await fetch(`${live.base}/api/cron/tick?ms=0`, { headers: { authorization: 'Bearer cron-test-secret' } })).json()).toMatchObject({ status: 'ok' }); expect(await (await fetch(`${live.base}/healthz`)).json()).toMatchObject({ ok: true, dead_jobs: 0 });
  });
});

describe('accounts over OAuth', () => {
  const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; };
  async function connect(b: ReturnType<typeof browser>, who: string, scope = 'world:read world:write world:claim ai:manage') {
    const meta: any = await (await fetch(`${live.base}/.well-known/oauth-protected-resource/mcp`)).json(), as: any = await (await fetch(`${meta.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json(), redirect_uri = 'http://127.0.0.1:9/callback', client: any = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Test <b>agent</b>', redirect_uris: [redirect_uri] }) })).json(), { verifier, challenge } = pkce();
    const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri, scope, state: 'xyz', code_challenge: challenge, code_challenge_method: 'S256', resource: meta.resource }), consent = await b.signIn(who, `/oauth/authorize?${q}`), html = await consent.text(); expect(consent.status).toBe(200); expect(html).toContain('Allow'); expect(html).not.toContain('<b>agent</b>');
    const field = (n: string) => new RegExp(`name="${n}" value="([^"]*)"`).exec(html)![1].replace(/&#(\d+);/g, (_, x) => String.fromCharCode(+x)); expect((await b.go('/oauth/authorize', { form: { q: field('q').replace('world%3Aread', 'ai%3Amanage'), proof: field('proof'), allow: '1' } })).status).toBe(400);
    const done = await b.go('/oauth/authorize', { form: { q: field('q'), proof: field('proof'), allow: '1' } }), to = new URL(done.headers.get('location')!); expect(to.searchParams.get('state')).toBe('xyz'); expect(to.searchParams.get('iss')).toBe(live.base); const post = (f: Record<string, string>) => fetch(as.token_endpoint, { method: 'POST', body: new URLSearchParams({ client_id: client.client_id, ...f }) }); return { code: to.searchParams.get('code')!, redirect_uri, verifier, post };
  }
  const exchange = async (x: Awaited<ReturnType<typeof connect>>): Promise<any> => (await x.post({ grant_type: 'authorization_code', code: x.code, redirect_uri: x.redirect_uri, code_verifier: x.verifier })).json();
  it('a guest signs in, keeps the planet, and an agent with their account continues it elsewhere', async () => {
    const web = browser(live.base); await web.go('/api/session', { json: {} }); const { planet } = (await web.tool('join_world', {})).data; expect((await web.signIn('owner-1', '/auth/login?return_to=/?saved=1')).status).toBe(200); expect(await (await web.go('/api/account/keep', { json: {} })).json()).toMatchObject({ status: 'ok', data: { world_id: planet.world_id, saved: true } }); expect(web.jar.has('pw_guest')).toBe(false);
    const phone = browser(live.base); await phone.signIn('owner-1'); expect(await (await phone.go('/api/me')).json()).toMatchObject({ data: { world_id: planet.world_id, saved: true, signed_in: true } }); const x = await connect(phone, 'owner-1'); expect((await x.post({ grant_type: 'authorization_code', code: x.code, redirect_uri: x.redirect_uri, code_verifier: 'wrong'.repeat(10) })).status).toBe(400);
    const t = await exchange(x); expect(t).toMatchObject({ token_type: 'Bearer' }); const a = await agent({ headers: { authorization: `Bearer ${t.access_token}` } }), d = await a.arrive(); expect(d).toMatchObject({ created: false, planet: { world_id: planet.world_id } }); expect((await a.act('discover_resources', { region_id: d.planet.regions[0].region_id })).found.length).toBeGreaterThan(0);
    const next: any = await (await x.post({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).json(); expect(next.access_token).toMatch(/^pwo_/); expect((await x.post({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).status).toBe(400); await expect(agent({ headers: { authorization: `Bearer ${next.access_token}` } })).rejects.toThrow();
  });
  it('an anonymous agent’s planet moves to an account with its key, once', async () => {
    const s = secret(), a = await agent({ headers: { 'x-pocket-guest': s } }), d = await a.arrive(), b = browser(live.base), t = await exchange(await connect(b, 'owner-2')), signed = await agent({ headers: { authorization: `Bearer ${t.access_token}` } }), r = await signed.call('claim_world', { world_key: `pwk_${'x'.repeat(43)}` }); expect(r.structuredContent.error.code).toBe('FORBIDDEN'); await expect((await agent()).call('claim_world', { world_key: `pwk_${'x'.repeat(43)}` }).then((x) => x._meta['mcp/www_authenticate'][0])).resolves.toContain('resource_metadata=');
    void d; const k = await agent({ mode: 'modern' }); const dk = await k.arrive(); if (k.key()) { expect(await signed.ok('claim_world', { world_key: k.key() })).toMatchObject({ world_id: dk.planet.world_id, saved: true }); expect((await k.call('discover_resources', { world_id: dk.planet.world_id, idempotency_key: randomUUID(), expected_version: 1, control_epoch: 1, region_id: dk.planet.regions[0].region_id })).isError).toBe(true); expect((await signed.ok('open_world')).planet.world_id).toBe(dk.planet.world_id); }
  });
  it('least privilege, and sign-in cannot be bent', async () => {
    const b = browser(live.base), t = await exchange(await connect(b, 'reader', 'world:read')), a = await agent({ headers: { authorization: `Bearer ${t.access_token}` } }); expect((await a.call('join_world')).structuredContent.error.code).toBe('FORBIDDEN'); expect((await b.signIn('z', '/auth/login?return_to=//evil.example/x')).status).toBe(200);
    for (const uri of ['http://evil.example/cb', 'javascript:alert(1)', 'https://ok.example/cb#frag', 'data:text/html,x']) expect((await fetch(`${live.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [uri] }) })).status, uri).toBe(400); const wild = await b.go('/oauth/authorize?response_type=code&client_id=nobody&redirect_uri=https://evil.example'); expect(wild.status).toBe(400); expect(wild.headers.get('location')).toBeNull(); expect((await b.go('/auth/callback?state=guess&code=x')).status).toBe(400);
  });
});
it('nothing was logged as an error along the way', () => { expect(live.logs.filter((l) => l.level === 'error')).toEqual([]); });
