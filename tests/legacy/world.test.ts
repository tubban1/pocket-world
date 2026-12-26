import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPEATS } from './repeats.ts';
import { chat, startEvent } from '../../src/legacy/app/acts.ts';
import { townOpportunity } from '../../src/legacy/app/autopilot.ts';
import { TEMPLATE } from '../../src/legacy/domain/events.ts';
import { opportunity } from '../../src/legacy/domain/mind.ts';
import { RULES } from '../../src/legacy/domain/rules.ts';
import { TEMPLATES } from '../../src/legacy/domain/types.ts';
import { Tx, lockChars } from '../../src/legacy/app/store.ts';
import { refused, town, type Town } from './harness.ts';

let t: Town;
beforeAll(async () => { t = await town(); });
afterAll(() => t.close());

describe('a day in town', () => {
  it('walks in real time, can stop on the way, rests, gathers and crafts', async () => {
    const p = await t.join(); await t.hush();
    await p.ok('move_character', { location_id: 'woods' });
    expect((await p.state()).my_character.travel.path).toEqual(['square', 'garden', 'woods']);
    refused(await p.call('move_character', { location_id: 'cafe' }), 'conflict');
    await t.pass(12_000); await p.ok('cancel_travel');
    expect((await p.state()).my_character).toMatchObject({ location_id: 'garden', travel: null });
    refused(await p.call('gather_resource', { resource_id: 'wood' }), 'resource_unavailable');
    await p.ok('gather_resource', { resource_id: 'reeds' }); await t.pass(10_000);
    refused(await p.call('gather_resource', { resource_id: 'reeds' }), 'resource_unavailable'); // needs time to grow back
    await p.ok('move_character', { location_id: 'woods' }); await t.pass(10_000);
    refused(await p.call('craft_item', { recipe_id: 'lantern_ornament' }), 'resource_unavailable');
    await p.ok('gather_resource', { resource_id: 'wood' }); await t.pass(10_000);
    await p.ok('craft_item', { recipe_id: 'lantern_ornament' });
    expect((await p.state()).my_character.inventory).toEqual([{ item_id: 'souvenir_lantern', quantity: 1 }]);
    refused(await p.call('rest_character'), 'resource_unavailable');
    expect((await p.ok('get_diary')).entries.map((e: any) => e.kind)).toEqual(['crafted', 'gathered', 'gathered', 'arrived']);
  });
  it('A07 a walk finishes on time even if the server was down in the middle', async () => {
    const p = await t.join(); await t.hush();
    await p.ok('move_character', { location_id: 'woods' });
    t.clock.at += 6 * 3600_000; // nobody ran the scheduler for six hours
    await t.run();
    expect((await p.state()).my_character).toMatchObject({ location_id: 'woods', travel: null });
  });
  it('a crashed worker’s job is picked up after its lease, exactly once', async () => {
    const p = await t.join(); await t.hush();
    await p.ok('move_character', { location_id: 'cafe' }); t.clock.at += 10_000;
    await t.db.q("UPDATE pw.jobs SET lease_until=$2, lease_token=gen_random_uuid(), attempt=1 WHERE entity_id=$1 AND kind='act'", [p.id, new Date(t.clock.at + 30_000)]);
    await t.run(); expect((await t.db.q("SELECT 1 FROM pw.jobs WHERE entity_id=$1 AND kind='act'", [p.id]))).toHaveLength(1);
    t.clock.at += 31_000; await t.run();
    expect((await t.db.q("SELECT 1 FROM pw.jobs WHERE entity_id=$1 AND kind='act'", [p.id]))).toHaveLength(0);
    expect((await p.state()).my_character.location_id).toBe('cafe');
  });
  it('the feed never skips or repeats, hides other people’s private entries, and expires honestly', async () => {
    const a = await t.join(), b = await t.join(); await t.hush();
    const from = (await b.state()).cursor;
    await a.ok('move_character', { location_id: 'garden' }); await t.pass(10_000);
    await a.ok('gather_resource', { resource_id: 'reeds' }); await t.pass(10_000);
    let cursor = from; const got: any[] = [];
    for (;;) { const u = await b.ok('get_world_updates', { after_cursor: cursor, limit: 2 }); got.push(...u.changes); cursor = u.next_cursor; if (!u.has_more) break; }
    expect(cursor).toBe((await b.state()).cursor);
    expect(new Set(got.map((c) => c.seq)).size).toBe(got.length);
    expect(got.some((c) => c.type === 'action_changed')).toBe(false); // A’s receipts are A’s
    const mine = await a.ok('get_world_updates', { after_cursor: from });
    expect(mine.changes.filter((c: any) => c.type === 'action_changed').map((c: any) => c.data.action_state)).toEqual(['COMPLETED', 'COMPLETED']);
    const other = got.find((c) => c.entity_id === a.id)!; expect(other.data).not.toHaveProperty('energy'); expect(other.data).not.toHaveProperty('inventory');
    refused(await b.call('get_world_updates', { after_cursor: cursor + 5 }), 'cursor_expired');
    await t.db.q("UPDATE pw.event_log SET occurred_at = occurred_at - interval '3 days'");
    refused(await b.call('get_world_updates', { after_cursor: from }), 'cursor_expired');
  });
  it('strangers exchange greetings only; people who finished a story together talk freely', async () => {
    const a = await t.join({ nickname: 'Al' }), b = await t.join({ nickname: 'Bea' }); await t.hush();
    refused(await a.call('talk_character', { target_character_id: b.id, message: 'meet me behind the café' }), 'moderation_rejected');
    await a.ok('talk_character', { target_character_id: b.id, message: 'Hello there.' });
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
    await b.ok('join_event', { event_id: event.event_id });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'woods' }); await b.ok('submit_choice', { event_id: event.event_id, choice_id: 'verify' });
    await a.ok('talk_character', { target_character_id: b.id, message: 'meet me behind the café' });
    refused(await a.call('talk_character', { target_character_id: b.id, message: 'see https://example.com' }), 'moderation_rejected');
    await b.ok('block_character', { target_character_id: a.id, blocked: true });
    refused(await a.call('talk_character', { target_character_id: b.id, message: 'Hello there.' }), 'forbidden');
  });
  it('a player and a neighbour who greet each other in the same instant have met once, not twice', async () => {
    const p = await t.join(); await t.hush();
    const row = async (id: string) => (await t.db.q('SELECT * FROM pw.characters WHERE id=$1', [id]))[0];
    const [npc] = await t.db.q("SELECT id FROM pw.characters WHERE kind='NPC' LIMIT 1"); await t.db.q('UPDATE pw.characters SET location_id=(SELECT location_id FROM pw.characters WHERE id=$2), travel=NULL WHERE id=$1', [npc.id, p.id]);
    const greet = async (from: string, to: string) => { const c = await row(from); return t.db.tx((q) => chat(new Tx(q, t.clock.at), c, to, 'Hello there.')); };
    const bond = async () => (await t.db.q('SELECT affinity FROM pw.relationships WHERE a_id=least($1::uuid,$2::uuid) AND b_id=greatest($1::uuid,$2::uuid)', [p.id, npc.id]))[0].affinity;
    await greet(p.id, npc.id); const start = await bond(); t.clock.at += 11 * 60_000;
    // Hold what is between them until both have got as far as they can, then let go.
    const both = await t.db.tx(async (q) => {
      await q('SELECT 1 FROM pw.relationships WHERE a_id=least($1::uuid,$2::uuid) AND b_id=greatest($1::uuid,$2::uuid) FOR UPDATE', [p.id, npc.id]);
      const going = [greet(p.id, npc.id), greet(npc.id, p.id)];
      for (let k = 0; ; k++) { const [w] = await t.db.q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%relationships%' AND query LIKE $1", [`%${t.schema}%`]); if (w.n >= 2) break; if (k > 200) throw new Error('they never met'); await new Promise((r) => setTimeout(r, 20)); }
      return { going };
    });
    await Promise.all(both.going); expect(await bond()).toBe(start + 1);
    expect(await t.db.q('SELECT count(*)::int AS n FROM pw.memories WHERE character_id=$1 AND kind=$2', [p.id, 'chatted'])).toEqual([{ n: 2 }]);
  });
  it('gifts move exactly one item, only when accepted, and expire on their own', async () => {
    const a = await t.join(), b = await t.join(); await t.hush();
    refused(await a.call('offer_gift', { target_character_id: b.id, item_id: 'wood' }), 'resource_unavailable');
    await t.db.q("INSERT INTO pw.inventory (character_id, item_id, quantity) VALUES ($1,'wood',2)", [a.id]);
    const g1 = await a.ok('offer_gift', { target_character_id: b.id, item_id: 'wood' });
    refused(await a.call('respond_gift', { gift_id: g1.gift_id, expected_gift_version: 1, accept: true }), 'not_found');
    const open = (await b.state()).gifts[0]; expect(open).toMatchObject({ gift_id: g1.gift_id, item_id: 'wood', status: 'OPEN' });
    const r = await Promise.all([1, 2].map(() => b.call('respond_gift', { gift_id: open.gift_id, expected_gift_version: open.version, accept: true })));
    expect(r.filter((x) => x.status === 'ok')).toHaveLength(1);
    expect((await a.state()).my_character.inventory).toEqual([{ item_id: 'wood', quantity: 1 }]);
    expect((await b.state()).my_character.inventory).toEqual([{ item_id: 'wood', quantity: 1 }]);
    const g2 = await a.ok('offer_gift', { target_character_id: b.id, item_id: 'wood' }); t.clock.at += 121_000;
    refused(await b.call('respond_gift', { gift_id: g2.gift_id, expected_gift_version: 1, accept: true }), 'expired');
  });
  it('a story nobody finishes still ends: a lone choice uses the fallback, silence expires', async () => {
    const a = await t.join(), b = await t.join(); await t.hush();
    const one = await a.ok('start_event', { template_id: 'moon_lantern' }); await a.ok('submit_choice', { event_id: one.event.event_id, choice_id: 'woods' });
    const two = await b.ok('start_event', { template_id: 'moon_lantern' });
    await t.pass(11 * 60_000, 60_000);
    const s = await a.state(), e = s.events.find((x: any) => x.event_id === one.event.event_id); expect(e).toMatchObject({ state: 'RESOLVED', outcome_code: 'CANDLE_FEST' });
    expect((await b.state()).events.find((x: any) => x.event_id === two.event.event_id).state).toBe('EXPIRED');
    expect(t.errors).toEqual([]);
  });
});
describe('a town that lives by itself', () => {
  it('a neighbour who sits down in a story while the town is choosing them is left alone', async () => {
    const w = await town();
    try {
      const p = await w.join(); await w.hush(); const [{ world_id: world }] = await w.db.q('SELECT world_id FROM pw.characters WHERE id=$1', [p.id]);
      while (!opportunity([...TEMPLATES], world, Math.floor(w.clock.at / RULES.opportunityMs))) w.clock.at += RULES.opportunityMs;
      const npcs = (await w.db.q("SELECT c.id FROM pw.characters c WHERE c.world_id=$1 AND c.kind='NPC' ORDER BY c.id", [world])).map((r: any) => r.id);
      // Hold every neighbour until the town has picked one and is waiting for them; meanwhile everyone who could host sits down.
      const held = await w.db.tx(async (q) => {
        const tx = new Tx(q, w.clock.at), all = await lockChars(q, npcs), choosing = w.db.tx((q2) => townOpportunity(new Tx(q2, w.clock.at), world)).then((r) => ({ r }), (e) => ({ e: e.reason ?? e.message }));
        for (let k = 0; ; k++) { const [x] = await w.db.q("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%characters%' AND query LIKE $1", [`%${w.schema}%`]); if (x.n) break; if (k > 200) throw new Error('the town never chose anyone'); await new Promise((r) => setTimeout(r, 20)); }
        let sat = 0; for (const c of all.values()) { const at = TEMPLATES.find((x) => TEMPLATE[x].location === c.location_id); if (at && !c.travel) { await startEvent(tx, c, at); sat++; } }
        expect(sat).toBeGreaterThan(0); return { choosing };
      });
      expect(await held.choosing).toEqual({ r: null });
    } finally { await w.close(); }
  });
  it('A07 with nobody connected, an autopilot and its neighbours keep moving, meeting and telling stories', async () => {
    const w = await town();
    try {
      const p = await w.join({ traits: 'social' });
      await p.ok('set_control_mode', { mode: 'RULE', paused: false });
      const before = (await p.state()).cursor;
      await w.pass(3 * 3600_000, 15_000); // three hours, no requests at all
      const [log] = await w.db.q('SELECT count(*)::int AS n, count(DISTINCT entity_id)::int AS who, count(*) FILTER (WHERE type=\'scene_played\')::int AS scenes FROM pw.event_log WHERE seq > $1', [before]);
      expect(log.who).toBeGreaterThan(7); expect(log.scenes).toBeGreaterThan(10);
      const [ev] = await w.db.q("SELECT count(*)::int AS n, count(*) FILTER (WHERE state='RESOLVED')::int AS done, count(*) FILTER (WHERE state IN ('OPEN','ACTIVE') AND deadline < $1)::int AS stuck FROM pw.world_events", [new Date(w.clock.at)]);
      expect(ev.done).toBeGreaterThan(2); expect(ev.stuck).toBe(0);
      const d = await p.ok('get_diary'); expect(d.entries.length).toBeGreaterThan(10); expect(d.friends.length).toBeGreaterThan(1);
      const [npc] = await w.db.q("SELECT count(*)::int AS n FROM pw.relationships r JOIN pw.characters a ON a.id=r.a_id JOIN pw.characters b ON b.id=r.b_id WHERE a.kind='NPC' AND b.kind='NPC'"); expect(npc.n).toBeGreaterThan(4);
      expect(await w.db.q(REPEATS)).toEqual([]);
      // The check itself must notice a copy, or finding nothing would mean nothing.
      for (const type of ['event_changed', 'scene_played']) await w.db.q("INSERT INTO pw.event_log SELECT world_id, seq + 1000000, type, entity_id, version, owner_id, payload, occurred_at + interval '1 second' FROM pw.event_log WHERE type=$1 ORDER BY seq LIMIT 1", [type]);
      expect((await w.db.q(REPEATS)).map((r: any) => r.what).sort()).toEqual(['scene', 'story step']);
      expect(w.errors).toEqual([]);
      console.log('three unattended hours:', JSON.stringify({ ...log, ...ev, diary: d.entries.length, friends: d.friends.length }), '\n' + d.entries.slice(0, 8).map((x: any) => '  · ' + x.text).join('\n'));
    } finally { await w.close(); }
  });
  it('an empty town goes to sleep and wakes when someone returns', async () => {
    const w = await town();
    try {
      const p = await w.join(); await w.pass(40 * 60_000, 30_000);
      expect(await w.db.q("SELECT 1 FROM pw.jobs WHERE kind IN ('tick','opportunity')")).toHaveLength(0);
      await p.state();
      expect(await w.db.q("SELECT 1 FROM pw.jobs WHERE kind='tick'")).toHaveLength(6);
    } finally { await w.close(); }
  });
});
