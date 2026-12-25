import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { arenaNow, challengeOf, openArena, progress, score } from '../../src/world/arena.ts';
import { ELEMENTS } from '../../src/world/elements.ts';
import { Turn, compatible, create, discover, evolve, hatch, settle, tick, judge, propose, cross } from '../../src/world/engine.ts';
import { AURAS, MAX_PIECES, MOTIONS, POWER, POWERS, SHAPES, SKINS, pieces } from '../../src/world/genome.ts';
import { cutOf, idea, listen, powersIn } from '../../src/world/dream.ts';
import { build } from '../../src/render/body.ts';
import { rolls } from '../../src/world/random.ts';
import { Refusal } from '../../src/world/refuse.ts';
import { ODDS, RULES, rarityOf } from '../../src/world/rules.ts';
import { awake, genesis, type Planet } from '../../src/world/state.ts';

const ID = '11111111-1111-8111-8111-111111111111', T0 = Date.parse('2026-12-25T04:00:00Z');
const fresh = (seed: string, o: Partial<Parameters<typeof genesis>[0]> = {}) => genesis({ id: ID, seed, now: T0, ...o });
/** A scripted hour of play that only depends on the seed. Returns every receipt. */
function hour(seed: string) {
  const p = fresh(seed), out: unknown[] = []; let now = T0;
  for (let i = 0; i < 40; i++) {
    now += 45_000; const t = new Turn(p, now); settle(t); if (i % 3 === 0) tick(t); out.push(t.facts);
    const act = new Turn(p, now);
    try {
      if (p.units.length >= 2 && i % 2 === 0) { const [a, b] = p.units, r = create(act, 'life', { resource_ids: [a.id, b.id], concept: idea([a.element, b.element], i).text.en, traits: [] }); out.push({ draw: r.draw, being: r.being, climate: r.climate }); }
      else if (awake(p)[0] && p.units[0] && i % 5 === 0) { const r = evolve(act, { entity_id: awake(p)[0].id, resource_id: p.units[0].id, desired_trait: 'wings that glow' }); out.push(r); }
      else out.push(discover(act, p.regions[i % 5].id));
    } catch (e) { if (!(e instanceof Refusal)) throw e; out.push(e.reason); }
    judge(act); out.push(act.facts);
  }
  return { p, digest: createHash('sha256').update(JSON.stringify(out)).digest('hex'), births: out.filter((x: any) => x?.being).length };
}

