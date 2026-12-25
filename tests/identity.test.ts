import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidToken, findOrCreateAccount, identify, issueClaimCode, issueGuestAccess } from '../src/app/auth.ts';
import { executeTool } from '../src/app/tools.ts';
import { key, refused, town, type Town } from './harness.ts';

let t: Town;
beforeAll(async () => { t = await town(); });
afterAll(() => t.close());

describe('who may do what', () => {
  it('A09 nobody can read or steer another person’s character, and refusals do not reveal it exists', async () => {
    const a = await t.join(), b = await t.join(); await t.hush();
    for (const tool of ['get_character', 'get_world_snapshot', 'get_diary']) refused(await b.call(tool, { character_id: a.id }), 'not_found');
    refused(await b.call('get_character', { character_id: randomUUID() }), 'not_found');
    const v = a.created.character;
    for (const [tool, input] of [['move_character', { location_id: 'cafe' }], ['set_control_mode', { mode: 'RULE', paused: false }], ['delete_guest_character', {}]] as const) {
      const r = await b.call(tool, { character_id: a.id, expected_version: v.version, control_epoch: v.control_epoch, ...input }); refused(r, 'not_found'); }
    refused(await t.as('nope').call('get_character', { character_id: a.id }), 'unauthorized');
  });
  it('without a private channel, creating a guest explains where to go instead of inventing an identity', async () => {
    const r = await executeTool(t.service, 'create_guest_character', { idempotency_key: key() }, { actor: {}, locale: 'en', origin: 'mcp' });
    refused(r, 'unsupported_host'); expect((r as any).error.message).toContain('https://pocket.world2.co');
  });
  it('short-lived guest tokens work, expire and die with the guest', async () => {
    const p = await t.join(); await t.hush(); const { access_token } = await issueGuestAccess(t.app, await p.actor());
    expect(await identify(t.app, { accessToken: access_token })).toMatchObject({ guestId: expect.any(String) });
    t.clock.at += 31 * 60_000; await expect(identify(t.app, { accessToken: access_token })).rejects.toThrow(InvalidToken);
    const again = await issueGuestAccess(t.app, await p.actor()); await p.ok('delete_guest_character');
    await expect(identify(t.app, { accessToken: again.access_token })).rejects.toThrow(InvalidToken);
    refused(await p.call('get_character'), 'unauthorized');
    await expect(identify(t.app, { accessToken: 'pwg_made_up' })).rejects.toThrow(InvalidToken);
  });
  it('A10 claiming needs both the account and the guest’s one-time code, moves everything once, and closes the guest door', async () => {
    const p = await t.join({ nickname: 'Keep' }); await t.hush(); await p.ok('set_control_mode', { mode: 'RULE', paused: false });
    const code = await issueClaimCode(t.app, await p.actor());
    const acct = async () => ({ accountId: await findOrCreateAccount(t.app, 'idp', randomUUID()), scopes: ['player:read', 'player:write', 'player:claim'] });
    const me = await acct(), thief = await acct(); const [{ version }] = await t.db.q('SELECT version FROM pw.characters WHERE id=$1', [p.id]);
    const claim = (actor: any, claim_code = code.claim_code) => executeTool(t.service, 'claim_character', { character_id: p.id, claim_code, expected_version: version, idempotency_key: key() }, { actor, locale: 'en', origin: 'web' });
    refused(await claim({ ...thief }, 'x'.repeat(32)), 'forbidden');
    const r = await Promise.all([claim(me), claim(me)]); expect(r.filter((x) => x.status === 'ok')).toHaveLength(1);
    refused(await claim(thief), 'forbidden'); refused(await p.call('get_character'), 'unauthorized');
    const list = await executeTool(t.service, 'list_my_characters', {}, { actor: me, locale: 'en', origin: 'web' }); expect((list as any).data.characters).toMatchObject([{ character_id: p.id, nickname: 'Keep', mode: 'RULE', guest_expires_at: null }]);
    expect((await executeTool(t.service, 'list_my_characters', {}, { actor: thief, locale: 'en', origin: 'web' }) as any).data.characters).toEqual([]);
    refused(await executeTool(t.service, 'move_character', { character_id: p.id, expected_version: version + 1, control_epoch: 1, location_id: 'cafe', idempotency_key: key() }, { actor: { ...me, scopes: ['player:read'] }, locale: 'en', origin: 'mcp' }), 'forbidden');
  });
  it('an abandoned guest is removed after seven days, with their name gone from other diaries', async () => {
    const a = await t.join({ nickname: 'Vanish' }), b = await t.join({ nickname: 'Stay' }); await t.hush();
    const { event } = await a.ok('start_event', { template_id: 'moon_lantern' }); await b.ok('join_event', { event_id: event.event_id });
    await a.ok('submit_choice', { event_id: event.event_id, choice_id: 'woods' }); await b.ok('submit_choice', { event_id: event.event_id, choice_id: 'verify' });
    const card = await a.ok('create_story_share', { event_id: event.event_id, consent_public_nickname: true });
    for (let d = 0; d < 7; d++) { t.clock.at += 25 * 3600_000; await b.state(); } // b keeps visiting, a never does
    await t.hush(); await t.run();
    refused(await a.call('get_character'), 'unauthorized'); expect(JSON.stringify(await b.ok('get_diary'))).not.toContain('Vanish'); expect(JSON.stringify(await b.state())).not.toContain('Vanish');
    refused(await b.call('get_public_story', { public_id: card.public_id }), 'expired');
    const left = await t.db.q("SELECT nickname FROM pw.characters WHERE id=$1", [a.id]); expect(left).toEqual([{ nickname: '' }]);
    expect(t.errors).toEqual([]);
  });
  it('names and messages are checked; unknown fields and wrong types never reach the game', async () => {
    refused(await t.as('q'.repeat(43)).call('create_guest_character', { nickname: 'www.spam.com' }), 'moderation_rejected');
    const p = await t.join(); refused(await p.call('move_character', { location_id: 'moon' }), 'invalid_input'); refused(await p.call('move_character', { location_id: 'cafe', admin: true }), 'invalid_input');
    refused(await p.call('talk_character', { target_character_id: "'; DROP TABLE x;--", message: 'hi' }), 'invalid_input');
  });
  it('writes are rate limited per person', async () => {
    const p = await t.join(); await t.hush(); const r = []; for (let i = 0; i < 65; i++) r.push(await p.call('move_character', { location_id: 'square' }));
    expect(r.some((x) => x.status === 'error' && x.error.code === 'rate_limited')).toBe(true);
  });
});
