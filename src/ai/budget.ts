import { randomUUID } from 'node:crypto';
import { ts, type App } from '../core/app.ts';
import { cost, worstCase, type Provider, type ProviderResult } from './provider.ts';

/** A planet's own ceiling, set by its owner in dollars. The worst case is held before the call; one conditional update makes concurrent calls add up. */
export async function reserve(app: App, p: Provider, planet: string, epoch: number): Promise<string | null> {
  const amount = worstCase(p), now = ts(app.now()), id = randomUUID();
  return app.db.tx(async (q) => {
    const [row] = await q("UPDATE pw.planets SET budget_reserved = budget_reserved + $2 WHERE id=$1 AND mode='hosted' AND epoch=$3 AND hosted_until > $4 AND budget_spent + budget_reserved + $2 <= budget_micro_usd RETURNING id", [planet, amount, epoch, now]);
    if (!row) return null;
    await q("INSERT INTO pw.model_calls (id, planet_id, epoch, model, reservation, status, started_at) VALUES ($1,$2,$3,$4,$5,'reserved',$6)", [id, planet, epoch, `${p.model}@${p.price.version}`, amount, now]);
    return id;
  });
}
/** Known usage settles exactly once. Unknown usage keeps its hold until someone reconciles it with the provider's bill. */
export async function settleUsage(app: App, p: Provider, call: string, r: ProviderResult) {
  await app.db.tx(async (q) => {
    const [u] = await q("SELECT * FROM pw.model_calls WHERE id=$1 AND status='reserved' FOR UPDATE", [call]); if (!u) return;
    const outcome = r.ok ? 'ok' : r.reason;
    if (!r.usage) { await q("UPDATE pw.model_calls SET status='unknown', provider_request_id=$2, outcome=$3 WHERE id=$1", [call, r.request_id, outcome]); return; }
    const actual = cost(p, r.usage);
    await q("UPDATE pw.model_calls SET status='settled', actual=$2, provider_request_id=$3, settled_at=$4, outcome=$5 WHERE id=$1", [call, actual, r.request_id, ts(app.now()), outcome]);
    await q('UPDATE pw.planets SET budget_reserved = greatest(0, budget_reserved - $2), budget_spent = budget_spent + $3 WHERE id=$1', [u.planet_id, u.reservation, actual]);
    if (actual > u.reservation) app.log({ level: 'error', msg: 'model_cost_over_reservation', call });
  });
}
