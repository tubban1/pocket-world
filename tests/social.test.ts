import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { token } from '../src/core/secrets.ts';
import { replay } from '../src/game/social.ts';
import { cosmos, key, refused, type Cosmos, type Player } from './harness.ts';

let c: Cosmos; beforeAll(async () => { c = await cosmos({ pool: 24 }); }); afterAll(() => c.close());
const pair = async () => [await c.join({ origin: 'mcp' }), await c.join({ origin: 'mcp' })] as const;
const units = async (p: Player) => (await p.look()).resources as { resource_id: string; element: string }[];
const total = async () => (await c.db.q('SELECT count(*)::int AS n FROM pw.essences WHERE spent_at IS NULL'))[0].n as number;

describe('G4 trade', () => {
  test('both agree, both change, nothing appears or disappears', async () => {
    const [a, b] = await pair(), ua = await units(a), ub = await units(b), before = await total(), o = await a.ok('offer_trade', { target_world_id: b.id, offered_ids: [ua[0].resource_id, ua[1].resource_id], requested_ids: [ub[0].resource_id] });
    refused(await a.call('respond_trade', { offer_id: o.offer_id, accept: true }), 'FORBIDDEN', 'not_you'); const box = (await b.ok('observe_world')).inbox.trades; expect(box[0]).toMatchObject({ offer_id: o.offer_id, mine: false }); expect(box[0].offered).toHaveLength(2);
    const r = await b.ok('respond_trade', { offer_id: o.offer_id, accept: true }); expect(r.accepted).toBe(true); expect((await units(a)).map((u) => u.resource_id)).toContain(ub[0].resource_id); expect(await units(b)).toHaveLength(4); expect(await units(a)).toHaveLength(2); expect(await total()).toBe(before); refused(await b.call('respond_trade', { offer_id: o.offer_id, accept: true }), 'EXPIRED');
  });
  test('one essence promised to ten planets goes to exactly one of them', async () => {
    const a = await c.join(), others = await Promise.all(Array.from({ length: 5 }, () => c.join())), [mine] = await units(a), offers: any[] = [];
    for (const o of others) offers.push([o, await a.ok('offer_trade', { target_world_id: o.id, offered_ids: [mine.resource_id], requested_ids: [(await units(o))[0].resource_id] })]);
    refused(await a.call('offer_trade', { target_world_id: others[0].id, offered_ids: [mine.resource_id], requested_ids: [(await units(others[0]))[0].resource_id] }), 'CONFLICT', 'offers_full');
    const before = await total(), rs = await Promise.all(offers.map(([o, x]) => o.call('respond_trade', { offer_id: x.offer_id, accept: true }))); expect(rs.filter((r) => r.status === 'ok')).toHaveLength(1); for (const r of rs) if (r.status !== 'ok') refused(r, 'CONFLICT', 'offer_broken'); expect(await total()).toBe(before);
  });
  test('declined, expired and spent offers move nothing', async () => {
    const [a, b] = await pair(), ua = await units(a), ub = await units(b), offer = () => a.ok('offer_trade', { target_world_id: b.id, offered_ids: [ua[0].resource_id], requested_ids: [ub[0].resource_id] }); await b.ok('respond_trade', { offer_id: (await offer()).offer_id, accept: false }); expect((await units(a)).map((u) => u.resource_id)).toEqual(ua.map((u) => u.resource_id));
    const o = await offer(); c.clock.at += 31 * 60_000; refused(await b.call('respond_trade', { offer_id: o.offer_id, accept: true }), 'EXPIRED'); const o2 = await offer(); await a.ok('create_life', { resource_ids: [ua[0].resource_id, ua[1].resource_id], concept: 'gone', traits: [] }); refused(await b.call('respond_trade', { offer_id: o2.offer_id, accept: true }), 'CONFLICT', 'offer_broken');
  });
});

