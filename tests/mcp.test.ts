import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import spec from '../spec/mcp-tools.json' with { type: 'json' };
import { browser, liveServer, type Live } from './server.ts';

let live: Live;
beforeAll(async () => { live = await liveServer({ worker: true }); });
afterAll(() => live.close());

const secret = () => randomBytes(32).toString('base64url');
async function agent(headers: Record<string, string> = {}, mode: 'legacy' | 'auto' | 'modern' = 'auto') {
  const versionNegotiation = mode === 'modern' ? { mode: { pin: '2026-07-28' } } : { mode };
  const client = new Client({ name: 'pocket-test-agent', version: '1' }, { versionNegotiation } as any);
  await client.connect(new StreamableHTTPClientTransport(new URL(`${live.base}/mcp`), { requestInit: { headers } }));
  const call = async (name: string, args: any = {}) => (await client.callTool({ name, arguments: args })) as any;
  const ok = async (name: string, args: any = {}) => { const r = await call(name, args); expect(r.isError, `${name}: ${r.content?.[1]?.text}`).toBeFalsy(); return r.structuredContent.data; };
  return { client, call, ok };
}
/** An agent with a private guest credential in its connection settings, tracking versions like a careful client. */
async function player(mode?: 'legacy' | 'auto' | 'modern') {
  const a = await agent({ 'x-pocket-guest': secret() }, mode); let me: any;
  const act = async (name: string, args: any = {}) => {
    for (let i = 0; ; i++) {
      me = await a.ok('get_character', { character_id: me.character_id });
      const r = await a.call(name, { character_id: me.character_id, expected_version: me.version, control_epoch: me.control_epoch, idempotency_key: randomUUID(), ...args });
      if (r.isError && r.structuredContent.error.code === 'conflict' && i < 3) continue;
      expect(r.isError, `${name}: ${r.content[1].text}`).toBeFalsy(); return r.structuredContent.data;
    }
  };
  return { ...a, act, arrive: async (x: any = {}) => { me = (await a.ok('create_guest_character', { idempotency_key: randomUUID(), ...x })).character; return me; }, me: () => me };
}

