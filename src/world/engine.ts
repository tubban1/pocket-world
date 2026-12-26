import { AURAS, FORMS, MAX_PARTS, MOTIONS, MUTATIONS, MUTATION, OBJECT_FORMS, POWER, POWERS, SKINS, SKIN_NAME, TRAITS, climateTarget, clamp, comfort, fit, hexToHsl, hslToHex, mood, paletteOf, tidyPart, traitKey, wearable, type Aura, type Form, type Genome, type Motion, type Mutation, type ObjectForm, type Part, type Power, type Shape, type Skin, type Trait, SHAPES } from './genome.ts';
import { AXES, AXIS, BIOME, ELEMENT, ELEMENTS, ringDistance, tension, type Axis, type Climate, type Element, type Text } from './elements.ts';
import { KIND, POWER_OF, blurb, coin, listen, powersIn, read, rolled } from './dream.ts';
import { breedOf } from './breeds.ts';
import { crownOf, dyed, embody, grown, makeRoom, placed } from './dress.ts';
import { int32, pick, rollId, rolls, weighted, type Roll } from './random.ts';
import { refuse } from './refuse.ts';
import { RULES, rank, rarityOf, recover, type Rarity } from './rules.ts';
import { SKIN_OF, mulberry, sketch } from './sketch.ts';
import { awake, bondKey, type Being, type Effect, type Fact, type Planet, type Region, type Sky, type SkyEvent, type Unit, type Wish } from './state.ts';

/** What a designer may put on the table. Everything is optional, bounded, and only ever changes looks or asks for a power the essences can carry. */
export interface Design { form?: string; skin?: string; motion?: string; aura?: string; stature?: number; palette?: string[]; parts?: Partial<Part>[]; powers?: string[] }
export interface CreateInput { resource_ids: string[]; concept: string; traits: Trait[]; name?: string; region_id?: string; design?: Design }
export interface EvolveInput { entity_id: string; resource_id: string; desired_trait: string; design?: { parts?: Partial<Part>[]; palette?: string[]; powers?: string[] } }
export interface EventInput { title: string; story: string; sky: Sky; region_id: string; wish: Wish }

/** One planet being changed. Collects what happened as facts; the caller stores them with the change or drops both. */
export class Turn {
  readonly p: Planet; now: number; facts: Fact[] = []; touched = new Set<string>(); usedUnits: Unit[] = []; newUnits: Unit[] = []; changed = false;
  constructor(p: Planet, now: number) { this.p = p; this.now = now; }
  fact(kind: string, refs: string[], params: Record<string, unknown> = {}) { this.facts.push({ kind, refs, params }); this.changed = true; }
  touch(b: Being) { b.version++; this.touched.add(b.id); this.changed = true; }
}
const span = (a: number, b: number): [number, number] => [Math.round(a * 10) / 10, Math.round(b * 10) / 10];
export type Shift = Partial<Record<Axis, [number, number]>>;
const shift = (a: Climate, b: Climate): Shift => Object.fromEntries(AXES.filter((x) => Math.abs(a[x] - b[x]) >= 0.5).map((x) => [x, span(a[x], b[x])]));
export const regionOf = (p: Planet, id: string): Region => p.regions.find((r) => r.id === id) ?? refuse('no_region');
export const beingOf = (p: Planet, id: string): Being => p.beings.find((b) => b.id === id) ?? refuse('no_life');
const sheltered = (p: Planet, b: Being) => awake(p).some((x) => x.id !== b.id && x.region === b.region && x.genome.powers.includes('shelter'));

// ── Paying ──────────────────────────────────────────────────────────────────────────────────────
function pay(t: Turn, need: number) {
  const { p, now } = t;
  if (p.moves !== null) { if (p.moves < 1) refuse('spent'); p.moves -= 1; return; }
  const r = recover(p.energy, p.energy_at, now); p.energy = r.energy; p.energy_at = r.at;
  if (p.energy < need) refuse('tired', { need, have: p.energy, s: Math.ceil(((r.nextAt ?? now) - now) / 1000) });
  p.energy -= need;
}
function spend(t: Turn, ids: string[]): Element[] {
  if (new Set(ids).size !== ids.length) refuse('same_unit');
  const units = ids.map((id) => t.p.units.find((u) => u.id === id) ?? refuse('gone_unit'));
  t.p.units = t.p.units.filter((u) => !ids.includes(u.id)); t.usedUnits.push(...units);
  return units.map((u) => u.element);
}
function settleGap(t: Turn) {
  const wait = t.p.mutated_at + RULES.mutationGapMs - t.now;
  if (t.p.moves === null && wait > 0) refuse('settling', { s: Math.ceil(wait / 1000) });
  t.p.mutated_at = t.now;
}
/** The next numbered draw. Callers run every check that can refuse before taking it. */
const draw = (p: Planet): { roll: Roll; index: number } => { const index = p.draws++; return { roll: rolls(p.seed, index, p.rule), index }; };
export function gain(t: Turn, element: Element, from: string, label: string): Unit | null {
  if (t.p.units.length >= RULES.bag) return null;
  const u: Unit = { id: rollId(t.p.seed, t.p.id, label), element, from, at: t.now }; t.p.units.push(u); t.newUnits.push(u); t.changed = true; return u;
}

// ── Air ─────────────────────────────────────────────────────────────────────────────────────────
export const targetOf = (p: Planet) => climateTarget(BIOME[p.biome].climate, awake(p));
function ease(p: Planet, share: number) { const to = targetOf(p); for (const a of AXES) p.climate[a] = Math.round((p.climate[a] + (to[a] - p.climate[a]) * share) * 10) / 10; }
function feel(t: Turn) {
  for (const b of awake(t.p)) {
    const c = comfort(b.genome, t.p.climate, sheltered(t.p, b)), was = mood(b.comfort), is = mood(c);
    if (c === b.comfort) continue;
    b.comfort = c; t.touched.add(b.id);
    if (is !== was) { t.touch(b); if (is === 'thriving' && b.genome.powers.includes('bear')) b.fruit_at ??= t.now + RULES.fruitMs; if (is !== 'thriving') b.fruit_at = null; if (is === 'dormant' || was === 'dormant') t.fact('mood', [b.id], { from: was, to: is }); }
  }
}
/** A birth is felt at once; the rest follows over ten minutes. */
function breathe(t: Turn, share = 0.4) { t.p.climate_at = t.now; ease(t.p, share); feel(t); }

