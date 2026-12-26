import { Worker } from 'node:worker_threads';
import { genesis } from '../world/state.ts';
import { Turn, create } from '../world/engine.ts';
import type { Locale } from '../world/elements.ts';
import type { Scene } from '../render/picture.ts';
import { assetPath } from './assets.ts';
import type { Words } from './painter.ts';

/** Share pictures: the actual creature or egg, on its actual planet, drawn by the game's own software renderer. */
const KEEP = 40, SPARE = 60_000, waiting = new Map<number, { ok: (b: Uint8Array) => void; no: (e: Error) => void }>(); let thread: Worker | null = null, serial = 0;
/** One painter, started when first needed. If it dies, whoever was waiting is told, and the next request starts another. */
function painter(file: string): Worker {
  if (thread) return thread; const w = new Worker(file, { workerData: { painter: true }, execArgv: [] }), fail = (e: Error) => { if (thread === w) thread = null; for (const x of waiting.values()) x.no(e); waiting.clear(); };
  w.on('message', (m: { id: number; png?: Uint8Array; error?: string }) => { const x = waiting.get(m.id); waiting.delete(m.id); if (m.png) x?.ok(m.png); else x?.no(new Error(m.error)); if (!waiting.size) w.unref(); }); w.on('error', fail); w.on('exit', () => fail(new Error('The painter stopped'))); return (thread = w);
}
async function compose(l: Locale, t: Words, s: Scene, fill: number): Promise<Uint8Array> {
  const file = assetPath('cards/painter.mjs'); if (!file) return (await import('./painter.ts')).compose(l, t, s, fill);
  const w = painter(file), id = ++serial; w.ref(); return new Promise((ok, no) => { const late = setTimeout(() => { waiting.delete(id); no(new Error('The painter took too long')); }, SPARE); waiting.set(id, { ok: (b) => { clearTimeout(late); ok(b); }, no: (e) => { clearTimeout(late); no(e); } }); w.postMessage({ id, l, t, s, fill }); });
}
const kept = new Map<string, Promise<Uint8Array>>();
/** A picture takes a few seconds to draw, so the last few dozen are kept, and two people asking at once share one drawing. */
function keep(key: string, make: () => Promise<Uint8Array>): Promise<Uint8Array> { const hit = kept.get(key); if (hit) { kept.delete(key); kept.set(key, hit); return hit; } const p = make(); kept.set(key, p); p.catch(() => kept.delete(key)); if (kept.size > KEEP) kept.delete(kept.keys().next().value!); return p; }

export const eggCard = (l: Locale, g: any) => keep(`e:${l}:${g.gift_id}`, () => compose(l, { over: l === 'zh' ? `来自${g.from.name}` : `From ${g.from.name}`, title: l === 'zh' ? `${g.parent.name}留给你一枚卵` : `${g.parent.name} left you an egg`, body: l === 'zh' ? '里面是谁，要看它落在哪颗星球上。' : 'Who is inside depends on the planet it lands on.', call: l === 'zh' ? '点开，把它孵出来' : 'Open it and see who hatches' }, { biome: g.from.biome, look: g.from.look, regions: g.from.regions, lives: [], egg: g.look }, 0.6));
export const lifeCard = (l: Locale, v: any) => keep(`s:${l}:${v.share_id}:${v.entity.version}`, () => compose(l, { over: l === 'zh' ? `${v.entity.form_name} · 住在${v.planet.name}` : `${v.entity.form_name} · lives on ${v.planet.name}`, title: v.entity.name, body: v.entity.story, ...(v.first_of_kind ? { badge: l === 'zh' ? '图鉴里的第一只' : 'First of its kind' } : {}), call: l === 'zh' ? '你也说一句，看看会长出谁' : 'Say a line and see what grows' }, { biome: v.planet.biome, look: v.planet.look, regions: v.planet.regions, lives: [{ ...v.entity, status: 'awake' }], focus: v.entity.entity_id }, 0.68));
/** The front page shows what one ordinary sentence grows into, made by the same rules as anyone's. */
export const siteCard = (l: Locale) => keep(`site:${l}`, () => {
  const p = genesis({ id: '00000000-0000-8000-8000-000000000001', seed: 'front', now: 0, kind: 'arena', biome: 'ocean', units: 6, moves: 8 }); p.units = [{ id: 'a', element: 'seed' }, { id: 'b', element: 'moon' }] as typeof p.units; const b = create(new Turn(p, 0), 'life', { resource_ids: ['a', 'b'], concept: '一只背着森林慢慢走的老鹿', traits: [] }).being;
  return compose(l, { over: l === 'zh' ? '“一只背着森林慢慢走的老鹿”' : '“An old deer with a forest on its back”', title: l === 'zh' ? '说一句话，长出一颗星球' : 'Say a line. Grow a planet.', body: l === 'zh' ? '它会自己活下去，也会遇见别人的星球。' : 'It lives on by itself, and meets the planets of others.', call: l === 'zh' ? '不用注册' : 'No sign-up' }, { biome: p.biome, look: p.look, regions: p.regions.map((r) => ({ region_id: r.id, lat: r.lat, lon: r.lon })), lives: [{ entity_id: b.id, genome: b.genome, region_id: b.region, spot: b.spot }], focus: b.id }, 0.68);
});
