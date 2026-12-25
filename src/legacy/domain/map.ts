import { EDGES, RULES } from './rules.ts';
import type { LocationId, Travel } from './types.ts';

const adj = new Map<LocationId, LocationId[]>();
for (const [a, b] of EDGES) {
  adj.set(a, [...(adj.get(a) ?? []), b]);
  adj.set(b, [...(adj.get(b) ?? []), a]);
}
export const neighbours = (l: LocationId) => adj.get(l) ?? [];

export function shortestPath(from: LocationId, to: LocationId): LocationId[] {
  if (from === to) return [from];
  const prev = new Map<LocationId, LocationId>();
  const queue: LocationId[] = [from];
  while (queue.length) {
    const at = queue.shift()!;
    for (const n of neighbours(at)) {
      if (n === from || prev.has(n)) continue;
      prev.set(n, at);
      if (n === to) {
        const path = [to];
        while (path[0] !== from) path.unshift(prev.get(path[0])!);
        return path;
      }
      queue.push(n);
    }
  }
  return [];
}
export const pathCost = (path: LocationId[]) => (path.length - 1) * RULES.moveEnergyPerEdge;

/** The last node a traveller has fully reached at `now`. Cancelling a walk returns there. */
export function lastNode(t: Travel, now: number): LocationId {
  const done = Math.floor((now - t.started_at) / RULES.edgeMs);
  return t.path[Math.max(0, Math.min(t.path.length - 1, done))];
}
export interface WorldClock { hour: number; phase: 'dawn' | 'day' | 'dusk' | 'night' }
export function worldClock(now: number): WorldClock {
  const hour = ((now % RULES.dayMs) / RULES.dayMs) * 24;
  return { hour, phase: hour < 5 || hour >= 20.5 ? 'night' : hour < 7.5 ? 'dawn' : hour < 17.5 ? 'day' : 'dusk' };
}
/** Natural recovery: +2 each full minute while idle. Returns the settled value and remainder anchor. */
export function recover(energy: number, since: number, now: number): { energy: number; at: number } {
  const steps = Math.max(0, Math.floor((now - since) / RULES.recoverMs));
  if (!steps) return { energy, at: since };
  const next = energy >= RULES.recoverCap ? energy : Math.min(RULES.recoverCap, energy + steps * RULES.recoverEnergy);
  return { energy: next, at: since + steps * RULES.recoverMs };
}