describe('G4 collision', () => {
  test('two consents make one child that lives on both planets, and nobody loses anything', async () => {
    const [a, b] = await pair(), la = await a.born({ concept: 'a serpent of light' }), lb = await b.born({ concept: 'a jellyfish' }), q = await a.ok('collaborate', { target_world_id: b.id, proposal: 'Something that can sing under water' }); expect((await b.ok('observe_world')).inbox.collisions[0]).toMatchObject({ request_id: q.request_id, status: 'asked', mine: false });
    expect((await b.look()).entities).toHaveLength(1); const r = await b.ok('respond_collaboration', { request_id: q.request_id, accept: true }); expect(r.entity).toMatchObject({ origin: 'twin', generation: 2 }); expect(new Set(r.entity.parents)).toEqual(new Set([la.entity_id, lb.entity_id]));
    const va = await a.look(), vb = await b.look(); expect(va.entities).toHaveLength(2); expect(vb.entities).toHaveLength(2); const ta = va.entities.find((e: any) => e.origin === 'twin'), tb = vb.entities.find((e: any) => e.origin === 'twin'); expect(ta.name).toBe(tb.name); expect(ta.entity_id).not.toBe(tb.entity_id); expect(ta.elements).toEqual(tb.elements);
    refused(await b.call('respond_collaboration', { request_id: q.request_id, accept: true }), 'EXPIRED'); await c.db.q('UPDATE pw.lives SET rest_until=now() WHERE false'); refused(await a.call('collaborate', { target_world_id: b.id, proposal: '', entity_id: la.entity_id }), 'CONFLICT', 'resting');
  });
  test('a decline changes nothing; a closed planet cannot be asked; you cannot collide with yourself', async () => {
    const [a, b] = await pair(); await a.born(); await b.born(); const q = await a.ok('collaborate', { target_world_id: b.id, proposal: '' }), v = await b.look(); await b.ok('respond_collaboration', { request_id: q.request_id, accept: false }); expect((await b.look()).entities).toEqual(v.entities); await b.ok('set_world_settings', { open: false }); refused(await a.call('collaborate', { target_world_id: b.id, proposal: '' }), 'FORBIDDEN', 'closed'); refused(await a.call('observe_world', { world_id: b.id }), 'FORBIDDEN'); refused(await a.call('collaborate', { target_world_id: a.id, proposal: '' }), 'INVALID_INTENT', 'self');
  });
});