describe('the MCP endpoint, spoken to by real MCP clients', () => {
  it('declares every tool of the contract, one by one, with its schemas, hints and view', async () => {
    const { client } = await agent(); const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(spec.tools.map((t) => t.name).sort()); expect(tools.some((t) => /^(execute|interact|run)$/.test(t.name))).toBe(false);
    for (const t of spec.tools as any[]) {
      const d: any = tools.find((x) => x.name === t.name); expect(d.annotations).toMatchObject(t.annotations); expect(d.inputSchema.required).toEqual(t.inputSchema.required); expect(d._meta.securitySchemes).toEqual(t.securitySchemes);
      if (t.ui) expect(d._meta.ui.resourceUri).toBe('ui://pocket-world/town.html');
    }
    const r: any = await client.readResource({ uri: 'ui://pocket-world/town.html' }); expect(r.contents[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app', _meta: { ui: { csp: { connectDomains: [live.base] } } } });
    expect(client.getInstructions()).toContain('Underlamp');
  });
  it('A05 agents A and B, two separate connections, play the whole invitation loop', async () => {
    const a = await player(), b = await player('legacy');
    await a.arrive({ nickname: 'Agent A', traits: 'curious', locale: 'en' });
    const started = await a.act('start_event', { template_id: 'moon_lantern' }), id = started.event.event_id;
    await a.act('submit_choice', { event_id: id, choice_id: 'woods', expected_event_version: started.event.version });
    const from = (await a.ok('get_world_snapshot', { character_id: a.me().character_id })), mine = from.events.find((e: any) => e.event_id === id);
    const inv = await a.act('create_invitation', { event_id: id, expected_event_version: mine.version });
    expect(inv.url).toBe(`${live.base}/i/${inv.public_id}`);
    const seen = await b.ok('get_invitation', { public_id: inv.public_id }); expect(seen.event).toMatchObject({ joinable: true, slot_id: 'observer' });
    await b.arrive({ nickname: 'Agent B', traits: 'quiet', invitation_id: inv.public_id });
    const joined = await b.act('join_event', { event_id: id, invitation_id: inv.public_id, expected_event_version: seen.event.version });
    const end = await b.act('submit_choice', { event_id: id, choice_id: 'verify', expected_event_version: joined.event.version });
    expect(end.event).toMatchObject({ state: 'RESOLVED', outcome_code: 'FOUND' });
    const news = await a.ok('get_world_updates', { character_id: a.me().character_id, after_cursor: from.cursor });
    expect(news.changes.find((c: any) => c.type === 'event_changed' && c.entity_id === id).data).toMatchObject({ outcome_code: 'FOUND', ending_id: end.event.ending_id });
    const card = await a.act('create_story_share', { event_id: id, consent_public_nickname: true, expected_event_version: end.event.version }); expect(card.public_names).toContain('Agent A');
    const steal = await b.call('get_character', { character_id: a.me().character_id }); expect(steal.structuredContent.error.code).toBe('not_found');
  });
  it('the scheduler finishes walks by itself while agents only watch', async () => {
    const a = await player('modern'); await a.arrive(); const r = await a.act('move_character', { location_id: 'cafe' }); expect(r.action_state).toBe('PENDING');
    await new Promise((ok) => setTimeout(ok, 11_500)); const done = await live.db.q('SELECT action_state FROM pw.actions WHERE id=$1', [r.receipt_id]); expect(done).toEqual([{ action_state: 'COMPLETED' }]);
    expect((await a.ok('get_character', { character_id: a.me().character_id })).location_id).toBe('cafe');
  });
  it('without a private channel an agent can look and read invitations, and is sent to the web to play', async () => {
    const { ok, call } = await agent(); const w = await ok('open_world'); expect(w.preview_only).toBe(true); expect(w.characters.filter((c: any) => c.kind === 'NPC')).toHaveLength(6);
    const r = await call('create_guest_character', { idempotency_key: randomUUID() }); expect(r.isError).toBe(true); expect(r.structuredContent.error).toMatchObject({ code: 'unsupported_host' }); expect(r.content[1].text).toContain(live.base);
  });
  it('no secret ever appears in anything a model could read', async () => {
    const s = secret(), a = await agent({ 'x-pocket-guest': s }); const all: string[] = []; const c = (await a.ok('create_guest_character', { idempotency_key: randomUUID() })).character;
    for (const [n, x] of [['get_character', {}], ['get_world_snapshot', {}], ['get_diary', {}]] as const) all.push(JSON.stringify(await a.call(n, { character_id: c.character_id, ...x })));
    all.push(JSON.stringify(live.logs)); expect(all.join()).not.toContain(s); expect(all.join()).not.toMatch(/pwg_|pwo_|pwr_|secret_hash|postgres(ql)?:\/\//);
  });
  it('bad tokens get a standard challenge; a stranger host is refused; unknown tools are protocol errors', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const bad = await fetch(`${live.base}/mcp`, { method: 'POST', headers: { ...h, authorization: 'Bearer pwo_nope' }, body }); expect(bad.status).toBe(401); expect(bad.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource/mcp');
    const { request } = await import('node:http');
    const status = await new Promise((ok) => { const r = request({ host: '127.0.0.1', port: live.port, path: '/mcp', method: 'POST', headers: { ...h, host: 'evil.example' } }, (x) => { x.resume(); ok(x.statusCode); }); r.end(body); }); expect(status).toBe(403);
    const { client } = await agent(); await expect(client.callTool({ name: 'execute', arguments: {} })).rejects.toThrow(/Unknown tool/);
  });
});

describe('accounts over OAuth', () => {
  const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; };
  async function connect(b: ReturnType<typeof browser>, who: string, scope = 'player:read player:write player:claim ai:manage') {
    const meta: any = await (await fetch(`${live.base}/.well-known/oauth-protected-resource/mcp`)).json(), as: any = await (await fetch(`${meta.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    const redirect_uri = 'http://127.0.0.1:9/callback', client: any = await (await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Test <b>agent</b>', redirect_uris: [redirect_uri] }) })).json(), { verifier, challenge } = pkce();
    const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri, scope, state: 'xyz', code_challenge: challenge, code_challenge_method: 'S256', resource: meta.resource });
    const consent = await b.signIn(who, `/oauth/authorize?${q}`), html = await consent.text(); expect(consent.status).toBe(200); expect(html).toContain('Allow'); expect(html).not.toContain('<b>agent</b>');
    const unhtml = (x: string) => x.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)), field = (n: string) => unhtml(new RegExp(`name="${n}" value="([^"]*)"`).exec(html)![1]);
    const forged = await b.go('/oauth/authorize', { form: { q: field('q').replace('player%3Aread', 'ai%3Amanage'), proof: field('proof'), allow: '1' } }); expect(forged.status).toBe(400);
    const done = await b.go('/oauth/authorize', { form: { q: field('q'), proof: field('proof'), allow: '1' } }), to = new URL(done.headers.get('location')!); expect(to.searchParams.get('state')).toBe('xyz'); expect(to.searchParams.get('iss')).toBe(live.base);
    const post = (f: Record<string, string>) => fetch(as.token_endpoint, { method: 'POST', body: new URLSearchParams({ client_id: client.client_id, ...f }) });
    return { code: to.searchParams.get('code')!, redirect_uri, verifier, post };
  }
  it('A10 a guest plays on the web, signs in, keeps the character, and an agent with their account continues it elsewhere', async () => {
    const web = browser(live.base); await web.go('/api/session', { json: {} });
    const c = (await web.tool('create_guest_character', { nickname: 'Keeper', idempotency_key: randomUUID() })).data.character;
    expect((await web.signIn('owner-1', '/auth/login?return_to=/?saved=1')).status).toBe(200);
    const claimed: any = await (await web.go('/api/account/claim', { json: {} })).json(); expect(claimed).toMatchObject({ status: 'ok', data: { character: { character_id: c.character_id, guest_expires_at: null } } }); expect(web.jar.has('pw_guest')).toBe(false);
    const phone = browser(live.base); await phone.signIn('owner-1'); const me: any = await (await phone.go('/api/me')).json(); expect(me.data.characters).toMatchObject([{ character_id: c.character_id, nickname: 'Keeper', saved: true }]);
    const x = await connect(phone, 'owner-1');
    expect((await x.post({ grant_type: 'authorization_code', code: x.code, redirect_uri: x.redirect_uri, code_verifier: 'wrong'.repeat(10) })).status).toBe(400);
    const t: any = await (await x.post({ grant_type: 'authorization_code', code: x.code, redirect_uri: x.redirect_uri, code_verifier: x.verifier })).json(); expect(t).toMatchObject({ token_type: 'Bearer' });
    const a = await agent({ authorization: `Bearer ${t.access_token}` }), list = await a.ok('list_my_characters'); expect(list.characters).toMatchObject([{ character_id: c.character_id }]);
    const v = list.characters[0]; expect((await a.ok('move_character', { character_id: v.character_id, expected_version: v.version, control_epoch: v.control_epoch, location_id: 'garden', idempotency_key: randomUUID() })).action_state).toBe('PENDING');
    const next: any = await (await x.post({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).json(); expect(next.access_token).toMatch(/^pwo_/);
    expect((await x.post({ grant_type: 'refresh_token', refresh_token: t.refresh_token })).status).toBe(400); // replayed: the whole family dies
    await expect(agent({ authorization: `Bearer ${next.access_token}` })).rejects.toThrow();
  });
  it('least privilege: a read-only token cannot write, and OAuth-only tools ask for sign-in properly', async () => {
    const b = browser(live.base), x = await connect(b, 'reader', 'player:read'); const t: any = await (await x.post({ grant_type: 'authorization_code', code: x.code, redirect_uri: x.redirect_uri, code_verifier: x.verifier })).json();
    const a = await agent({ authorization: `Bearer ${t.access_token}` }); expect((await a.ok('list_my_characters')).characters).toEqual([]);
    const r = await a.call('move_character', { character_id: randomUUID(), expected_version: 1, control_epoch: 1, location_id: 'cafe', idempotency_key: randomUUID() }); expect(r.structuredContent.error.code).toBe('forbidden');
    const anon = await agent(), need = await anon.call('list_my_characters'); expect(need.isError).toBe(true); expect(need._meta['mcp/www_authenticate'][0]).toContain('resource_metadata=');
  });
  it('sign-in cannot be bent: open redirects, foreign callbacks, replays and cross-site writes all fail', async () => {
    const b = browser(live.base); const r = await b.signIn('z', '/auth/login?return_to=//evil.example/x'); expect(r.status).toBe(200);
    for (const uri of ['http://evil.example/cb', 'javascript:alert(1)', 'https://ok.example/cb#frag', 'data:text/html,x']) expect((await fetch(`${live.base}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [uri] }) })).status, uri).toBe(400);
    const wild = await b.go('/oauth/authorize?response_type=code&client_id=nobody&redirect_uri=https://evil.example'); expect(wild.status).toBe(400); expect(wild.headers.get('location')).toBeNull();
    expect((await b.go('/auth/callback?state=guess&code=x')).status).toBe(400);
    await b.go('/api/session', { json: {} }); const cross = await b.go('/api/tools/create_guest_character', { json: { idempotency_key: randomUUID() }, origin: 'https://evil.example' }); expect(cross.status).toBe(400);
    const noHeader = await b.go('/api/tools/create_guest_character', { json: { idempotency_key: randomUUID() }, headers: { 'x-pocket': '0' } }); expect(noHeader.status).toBe(400);
    expect((await fetch(`${live.base}/api/cron/tick`)).status).toBe(401); expect((await (await fetch(`${live.base}/api/cron/tick?ms=0`, { headers: { authorization: 'Bearer cron-test-secret' } })).json())).toMatchObject({ status: 'ok' });
    const health = await (await fetch(`${live.base}/healthz`)).json(); expect(health).toMatchObject({ ok: true, dead_jobs: 0 });
  });
  it('nothing was logged as an error along the way', () => { expect(live.logs.filter((l) => l.level === 'error')).toEqual([]); });
});
