import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refused, town, type Town } from './harness.ts';

let t: Town;
beforeAll(async () => { t = await town(); });
afterAll(() => t.close());

describe('the core loop: one friend starts, another changes the ending', () => {
  it('A05 A invites, B joins from the link without an account, and B’s choice decides the outcome', async () => {
    for (const [choice, outcome] of [['verify', 'FOUND'], ['backup', 'CANDLE_FEST']] as const) {
      const a = await t.join({ nickname: 'Aria', traits: 'curious', appearance_id: 'fox' }); await t.hush();
      const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
      expect(event).toMatchObject({ my_slot: 'investigator', eligible_choices: ['woods', 'cafe'], open_slots: 1 });
      expect(event.my_clue).toMatch(/woods/);
      await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'woods' });
      const inv = await a.ok('create_invitation', { event_id: event.event_id });
      expect(JSON.stringify(inv)).not.toContain(a.secret);

      const seen = await t.as('x'.repeat(43)).ok('get_invitation', { public_id: inv.public_id });
      expect(seen.event).toMatchObject({ joinable: true, slot_id: 'observer', choices: ['verify', 'backup'], public_character_name: 'Aria', inviter: { has_chosen: true } });
      expect(JSON.stringify(seen)).not.toContain('"woods"'); // the partner's decision stays secret until the end

      const b = await t.join({ nickname: 'Bo', traits: 'quiet', invitation_id: inv.public_id }); await t.hush();
      await b.ok('join_event', { event_id: event.event_id, invitation_id: inv.public_id, share_name: true });
      const done = await b.ok('submit_choice', { event_id: event.event_id, choice_id: choice });
      expect(done.event).toMatchObject({ state: 'RESOLVED', outcome_code: outcome, my_ending_is_new: true });

      const mine = (await a.state()).events.find((e: any) => e.event_id === event.event_id);
      expect(mine).toMatchObject({ outcome_code: outcome, ending_id: done.event.ending_id, ending_text: done.event.ending_text });
      expect(mine.participants.map((p: any) => [p.name, p.choice_id])).toEqual([['Aria', 'woods'], ['Bo', choice]]);
      const marks = (await a.state()).marks;
      expect(marks.find((m: any) => m.event_id === event.event_id)).toMatchObject({ outcome_code: outcome, names: ['Aria', 'Bo'] });
    }
  });

  it('a finished story stays playable: a late friend takes the other road through an honest echo', async () => {
    const a = await t.join({ nickname: 'Ines' }); await t.hush();
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'cafe' });
    const inv = await a.ok('create_invitation', { event_id: event.event_id });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'cafe', solo_finish: true });
    const seen = await a.ok('get_invitation', { public_id: inv.public_id });
    expect(seen.event).toMatchObject({ state: 'RESOLVED', outcome_code: 'CANDLE_FEST', joinable: false, echo_available: true, slot_id: 'observer' });
    const b = await t.join({ nickname: 'Late', invitation_id: inv.public_id }); await t.hush();
    refused(await a.call('start_event', { template_id: 'moon_lantern', echo_of: inv.public_id }), 'conflict');
    const replay = await b.ok('start_event', { template_id: 'moon_lantern', echo_of: inv.public_id });
    expect(replay.event.participants[0]).toMatchObject({ filled_by: 'ECHO', name: 'echo of Ines', has_chosen: true, choice_id: null });
    const end = await b.ok('submit_choice', { event_id: replay.event.event_id, choice_id: 'verify' });
    expect(end.event.outcome_code).toBe('REPAIRED');
    const original = (await a.state()).events.find((e: any) => e.event_id === event.event_id);
    expect(original.outcome_code).toBe('CANDLE_FEST'); // history is never rewritten
    const diary = await a.ok('get_diary');
    const echoed = diary.entries.find((e: any) => e.kind === 'story_echoed');
    expect(echoed.text).toContain('Late');
  });

  it('a townsperson can fill the seat, is labelled as an NPC, and decides alone', async () => {
    const a = await t.join(); await t.hush();
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'woods' });
    const asked = await a.ok('invite_neighbor', { event_id: event.event_id, npc_role: 'repairer' });
    expect(asked.event.participants[1]).toMatchObject({ filled_by: 'NPC', name: 'Cog', has_chosen: false });
    await t.pass(60_000);
    const e = (await a.state()).events.find((x: any) => x.event_id === event.event_id);
    expect(e.state).toBe('RESOLVED'); expect(['FOUND', 'CANDLE_FEST']).toContain(e.outcome_code);
  });

  it('story cards show only consented names, and each person can take theirs back', async () => {
    const a = await t.join({ nickname: 'Ada' }), b = await t.join({ nickname: 'Ben' }); await t.hush();
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
    await b.ok('join_event', { event_id: event.event_id });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'woods' });
    refused(await a.call('create_story_share', { event_id: event.event_id, consent_public_nickname: true }), 'conflict');
    await b.ok('submit_choice', { event_id: event.event_id, choice_id: 'verify' });
    const s = await a.ok('create_story_share', { event_id: event.event_id, consent_public_nickname: true });
    expect(s.public_names).toEqual(['Ada']); expect(JSON.stringify(s)).not.toContain('Ben');
    await b.ok('create_story_share', { event_id: event.event_id, consent_public_nickname: true });
    expect((await a.ok('get_public_story', { public_id: s.public_id })).public_names).toEqual(['Ada', 'Ben']);
    await b.ok('revoke_story_share', { event_id: event.event_id, public_id: s.public_id });
    expect((await a.ok('get_public_story', { public_id: s.public_id })).public_names).toEqual(['Ada']);
    await a.ok('revoke_story_share', { event_id: event.event_id, public_id: s.public_id });
    refused(await a.call('get_public_story', { public_id: s.public_id }), 'expired');
  });

  it('a revoked invitation is refused and the seat reopens to the room', async () => {
    const a = await t.join(), b = await t.join(); await t.hush();
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' });
    const inv = await a.ok('create_invitation', { event_id: event.event_id });
    refused(await b.call('join_event', { event_id: event.event_id }), 'forbidden'); // held for the invited friend
    await a.ok('revoke_invitation', { event_id: event.event_id, public_id: inv.public_id });
    refused(await b.call('join_event', { event_id: event.event_id, invitation_id: inv.public_id }), 'expired');
    await b.ok('join_event', { event_id: event.event_id });
    expect(t.errors).toEqual([]);
  });
});