// ── Bodies ──────────────────────────────────────────────────────────────────────────────────────
/** Parts that may grow longer or thicker, and parts free enough to curl. Heads, eyes and legs keep their shape, or it stops being that animal. */
const LIMBS = new Set<Shape>(['trunk', 'tendril', 'horn', 'leaf', 'wing', 'ribbon', 'frond']), LOOSE = new Set<Shape>(['tendril', 'ribbon', 'frond', 'leaf', 'horn', 'petal']);
const MOTIFS: Partial<Record<Mutation, (parts: Part[], r: () => number, g: Genome) => Part[]>> = {
  long_limbs: (ps) => ps.map((p, i) => (i && LIMBS.has(p.shape) ? { ...p, size: p.size * 1.24, stretch: p.stretch * 1.1 } : p)),
  thick_limbs: (ps) => ps.map((p, i) => (i && LIMBS.has(p.shape) ? { ...p, stretch: Math.max(0.6, p.stretch * 0.72), size: p.size * 1.04 } : p)),
  curled: (ps, r) => ps.map((p) => (LOOSE.has(p.shape) ? { ...p, curl: clamp(p.curl + (r() < 0.5 ? -0.45 : 0.45), -1, 1) } : p)),
  halo: (ps, _r, g) => { const h = crownOf(g); return [...ps, tidyPart({ shape: 'ring', on: h.on, at: h.at, turn: h.turn ?? 0, tilt: h.tilt ?? 0, size: Math.max(0.9, h.w * 1.7), stretch: 1, tint: 2, glow: 1 }, ps.length)]; },
  extra_crown: (ps, r, g) => [...ps, tidyPart({ shape: (['petal', 'frond', 'shard', 'leaf'] as Shape[])[Math.floor(r() * 4)], on: crownOf(g).on, count: 7, at: 0.2, tilt: g.breed ? -34 : -6, turn: 25, size: g.breed ? Math.max(0.3, crownOf(g).w * 0.48) : Math.max(0.6, crownOf(g).w * 0.95), stretch: 1.9, curl: -0.3, tint: 2, glow: 0.35 }, ps.length)],
  lanterns: (ps) => [...ps, tidyPart({ shape: 'lantern', on: 0, count: 5, at: 0.7, tilt: 12, size: 0.32, tint: 2, glow: 1 }, ps.length)],
  many_eyes: (ps) => [...ps, tidyPart({ shape: 'eye', on: 0, count: 9, at: 0.62, tilt: 18, size: 0.3, tint: 2, glow: 1 }, ps.length)],
  spiral_body: (ps) => ps.map((p, i) => ({ ...p, curl: p.shape === 'eye' || p.shape === 'trunk' && i ? p.curl : i ? clamp(p.curl + 0.3, -1, 1) : 1, stretch: i ? p.stretch : Math.max(p.stretch, 4) })),
};
function mutate(g: Genome, m: Mutation, seed: number) {
  const r = mulberry(seed);
  g.mutations = [...new Set([...g.mutations, m])].slice(-6);
  g.parts = fit(MOTIFS[m]?.(g.parts, r, g) ?? g.parts);
  if (m === 'hue_drift') g.palette = g.palette.map((c, i) => { const [h, s, l] = hexToHsl(c); return hslToHex(h + (28 + r() * 40) * (i % 2 ? -1 : 1), s, l); }) as Genome['palette'];
  if (m === 'giant') g.stature = Math.min(5, g.stature + 1);
  if (m === 'glass_flesh') g.skin = 'glass';
  if (m === 'embers' && g.aura === 'none') g.aura = 'sparks';
}
/** Rarity decides how strange the change may be, never whether the wish is heard. */
function mutationsFor(rarity: Rarity, wild: boolean, have: Mutation[], roll: Roll): Mutation[] {
  const of = (tier: number, label: string) => { const list = MUTATIONS.filter((m) => MUTATION[m].tier === tier && !have.includes(m)); return list.length ? [pick(roll(label), list)] : []; };
  if (rarity === 'exceptional') return [...of(3, 'm3'), ...of(1, 'm1')];
  if (rarity === 'rare') return [...of(2, 'm2'), ...of(1, 'm1')];
  if (rarity === 'uncommon') return of(1, 'm1');
  return wild ? of(roll('wild') < 0.35 ? 1 : 0, 'm0') : of(0, 'm0');
}
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list as readonly string[]).includes(v as string) ? (v as T) : undefined;
const HEX = /^#[0-9a-f]{6}$/i;
const colours = (raw: string[] | undefined, base: Genome['palette']): Genome['palette'] => base.map((c, i) => (raw?.[i] && HEX.test(raw[i]) ? wearable(raw[i].toLowerCase(), i === 2) : c)) as Genome['palette'];
const shaped = (raw: Partial<Part>[] | undefined): Part[] => (raw ?? []).filter((x) => x && oneOf(x.shape, SHAPES)).slice(0, 10).map((x, i) => tidyPart(x as Part, i));

