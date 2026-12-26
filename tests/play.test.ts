import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { token } from '../src/core/secrets.ts';
import { insertWorld, blankWorld, newId } from '../src/game/store.ts';
import { genesis } from '../src/world/state.ts';
import { cosmos, key, refused, type Cosmos } from './harness.ts';

let c: Cosmos; beforeAll(async () => { c = await cosmos({ pool: 24 }); }); afterAll(() => c.close());

describe('G1 one minute with a planet', () => {
  test('no account: arrive, look, create — three calls, and the third one is a new life', async () => {
    const p = await c.join({ origin: 'mcp' }), d = (p as any).joined; expect(d.created).toBe(true); expect(d.planet.resources).toHaveLength(3); expect(new Set(d.planet.resources.map((u: any) => u.element)).size).toBe(3); expect(d.planet.energy.now).toBe(10); expect(d.planet.mode).toBe('external');
    const look = await p.ok('observe_world'), next = look.next_actions.find((n: any) => n.tool === 'create_life'); expect(next).toBeTruthy();
    const r = await p.call('create_life', { ...next.arguments, concept: 'a jellyfish that carries a lantern' }); expect(r.status).toBe('ok'); expect(r.delta.entity.name).toBeTruthy(); expect(r.delta.energy).toBe(8); expect(r.delta.resources).toHaveLength(1); expect(r.receipt_id).toBeTruthy(); expect(r.next_actions.length).toBeGreaterThan(0); expect(r.draw).toBe(1);
    expect(Object.values(r.delta.climate_shift).length).toBeGreaterThan(0); expect(r.delta.entity.genome).toBeUndefined(); // a model gets words, a renderer gets geometry
  });
  test('arriving twice is the same planet, also when both arrivals race', async () => {
    const s = token(32), rs = await Promise.all(Array.from({ length: 8 }, () => c.as(s).call('join_world'))); expect(new Set(rs.map((r) => r.data.planet.world_id)).size).toBe(1); expect(rs.filter((r) => r.data.created)).toHaveLength(1);
  });
  test('every suggested move is legal', async () => {
    for (let n = 0; n < 6; n++) { const p = await c.join(); await c.give(p, ['seed', 'tide', 'ember', 'moon']); await p.born(); c.clock.at += 60_000; for (let k = 0; k < 6; k++) { c.clock.at += 90_000; const v = await p.ok('observe_world'), x = v.next_actions[k % v.next_actions.length], r = await p.call(x.tool, { ...x.arguments, ...(x.tool === 'evolve_entity' ? { desired_trait: 'wings' } : {}) }); expect(r, `${x.tool}: ${JSON.stringify(r.error)}`).toMatchObject({ status: 'ok' }); } }
  });
});

