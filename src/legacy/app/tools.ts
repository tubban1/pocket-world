import type { Provider } from '../ai/provider.ts';
import type { Contracts } from '../../contracts/index.ts';
import type { Locale } from '../domain/types.ts';
import type { Actor } from './auth.ts';
import { COMMANDS, limit, wake } from './commands.ts';
import { GameError, fail } from './errors.ts';
import { drain } from './jobs.ts';
import { QUERIES } from './queries.ts';
import { sha256 } from '../../core/secrets.ts';
import { Tx, ms, ts, type App } from './store.ts';

export interface Service { app: App; contracts: Contracts; provider: Provider | null; checkOutput: boolean }
export interface Request { actor: Actor; locale: Locale; ip?: string; origin: 'web' | 'mcp' | 'app' }
export type Envelope = { status: 'ok'; data: any } | ReturnType<GameError['envelope']>;

const reads = new Map<string, { at: number; n: number }>();
function readLimit(app: App, key: string, max = 240) {
  const at = Math.floor(app.now() / 60_000), r = reads.get(key);
  if (!r || r.at !== at) { if (reads.size > 10_000) reads.clear(); reads.set(key, { at, n: 1 }); return; }
  if (++r.n > max) fail('too_fast', { s: 60 - Math.floor((app.now() % 60_000) / 1000) });
}
/** Presence, waking a sleeping town, and self-healing when no worker has been by. Runs only after authorisation succeeded. */
async function attend(s: Service, character_id: string) {
  const { app } = s, now = app.now();
  const [old] = await app.db.q(`WITH old AS (SELECT id, last_seen_at, world_id, created_at, guest_id, account_id, version FROM pw.characters WHERE id=$1 AND last_seen_at < $2::timestamptz - interval '30 seconds' FOR UPDATE SKIP LOCKED)
    UPDATE pw.characters c SET last_seen_at=$2 FROM old WHERE c.id=old.id RETURNING old.*`, [character_id, ts(now)]);
  if (!old) return;
  const gap = now - ms(old.last_seen_at);
  await app.db.tx(async (q) => {
    const tx = new Tx(q, now);
    await wake(q, old.world_id, now);
    if (gap > 20 * 60_000) {
      tx.emit(old.world_id, 'character_changed', character_id, old.version);
      const day = Math.floor((now - ms(old.created_at)) / 86400_000), subject = sha256(old.guest_id ?? old.account_id).slice(0, 16);
      if ((day === 1 || day === 7) && !(await q('SELECT 1 FROM pw.growth_events WHERE subject_hash=$1 AND type=$2', [subject, `return_day${day}`])).length) await tx.grow(`return_day${day}`, subject);
    }
    await tx.flush();
  });
}
async function catchUp(s: Service, character_id: string) {
  const [late] = await s.app.db.q("SELECT j.world_id FROM pw.jobs j JOIN pw.characters c ON c.world_id=j.world_id WHERE c.id=$1 AND j.status='QUEUED' AND j.due_at < $2::timestamptz - interval '2 seconds' AND (j.lease_until IS NULL OR j.lease_until < $2) LIMIT 1", [character_id, ts(s.app.now())]);
  if (late) await drain(s.app, { worker: 'on-read', world: late.world_id, limit: 12, provider: null });
}

/** One door for Web, MCP and MCP Apps: same schemas, same authorisation, same engine, same envelope. */
export async function executeTool(s: Service, name: string, input: unknown, r: Request): Promise<Envelope> {
  const { app } = s, started = performance.now();
  let out: Envelope;
  try {
    const t = s.contracts.get(name) ?? fail('not_found');
    const bad = s.contracts.inputError(t, input);
    if (bad) fail('invalid_input', { detail: bad });
    const call = { app, actor: r.actor, locale: r.locale, ip: r.ip }, i = input as Record<string, any>;
    const who = r.actor.accountId ?? r.actor.guestId ?? r.ip ?? 'anon';
    let data: unknown;
    if (t.annotations.readOnlyHint) {
      readLimit(app, `${who}`, r.actor.accountId || r.actor.guestId ? 240 : 600);
      if ((name === 'get_world_snapshot' || name === 'get_world_updates') && (r.actor.guestId || r.actor.accountId)) await catchUp(s, i.character_id);
      data = await (QUERIES as any)[name](call, i);
      if (name === 'get_world_snapshot' || name === 'get_world_updates') await attend(s, i.character_id);
    } else {
      if (name !== 'create_guest_character') await limit(app, `write:${who}`, 60, 60_000);
      data = await (COMMANDS as any)[name](call, i);
    }
    out = { status: 'ok', data };
  } catch (e: any) {
    if (!(e instanceof GameError)) app.log({ level: 'error', msg: 'tool_failed', tool: name, error: String(e.code ?? ''), detail: String(e.message).slice(0, 200) });
    out = (e instanceof GameError ? e : new GameError('internal')).envelope(r.locale);
  }
  if (s.checkOutput && s.contracts.get(name)) {
    const bad = s.contracts.outputError(s.contracts.get(name)!, out);
    if (bad) { app.log({ level: 'error', msg: 'contract_violation', tool: name, bad }); throw new Error(`Output of ${name} violates the contract: ${bad}`); }
  }
  app.log({ level: 'info', msg: 'tool', tool: name, origin: r.origin, status: out.status === 'ok' ? 'ok' : out.error.code, ms: Math.round(performance.now() - started) });
  return out;
}