/** What only something living can do. */
const ALIVE_ONLY: Power[] = ['bear', 'wander', 'pollinate'];
const cannot = (kind: Being['kind'], p: Power): Text => kind === 'object' && ALIVE_ONLY.includes(p) ? { zh: `物件不会「${POWER[p].name.zh}」，只有生命才会。`, en: `An object cannot have “${POWER[p].name.en}”; only something living can.` } : { zh: `它的原质养不出「${POWER[p].name.zh}」。`, en: `Its essences cannot carry “${POWER[p].name.en}”.` };
/** Surfaces the weather shines through or paints over. A colour asked for by name needs one that holds it. */
const WASHES: readonly Skin[] = ['jelly', 'glass', 'cloud', 'ember', 'bark'];
export interface Birth { genome: Genome; rarity: Rarity; notes: Text[] }
function conceive(kind: Being['kind'], els: Element[], i: Omit<CreateInput, 'resource_ids'>, roll: Roll, arena: boolean): Birth {
  const seed = int32(roll('body')), rarity = rarityOf(roll('rarity')), notes: Text[] = [], t = tension(els), d = i.design ?? {};
  const told = read(kind, i.concept, i.traits, els, seed), forms: readonly string[] = kind === 'life' ? FORMS : OBJECT_FORMS;
  const form = (oneOf(d.form, forms) ?? told.form) as Form | ObjectForm;
  // A power has to come from something it is made of. Wishes the essences cannot carry are named, not quietly dropped.
  const carried = [...new Set(els.flatMap((e) => POWER_OF[e]))].filter((x) => kind === 'life' || !ALIVE_ONLY.includes(x));
  const asked = [...new Set([...(d.powers ?? []).map((x) => oneOf(x, POWERS)).filter((x): x is Power => !!x), ...told.powers])], room = els.length === 3 ? 3 : 2;
  for (const p of (d.powers ?? []) as Power[]) if (oneOf(p, POWERS) && !carried.includes(p)) notes.push(cannot(kind, p));
  const over = asked.filter((x) => carried.includes(x)).slice(room); if (over.length) notes.push({ zh: `${els.length} 份原质最多带来 ${room} 种能力，这次没有「${over.map((x) => POWER[x].name.zh).join('」「')}」；以后进化时还可以学。`, en: `${els.length} essences carry ${room} powers at most, so it has no ${over.map((x) => `“${POWER[x].name.en}”`).join(', ')} yet. It can learn more by evolving.` });
  const powers = [...asked.filter((x) => carried.includes(x)), ...carried.filter((x) => !asked.includes(x))].slice(0, Math.max(1, Math.min(room, asked.filter((x) => carried.includes(x)).length || 1)));
  const wantStature = Math.round(clamp(d.stature ?? told.stature, 1, 5)), stature = Math.min(wantStature, els.length === 3 ? 4 : 3);
  if (wantStature > stature) notes.push({ zh: '它想要更大，得先进化几次。', en: 'It wants to be larger; it will have to evolve first.' });
  const own = shaped(d.parts), drawn = own.length >= 2, breed = kind === 'object' ? null : form === told.form ? (drawn && !told.named ? null : told.breed) : drawn ? null : rolled(form as Form, roll('kin'));
  // Bark and embers would paint over a colour that was asked for by name.
  const wild = pick(roll('skin'), SKIN_OF[els[0]]), lent = told.skin ?? (breed && wild === 'bark' ? 'velvet' : wild), skin = oneOf(d.skin, SKINS) ?? (told.dye.length && !told.stuff && WASHES.includes(lent) ? 'velvet' : lent);
  if (!told.named && !d.form && !drawn) { const k = KIND({ form, breed: breed ?? undefined }); notes.push({ zh: `这句话里没有免费规则认得的身体，先醒来的是${k.zh}。想要别的样子，请让 Agent 用 design.parts 画出来。`, en: `The free rules know no body for these words, so the nearest thing that woke is: ${k.en}. An agent can draw any body with design.parts.` }); }
  const g: Genome = {
    v: 1, kind, elements: els, form, ...(breed ? { breed } : {}), skin: skin as Skin, motion: (oneOf(d.motion, MOTIONS) ?? told.motion) as Motion, aura: (oneOf(d.aura, AURAS) ?? told.aura) as Aura, stature,
    parts: drawn ? fit(own) : embody(form, breedOf(breed), els, seed, told.dress), palette: colours(d.palette, dyed(paletteOf(els, (roll('hue') - 0.5) * 36), told.dye, form, breedOf(breed)?.hue)), powers, strength: 1 + rank(rarity) * 0.25, traits: told.traits.filter((x) => TRAITS.includes(x)), mutations: [], seed, generation: 1, stage: 1,
  };
  const dyedIn = g.palette;
  for (const [n, m] of mutationsFor(arena ? 'common' : rarity, t === 'clash', told.dye.length ? ['hue_drift'] : [], roll).entries()) mutate(g, m, seed + n);
  if (told.dye.length && !d.palette) g.palette = [dyedIn[0], dyedIn[1], g.palette[2]]; // a colour asked for by name does not drift
  return { genome: g, rarity: arena ? 'common' : rarity, notes };
}
function settleIn(t: Turn, g: Genome, o: { rarity: Rarity; title: Text; story: Text; region: string; origin: Being['origin']; parents: string[]; label: string; roll: Roll }): Being {
  const { p, now } = t, crowd = awake(p).filter((b) => b.region === o.region), at: [number, number][] = [];
  // Take the roomiest of a dozen seeded spots, so lives spread out instead of standing in each other.
  for (let i = 0; i < 12; i++) { const a = o.roll(`spot:a${i}`) * Math.PI * 2, d = 3 + 15 * Math.sqrt(o.roll(`spot:d${i}`)); at.push([Math.round(Math.sin(a) * d * 10) / 10, Math.round(Math.cos(a) * d * 10) / 10]); }
  const room = (s: [number, number]) => crowd.reduce((n, b) => Math.min(n, Math.hypot(s[0] - b.spot[0], s[1] - b.spot[1]) - b.genome.stature), 99), spot = at.reduce((x, y) => (room(y) > room(x) ? y : x));
  const b: Being = { id: rollId(p.seed, p.id, o.label), kind: g.kind, title: o.title, story: o.story, genome: g, key: traitKey(g), region: o.region, spot, comfort: 50, rarity: o.rarity, status: 'awake', origin: o.origin, parents: o.parents, fruit_at: null, rest_until: 0, born_at: now, version: 1 };
  p.beings.push(b); t.touched.add(b.id); t.changed = true;
  const alive = awake(p);
  if (alive.length > RULES.capacity) {
    // Nothing is ever deleted. The one least at ease goes up to dream among the stars, and can be called back.
    const quiet = alive.filter((x) => x.id !== b.id).sort((x, y) => x.comfort - y.comfort || x.born_at - y.born_at)[0]; quiet.status = 'dreaming'; quiet.fruit_at = null; t.touch(quiet); t.fact('dreaming', [quiet.id], { title: quiet.title });
  }
  b.comfort = comfort(g, p.climate, sheltered(p, b)); if (mood(b.comfort) === 'thriving' && g.powers.includes('bear')) b.fruit_at = now + RULES.fruitMs;
  return b;
}
/** The place on the planet that already leans the way this creature does. */
const homeFor = (p: Planet, els: Element[], roll: Roll) => weighted(roll('home'), p.regions.map((r) => [r.id, 1 + 6 * els.filter((e) => r.leans.includes(e)).length - Math.min(3, awake(p).filter((b) => b.region === r.id).length)] as const).map(([id, w]) => [id, Math.max(0.2, w)] as const));

