import type { App } from '../app/store.ts';
import { iso, ts } from '../app/store.ts';
import { cost, worstCase, type Provider, type ProviderResult } from './provider.ts';

export const DAILY_CALLS = 100;
/** Reserve the worst case first; the row lock makes concurrent reservations add up instead of racing. */
export async function reserve(app: App, p: Provider, account_id: string, character_id: string, request_key: string): Promise<{ id: string } | { refused: 'budget' | 'calls' | 'frozen' | 'duplicate' }> {
  const now = app.now(), day = iso(now).slice(0, 10), amount = worstCase(p);
  return app.db.tx(async (q) => {
    await q('INSERT INTO pw.budgets (account_id, day, limit_micro_usd) SELECT id, $2, ai_daily_limit_micro_usd FROM pw.accounts WHERE id=$1 ON CONFLICT DO NOTHING', [account_id, day]);
    const [b] = await q('SELECT * FROM pw.budgets WHERE account_id=$1 AND day=$2 FOR UPDATE', [account_id, day]);
    if (b.frozen) return { refused: 'frozen' as const };
    if (b.calls >= DAILY_CALLS) return { refused: 'calls' as const };
    if (b.spent + b.reserved + amount > b.limit_micro_usd) return { refused: 'budget' as const };
    const [u] = await q(`INSERT INTO pw.ai_usage (account_id, character_id, day, request_key, model, reservation, status, started_at) VALUES ($1,$2,$3,$4,$5,$6,'RESERVED',$7) ON CONFLICT (request_key) DO NOTHING RETURNING id`,
      [account_id, character_id, day, request_key, `${p.model}@${p.price.version}`, amount, ts(now)]);
    if (!u) return { refused: 'duplicate' as const };
    await q('UPDATE pw.budgets SET reserved=reserved+$3, calls=calls+1, version=version+1 WHERE account_id=$1 AND day=$2', [account_id, day, amount]);
    return { id: u.id as string };
  });
}
/** Known usage settles exactly once. Unknown usage keeps its reservation until someone reconciles it. */
export async function settleUsage(app: App, p: Provider, usage_id: string, r: ProviderResult) {
  await app.db.tx(async (q) => {
    const [u] = await q("SELECT * FROM pw.ai_usage WHERE id=$1 AND status='RESERVED' FOR UPDATE", [usage_id]);
    if (!u) return;
    if (!r.usage) { await q("UPDATE pw.ai_usage SET status='UNKNOWN', provider_request_id=$2, outcome=$3 WHERE id=$1", [usage_id, r.request_id, r.ok ? 'ok' : r.reason]); return; }
    const actual = cost(p, r.usage), over = actual > u.reservation;
    await q("UPDATE pw.ai_usage SET status='SETTLED', actual=$2, provider_request_id=$3, settled_at=$4, outcome=$5 WHERE id=$1", [usage_id, actual, r.request_id, ts(app.now()), r.ok ? 'ok' : r.reason]);
    await q('UPDATE pw.budgets SET reserved=reserved-$3, spent=spent+$4, frozen=frozen OR $5, version=version+1 WHERE account_id=$1 AND day=$2', [u.account_id, u.day, u.reservation, actual, over]);
    if (over) app.log({ level: 'error', msg: 'ai_cost_over_reservation', usage_id });
  });
}
