import type { Contracts } from '../contracts/index.ts';
import type { Provider } from '../ai/provider.ts';
import { sha256 } from '../core/secrets.ts';
import type { Locale } from '../world/elements.ts';
import { Refusal, refuse } from '../world/refuse.ts';
import { InvalidToken, SECRET, accountHash, allow, guestHash, homeOf, identify, limit, owns, type Actor } from './auth.ts';
import { drain, eraseWorld } from './jobs.ts';
import { PLAY, arrive, attend, detailOf, lookAt, type Call, type Input, type Origin } from './play.ts';
import { SOCIAL, board, claimEgg, finishRun, inbox, neighbours, previewGift, replayOf, viewDiscovery } from './social.ts';
import { lockWorlds, need, readWorld, ts, type App, type World } from './store.ts';
import { NOTICE, RULEBOOK, factText, nextActions } from './view.ts';

export interface Service { app: App; contracts: Contracts; provider: Provider | null; checkOutput: boolean }
export interface Request { actor: Actor; locale: Locale; ip?: string; origin: Origin }
export type Envelope = { status: 'ok'; [k: string]: any } | ReturnType<Refusal['envelope']>;

const reads = new Map<string, { at: number; n: number }>();
function readLimit(app: App, key: string, max = 300) {
  const at = Math.floor(app.now() / 60_000), r = reads.get(key); if (!r || r.at !== at) { if (reads.size > 10_000) reads.clear(); reads.set(key, { at, n: 1 }); return; }
  if (++r.n > max) refuse('too_fast', { s: 60 - Math.floor((app.now() % 60_000) / 1000) });
}
/** When the scheduler is late, whoever is looking lends a hand for this one planet. */
async function catchUp(s: Service, id: string) {
  const now = s.app.now(), [late] = await s.app.db.q("SELECT 1 FROM pw.jobs WHERE world_id=$1 AND status='QUEUED' AND due_at < $2::timestamptz - interval '15 seconds' AND (lease_until IS NULL OR lease_until < $2) LIMIT 1", [id, ts(now)]);
  if (late) await drain(s.app, { worker: 'on-read', world: id, limit: 4, provider: null });
}
async function facts(c: Call, w: World, cursor: number, max: number) {
  if (cursor < w.seq - 500) refuse('cursor'); const rows = await c.app.db.q('SELECT seq, kind, refs, params, at FROM pw.chronicle WHERE planet_id=$1 AND seq > $2 ORDER BY seq LIMIT $3', [w.p.id, cursor, max + 1]), out = rows.slice(0, max);
  return { events: out.map((r) => ({ seq: r.seq, kind: r.kind, text: factText(r.kind, r.params, c.locale, w.p), refs: r.refs, params: r.params, at: new Date(r.at).toISOString() })), cursor: out.at(-1)?.seq ?? Math.max(cursor, 0), more: rows.length > max };
}
/** One look at a planet, shaped for whoever is looking. Strangers never see goals, energy, history or mail. */
async function sight(c: Call, id: string, detail: 'brief' | 'full', cursor?: number) {
  const { w, owner, view } = await lookAt(c, id, detail), arena = w.p.kind === 'arena' ? await replayOf(c.app, w.p.id, c.locale) : null;
  if (!owner) return { planet: view, owner, notice: NOTICE(c.locale), ...(arena?.finished ? { challenge: arena } : {}) };
  const full = detail === 'full', home = w.p.kind === 'home', [hist, box, ch, near] = await Promise.all([facts(c, w, cursor ?? Math.max(0, w.seq - 12), cursor === undefined ? 12 : 100), home ? inbox(c, w.p.id) : null, home ? board(c, w.p.id) : arena, home ? neighbours(c, w.p.id, full ? 6 : 4) : []]);
  return { planet: view, owner, rules: RULEBOOK(c.locale, !home), next_actions: nextActions(w, c.locale, c.app.now()), memory: { so_far: w.memory.counts, notable: w.memory.notable.map((n) => ({ kind: n.kind, at: n.at, text: factText(n.kind, { ...n.params }, c.locale, w.p) })) }, history: full ? hist.events : hist.events.map((x) => ({ seq: x.seq, at: x.at, text: x.text })), ...(box ? { inbox: { ...box, notice: NOTICE(c.locale) } } : {}), challenge: ch, neighbours: near, view_url: c.app.baseUrl };
}
type Handler = (c: Call, i: Input, s: Service) => Promise<any>;
const ok = (data: unknown) => ({ status: 'ok' as const, data });
const READ: Record<string, Handler> = {
  observe_world: async (c, i, s) => { if (c.actor.guestId || c.actor.accountId) await catchUp(s, i.world_id); return ok(await sight(c, i.world_id, i.detail ?? 'brief', i.cursor)); },
  open_world: async (c, i, s) => { const id = i.world_id ?? (await homeOf(c.app.db.q, c.actor)); if (!id) return ok({ planet: null, owner: false, next_actions: [{ tool: 'join_world', arguments: {}, why: c.locale === 'zh' ? '这里还没有星球。你的主人可以在打开的画面里直接造一个生命，或者由你来领一颗。' : 'No planet here yet. Your person can make a creature right in the view that opened, or you can start a planet yourself.' }] }); await catchUp(s, id); const x: any = await sight(c, id, 'brief'); return ok({ planet: x.planet, owner: x.owner, ...(x.notice ? { notice: x.notice } : {}), ...(x.owner ? { next_actions: x.next_actions, view_url: x.view_url } : {}) }); },
  get_world_events: async (c, i) => { allow(c.actor, 'world:read'); const w = await attend(c, i.world_id); if (!owns(w, c.actor)) refuse('not_yours'); return ok(await facts(c, w, i.cursor ?? Math.max(0, w.seq - 30), i.limit ?? 30)); },
  find_neighbours: async (c, i) => { allow(c.actor, 'world:read'); const w = need(await readWorld(c.app.db.q, i.world_id)); if (!owns(w, c.actor)) refuse('not_yours'); return ok({ neighbours: await neighbours(c, w.p.id, i.limit ?? 8), notice: NOTICE(c.locale) }); },
  preview_gift: async (c, i) => ok(await previewGift(c, i.gift_id)),
  view_discovery: async (c, i) => ok(await viewDiscovery(c, i.share_id)),
};
const WRITE: Record<string, Handler> = {
  ...PLAY, ...SOCIAL,
  join_world: async (c, i) => {
    const a = await arrive(c, { goal: i.goal }); let gift: Envelope | undefined;
    if (i.invite_id) try { gift = await claimEgg(c, { gift_id: i.invite_id, idempotency_key: `join:${a.world.p.id}:${i.invite_id.slice(0, 22)}` }); } catch (e) { if (!(e instanceof Refusal)) throw e; gift = e.envelope(c.locale); }
    return ok({ ...(await sight(c, a.world.p.id, detailOf(c))), created: a.created, ...(a.world_key ? { world_key: a.world_key } : {}), ...(gift ? { gift: gift.status === 'ok' ? { status: 'ok', ...gift.delta } : gift } : {}) });
  },
  claim_world: async (c, i) => { if (!c.actor.accountId) refuse('need_account'); const [g] = await c.app.db.q('SELECT id FROM pw.guest_sessions WHERE secret_hash=$1 AND revoked_at IS NULL AND expires_at > $2', [guestHash(SECRET.test(i.world_key) ? i.world_key : ''), ts(c.app.now())]); if (!g) refuse('claim_invalid'); return ok(await keepWorld(c.app, g.id, c.actor)); },
  delete_world: async (c, i) => {
    allow(c.actor, 'world:write');
    await c.app.db.tx(async (q) => { const w = (await lockWorlds(q, [i.world_id])).get(i.world_id) ?? refuse('not_found'); if (!owns(w, c.actor)) refuse('not_yours'); if (w.p.kind !== 'home') refuse('arena_only'); await eraseWorld(q, w.p.id, c.app.now()); if (w.owner_guest) { await q('UPDATE pw.guest_sessions SET revoked_at=$2 WHERE id=$1', [w.owner_guest, ts(c.app.now())]); await q("DELETE FROM pw.jobs WHERE unique_key=$1", [`expire:${w.owner_guest}`]); } });
    return ok({ deleted: true });
  },
};
/** The guest secret and the signed-in account are both proven by the caller; the planet changes hands in one step and the old secret dies. */
export async function keepWorld(app: App, guest: string, a: Actor) {
  if (!a.accountId) return refuse('need_account'); if (!a.scopes?.includes('world:claim')) refuse('scope', { scope: 'world:claim' });
  return app.db.tx(async (q) => {
    const [g] = await q('SELECT id FROM pw.guest_sessions WHERE id=$1 AND revoked_at IS NULL FOR UPDATE', [guest]), [w] = g ? await q("SELECT id FROM pw.planets WHERE owner_guest=$1 AND kind='home' AND deleted_at IS NULL FOR UPDATE", [guest]) : []; if (!w) refuse('claim_invalid');
    if ((await q("SELECT 1 FROM pw.planets WHERE owner_account=$1 AND kind='home' AND deleted_at IS NULL", [a.accountId])).length) refuse('has_world');
    await q('UPDATE pw.planets SET owner_account=$2, owner_guest=NULL, epoch=epoch+1, version=version+1 WHERE owner_guest=$1 AND deleted_at IS NULL', [guest, a.accountId]); await q("UPDATE pw.jobs SET epoch=epoch+1 WHERE unique_key=$1", [`host:${w.id}`]); await q('UPDATE pw.guest_sessions SET revoked_at=$2 WHERE id=$1', [guest, ts(app.now())]); await q('DELETE FROM pw.jobs WHERE unique_key=$1', [`expire:${guest}`]);
    return { world_id: w.id as string, saved: true };
  });
}