// ── The four things anyone can do ───────────────────────────────────────────────────────────────
export function discover(t: Turn, region_id: string) {
  const { p } = t, r = regionOf(p, region_id);
  if (p.units.length >= RULES.bag) refuse('bag_full', { n: RULES.bag });
  pay(t, RULES.cost.discover);
  const { roll, index } = draw(p), luck = roll('find'), held = (e: Element) => p.units.filter((u) => u.element === e).length;
  // A planet turns up less of what already lies around, so searching never becomes a flood of one kind.
  const odds = (): (readonly [Element, number])[] => ELEMENTS.map((e) => [e, ([46, 26, 14][r.leans.indexOf(e)] ?? 14 / 5) / (1 + held(e))] as const);
  const unit = gain(t, weighted(luck, odds()), r.id, `unit:${index}`)!, extra = roll('double') < 0.08 ? gain(t, weighted(roll('find2'), odds()), r.id, `unit:${index}:b`) : null;
  t.fact('found', [], { region: r.id, elements: [unit, extra].filter((x): x is Unit => !!x).map((u) => u.element) });
  return { draw: index, found: [unit, extra].filter((x): x is Unit => !!x), region: r.id };
}
export function create(t: Turn, kind: Being['kind'], i: CreateInput) {
  const { p } = t; for (const id of i.resource_ids) if (!p.units.some((u) => u.id === id)) refuse('gone_unit');
  if (new Set(i.resource_ids).size !== i.resource_ids.length) refuse('same_unit');
  const region = i.region_id ? regionOf(p, i.region_id).id : null;
  settleGap(t); pay(t, RULES.cost.create);
  const els = spend(t, i.resource_ids), { roll, index } = draw(p), born = conceive(kind, els, i, roll, p.kind === 'arena'), was = { ...p.climate };
  const given = i.name ? { zh: i.name, en: i.name } : coin(born.genome), told = i.concept.trim(), story = told ? { zh: told, en: told } : blurb(born.genome);
  const b = settleIn(t, born.genome, { rarity: born.rarity, title: given, story, region: region ?? homeFor(p, els, roll), origin: 'made', parents: [], label: `life:${index}`, roll });
  t.fact('born', [b.id], { title: b.title, region: b.region, elements: els, rarity: b.rarity, tension: tension(els), kind });
  breathe(t);
  return { draw: index, being: b, spent: els, tension: tension(els), climate: shift(was, p.climate), notes: born.notes };
}
export const compatible = (g: Genome, e: Element) => g.elements.some((x) => ringDistance(x, e) < 4);
/** Worn directly on the body, both pieces. */
const WINGED = new Set(['moth', 'whale']);
export function evolve(t: Turn, i: EvolveInput) {
  const { p } = t, b = beingOf(p, i.entity_id), u = p.units.find((x) => x.id === i.resource_id) ?? refuse('gone_unit'), g = b.genome;
  if (b.status !== 'awake') refuse('asleep');
  if (g.stage >= RULES.maxStage) refuse('grown');
  if (!compatible(g, u.element)) refuse('clash', { e: `${ELEMENT[u.element].name.zh}` });
  settleGap(t); pay(t, RULES.cost.evolve);
  const [e] = spend(t, [i.resource_id]), { roll, index } = draw(p), seed = int32(roll('body')), rarity = p.kind === 'arena' ? 'common' as const : rarityOf(roll('rarity')), was = { ...p.climate }, h = listen(i.desired_trait), notes: Text[] = [];
  const before = { form: g.form, skin: g.skin, stature: g.stature };
  g.stage += 1; if (!g.elements.includes(e) || g.elements.length < 3) g.elements = [...g.elements, e].slice(-3);
  if (g.stage === 3 || g.stage === 5) g.stature = Math.min(5, g.stature + 1);
  for (const tr of h.traits.slice(0, 2)) if (!g.traits.includes(tr)) g.traits = [...g.traits, tr].slice(-8);
  const carried = [...new Set(g.elements.flatMap((x) => POWER_OF[x]))].filter((x) => g.kind === 'life' || !ALIVE_ONLY.includes(x));
  const told = read(g.kind, i.desired_trait, [], g.elements, seed), wish = [...(i.design?.powers ?? []).map((x) => oneOf(x, POWERS)).filter((x): x is Power => !!x), ...told.powers].filter((x) => !g.powers.includes(x)), got = wish.find((x) => carried.includes(x));
  for (const w of (i.design?.powers ?? []) as Power[]) if (oneOf(w, POWERS) && !carried.includes(w)) notes.push(cannot(g.kind, w));
  const lost = got && g.powers.length >= 3 ? g.powers[0] : null; if (got) g.powers = [...g.powers, got].slice(-3);
  if (lost) notes.push({ zh: `它最多记得住三种能力：学会「${POWER[got!].name.zh}」，忘了「${POWER[lost].name.zh}」。`, en: `It can hold three powers: it learned “${POWER[got!].name.en}” and let go of “${POWER[lost].name.en}”.` });
  if (h.skins[0]) g.skin = h.skins[0]; if (h.motions[0]) g.motion = h.motions[0]; if (h.auras[0]) g.aura = h.auras[0];
  // New growth: what the designer drew, or a graft in the handwriting of the essence it just took in.
  // What the wish names is added as itself; with nothing named, a limb in the handwriting of the essence it just took in.
  g.parts = makeRoom(g, MAX_PARTS - 4);
  const own = shaped(i.design?.parts).slice(0, 3), asked = !own.length && g.kind === 'life' ? grown(g, { ...told.dress, coat: false, borne: told.named && h.said[0] && h.said[0].breed !== g.breed ? [{ ...placed(i.desired_trait, h.said[0]), hue: told.dye[0] ?? null }, ...told.dress.borne] : told.dress.borne }, seed) : [];
  const limb = own.length || asked.length ? [] : [sketch(g.kind === 'life' ? pick(roll('graft'), FORMS) : pick(roll('graft'), OBJECT_FORMS), [e, ...g.elements], seed)[1 + Math.floor(roll('limb') * 3)]].filter((x): x is Part => !!x).map((x) => ({ ...x, on: 0, along: false, count: Math.min(x.count, 5), size: Math.min(x.size, g.parts[0].size * 0.42) })); // an ornament, never a disguise
  const extra = asked.length || own.length || limb.length, keep = Math.min(g.parts.length, asked.length ? MAX_PARTS - 4 : MAX_PARTS - extra), base = g.parts.slice(0, keep).map((x, n) => ({ ...x, size: x.size * (n ? 1.05 : 1.06) }));
  g.parts = fit([...base, ...(asked.length ? (asked as Part[]).map((x, n) => tidyPart(x, keep + n)) : [...limb, ...own.map((x, n) => ({ ...x, on: x.on > 0 ? keep + Math.min(x.on, n - 1) : 0 }))])]);
  const mixed = paletteOf([e, ...g.elements]); g.palette = colours(i.design?.palette, told.dye.length && !told.named ? dyed([g.palette[0], g.palette[1], mixed[2]], told.dye, g.form) : [g.palette[0], g.palette[1], mixed[2]]);
  g.strength = Math.min(2.5, Math.round((g.strength + 0.2 + rank(rarity) * 0.15) * 100) / 100);
  const gained = mutationsFor(rarity, tension(g.elements) === 'clash', g.mutations, roll); for (const [n, m] of gained.entries()) mutate(g, m, seed + n);
  if (g.skin !== before.skin) notes.push({ zh: `它的身体从${SKIN_NAME[before.skin].zh}变成了${SKIN_NAME[g.skin].zh}。`, en: `Its body turned from ${SKIN_NAME[before.skin].en} to ${SKIN_NAME[g.skin].en}.` });
  if (rank(rarity) > rank(b.rarity)) b.rarity = rarity;
  b.key = traitKey(g); t.touch(b); t.fact('evolved', [b.id], { title: b.title, element: e, stage: g.stage, mutations: gained, power: got ?? null, wish: i.desired_trait });
  breathe(t, 0.25);
  if (!g.powers.includes('bear')) b.fruit_at = null; else if (mood(b.comfort) === 'thriving') b.fruit_at ??= t.now + RULES.fruitMs;
  return { draw: index, being: b, spent: e, rarity, mutations: gained, power: got ?? null, lost, grew: g.stature - before.stature, climate: shift(was, p.climate), notes };
}

