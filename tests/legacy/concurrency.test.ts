import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drain } from '../../src/legacy/app/jobs.ts';
import { canonical } from '../../src/core/secrets.ts';
import { key, refused, town, type Town } from './harness.ts';

let t: Town;
beforeAll(async () => { t = await town({ pool: 30 }); });
afterAll(() => t.close());

describe('concurrency', () => {
  it('A04 twenty people reach for the last seat; exactly one sits down', async () => {
    const host = await t.join(); const rivals = await Promise.all(Array.from({ length: 20 }, () => t.join())); await t.hush();
    const { event } = await host.ok('start_event', { template_id: 'moon_lantern' });
    const r = await Promise.all(rivals.map((p) => p.call('join_event', { event_id: event.event_id, expected_event_version: event.version })));
    expect(r.filter((x) => x.status === 'ok')).toHaveLength(1);
    for (const x of r) if (x.status === 'error') expect(['conflict', 'full']).toContain(x.error.code);
    const [{ n }] = await t.db.q("SELECT count(*)::int AS n FROM pw.participants WHERE event_id=$1 AND status='ACTIVE'", [event.event_id]);
    expect(n).toBe(2);
  });
  it('two people decide at the same instant; the story resolves once and is recorded once', async () => {
    for (let round = 0; round < 8; round++) {
      const a = await t.join(), b = await t.join(); await t.hush();
      const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
      const j = await b.ok('join_event', { event_id: event.event_id });
      const both = await Promise.all([a.call('submit_choice', { event_id: event.event_id, choice_id: 'woods', expected_event_version: j.event.version }), b.call('submit_choice', { event_id: event.event_id, choice_id: 'verify', expected_event_version: j.event.version })]);
      for (const [p, r, c] of [[a, both[0], 'woods'], [b, both[1], 'verify']] as const) if (r.status === 'error') { expect(r.error.code).toBe('conflict'); await p.ok('submit_choice', { event_id: event.event_id, choice_id: c }); }
      const [e] = await t.db.q('SELECT state, outcome_code FROM pw.world_events WHERE id=$1', [event.event_id]);
      expect(e).toEqual({ state: 'RESOLVED', outcome_code: 'FOUND' });
      const [{ n }] = await t.db.q("SELECT count(*)::int AS n FROM pw.memories WHERE event_id=$1 AND kind='story_ended'", [event.event_id]);
      expect(n).toBe(2);
    }
  });
  it('the same request sent ten times at once acts once; a reused key with new content is refused', async () => {
    const p = await t.join(); await t.hush(); const c = p.created.character, k = key();
    const again = await Promise.all(Array.from({ length: 10 }, () => p.call('move_character', { location_id: 'cafe', idempotency_key: k, expected_version: c.version, control_epoch: c.control_epoch })));
    expect(new Set(again.map((x) => canonical(x))).size).toBe(1);
    expect(again[0]).toMatchObject({ status: 'ok', data: { action_state: 'PENDING' } });
    refused(await p.call('move_character', { location_id: 'garden', idempotency_key: k, expected_version: c.version, control_epoch: c.control_epoch }), 'idempotency_conflict');
    const s = await p.state(); expect(s.my_character).toMatchObject({ energy: 78, version: c.version + 1 });
  });
  it('a double-tapped “create” makes one character', async () => {
    const p = t.as('z'.repeat(43)), k = key();
    const r = await Promise.all([1, 2, 3, 4].map(() => p.call('create_guest_character', { idempotency_key: k })));
    const ids = r.filter((x) => x.status === 'ok').map((x: any) => x.data.character.character_id);
    expect(ids.length).toBeGreaterThan(0); expect(new Set(ids).size).toBe(1);
    const [{ n }] = await t.db.q('SELECT count(*)::int AS n FROM pw.characters WHERE id=ANY($1::uuid[])', [ids]); expect(n).toBe(1);
  });
  it('A06 a hundred take-overs race the scheduler; nothing acts after control returns', async () => {
    const players = await Promise.all(Array.from({ length: 20 }, () => t.join())); await t.hush();
    let late = 0;
    for (let round = 0; round < 5; round++) {
      const epochs = await Promise.all(players.map(async (p) => (await p.ok('set_control_mode', { mode: 'RULE', paused: false })).character.control_epoch));
      await t.db.q("UPDATE pw.jobs SET due_at=$1 WHERE kind='tick'", [new Date(t.clock.at)]);
      const after = await Promise.all([
        ...players.map(async (p, i) => { const r = await p.ok('set_control_mode', { mode: 'MANUAL', paused: false, control_epoch: epochs[i] }); return r.character; }),
        ...Array.from({ length: 4 }, (_, w) => drain(t.app, { worker: `w${w}`, limit: 10 })),
      ]);
      const settled = after.slice(0, players.length) as any[];
      await t.run();
      const now = await t.db.q('SELECT id, version, control_epoch, mode FROM pw.characters WHERE id=ANY($1::uuid[])', [players.map((p) => p.id)]);
      for (const c of settled) { const n = now.find((x) => x.id === c.character_id)!; if (n.version !== c.version || n.mode !== 'MANUAL') late++; }
      t.clock.at += 60_000; await t.run();
      expect(await t.db.q("SELECT 1 FROM pw.jobs WHERE kind='tick' AND entity_id=ANY($1::uuid[])", [players.map((p) => p.id)])).toHaveLength(0);
    }
    expect(late).toBe(0);
  });
  it('many workers share the queue without doing any job twice', async () => {
    const ps = await Promise.all(Array.from({ length: 12 }, () => t.join())); await t.hush();
    await Promise.all(ps.map((p) => p.ok('move_character', { location_id: 'garden' })));
    t.clock.at += 10_000;
    const r = await Promise.all(Array.from({ length: 6 }, (_, i) => drain(t.app, { worker: `m${i}`, limit: 5 })));
    await t.run();
    expect(r.reduce((n, x) => n + x.failed, 0)).toBe(0);
    for (const p of ps) { const c = (await p.state()).my_character; expect(c).toMatchObject({ location_id: 'garden', travel: null, energy: 78 }); }
    expect(t.errors).toEqual([]);
  });
});