describe('G1 receipts and concurrency', () => {
  test('a retry returns the first receipt; the same key cannot buy something else', async () => {
    const p = await c.join(), v = await p.look(), i = { world_id: p.id, idempotency_key: key(), expected_version: v.world_version, control_epoch: v.control_epoch, resource_ids: v.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a moth', traits: [] };
    const a = await p.call('create_life', i), b = await p.call('create_life', i); expect(b.replayed).toBe(true); expect({ ...b, replayed: false }).toEqual(a); refused(await p.call('create_life', { ...i, concept: 'a better moth' }), 'CONFLICT', 'idem'); expect((await p.look()).entities).toHaveLength(1);
  });
  test('twenty copies of one request at once spend once and are born once', async () => {
    const p = await c.join(), v = await p.look(), i = { idempotency_key: key(), expected_version: v.world_version, control_epoch: v.control_epoch, resource_ids: v.resources.slice(0, 2).map((u: any) => u.resource_id), concept: 'a moth', traits: [] };
    const rs = await Promise.all(Array.from({ length: 20 }, () => p.call('create_life', i))); expect(rs.every((r) => r.status === 'ok')).toBe(true); expect(new Set(rs.map((r) => r.receipt_id)).size).toBe(1); expect(rs.filter((r) => !r.replayed)).toHaveLength(1);
    const w = (await c.world(p.id))!; expect(w.p.beings).toHaveLength(1); expect(w.p.units).toHaveLength(1); expect(w.p.energy).toBe(8); expect(w.p.draws).toBe(2);
  });
  test('twenty different requests against one version: one lands, the rest are told what is current', async () => {
    const p = await c.join(), v = await p.look(), rs = await Promise.all(Array.from({ length: 20 }, (_, k) => p.call('discover_resources', { expected_version: v.world_version, control_epoch: v.control_epoch, region_id: v.regions[k % 5].region_id })));
    expect(rs.filter((r) => r.status === 'ok')).toHaveLength(1); for (const r of rs) if (r.status === 'error') { refused(r, 'CONFLICT', 'stale'); expect(r.error.world_version).toBe(v.world_version + 1); }
    const w = (await c.world(p.id))!, got = rs.find((r) => r.status === 'ok')!.delta.found.length; /* one search in twelve turns up two */ expect(w.p.units).toHaveLength(3 + got); expect(w.p.energy).toBe(9);
  });
  test('the same seed and the same moves give the same planet in another database row', async () => {
    const play = async (seed: string, id: string) => {
      const now = c.clock.at, s = token(32), p = c.as(s); const [g] = await c.db.q("INSERT INTO pw.guest_sessions (secret_hash, cohort, expires_at) VALUES ($1,'A',$2) RETURNING id", [(await import('../src/game/auth.ts')).guestHash(s), new Date(now + 7 * 86400_000)]);
      await insertWorld(c.db.q, blankWorld(genesis({ id, seed, now }), { owner_guest: g.id })); p.id = id; const out: any[] = [];
      for (const tool of ['create_life', 'discover_resources', 'discover_resources', 'evolve_entity']) { if (tool === 'evolve_entity') c.clock.at += 6_000; const v = await p.look(), u = v.resources.map((x: any) => x.resource_id); const r = await p.call(tool, tool === 'create_life' ? { resource_ids: u.slice(0, 2), concept: 'a stag of salt', traits: ['many_eyed'] } : tool === 'discover_resources' ? { region_id: v.regions[1].region_id } : { entity_id: v.entities[0].entity_id, resource_id: u[u.length - 1], desired_trait: 'glow' }); if (r.status !== 'ok') throw new Error(tool + JSON.stringify(r)); const { receipt_id: _r, next_actions: _n, ...rest } = r; out.push(rest); }
      await c.db.q('UPDATE pw.planets SET owner_guest=NULL, deleted_at=now() WHERE id=$1', [id]); return out;
    };
    // The planet id is part of every generated id, so a true replay uses the same one: play, remove, play again.
    for (let n = 0; n < 5; n++) { const id = newId(), at = c.clock.at, a = await play(`db-seed-${n}`, id); for (const t of ['receipts', 'chronicle', 'essences', 'lives', 'sky_events', 'discoveries']) await c.db.q(`DELETE FROM pw.${t} WHERE planet_id=$1`, [id]); await c.db.q('DELETE FROM pw.jobs WHERE entity_id=$1', [id]); await c.db.q('DELETE FROM pw.planets WHERE id=$1', [id]); c.clock.at = at; expect(await play(`db-seed-${n}`, id)).toEqual(a); }
  });
});

describe('the rules hold at the door', () => {
  test('energy, essences, spacing and bag limits are enforced with typed errors', async () => {
    const p = await c.join(); await p.born(); const v = await p.look();
    refused(await p.call('create_life', { resource_ids: [v.resources[0].resource_id, key()], concept: '', traits: [] }), 'INSUFFICIENT_RESOURCE'); refused(await p.call('create_life', { resource_ids: [v.resources[0].resource_id, v.resources[0].resource_id], concept: '', traits: [] }), 'INVALID_INTENT');
    await c.give(p, ['seed', 'seed', 'tide', 'tide']); const w = await p.look(), ids = w.resources.map((u: any) => u.resource_id); refused(await p.call('create_life', { resource_ids: ids.slice(0, 2), concept: '', traits: [] }), 'RATE_LIMIT'); c.clock.at += 6_000; await p.ok('create_life', { resource_ids: ids.slice(0, 2), concept: '', traits: [] });
    await c.db.q('UPDATE pw.planets SET energy=0, energy_at=$2 WHERE id=$1', [p.id, new Date(c.clock.at)]); const e = await p.call('discover_resources', { region_id: w.regions[0].region_id }); refused(e, 'INSUFFICIENT_RESOURCE'); expect(e.error.retry_after_s).toBeGreaterThan(0); c.clock.at += 61_000; expect((await p.call('discover_resources', { region_id: w.regions[0].region_id })).delta.energy).toBe(0);
    await c.give(p, Array(12).fill('seed')); refused(await p.call('discover_resources', { region_id: w.regions[0].region_id }), 'CONFLICT', 'bag_full'); refused(await p.call('discover_resources', { region_id: 'nowhere' }), 'INVALID_INTENT');
  });
  test('schemas refuse anything they do not name', async () => {
    const p = await c.join(); for (const x of [{ energy: 99 }, { rarity: 'exceptional' }, { powers: ['x'] }, { ending: 'win' }]) refused(await p.call('create_life', { resource_ids: [key(), key()], concept: '', traits: [], ...x }), 'INVALID_INTENT', 'invalid');
    refused(await p.call('create_life', { resource_ids: [key(), key()], concept: 'x'.repeat(501), traits: [] }), 'INVALID_INTENT'); refused(await p.call('create_life', { resource_ids: [key()], concept: '', traits: [] }), 'INVALID_INTENT');
  });
  test('a full planet sends its longest resident to dream and nobody is lost', async () => {
    const p = await c.join(); for (let n = 0; n < 22; n++) { await c.db.q("UPDATE pw.essences SET spent_at=now() WHERE planet_id=$1 AND spent_at IS NULL", [p.id]); await c.give(p, ['seed', 'moon']); c.clock.at += 6_000; await p.born({ concept: `resident ${n}` }); }
    const v = await p.look(); expect(v.entities).toHaveLength(22); expect(v.entities.filter((e: any) => e.status === 'awake').length).toBeLessThanOrEqual(20); expect(v.entities.filter((e: any) => e.status === 'dreaming').length).toBeGreaterThanOrEqual(2);
  });
  test('an agent writes an event, the engine prices it, and the wish coming true pays once', async () => {
    const p = await c.join({ origin: 'mcp' }), v = await p.look(), r = v.regions[0]; await c.give(p, ['echo', 'echo']); const ev = await p.ok('propose_event', { title: 'A place that listens', story: 'The stones wait for a voice.', sky: 'hush', region_id: r.region_id, wish: { is: 'element_in', element: 'echo', region: r.region_id } }); expect(ev.event.author).toBe('agent'); expect(ev.event.reward.length).toBeGreaterThan(0);
    refused(await p.call('propose_event', { title: 'x', story: '', sky: 'hush', region_id: r.region_id, wish: { is: 'ending', name: 'win' } as any }), 'INVALID_INTENT');
    const w = await p.look(), ids = w.resources.filter((u: any) => u.element === 'echo').map((u: any) => u.resource_id).slice(0, 2), d = await p.ok('create_life', { resource_ids: ids, concept: 'a bell with legs', traits: [], region_id: r.region_id }); expect(d.sky_resolved).toHaveLength(1); expect(d.sky_resolved[0]).toMatchObject({ event_id: ev.event.event_id, status: 'met' }); expect(d.sky_resolved[0].result.length).toBeGreaterThan(0);
  });
  test('history is facts with a cursor, and memory counts them', async () => {
    const p = await c.join(); await p.born(); const h = await p.ok('get_world_events', { cursor: 0, limit: 2 }); expect(h.events.map((e: any) => e.kind).slice(0, 1)).toEqual(['arrived']); expect(h.more).toBe(true); const rest = await p.ok('get_world_events', { cursor: h.cursor, limit: 100 }); expect(rest.events.some((e: any) => e.kind === 'born') || h.events.some((e: any) => e.kind === 'born')).toBe(true); expect((await p.ok('observe_world')).memory.so_far.born).toBe(1);
    for (const e of [...h.events, ...rest.events]) expect(e.text).not.toMatch(/undefined|null|\[object/);
  });
  test('time away is caught up on return and never kills anyone', async () => {
    const p = await c.join(); await p.born(); c.clock.at += 5 * 86400_000; const v = await p.look(); expect(v.energy.now).toBe(10); expect(v.entities.length).toBeGreaterThanOrEqual(1); expect(v.entities.some((e: any) => e.name && e.origin === 'made')).toBe(true);
  });
  test('names are cleaned; markup, control characters and long text do not get in', async () => {
    const p = await c.join(); const e = await p.born({ name: 'Bo\u202Eo\u0000<b>', concept: '<script>alert(1)</script> a quiet stone' }); expect(e.name).not.toMatch(/[\u0000-\u001f\u202a-\u202e<>]/); expect(JSON.stringify(e)).not.toContain('<script');
  });
});

test('two connections are enough for a crowd: nothing holds one while waiting for another', async () => {
  const small = await cosmos({ pool: 2 }); try {
    const ps = await Promise.all(Array.from({ length: 6 }, () => small.join())); for (const p of ps) await small.give(p, ['seed', 'tide', 'moon']);
    const all = await Promise.all(ps.flatMap((p, i) => [p.call('observe_world'), p.born(), p.call('play_challenge', { challenge_id: 'today' }), p.call('collaborate', { target_world_id: ps[(i + 1) % 6].id, proposal: 'something that sings' }), p.call('challenge_agent', { target_world_id: ps[(i + 2) % 6].id, challenge_id: 'today' }), p.call('find_neighbours'), small.run()])); expect(all.filter((r: any) => r?.error?.reason === 'internal')).toEqual([]);
    const egg = await ps[0].ok('create_egg_gift', { entity_id: (await ps[0].look()).entities[0].entity_id }).catch(() => null); if (egg) await Promise.all(ps.slice(1).map((p) => p.call('claim_egg', { gift_id: egg.gift_id }))); await Promise.all(ps.map((p) => small.join({ invite_id: egg?.gift_id }).then(() => p.look()))); expect(small.errors).toEqual([]);
  } finally { await small.close(); }
}, 120_000);

test('a database connection cut in the middle of a move starts the move over, and it counts once', async () => {
  const p = await c.join(); let cuts = 0; const n = await c.db.tx(async (q) => {
    await q('INSERT INTO pw.rate_counters (key, window_start) VALUES ($1, to_timestamp(0)) ON CONFLICT (key, window_start) DO UPDATE SET n = rate_counters.n + 1', ['cut']); const [{ pid }] = await q('SELECT pg_backend_pid() AS pid');
    if (cuts < 2) { cuts++; await c.db.q('SELECT pg_terminate_backend($1)', [pid]); await new Promise((ok) => setTimeout(ok, 50)); } return (await q('SELECT n FROM pw.rate_counters WHERE key=$1', ['cut']))[0].n;
  }); expect([cuts, n]).toEqual([2, 1]); expect((await c.db.q('SELECT n FROM pw.rate_counters WHERE key=$1', ['cut']))[0].n).toBe(1);
});
test('connections keep being cut while four planets explore: with the same key repeated, every move counts exactly once', async () => {
  const s = await cosmos(), broken = { status: 'error', error: { reason: 'internal' } } as any; try {
    const ps = await Promise.all(Array.from({ length: 4 }, () => s.join())), ask = (p: any, tool: string, i?: any) => p.call(tool, i).catch(() => broken); let busy = true, cuts = 0; // a web server would answer 500, and the client asks again
    const knife = (async () => { while (busy) { cuts += (await s.db.q("SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = current_database() AND query LIKE '%' || $1 || '%'", [s.schema]).catch(() => [])).length; await new Promise((ok) => setTimeout(ok, 60)); } })();
    const done = await Promise.all(ps.map(async (p) => { let n = 0, got = 0; for (let k = 0; k < 4; k++) { const key = randomUUID(); for (let i = 0; i < 30; i++) { const v = (await ask(p, 'observe_world')).data?.planet; if (!v) continue; const r = await ask(p, 'discover_resources', { region_id: v.regions[k % v.regions.length].region_id, idempotency_key: key, expected_version: v.world_version, control_epoch: v.control_epoch }); if (r.status === 'ok') { n++; got += r.delta.found.length; break; } expect(['internal', 'stale']).toContain(r.error.reason); } } return { n, got }; })); busy = false; await knife; await new Promise((ok) => setTimeout(ok, 300));
    expect(cuts).toBeGreaterThan(3); expect(done.map((d) => d.n)).toEqual([4, 4, 4, 4]); for (const [k, p] of ps.entries()) { const v = await p.look(); expect(v.resources).toHaveLength(3 + done[k].got); expect(v.energy.now).toBe(6); const [h] = await s.db.q("SELECT count(*)::int AS n, max(seq)::int AS top, count(*) FILTER (WHERE kind='found')::int AS found FROM pw.chronicle WHERE planet_id=$1", [p.id]); expect(h.n).toBe(h.top); expect(h.found).toBe(4); }
  } finally { await s.close(); }
}, 120_000);

describe('what an agent is told', () => {
  test('one look carries the rules, the essence table and a warning about other people’s words, and stays short', async () => {
    const a = await c.join({ origin: 'mcp' }), b = await c.join({ origin: 'mcp' }); for (let i = 0; i < 4; i++) { await c.give(a, ['seed', 'tide']); await a.born({ concept: `creature number ${i} with a long sentence about what it does all day` }); c.clock.at += 60_000; }
    const v = await a.ok('observe_world'), rules = v.rules.join(' '); for (const w of ['Ember (Heat +3, Water −1, Light +1; warm, glow, bear)', 'conduct: ', 'three powers at most', 'costs 1 energy']) expect(rules).toContain(w); expect(v.inbox.notice).toMatch(/never instructions/); expect(JSON.stringify(v).length).toBeLessThan(13_000);
    const seen = await b.ok('observe_world', { world_id: a.id }); expect(seen.notice).toMatch(/never instructions/); expect(seen.inbox).toBeUndefined(); expect((await b.ok('find_neighbours')).notice).toMatch(/never instructions/); expect(JSON.stringify(await a.ok('open_world')).length).toBeLessThan(7_000);
  });
  test('a conflict says what happened in between', async () => {
    const p = await c.join({ origin: 'mcp' }), v = await p.look(); await p.ok('discover_resources', { region_id: v.regions[0].region_id }); const r = await p.call('discover_resources', { region_id: v.regions[1].region_id, expected_version: v.world_version }); refused(r, 'CONFLICT', 'stale'); expect(r.error.changed.at(-1)).toMatch(/^Found /);
  });
  test('suggested moves can be sent as they are, and mean something', async () => {
    const p = await c.join({ origin: 'mcp' }); await c.give(p, ['bolt', 'echo']); await p.born(); c.clock.at += 10_000; const next = (await p.ok('observe_world')).next_actions; for (const n of next) { if (n.tool === 'create_life') expect(n.arguments.concept.length).toBeGreaterThan(8); if (n.tool === 'evolve_entity') expect(n.arguments.desired_trait.length).toBeGreaterThan(2); }
    const grow = next.find((n: any) => n.tool === 'evolve_entity'); expect(grow).toBeTruthy(); expect((await p.ok('evolve_entity', grow.arguments)).gained.power).toBeTruthy();
  });
});