// ── The sky answers ─────────────────────────────────────────────────────────────────────────────
export function holds(p: Planet, w: Wish): boolean {
  const xs = awake(p);
  switch (w.is) {
    case 'above': return p.climate[w.axis] >= w.value;
    case 'below': return p.climate[w.axis] <= w.value;
    case 'power_in': return xs.some((b) => b.region === w.region && b.genome.powers.includes(w.power));
    case 'element_in': return xs.some((b) => b.region === w.region && b.genome.elements.includes(w.element));
    case 'form': return xs.some((b) => b.genome.form === w.form);
    case 'thriving': return xs.filter((b) => b.kind === 'life' && b.comfort >= 70).length >= w.count;
    case 'close': return (p.bonds[bondKey(w.a, w.b)] ?? 0) >= 50;
  }
}
const nameOf = (p: Planet, id: string): Text => p.beings.find((b) => b.id === id)?.title ?? { zh: '它', en: 'it' };
const place = (p: Planet, id: string): Text => p.regions.find((r) => r.id === id)?.name ?? { zh: '远处', en: 'far away' };
type Seedling = Omit<SkyEvent, 'id' | 'status' | 'opened_at' | 'deadline' | 'closed_at' | 'result' | 'author'> & { weight: number };
const AXIS_SKY: Record<Axis, [Sky, Sky]> = { heat: ['frost', 'heatwave'], water: ['heatwave', 'tide'], light: ['eclipse', 'aurora'], charge: ['hush', 'storm'], song: ['hush', 'chorus'] };
const CALM: Record<Axis, [Power | null, Power | null]> = { heat: ['warm', 'cool'], water: [null, 'drink'], light: ['glow', 'dream'], charge: [null, 'conduct'], song: ['sing', null] };

