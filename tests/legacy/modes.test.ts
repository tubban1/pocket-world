import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reserve, settleUsage } from '../../src/legacy/ai/budget.ts';
import { worstCase, type Observation, type Provider, type ProviderResult } from '../../src/legacy/ai/provider.ts';
import { findOrCreateAccount } from '../../src/legacy/app/auth.ts';
import { executeTool } from '../../src/legacy/app/tools.ts';
import { key, refused, town, type Town } from './harness.ts';

/** A stand-in for the paid service. It proves our rules around a model, not the model. */
class FakeProvider implements Provider {
  model = 'fake'; price = { version: 't', input: 4, output: 20 }; maxInputTokens = 1000; maxOutputTokens = 100; calls: Observation[] = [];
  answer: (o: Observation) => Promise<ProviderResult> | ProviderResult;
  constructor(answer: FakeProvider['answer']) { this.answer = answer; }
  async propose(o: Observation) { this.calls.push(o); return this.answer(o); }
}
const ok = (o: Observation, p: object = {}): ProviderResult => ({ ok: true, usage: { input_tokens: 500, output_tokens: 50 }, request_id: 'req', proposal: { action: 'wait', target_id: null, choice_id: null, rationale_summary: 'x', observed_version: o.version, control_epoch: o.control_epoch, ...p } });

let t: Town;
beforeAll(async () => { t = await town({ pool: 30 }); t.app.aiEnabled = true; });
afterAll(() => t.close());