/** One door for Web, MCP and MCP Apps: same schemas, same authorisation, same engine, same receipts. */
export async function executeTool(s: Service, name: string, input: unknown, r: Request): Promise<Envelope> {
  const { app } = s, started = performance.now(); let out: Envelope;
  try {
    const t = s.contracts.get(name) ?? refuse('not_found'), bad = s.contracts.inputError(t, input); if (bad) refuse('invalid', { detail: bad });
    const i = input as Input, c: Call = { app, actor: r.actor, locale: r.locale, ip: r.ip, origin: r.origin, aiReady: !!s.provider };
    if (typeof i.world_key === 'string' && !c.actor.accountId && !c.actor.guestId) c.actor = await identify(app, { accessToken: i.world_key });
    const who = c.actor.accountId ?? c.actor.guestId ?? r.ip ?? 'anon', known = !!(c.actor.accountId || c.actor.guestId);
    if (t.annotations.readOnlyHint) { readLimit(app, who, known ? 300 : 600); out = await READ[name](c, i, s); }
    else {
      if (name !== 'join_world' && name !== 'claim_egg') await limit(app, `write:${who}`, 90, 60_000);
      out = await WRITE[name](c, i, s);
      // The last move ends the run. Scoring is its own transaction because it touches the players' home planets too.
      if (out.status === 'ok' && out.delta?.energy === 0 && ['discover_resources', 'create_life', 'create_object', 'evolve_entity'].includes(name)) await finishRun(app, out.world_id);
    }
  } catch (e: any) {
    if (e instanceof InvalidToken) out = new Refusal('key_expired').envelope(r.locale);
    else { if (!(e instanceof Refusal)) app.log({ level: 'error', msg: 'tool_failed', tool: name, error: String(e.code ?? ''), detail: String(e.message).slice(0, 200) }); out = (e instanceof Refusal ? e : new Refusal('internal')).envelope(r.locale); }
  }
  if (s.checkOutput && s.contracts.get(name)) { const bad = s.contracts.outputError(s.contracts.get(name)!, out); if (bad) { app.log({ level: 'error', msg: 'contract_violation', tool: name, bad }); throw new Error(`Output of ${name} violates the contract: ${bad}`); } }
  app.log({ level: 'info', msg: 'tool', tool: name, origin: r.origin, status: out.status === 'ok' ? 'ok' : out.error.code, ms: Math.round(performance.now() - started) });
  return out;
}
export { sha256, accountHash };