/** Every event that this planet, as it stands, has given a reason for. An empty calm planet gets few; a wild one gets many. */
export function brewing(p: Planet, roll: Roll): Seedling[] {
  const out: Seedling[] = [], xs = awake(p), busy = new Set(p.events.filter((e) => e.status === 'open').map((e) => e.cause)), region = pick(roll('region'), p.regions), some = <T>(l: T[], label: string) => pick(roll(label), l);
  for (const a of AXES) {
    const v = p.climate[a], hi = v >= 76, lo = v <= 24; if (!hi && !lo) continue;
    const side = hi ? 1 : 0, power = CALM[a][side], e = AXIS[a].element, struck = xs.filter((b) => b.region === region.id), who = struck.length ? some(struck, `struck:${a}`) : null, back = hi ? Math.round(v - 10) : Math.round(v + 10);
    const usePower = power !== null && roll(`how:${a}`) < 0.6 && !xs.some((b) => b.region === region.id && b.genome.powers.includes(power));
    out.push({
      cause: `${a}:${hi ? 'high' : 'low'}`, facts: { axis: a, value: Math.round(v) }, sky: AXIS_SKY[a][side], region: region.id, weight: 2 + Math.abs(v - 50) / 10,
      title: { zh: `${region.name.zh}上空${AXIS[a][hi ? 'high' : 'low'].zh}`, en: `${AXIS[a][hi ? 'high' : 'low'].en.replace(/^./, (c) => c.toUpperCase())} sky over ${region.name.en}` },
      story: usePower ? { zh: `${AXIS[a].name.zh}已经到了 ${Math.round(v)}。如果${region.name.zh}有谁会「${POWER[power!].name.zh}」，这股力量会变成礼物。`, en: `${AXIS[a].name.en} has reached ${Math.round(v)}. If something in ${region.name.en} ${POWER[power!].name.en.toLowerCase()}, this turns into a gift.` }
        : { zh: `${AXIS[a].name.zh}已经到了 ${Math.round(v)}。让它回到 ${back}，天空会松一口气。`, en: `${AXIS[a].name.en} has reached ${Math.round(v)}. Bring it back to ${back} and the sky lets go.` },
      wish: usePower ? { is: 'power_in', power: power!, region: region.id } : { is: hi ? 'below' : 'above', axis: a, value: back },
      met: [{ do: 'essence', element: hi ? e : pick(roll(`gift:${a}`), region.leans), n: 2 }, { do: 'mark', region: region.id, mark: ({ heat: 'glassfield', water: 'spring', light: 'aurora', charge: 'glassfield', song: 'totem' } as const)[a] }, { do: 'climate', axis: a, by: hi ? -8 : 8 }],
      missed: [who ? { do: 'mutate', who: who.id, tier: 1 } : { do: 'mark', region: region.id, mark: 'crater' }, { do: 'climate', axis: a, by: hi ? -5 : 5 }],
    });
  }
  for (const [k, v] of Object.entries(p.bonds)) {
    const [a, b] = k.split(':').map((id) => xs.find((x) => x.id === id)); if (!a || !b) continue;
    if (v >= 25 && v < 50) out.push({ cause: `close:${k}`, facts: { bond: v }, sky: 'bloom', region: a.region, weight: 5, title: { zh: `${a.title.zh}靠近了${b.title.zh}`, en: `${a.title.en} leans toward ${b.title.en}` }, story: { zh: '它们越来越熟。如果彼此真正信任，会一起长出新的东西。', en: 'They have grown used to each other. If they come to trust one another, something new will grow between them.' }, wish: { is: 'close', a: a.id, b: b.id }, met: [{ do: 'mutate', who: a.id, tier: 1 }, { do: 'mutate', who: b.id, tier: 1 }, { do: 'mark', region: a.region, mark: 'flowerbed' }], missed: [{ do: 'bond', a: a.id, b: b.id, by: -10 }] });
    if (v <= -25) out.push({ cause: `quarrel:${k}`, facts: { bond: v }, sky: 'quake', region: a.region, weight: 5, title: { zh: `${a.title.zh}和${b.title.zh}合不来`, en: `${a.title.en} and ${b.title.en} cannot settle` }, story: { zh: `它们的原质相克，${place(p, a.region).zh}整夜震动。需要一个会「安抚」的邻居。`, en: `Their essences clash and ${place(p, a.region).en} shakes all night. It needs a neighbour that mends.` }, wish: { is: 'power_in', power: 'mend', region: a.region }, met: [{ do: 'bond', a: a.id, b: b.id, by: 60 }, { do: 'essence', element: 'moon', n: 1 }, { do: 'essence', element: 'echo', n: 1 }], missed: [{ do: 'stir', who: b.id }, { do: 'mutate', who: a.id, tier: 0 }] });
  }
  const empty = p.regions.filter((r) => !xs.some((b) => b.region === r.id));
  if (empty.length && xs.length) { const r = some(empty, 'empty'), e = some(r.leans, 'lack'); out.push({ cause: `empty:${r.id}`, facts: { region: r.id }, sky: 'starfall', region: r.id, weight: 2.5, title: { zh: `星星落进${r.name.zh}`, en: `Stars fall into ${r.name.en}` }, story: { zh: `那里还没有任何生命。带着${ELEMENT[e].name.zh}的谁能在那里落脚，就能接住它们。`, en: `Nothing lives there yet. Whatever settles there carrying ${ELEMENT[e].name.en} will catch them.` }, wish: { is: 'element_in', element: e, region: r.id }, met: [{ do: 'essence', element: e, n: 1 }, { do: 'essence', element: some(ELEMENTS as unknown as Element[], 'star'), n: 1 }, { do: 'mark', region: r.id, mark: 'flowerbed' }], missed: [{ do: 'mark', region: r.id, mark: 'crater' }] }); }
  if (xs.length >= 2) { const n = Math.min(5, xs.filter((b) => b.kind === 'life' && b.comfort >= 70).length + 1), els = [some(ELEMENTS as unknown as Element[], 'guest1'), some(ELEMENTS as unknown as Element[], 'guest2')]; out.push({ cause: 'comet', facts: { thriving: n }, sky: 'comet', region: region.id, weight: 1.6, title: { zh: '一颗彗星放慢了速度', en: 'A comet slows down' }, story: { zh: `上面坐着谁。如果看见有 ${n} 个生命过得很好，它会留下来。`, en: `Someone is riding it. If they see ${n} lives thriving here, they will stay.` }, wish: { is: 'thriving', count: n }, met: [{ do: 'visitor', elements: els }], missed: [{ do: 'essence', element: els[0], n: 1 }] }); }
  return out.filter((x) => !busy.has(x.cause) && !holds(p, x.wish));
}
function apply(t: Turn, effects: Effect[], e: SkyEvent, roll: Roll): string[] {
  const { p } = t, did: string[] = [];
  effects.forEach((x, i) => {
    if (x.do === 'essence') { let n = 0; for (let k = 0; k < x.n; k++) if (gain(t, x.element, 'sky', `sky:${e.id}:${i}:${k}`)) n++; if (n) did.push(`essence:${x.element}:${n}`); }
    if (x.do === 'climate') { p.climate[x.axis] = clamp(Math.round((p.climate[x.axis] + x.by) * 10) / 10, 0, 100); did.push(`climate:${x.axis}:${x.by}`); }
    if (x.do === 'mark') { p.marks = [...p.marks.filter((m) => m.region !== x.region || m.mark !== x.mark), { region: x.region, mark: x.mark, at: t.now }].slice(-12); did.push(`mark:${x.mark}:${x.region}`); }
    if (x.do === 'bond') { const k = bondKey(x.a, x.b); p.bonds[k] = clamp((p.bonds[k] ?? 0) + x.by, -100, 100); did.push(`bond:${x.by}`); }
    if (x.do === 'mutate') { const b = p.beings.find((y) => y.id === x.who); const list = MUTATIONS.filter((m) => MUTATION[m].tier === x.tier && !b?.genome.mutations.includes(m)); if (b && list.length) { const m = pick(roll(`fx:${i}`), list); mutate(b.genome, m, int32(roll(`fxs:${i}`))); b.key = traitKey(b.genome); t.touch(b); did.push(`mutate:${b.id}:${m}`); } }
    if (x.do === 'stir') { const b = p.beings.find((y) => y.id === x.who), to = b && p.regions.filter((r) => r.id !== b.region); if (b && to?.length) { b.region = pick(roll(`mv:${i}`), to).id; t.touch(b); did.push(`moved:${b.id}:${b.region}`); } }
    if (x.do === 'visitor') { const born = conceive('life', x.elements, { concept: '', traits: ['wandering'] }, (l) => roll(`v:${l}`), false), b = settleIn(t, born.genome, { rarity: born.rarity, title: coin(born.genome), story: blurb(born.genome), region: e.region, origin: 'visitor', parents: [], label: `visitor:${e.id}`, roll: (l) => roll(`v:${l}`) }); did.push(`visitor:${b.id}`); }
  });
  return did;
}
/** Did anything just come true, or run out of time? */
export function judge(t: Turn): SkyEvent[] {
  const done: SkyEvent[] = [];
  for (const e of t.p.events) {
    if (e.status !== 'open') continue;
    const met = holds(t.p, e.wish); if (!met && e.deadline > t.now) continue;
    e.status = met ? 'met' : 'passed'; e.closed_at = t.now; e.result = apply(t, met ? e.met : e.missed, e, rolls(t.p.seed, t.p.skies++, `${t.p.rule}:sky`));
    t.fact(met ? 'sky_met' : 'sky_passed', [e.id, ...e.result.filter((r) => /^(mutate|visitor|moved):/.test(r)).map((r) => r.split(':')[1])], { title: e.title, cause: e.cause, result: e.result, author: e.author }); done.push(e);
  }
  return done;
}
export function openSky(t: Turn): SkyEvent | null {
  const { p, now } = t; if (p.kind === 'arena' || p.events.filter((e) => e.status === 'open').length >= RULES.maxOpenEvents) return null;
  const index = p.skies++, roll = rolls(p.seed, index, `${p.rule}:sky`), list = brewing(p, roll); p.next_event_at = now + RULES.eventGapMs + Math.floor(roll('gap') * RULES.eventGapMs * 2); t.changed = true;
  if (!list.length) return null;
  const { weight: _w, ...s } = weighted(roll('which'), list.map((x) => [x, x.weight] as const)), e: SkyEvent = { ...s, id: rollId(p.seed, p.id, `event:${index}`), status: 'open', author: 'world', opened_at: now, deadline: now + RULES.eventMs, closed_at: null, result: [] };
  p.events.push(e); t.fact('sky_opened', [e.id], { title: e.title, cause: e.cause, region: e.region }); return e;
}
/** An event written by whoever plays. They choose the scene and the wish; the engine alone decides what it is worth. */
export function propose(t: Turn, i: EventInput): SkyEvent {
  const { p, now } = t, r = regionOf(p, i.region_id), w = i.wish;
  if (p.kind === 'arena') refuse('arena_only');
  if (p.events.some((e) => e.status === 'open' && e.author === 'agent') || p.events.filter((e) => e.status === 'open').length >= RULES.maxOpenEvents) refuse('sky_full', { n: RULES.maxOpenEvents });
  if (w.is === 'close') { beingOf(p, w.a); beingOf(p, w.b); if (w.a === w.b) refuse('invalid', { detail: 'wish' }); }
  if (w.is === 'power_in' || w.is === 'element_in') regionOf(p, w.region);
  if (holds(p, w)) refuse('wish_true');
  pay(t, RULES.cost.propose);
  const index = p.skies++, hard = w.is === 'above' || w.is === 'below' ? Math.abs(p.climate[w.axis] - w.value) >= 12 : w.is === 'thriving' ? w.count >= 3 : w.is === 'close';
  const e: SkyEvent = { id: rollId(p.seed, p.id, `event:${index}`), cause: 'written', facts: {}, sky: i.sky, region: r.id, title: { zh: i.title, en: i.title }, story: { zh: i.story, en: i.story }, wish: w, met: [{ do: 'essence', element: r.leans[0], n: hard ? 2 : 1 }, { do: 'mark', region: r.id, mark: 'totem' }], missed: [], status: 'open', author: 'agent', opened_at: now, deadline: now + RULES.eventMs, closed_at: null, result: [] };
  p.events.push(e); t.fact('sky_opened', [e.id], { title: e.title, cause: 'written', region: r.id }); return e;
}