/** Any legal way to use eight moves. */
async function playOut(p: Player, arena: string) { for (let n = 0; n < 8; n++) { const v = (await p.ok('observe_world', { world_id: arena })).planet; if (!v.energy.now) return; const u = v.resources.map((x: any) => x.resource_id), r = await p.call(u.length >= 2 ? 'create_life' : 'discover_resources', { world_id: arena, ...(u.length >= 2 ? { resource_ids: u.slice(0, 2), concept: `runner ${n}`, traits: [] } : { region_id: v.regions[n % 5].region_id }) }); expect(r, JSON.stringify(r.error)).toMatchObject({ status: 'ok' }); } }
describe('G4 challenge', () => {
  test('a duel: same seed for both, one result, and anyone can recompute it from the moves', async () => {
    const [a, b] = await pair(), inv = await a.ok('challenge_agent', { target_world_id: b.id, challenge_id: 'new' }), acc = await b.ok('respond_challenge', { invitation_id: inv.invitation_id, accept: true }), mine = (await a.ok('observe_world')).inbox.challenges[0]; expect(mine.status).toBe('running'); expect(mine.arena_id).not.toBe(acc.arena_id);
    const va = (await a.ok('observe_world', { world_id: mine.arena_id })).planet, vb = (await b.ok('observe_world', { world_id: acc.arena_id })).planet; expect(va.climate).toEqual(vb.climate); expect(va.resources.map((r: any) => r.element)).toEqual(vb.resources.map((r: any) => r.element)); expect(va.seed_fingerprint).toBe(vb.seed_fingerprint); refused(await b.call('discover_resources', { world_id: mine.arena_id, region_id: va.regions[0].region_id }), 'FORBIDDEN');
    const secret = (await a.ok('observe_world', { world_id: mine.arena_id })).challenge; expect(secret.seed).toBeNull(); await playOut(a, mine.arena_id); await playOut(b, acc.arena_id);
    const done = (await a.ok('observe_world')).inbox.challenges[0]; expect(done.status).toBe('done'); expect(done.result.mine).toBeGreaterThan(0); const other = (await b.ok('observe_world')).inbox.challenges[0]; expect(other.result).toEqual({ mine: done.result.theirs, theirs: done.result.mine });
    for (const id of [mine.arena_id, acc.arena_id]) { const r = (await a.ok('observe_world', { world_id: mine.arena_id })).challenge, [row] = await c.db.q('SELECT s.score, s.moves, c.seed FROM pw.scores s JOIN pw.challenges c ON c.id=s.challenge_id WHERE arena_id=$1', [id]); expect(replay(id, row.seed, row.moves)).toEqual(row.score); expect(r.seed).toBeTruthy(); }
    refused(await a.call('discover_resources', { world_id: mine.arena_id, region_id: va.regions[0].region_id }), 'INSUFFICIENT_RESOURCE');
  });
  test('today’s challenge can be played once, scored for people and agents apart', async () => {
    const p = await c.join(), x = await p.ok('play_challenge', { challenge_id: 'today' }), again = await p.ok('play_challenge', { challenge_id: 'today' }); expect(again.arena_id).toBe(x.arena_id); await playOut(p, x.arena_id); refused(await p.call('play_challenge', { challenge_id: 'today' }), 'CONFLICT', 'played'); const b = (await p.ok('observe_world')).challenge; expect(b.mine.finished).toBe(true); expect(b.humans.some((r: any) => r.me)).toBe(true); expect(b.agents.some((r: any) => r.me)).toBe(false); expect((await p.look()).energy.now).toBe(10);
  });
  test('entering points at the arena, and every move there says how you stand', async () => {
    const p = await c.join({ origin: 'mcp' }), x = await p.call('play_challenge', { challenge_id: 'today' }); expect(x.next_actions).toMatchObject([{ tool: 'observe_world', arguments: { world_id: x.delta.arena_id } }]); expect(x.delta.energy).toBeUndefined();
    const v = await p.ok('observe_world', { world_id: x.delta.arena_id }); expect(v.rules[1]).toContain('60 × progress'); expect(v.planet.arena.moves_left).toBe(8);
    const d = await p.ok('discover_resources', { world_id: x.delta.arena_id, region_id: v.planet.regions[0].region_id }), now = (await p.ok('observe_world', { world_id: x.delta.arena_id })).planet.arena; expect(d.arena).toEqual(now); expect(d.arena.moves_left).toBe(7);
  });
  test('a duel is called a duel in both histories, and the winner is told what it brought', async () => {
    const [a, b] = await pair(), inv = await a.ok('challenge_agent', { target_world_id: b.id, challenge_id: 'new' }), acc = await b.call('respond_challenge', { invitation_id: inv.invitation_id, accept: true }); expect(acc.delta.kind).toBe('duel_on'); expect(acc.next_actions[0].arguments.world_id).toBe(acc.delta.arena_id); const mine = (await a.ok('observe_world')).inbox.challenges[0];
    await playOut(a, mine.arena_id); await b.call('finish_challenge', { world_id: acc.delta.arena_id }); const told = (await a.ok('observe_world')).history.map((h: any) => h.text).join(' '); expect(told).toMatch(/A duel with .+ is on/); expect(told).toMatch(/Handed in a duel with/); expect(told).not.toMatch(/daily|today/); expect(told).toMatch(/Beat .+ It brought you one /);
  });
  test('what a move in an arena finds is still there afterwards, and a finished run replays to the same planet', async () => {
    for (let n = 0; n < 6; n++) {
      const p = await c.join(), x = await p.ok('play_challenge', { challenge_id: 'today' }), id = x.arena_id ?? x.delta?.arena_id; let had = (await p.ok('observe_world', { world_id: id })).planet;
      for (let m = 0; m < 2; m++) { const d = await p.call('discover_resources', { world_id: id, region_id: had.regions[(n + m) % 5].region_id }), now = (await p.ok('observe_world', { world_id: id })).planet; expect(now.resources.length).toBeGreaterThan(had.resources.length); expect(now.resources.map((u: any) => u.resource_id).sort()).toEqual(d.delta.resources.map((u: any) => u.resource_id).sort()); had = now; }
      await playOut(p, id); const [row] = await c.db.q('SELECT s.score, s.moves, c.seed FROM pw.scores s JOIN pw.challenges c ON c.id=s.challenge_id WHERE arena_id=$1', [id]); expect(replay(id, row.seed, row.moves)).toEqual(row.score);
    }
  });
  test('handing in early keeps the unused moves as points', async () => { const p = await c.join(), x = await p.ok('play_challenge', { challenge_id: 'today' }); const v = (await p.ok('observe_world', { world_id: x.arena_id })).planet; await p.ok('create_life', { world_id: x.arena_id, resource_ids: v.resources.slice(0, 2).map((u: any) => u.resource_id), concept: '', traits: [] }); const r = await p.call('finish_challenge', { world_id: x.arena_id }); expect(r.score.total).toBeGreaterThan(0); expect(r.score.efficiency).toBeGreaterThan(0); });
});