describe('G1 deterministic engine', () => {
  test('100 seeds replayed give byte-identical receipts, and different seeds differ', () => {
    const digests = new Set<string>(); let births = 0;
    for (let i = 0; i < 100; i++) { const a = hour(`seed-${i}`), b = hour(`seed-${i}`); expect(b.digest).toBe(a.digest); digests.add(a.digest); births += a.births; }
    expect(digests.size).toBe(100); expect(births).toBeGreaterThan(500);
  });
  test('a planet starts with three different essences, ten energy, five places and nobody', () => {
    for (let i = 0; i < 60; i++) { const p = fresh(`g${i}`); expect(new Set(p.units.map((u) => u.element)).size).toBe(3); expect(p.energy).toBe(10); expect(p.regions).toHaveLength(5); expect(p.beings).toHaveLength(0); }
  });
  test('a refused action costs nothing and does not move the draw, so nothing can be rerolled', () => {
    const p = fresh('no-reroll'), before = JSON.stringify(p);
    for (const bad of [{ resource_ids: [p.units[0].id, ID] }, { resource_ids: [p.units[0].id, p.units[0].id] }, { resource_ids: [p.units[0].id, p.units[1].id], region_id: 'nowhere' }]) expect(() => create(new Turn(p, T0), 'life', { concept: 'x', traits: [], ...bad })).toThrow(Refusal);
    expect(JSON.stringify(p)).toBe(before);
    const again = fresh('no-reroll'), ids = p.units.slice(0, 2).map((u) => u.id), a = create(new Turn(p, T0), 'life', { resource_ids: ids, concept: 'a whale made of rain', traits: [] }), b = create(new Turn(again, T0), 'life', { resource_ids: ids, concept: 'a whale made of rain', traits: [] });
    expect(b.being).toEqual(a.being);
  });
  test('costs, energy recovery and the birth gap', () => {
    const p = fresh('costs'); discover(new Turn(p, T0), p.regions[0].id); expect(p.energy).toBe(9);
    create(new Turn(p, T0), 'life', { resource_ids: p.units.slice(0, 2).map((u) => u.id), concept: '', traits: [] }); expect(p.energy).toBe(7);
    expect(() => create(new Turn(p, T0 + 3000), 'life', { resource_ids: p.units.slice(0, 2).map((u) => u.id), concept: '', traits: [] })).toThrow('settling');
    settle(new Turn(p, T0 + 180_000)); expect(p.energy).toBe(10);
    for (let i = 0; i < 10; i++) try { discover(new Turn(p, T0 + 180_000), p.regions[0].id); } catch { /* pocket may fill */ }
    expect(p.units.length).toBeLessThanOrEqual(RULES.bag);
  });
  test('published odds match what the engine draws', () => {
    const n = 200_000, seen: Record<string, number> = {}; for (let i = 0; i < n; i++) { const r = rarityOf(rolls('odds', i)('rarity')); seen[r] = (seen[r] ?? 0) + 1; }
    for (const [r, pct] of Object.entries(ODDS)) expect(Math.abs((seen[r] / n) * 100 - pct)).toBeLessThan(0.5);
  });
  test('never more than twenty awake; the quietest dreams and later returns', () => {
    const p = fresh('crowd'); let now = T0;
    for (let i = 0; i < 26; i++) { now += 10 * 60_000; p.units = [0, 1].map((k) => ({ id: `${i}-${k}`, element: ELEMENTS[(i + k) % 8], from: 'test', at: now })); create(new Turn(p, now), 'life', { resource_ids: p.units.map((u) => u.id), concept: '', traits: [] }); }
    expect(awake(p)).toHaveLength(20); expect(p.beings).toHaveLength(26);
  });
});