// ── Time ────────────────────────────────────────────────────────────────────────────────────────
/** Bring a planet up to now. Long absences are gentle: weather settles, a little fruit waits, nobody is lost. */
export function settle(t: Turn): void {
  const { p, now } = t; if (p.kind === 'arena') return ripen(t);
  const r = recover(p.energy, p.energy_at, now); p.energy = r.energy; p.energy_at = r.at;
  const dt = now - p.climate_at; if (dt > 5_000) { ease(p, 1 - Math.exp(-dt / RULES.climateMs)); p.climate_at = now; feel(t); }
  ripen(t);
  judge(t);
}
function ripen(t: Turn): void {
  const { p, now } = t;
  for (const b of awake(p)) for (let n = 0; b.fruit_at !== null && b.fruit_at <= now; n++) {
    const u = n < 3 ? gain(t, b.genome.elements[n % b.genome.elements.length], b.id, `fruit:${b.id}:${b.fruit_at}`) : null; if (u) t.fact('fruit', [b.id], { element: u.element });
    b.fruit_at = n >= 2 || !u ? now + RULES.fruitMs : b.fruit_at + RULES.fruitMs; t.touch(b);
  }
}
/** What the world does by itself, about once a minute while someone is around or in charge. */
export function tick(t: Turn): SkyEvent | null {
  const { p, now } = t; settle(t); if (p.kind === 'arena') return null;
  const roll = rolls(p.seed, p.skies++, `${p.rule}:tick`), xs = awake(p).filter((b) => b.kind === 'life'); p.ticked_at = now;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const a = xs[i], b = xs[j], k = bondKey(a.id, b.id); if (a.region !== b.region) { if (p.bonds[k] && roll(`fade:${k}`) < 0.1) p.bonds[k] -= Math.sign(p.bonds[k]); continue; }
    const near = tension([a.genome.elements[0], b.genome.elements[0]]), kin = a.parents.includes(b.id) || b.parents.includes(a.id), help = xs.some((x) => x.region === a.region && x.genome.powers.includes('pollinate')), calm = xs.some((x) => x.region === a.region && x.genome.powers.includes('mend'));
    let by = near === 'pure' ? 2 : near === 'harmony' ? 2 : near === 'mix' ? 1 : -2; if (kin) by += 1; if (by > 0 && help) by += 1; if (by < 0 && calm) by = 1;
    p.bonds[k] = clamp((p.bonds[k] ?? 0) + by, -60, 100);
  }
  for (const b of xs) if (b.genome.powers.includes('wander') && roll(`go:${b.id}`) < 0.06) { const to = p.regions.filter((r) => r.id !== b.region); b.region = pick(roll(`to:${b.id}`), to).id; t.touch(b); t.fact('moved', [b.id], { title: b.title, region: b.region }); }
  // Someone who has been dreaming comes home when there is room.
  if (awake(p).length < RULES.capacity) { const d = p.beings.find((b) => b.status === 'dreaming'); if (d) { d.status = 'awake'; t.touch(d); t.fact('returned', [d.id], { title: d.title }); } }
  judge(t);
  return now >= p.next_event_at ? openSky(t) : null;
}