describe('G4 eggs', () => {
  const lay = async (o: any = {}) => { const p = await c.join(o), b = await p.born(); return { p, b, egg: await p.ok('create_egg_gift', { entity_id: b.entity_id }) }; };
  test('a hundred previews hatch nothing', async () => { const { egg } = await lay(), s = c.as(token(32)); for (let n = 0; n < 100; n++) expect((await s.ok('preview_gift', { gift_id: egg.gift_id })).status).toBe('open'); expect((await c.db.q("SELECT count(*)::int AS n FROM pw.guest_sessions WHERE secret_hash=$1", [(await import('../src/game/auth.ts')).guestHash(s.secret)]))[0].n).toBe(0); });
  test('a stranger with no planet claims it, gets a planet, and can give one on', async () => {
    const { p, b, egg } = await lay(), s = c.as(token(32)), before = await units(p), r = await s.call('claim_egg', { gift_id: egg.gift_id }); expect(r, JSON.stringify(r.error)).toMatchObject({ status: 'ok' }); expect(r.delta).toMatchObject({ kind: 'hatched', new_world: true, entity: { origin: 'egg', generation: 2 } }); expect(r.delta.entity.parents).toContain(b.entity_id); s.id = r.world_id;
    expect((await s.look()).resources).toHaveLength(3); expect(await units(p)).toHaveLength(before.length + 1); expect((await p.ok('get_world_events', { cursor: 0 })).events.at(-1).kind).toBe('egg_hatched_away'); expect((await p.ok('observe_world')).inbox.eggs[0]).toMatchObject({ status: 'hatched', child: r.delta.entity.name });
    const own = await s.ok('create_egg_gift', { entity_id: r.delta.entity.entity_id }).catch(() => null); if (!own) { c.clock.at += 61 * 60_000; await s.ok('create_egg_gift', { entity_id: r.delta.entity.entity_id }); }
  });
  test('twenty people open the same egg at the same moment: exactly one child exists', async () => {
    const { egg } = await lay(), rs = await Promise.all(Array.from({ length: 20 }, () => c.as(token(32)).call('claim_egg', { gift_id: egg.gift_id }))); const won = rs.filter((r) => r.status === 'ok'); expect(won).toHaveLength(1); for (const r of rs) if (r.status !== 'ok') expect(['CONFLICT', 'EXPIRED']).toContain(r.error.code); expect((await c.db.q("SELECT count(*)::int AS n FROM pw.lives WHERE origin='egg' AND parents @> ARRAY[$1::uuid]", [egg.parent.entity_id]))[0].n).toBe(1);
  });
  test('retrying a claim returns the same child; your own egg, a revoked one and an old one do not open', async () => {
    const { p, egg } = await lay(), s = c.as(token(32)), k = key(), a = await s.call('claim_egg', { gift_id: egg.gift_id, idempotency_key: k }), b = await s.call('claim_egg', { gift_id: egg.gift_id, idempotency_key: k }); expect(b.replayed).toBe(true); expect(b.delta.entity.entity_id).toBe(a.delta.entity.entity_id);
    const two = await lay(); refused(await two.p.call('claim_egg', { gift_id: two.egg.gift_id }), 'CONFLICT', 'own_egg'); refused(await p.call('revoke_link', { kind: 'egg', link_id: two.egg.gift_id }), 'EXPIRED'); await two.p.ok('revoke_link', { kind: 'egg', link_id: two.egg.gift_id }); refused(await c.as(token(32)).call('claim_egg', { gift_id: two.egg.gift_id }), 'EXPIRED');
    const three = await lay(); c.clock.at += 8 * 86400_000; refused(await c.as(token(32)).call('claim_egg', { gift_id: three.egg.gift_id }), 'EXPIRED'); refused(await c.as(token(32)).call('claim_egg', { gift_id: 'A'.repeat(38) }), 'NOT_FOUND');
  });
  test('an agent can arrive through an egg in one call', async () => { const { egg } = await lay(), s = c.as(token(32), '', 'mcp'), d = await s.ok('join_world', { invite_id: egg.gift_id }); expect(d.gift).toMatchObject({ status: 'ok', kind: 'hatched' }); });
});