async function hosted(limit = 100_000) {
  const p = await t.join(); await t.hush();
  const account = await findOrCreateAccount(t.app, 'test', randomUUID());
  await t.db.q('UPDATE pw.characters SET account_id=$2, guest_id=NULL WHERE id=$1', [p.id, account]);
  const actor = { accountId: account, scopes: ['player:read', 'player:write', 'ai:manage'] };
  const call = (tool: string, input: any) => executeTool(t.service, tool, { character_id: p.id, idempotency_key: key(), ...input }, { actor, locale: 'en', origin: 'mcp' });
  const ver = async () => { const [c] = await t.db.q('SELECT version AS expected_version, control_epoch FROM pw.characters WHERE id=$1', [p.id]); return c; };
  if (limit) expect(await call('set_ai_budget', { daily_limit_micro_usd: limit, confirm: true })).toMatchObject({ status: 'ok' });
  const mode = async (m: string, extra = {}) => call('set_control_mode', { ...(await ver()), mode: m, paused: false, ...extra });
  const row = async () => (await t.db.q('SELECT * FROM pw.characters WHERE id=$1', [p.id]))[0];
  const budget = async () => (await t.db.q('SELECT spent, reserved, calls, frozen FROM pw.budgets WHERE account_id=$1', [account]))[0];
  return { id: p.id, account, call, mode, row, budget };
}
describe('handing over and taking back', () => {
  it('free autopilot acts alone, refuses manual actions meanwhile, and stops the moment it is taken back', async () => {
    const p = await t.join(); await t.hush();
    await p.ok('set_control_mode', { mode: 'RULE', paused: false });
    refused(await p.call('move_character', { location_id: 'cafe' }), 'mode_conflict');
    const v0 = (await p.state()).my_character.version; await t.pass(10 * 60_000, 15_000);
    const mid = (await p.state()).my_character; expect(mid.version).toBeGreaterThan(v0);
    const r = await p.ok('set_control_mode', { mode: 'MANUAL', paused: false, expected_version: 1 }); // take-over never loses to a stale version
    expect(r.character).toMatchObject({ mode: 'MANUAL', control_epoch: mid.control_epoch + 1 });
    refused(await p.call('move_character', { location_id: 'cafe', control_epoch: mid.control_epoch }), 'mode_conflict');
  });
  it('paid autopilot needs an account, a budget and a switched-on provider', async () => {
    const guest = await t.join(); await t.hush();
    refused(await guest.call('set_control_mode', { mode: 'AI', paused: false }), 'unauthorized');
    const h = await hosted(0); refused(await h.mode('AI'), 'budget_exhausted');
    t.app.aiEnabled = false; const h2 = await hosted(); refused(await h2.mode('AI'), 'resource_unavailable'); t.app.aiEnabled = true;
  });
});
describe('spending rules', () => {
  it('a legal proposal is carried out and billed at its real cost', async () => {
    const h = await hosted(); expect(await h.mode('AI')).toMatchObject({ status: 'ok' }); await t.hush();
    await t.db.q("INSERT INTO pw.jobs (kind, world_id, entity_id, due_at, unique_key, epoch) SELECT 'tick', world_id, id, $2, 'tick:' || id, control_epoch FROM pw.characters WHERE id=$1", [h.id, new Date(t.clock.at)]);
    const provider = new FakeProvider((o) => ok(o, { action: 'move', target_id: 'garden' })); await t.run({ provider });
    expect(provider.calls).toHaveLength(1); expect(provider.calls[0].options.some((o) => o.action === 'move')).toBe(true);
    expect(JSON.stringify(provider.calls[0])).not.toMatch(/token|secret|account/i);
    expect((await h.row()).travel?.path.at(-1)).toBe('garden');
    expect(await h.budget()).toMatchObject({ spent: 500 * 4 + 50 * 20, reserved: 0, calls: 1 });
  });
  it('an illegal, refused or stale proposal changes nothing it should not; free rules take the turn', async () => {
    for (const bad of [(o: Observation) => ok(o, { action: 'move', target_id: 'moon' }), (o: Observation) => ok(o, { action: 'delete_everything' }), (): ProviderResult => ({ ok: false, reason: 'refusal', usage: { input_tokens: 10, output_tokens: 0 }, request_id: 'r' })]) {
      const h = await hosted(); await h.mode('AI'); t.clock.at += 5_000; const before = (await h.row()).tick;
      await t.run({ provider: new FakeProvider(bad) });
      const c = await h.row(); expect(c.tick).toBe(before + 1); expect(c.mode).toBe('AI'); expect((await h.budget()).reserved).toBe(0);
    }
  });
  it('taking over while the model is thinking discards its answer', async () => {
    const h = await hosted(); await h.mode('AI'); t.clock.at += 5_000;
    const provider = new FakeProvider(async (o) => { expect(await h.mode('MANUAL')).toMatchObject({ status: 'ok' }); return ok(o, { action: 'move', target_id: 'garden' }); });
    await t.run({ provider });
    expect(await h.row()).toMatchObject({ mode: 'MANUAL', travel: null, location_id: 'square' }); expect((await h.budget()).spent).toBeGreaterThan(0);
  });
  it('A12 fifty simultaneous calls cannot overspend the daily limit', async () => {
    const provider = new FakeProvider((o) => ok(o)), each = worstCase(provider), h = await hosted(each * 7 + 10);
    const r = await Promise.all(Array.from({ length: 50 }, (_, i) => reserve(t.app, provider, h.account, h.id, `${h.id}:${i}`)));
    const held = r.filter((x): x is { id: string } => 'id' in x); expect(held).toHaveLength(7);
    expect(await h.budget()).toMatchObject({ reserved: each * 7, spent: 0 });
    await Promise.all(held.flatMap((x) => [1, 2].map(() => settleUsage(t.app, provider, x.id, { ok: false, reason: 'refusal', usage: { input_tokens: 100, output_tokens: 10 }, request_id: 'r' })))); // settle twice each
    expect(await h.budget()).toMatchObject({ reserved: 0, spent: 7 * 600 });
  });
  it('an unknown bill stays reserved instead of being forgotten, and running out falls back as chosen', async () => {
    const provider = new FakeProvider((): ProviderResult => ({ ok: false, reason: 'connection', usage: null, request_id: null })), each = worstCase(provider);
    const h = await hosted(each); await h.mode('AI', { policy: { allow_social: false, allow_public_events: true, allow_gift: false, allowed_locations: ['square', 'garden'], fallback_mode: 'PAUSED' } });
    t.clock.at += 5_000; await t.run({ provider }); expect(await h.budget()).toMatchObject({ reserved: each, spent: 0 });
    for (let i = 0; i < 14 && !(await h.row()).paused; i++) await t.pass(75_000, 25_000, { provider });
    expect(await h.row()).toMatchObject({ paused: true }); expect(provider.calls).toHaveLength(1);
    expect(t.errors).toEqual([]);
  });
});