// ── Lives that cross between planets ────────────────────────────────────────────────────────────
/** Two parents, one child: body from one, crown from the other, colours from both, and a mutation of its own. */
/** `wish` is what the two sides said they wanted: it colours how the child looks and moves, and picks among powers the parents already carry. */
export function cross(a: Genome, b: Genome, roll: Roll, native?: Element, heir = false, wish = ''): Birth {
  const said = listen(wish), hoped = powersIn(wish);
  const seed = int32(roll('body')), [m, o] = heir || roll('mother') < 0.5 ? [a, b] : [b, a], els = [...new Set([m.elements[0], o.elements[0], ...(native ? [native] : [m.elements[1] ?? o.elements[1] ?? m.elements[0]])])].slice(0, 3), rarity = rarityOf(roll('rarity'));
  const trunk = m.parts.slice(0, Math.max(2, Math.ceil(m.parts.length * 0.6))), limbs = o.parts.filter((x, i) => i > 0 && x.on <= 0).slice(0, 4), body = [...trunk, ...limbs.map((x) => ({ ...x, on: 0 }))];
  const carried = new Set(els.flatMap((e) => POWER_OF[e])), powers = [...new Set([...hoped, ...m.powers, ...o.powers])].filter((x) => carried.has(x)).slice(0, 2);
  const g: Genome = { v: 1, kind: 'life', elements: els, form: m.kind === 'life' ? m.form : pick(roll('form'), FORMS), ...(m.kind === 'life' && m.breed ? { breed: m.breed } : {}), skin: said.skins[0] ?? (roll('skin') < 0.6 ? m.skin : o.skin), motion: said.motions[0] ?? (roll('motion') < 0.5 ? m.motion : o.motion), aura: said.auras[0] ?? (o.aura !== 'none' ? o.aura : m.aura), stature: clamp(Math.round((m.stature + o.stature) / 2), 1, 3), parts: fit(body), palette: [m.palette[0], o.palette[0], native ? ELEMENT[native].bright : o.palette[2]], powers: powers.length ? powers : [POWER_OF[els[0]][0]], strength: 1 + rank(rarity) * 0.25, traits: [...new Set([...said.traits.slice(0, 2), ...m.traits.slice(0, 2), ...o.traits.slice(0, 2)])].slice(0, 6), mutations: [], seed, generation: Math.max(a.generation, b.generation) + 1, stage: 1 };
  for (const [n, x] of mutationsFor(rarity === 'common' ? 'uncommon' : rarity, false, [], roll).entries()) mutate(g, x, seed + n);
  return { genome: g, rarity, notes: [] };
}
/** An egg only becomes someone where it hatches: the ground it lands on is its other parent. */
export function hatch(t: Turn, parent: { id: string; genome: Genome }, egg: { id: string; seed: string }): Being {
  const { p } = t, roll = rolls(egg.seed, 1, p.rule), native = BIOME[p.biome].native, r = pick(roll('place'), p.regions), ground: Genome = { ...parent.genome, elements: [r.leans[0], native], form: pick(roll('groundform'), FORMS), parts: sketch(pick(roll('groundform'), FORMS), [r.leans[0], native], int32(roll('ground'))), palette: paletteOf([r.leans[0], native]), skin: pick(roll('groundskin'), SKIN_OF[r.leans[0]]), powers: POWER_OF[r.leans[0]].slice(0, 2), generation: 0 };
  const born = cross(parent.genome, ground, roll, native, true), b = settleIn(t, born.genome, { rarity: born.rarity, title: coin(born.genome), story: blurb(born.genome), region: r.id, origin: 'egg', parents: [parent.id], label: `egg:${egg.id}`, roll });
  t.fact('hatched', [b.id], { title: b.title, region: b.region, elements: b.genome.elements, rarity: b.rarity }); breathe(t); return b;
}
/** When two planets meet, both take home the same child. */
export function twin(t: Turn, born: Birth, title: Text, parents: string[], label: string, roll: Roll): Being {
  const b = settleIn(t, structuredClone(born.genome), { rarity: born.rarity, title, story: blurb(born.genome), region: homeFor(t.p, born.genome.elements, roll), origin: 'twin', parents, label, roll });
  t.fact('twin', [b.id], { title: b.title, region: b.region, elements: b.genome.elements, rarity: b.rarity }); breathe(t); return b;
}