describe('G4 sharing', () => {
  test('a shared life shows itself and nothing about its owner', async () => {
    const p = await c.join({ goal: 'my private plan' }), b = await p.born(), s = await p.ok('share_discovery', { entity_id: b.entity_id, visibility: 'unlisted' }), v = await c.as(token(32)).ok('view_discovery', { share_id: s.share_id }), text = JSON.stringify(v); expect(v.entity.name).toBe(b.name); expect(v.entity.genome).toBeTruthy(); for (const bad of [p.id, 'private plan', 'resource', 'energy']) expect(text).not.toContain(bad);
    await p.ok('revoke_link', { kind: 'share', link_id: s.share_id }); refused(await c.as(token(32)).call('view_discovery', { share_id: s.share_id }), 'EXPIRED');
  });
  test('visitors see a planet but not its owner’s plans, stock-taking or mail', async () => { const p = await c.join({ goal: 'secret goal' }), s = await c.join(), v = await s.ok('observe_world', { world_id: p.id }); expect(v.owner).toBe(false); expect(v.planet.goal).toBeUndefined(); expect(v.planet.energy).toBeUndefined(); expect(v.inbox).toBeUndefined(); expect(v.history).toBeUndefined(); expect(JSON.stringify(v)).not.toContain('secret goal'); });
});