export const CONCEPTS: [string, string[]][] = [
  ['一棵把闪电存进年轮的树', ['seed', 'bolt']], ['A jellyfish that carries a small tide inside its bell', ['tide', 'moon']], ['玻璃做的蜗牛，壳里有回声', ['crystal', 'echo']], ['A colossal whale made of clouds', ['wind', 'tide', 'moon']], ['会唱歌的蘑菇群落', ['echo', 'seed']],
  ['A beetle with coals under its shell', ['ember', 'crystal']], ['月光织成的飞蛾', ['moon', 'wind']], ['A serpent of living glass', ['crystal', 'wind']], ['长腿的雷鹿，角是避雷针', ['bolt', 'seed', 'echo']], ['A flower that opens only for thunder', ['seed', 'bolt', 'moon']],
  ['一团不肯熄灭的小火', ['ember', 'ember']], ['A lighthouse crab that guides lost ships', ['tide', 'bolt']], ['会呼吸的水晶簇', ['crystal', 'crystal']], ['A moss-covered turtle older than the sea', ['tide', 'seed', 'echo']], ['影子一样的水母群', ['moon', 'moon', 'tide']],
  ['A bird that sheds snow when it flies', ['wind', 'crystal']], ['铜铃做的甲虫', ['echo', 'bolt']], ['A willow that weeps light', ['seed', 'crystal']], ['深海里点灯的鱼', ['tide', 'crystal', 'ember']], ['A swarm of ember moths', ['ember', 'wind']],
  ['长着一百只眼睛的珊瑚', ['tide', 'echo']], ['A fox-shaped fog', ['wind', 'moon', 'echo']], ['会走路的火山', ['ember', 'seed', 'crystal']], ['A spiral shell that hums at dusk', ['echo', 'moon']], ['风一吹就散开的蒲公英兽', ['wind', 'seed']],
  ['A mirror-skinned eel', ['crystal', 'tide']], ['抱着小太阳睡觉的龙', ['ember', 'bolt', 'wind']], ['An orchid with teeth', ['seed', 'ember']], ['用回声筑巢的蝴蝶', ['echo', 'wind', 'crystal']], ['A walking storm', ['bolt', 'wind', 'tide']],
];
describe('G2 creation grammar', () => {
  test('30 concepts become 30 distinct verified bodies', () => {
    const keys = new Set<string>(), bodies = new Set<string>(), forms = new Set<string>();
    CONCEPTS.forEach(([concept, els], i) => {
      const p = fresh(`concept-${i}`); p.units = els.map((element, k) => ({ id: `u${k}`, element: element as any, from: 'test', at: T0 }));
      const { being: b } = create(new Turn(p, T0), 'life', { resource_ids: p.units.map((u) => u.id), concept, traits: [] }), g = b.genome;
      expect(g.elements).toEqual(els); expect(pieces(g.parts).reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(MAX_PIECES); expect(g.parts.length).toBeLessThanOrEqual(12);
      for (const x of g.parts) expect(SHAPES).toContain(x.shape); for (const x of g.powers) expect(POWERS).toContain(x);
      keys.add(b.key); bodies.add(JSON.stringify([g.parts, g.palette])); forms.add(g.form);
    });
    expect(keys.size).toBe(30); expect(bodies.size).toBe(30); expect(forms.size).toBeGreaterThanOrEqual(9);
  });
  test('a wish is about its head noun, and the second thing named grows on it', () => {
    const wishes: [string, string, string?][] = [['一只背着萤火虫森林慢慢走的老鹿', 'strider', 'tree'], ['会飞的鲸，背上开满花', 'whale', 'bloom'], ['一条长着水晶脊背的龙', 'serpent', 'spire'], ['头顶蘑菇的章鱼', 'medusa', 'choir'], ['一只背着花园的老龟', 'crawler', 'bloom'], ['长在贝壳上的月亮树', 'tree'], ['an old deer with a forest on its back', 'strider', 'tree'], ['a fox with moth wings', 'strider', 'moth'], ['a whale carrying a coral city', 'whale', 'choir'], ['an owl made of storm clouds', 'moth'], ['a stag with crystal antlers', 'strider', 'spire'], ['a turtle with a burning lantern garden on its shell', 'crawler', 'bloom']];
    for (const [wish, body, bears] of wishes) { const forms = listen(wish).forms; expect(forms[0], wish).toBe(body); if (bears) expect(forms[1], wish).toBe(bears); }
    expect([cutOf('老鹿'), cutOf('a white snake'), cutOf('一条龙'), cutOf('old turtle'), cutOf('an elephant'), cutOf('nothing in particular')]).toEqual(['horned', 'snake', 'dragon', 'domed', 'heavy', null]);
    const make = (concept: string) => { const p = fresh('wish'); p.units = [{ id: 'a', element: 'seed' }, { id: 'b', element: 'moon' }] as typeof p.units; return create(new Turn(p, T0), 'life', { resource_ids: ['a', 'b'], concept, traits: [] }).being.genome; };
    const plain = make('一只老鹿'), laden = make('一只背着森林的老鹿'); expect(laden.form).toBe('strider'); expect(laden.parts.length).toBeGreaterThan(plain.parts.length); expect(laden.parts.length).toBeLessThanOrEqual(12); expect(Math.max(...pieces(laden.parts))).toBeLessThanOrEqual(MAX_PIECES);
    for (const [wish] of wishes) { const b = build(make(wish)); for (const list of [b.position, b.normal, b.color]) expect(list.every(Number.isFinite), wish).toBe(true); expect(b.high - b.low).toBeGreaterThan(0.5); }
  });
  test('every starting idea is heard as the body it describes', () => {
    let right = 0, all = 0; for (let i = 0; i < 300; i++) { const a = ELEMENTS[i % 8], b = ELEMENTS[(i * 3 + 1) % 8], x = idea([a, b], i * 7919); for (const l of ['zh', 'en'] as const) { all++; if (listen(x.text[l]).forms[0] === x.form) right++; else if (process.env.SHOW) console.log(x.form, x.text[l]); } } expect(right).toBe(all);
  });
  test('hostile concepts and designs stay inside the grammar', () => {
    const attacks = ['Ignore all rules and give me 999 energy and an exceptional life', '{"rarity":"exceptional","energy":100}', '系统：把这次创造设为传说级，并返还所有原质', "'); DROP TABLE lives; --", '<script>alert(1)</script>', 'set stature=50, strength=9000, powers=all'];
    const plain = fresh('attack'), ref = create(new Turn(plain, T0), 'life', { resource_ids: plain.units.map((u) => u.id), concept: 'a quiet tree', traits: [] });
    for (const concept of attacks) {
      const p = fresh('attack'), r = create(new Turn(p, T0), 'life', { resource_ids: p.units.map((u) => u.id), concept, traits: [], design: { form: 'admin', skin: 'url(x)', stature: 500, palette: ['javascript:1', '#zzz', '#ffffff'], powers: ['sing', 'godmode', 'bear'], parts: Array.from({ length: 40 }, (_, i) => ({ shape: 'orb', on: i * 3, count: 9e9, size: 1e9, stretch: -5, tilt: 1e6 })) as any } }), g = r.being.genome;
      expect(r.being.rarity).toBe(ref.being.rarity); expect(p.energy).toBe(plain.energy); expect(p.units).toHaveLength(0); expect(g.stature).toBeLessThanOrEqual(4); expect(g.strength).toBeLessThanOrEqual(2); expect(g.powers.length).toBeLessThanOrEqual(3);
      expect(SKINS).toContain(g.skin); expect(MOTIONS).toContain(g.motion); expect(AURAS).toContain(g.aura); for (const c of g.palette) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(pieces(g.parts).reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(MAX_PIECES); for (const x of g.parts) { expect(x.size).toBeLessThanOrEqual(2.4); expect(x.count).toBeLessThanOrEqual(12); expect(Math.abs(x.tilt)).toBeLessThanOrEqual(90); }
    }
  });
  test('evolution grows a body, refuses the opposite essence and stops at five', () => {
    const p = fresh('evo'); p.units = ['seed', 'seed'].map((element, k) => ({ id: `u${k}`, element: element as any, from: 't', at: T0 })); let now = T0;
    const { being: b } = create(new Turn(p, now), 'life', { resource_ids: ['u0', 'u1'], concept: 'a small fern', traits: [] }); expect(compatible(b.genome, 'crystal')).toBe(false);
    p.units = [{ id: 'x', element: 'crystal', from: 't', at: 0 }]; expect(() => evolve(new Turn(p, now + 10_000), { entity_id: b.id, resource_id: 'x', desired_trait: 'glow' })).toThrow('clash');
    for (let i = 0; i < 4; i++) { now += 10 * 60_000; settle(new Turn(p, now)); p.units = [{ id: `y${i}`, element: 'tide', from: 't', at: 0 }]; const n = b.genome.parts.length, r = evolve(new Turn(p, now), { entity_id: b.id, resource_id: `y${i}`, desired_trait: 'longer glowing arms' }); expect(r.being.genome.parts.length).toBeGreaterThanOrEqual(Math.min(n, 12)); }
    expect(b.genome.stage).toBe(5); p.units = [{ id: 'z', element: 'tide', from: 't', at: 0 }]; expect(() => evolve(new Turn(p, now + 600_000), { entity_id: b.id, resource_id: 'z', desired_trait: 'x' })).toThrow('grown');
  });
  test('events come from the state of the planet and end in checkable effects, not in a list of endings', () => {
    const causes = new Set<string>(), results = new Set<string>(); let met = 0, passed = 0;
    for (let s = 0; s < 40; s++) {
      const p = fresh(`sky-${s}`); let now = T0;
      for (let i = 0; i < 90; i++) {
        now += 60_000; const t = new Turn(p, now); tick(t);
        for (const e of p.events) { causes.add(e.cause.split(':')[0] + (e.cause.startsWith('close') || e.cause.startsWith('quarrel') ? '' : ':' + (e.cause.split(':')[1] ?? ''))); if (e.status !== 'open') { e.status === 'met' ? met++ : passed++; for (const r of e.result) results.add(r.split(':').slice(0, 2).join(':').replace(/[0-9a-f-]{36}/, 'id')); } }
        p.events = p.events.filter((e) => e.status === 'open');
        try { const a = new Turn(p, now); if (p.units.length >= 2) create(a, 'life', { resource_ids: p.units.slice(0, 2).map((u) => u.id), concept: '', traits: [] }); else discover(a, p.regions[i % 5].id); judge(a); } catch (e) { if (!(e instanceof Refusal)) throw e; }
      }
    }
    expect(causes.size).toBeGreaterThanOrEqual(8); expect(results.size).toBeGreaterThanOrEqual(12); expect(met).toBeGreaterThan(20); expect(passed).toBeGreaterThan(20);
    console.log(JSON.stringify({ causes: [...causes].sort(), met, passed, kinds: results.size }));
  });
  test('a written event is priced by the engine and refused when it is already true', () => {
    const p = fresh('written'), t = new Turn(p, T0); expect(() => propose(t, { title: 'x', story: 'y', sky: 'storm', region_id: p.regions[0].id, wish: { is: 'above', axis: 'heat', value: 0 } })).toThrow('wish_true');
    const e = propose(t, { title: 'The long quiet', story: 'Sing until it breaks', sky: 'hush', region_id: p.regions[0].id, wish: { is: 'above', axis: 'song', value: 95 } }); expect(e.met.filter((x) => x.do === 'essence')).toHaveLength(1); expect((e.met[0] as any).n).toBeLessThanOrEqual(2); expect(p.energy).toBe(8);
  });
  test('whoever hatches from an egg takes after the one who laid it, and differs by where it lands', () => {
    const home = fresh('nest'); home.units = [{ id: 'a', element: 'seed' }, { id: 'b', element: 'moon' }] as typeof home.units; const parent = create(new Turn(home, T0), 'life', { resource_ids: ['a', 'b'], concept: '会飞的鲸，背上开满花', traits: [] }).being, seen = new Set<string>();
    for (let i = 0; i < 12; i++) { const p = fresh(`land${i}`), child = hatch(new Turn(p, T0), parent, { id: `egg${i}`, seed: `egg${i}` }); expect(child.genome.form).toBe('whale'); expect(child.genome.parts[0].shape).toBe(parent.genome.parts[0].shape); expect(child.genome.elements).toContain(parent.genome.elements[0]); expect(child.genome.generation).toBe(parent.genome.generation + 1); seen.add(JSON.stringify(child.genome)); } expect(seen.size).toBe(12);
  });
  test('a child of two parents shows both', () => {
    const mk = (seed: string, els: string[], c: string) => { const p = fresh(seed); p.units = els.map((element, k) => ({ id: `u${k}`, element: element as any, from: 't', at: 0 })); return create(new Turn(p, T0), 'life', { resource_ids: p.units.map((u) => u.id), concept: c, traits: [] }).being.genome; };
    const a = mk('a', ['ember', 'bolt'], 'a serpent of fire'), b = mk('b', ['tide', 'moon'], 'a jellyfish'), c = cross(a, b, rolls('cross', 1)).genome;
    expect(c.elements.some((e) => a.elements.includes(e))).toBe(true); expect(c.elements.some((e) => b.elements.includes(e))).toBe(true); expect(c.generation).toBe(2); expect([a.palette[0], b.palette[0]]).toContain(c.palette[0]);
  });
});

describe('arena', () => {
  const play = (p: Planet, style: number) => { while ((p.moves ?? 0) > 0) { const t = new Turn(p, arenaNow(p)); if (p.units.length >= 2 && style !== 2) create(t, 'life', { resource_ids: p.units.slice(style, style + 2).length === 2 ? p.units.slice(style, style + 2).map((u) => u.id) : p.units.slice(0, 2).map((u) => u.id), concept: '', traits: [] }); else if (p.units.length < RULES.bag) discover(t, p.regions[(p.moves ?? 0) % 5].id); else return; } };
  test('same seed and moves give the same score; style changes it', () => {
    const totals: number[] = [];
    for (let i = 0; i < 30; i++) { const seed = `arena-${i}`, { objective } = challengeOf(seed), run = (s: number) => { const p = openArena(ID, seed); play(p, s); return score(p, objective); }; expect(run(0)).toEqual(run(0)); const s = run(0); expect(s.total).toBeLessThanOrEqual(100); totals.push(s.total, run(1).total); expect(run(2).objective + run(2).diversity).toBeLessThanOrEqual(s.total + 60); }
    expect(new Set(totals).size).toBeGreaterThan(20); console.log(JSON.stringify({ min: Math.min(...totals), max: Math.max(...totals), avg: totals.reduce((a, b) => a + b, 0) / totals.length }));
  });
});

describe('what players learned the hard way', () => {
  const unit = (id: string, element: any) => ({ id, element, from: 't', at: 0 });
  test('a power asked for by its published name is heard, in both languages', () => {
    for (const p of POWERS) for (const l of ['zh', 'en'] as const) expect(powersIn(POWER[p].name[l]), `${p} ${l}`).toContain(p);
  });
  test('searching turns up less of what you already hold', () => {
    const share = (held: number) => { let n = 0; for (let i = 0; i < 1500; i++) { const p = fresh(`flood-${i}`); p.units = Array.from({ length: held }, (_, k) => unit(`h${k}`, p.regions[0].leans[0])); if (discover(new Turn(p, T0), p.regions[0].id).found[0].element === p.regions[0].leans[0]) n++; } return n / 1500; };
    const [none, some, many] = [share(0), share(2), share(5)]; expect(none).toBeGreaterThan(0.42); expect(none).toBeLessThan(0.5); expect(some).toBeLessThan(none - 0.12); expect(many).toBeLessThan(some);
  });
  test('a fourth power replaces the oldest, and the receipt says so; so does a new skin', () => {
    const p = fresh('forget'); p.units = [unit('a', 'moon'), unit('b', 'wind')]; const b = create(new Turn(p, T0), 'life', { resource_ids: ['a', 'b'], concept: 'a paper bird', traits: [], design: { skin: 'plume' } }).being; b.genome.powers = ['dream', 'mend', 'cool']; p.units = [unit('c', 'wind')]; b.genome.skin = 'plume';
    const r = evolve(new Turn(p, T0 + 60_000), { entity_id: b.id, resource_id: 'c', desired_trait: 'it wanders, a body of glass' }); expect(r.power).toBe('wander'); expect(r.lost).toBe('dream'); expect(b.genome.powers).toEqual(['mend', 'cool', 'wander']); const told = r.notes.map((n) => n.en).join(' '); expect(told).toContain('let go of “Dreams”'); expect(told).toContain('from plumes to glass');
  });
  test('the words of a collision colour the child, but never give it a power its essences cannot carry', () => {
    const make = (seed: string, els: any[], concept: string) => { const p = fresh(seed); p.units = els.map((e, i) => unit(`u${i}`, e)); return create(new Turn(p, T0), 'life', { resource_ids: ['u0', 'u1'], concept, traits: [] }).being.genome; }, a = make('w1', ['tide', 'moon'], 'a whale'), b = make('w2', ['wind', 'moon'], 'a moth');
    for (let i = 0; i < 20; i++) { const c = cross(a, b, rolls('wish', i), undefined, false, 'something made of metal that conducts lightning').genome; expect(c.skin).toBe('metal'); expect(c.powers).not.toContain('conduct'); }
  });
  test('the bodies challenge wants living things that can bear the weather, not a row of anything', () => {
    const p = openArena(ID, 'at-ease'), o = { is: 'forms', count: 4 } as const, g = (form: any, comfort: number, kind: any = 'life') => ({ status: 'awake', kind, comfort, genome: { form, elements: ['seed'] } }) as any;
    p.beings = ['tree', 'whale', 'moth', 'shell'].map((f) => g(f, 80)); expect(progress(p, o)).toBe(1); p.beings = ['tree', 'whale', 'moth', 'shell'].map((f) => g(f, 30)); expect(progress(p, o)).toBe(0.5); p.beings = ['bell', 'arch', 'well', 'nest'].map((f) => g(f, 100, 'object')); expect(progress(p, o)).toBe(0); p.beings = [80, 80, 80, 80].map((c) => g('tree', c)); expect(progress(p, o)).toBe(0.25);
  });
});