test('when nobody can come along, the answer says why and for how long', async () => {
  const [a, b] = await pair(), bare = await a.call('collaborate', { target_world_id: b.id, proposal: '' }); expect(bare.error).toMatchObject({ code: 'CONFLICT', reason: 'nobody_free' });
  const la = await a.born(); await b.born(); await a.ok('create_egg_gift', { entity_id: la.entity_id }); const tired = await a.call('collaborate', { target_world_id: b.id, proposal: '' }); expect(tired.error).toMatchObject({ reason: 'resting', retryable: true }); expect(tired.error.message).toMatch(/\d+ more min/);
});
test('five independent pairs each finish a trade, a collision, a duel and an egg', async () => {
  const done = await Promise.all(Array.from({ length: 5 }, async () => {
    const [a, b] = await pair(), la = await a.born(); await b.born(); await c.give(a, ['seed']); await c.give(b, ['moon']); const [ua, ub] = [await units(a), await units(b)];
    const t = await a.ok('offer_trade', { target_world_id: b.id, offered_ids: [ua[0].resource_id], requested_ids: [ub[0].resource_id] }); await b.ok('respond_trade', { offer_id: t.offer_id, accept: true });
    const egg = await a.ok('create_egg_gift', { entity_id: la.entity_id }); const hatched = await b.ok('claim_egg', { gift_id: egg.gift_id }); await c.db.q('UPDATE pw.lives SET rest_until=born_at WHERE planet_id = ANY($1::uuid[])', [[a.id, b.id]]);
    const m = await b.ok('collaborate', { target_world_id: a.id, proposal: 'let us' }), r = await a.ok('respond_collaboration', { request_id: m.request_id, accept: true });
    const inv = await b.ok('challenge_agent', { target_world_id: a.id, challenge_id: 'new' }), acc = await a.ok('respond_challenge', { invitation_id: inv.invitation_id, accept: true }), mine = (await b.ok('observe_world')).inbox.challenges[0]; await playOut(a, acc.arena_id); await playOut(b, mine.arena_id); const res = (await b.ok('observe_world')).inbox.challenges[0]; expect(res.status).toBe('done');
    return [hatched.entity.name, r.entity.name, res.result.mine, res.result.theirs];
  })); expect(done).toHaveLength(5); console.log(JSON.stringify(done));
});

test('no write tool lets a stranger touch a planet', async () => {
  const p = await c.join(), b = await p.born(), s = await c.join(), v = await p.look(), other = await c.join(), egg = await p.ok('create_egg_gift', { entity_id: b.entity_id }), before = JSON.stringify((await c.world(p.id))!.p), u = v.resources.map((r: any) => r.resource_id);
  const tries: Record<string, any> = { discover_resources: { region_id: v.regions[0].region_id }, create_life: { resource_ids: [u[0], u[0]], concept: '', traits: [] }, create_object: { resource_ids: [u[0], key()], concept: '', traits: [] }, evolve_entity: { entity_id: b.entity_id, resource_id: u[0], desired_trait: '' }, propose_event: { title: 'x', story: '', sky: 'hush', region_id: v.regions[0].region_id, wish: { is: 'thriving', count: 3 } }, offer_trade: { target_world_id: other.id, offered_ids: [u[0]], requested_ids: [key()] }, collaborate: { target_world_id: other.id, proposal: '' }, challenge_agent: { target_world_id: other.id, challenge_id: 'new' }, play_challenge: { challenge_id: 'today' }, create_egg_gift: { entity_id: b.entity_id }, share_discovery: { entity_id: b.entity_id, visibility: 'public' }, revoke_link: { kind: 'egg', link_id: egg.gift_id }, set_control_mode: { mode: 'rule' }, stop_hosting: {}, set_world_settings: { name: 'mine now' }, delete_world: { confirm: 'delete' }, finish_challenge: {}, get_world_events: {}, find_neighbours: {} };
  for (const [tool, i] of Object.entries(tries)) refused(await s.call(tool, { world_id: p.id, ...i }), 'FORBIDDEN'); expect(JSON.stringify((await c.world(p.id))!.p)).toBe(before);
  const writes = c.service.contracts.tools.filter((t) => !t.annotations.readOnlyHint && (t.inputSchema.required ?? []).includes('world_id')).map((t) => t.name); for (const w of writes) if (!w.startsWith('respond_')) expect(Object.keys(tries), w).toContain(w);
  for (const [tool, i] of Object.entries({ create_life: tries.create_life, observe_world: {} })) { const r = await c.as(token(32)).call(tool, { world_id: p.id, ...(i as any) }); if (tool === 'create_life') refused(r, 'AUTH_REQUIRED'); }
});
test('no refusal along the way was an internal error', () => expect(c.errors).toEqual([]));
