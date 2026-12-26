import type { Element, Text } from './elements.ts';
import { MAX_PARTS, fit, hexToHsl, hslToHex, blend, type Form, type Genome, type ObjectForm, type Part } from './genome.ts';
import { breedOf, shape, tidy, type Breed, type Shape3 } from './breeds.ts';
import { sketch, mulberry, type P } from './sketch.ts';

/** What a wish says about dress: things worn, things carried, and the colours of each. */
export type Prop = 'hat' | 'wizard_hat' | 'crown' | 'scarf' | 'glasses' | 'bow' | 'balloon' | 'house' | 'umbrella' | 'horns' | 'bell' | 'lighthouse' | 'teapot' | 'village';
export type Stuff = 'ice' | 'crystal' | 'flower' | 'fire' | 'wood' | 'star' | 'gold';
export interface Worn { /** On its back, not round its neck. */ carried?: boolean; prop: Prop; stuff: Stuff | null; hue: string | null }
export interface Borne { form: Form; breed: string | null; hue: string | null; /** Exactly one was asked for. */ one: boolean; on: 'head' | 'back' | 'tail' }
/** Words about its own limbs: how many, how big, how round. 1 means nothing was said. */
export interface Build { legs: number; spidery: boolean; wings: number; tail: number; striped: boolean; girth: number }
export interface Dress { worn: Worn[]; borne: Borne[]; build?: Build; /** A colour was asked for, so it goes over the coat the animal usually wears. */ coat?: boolean; eyes: string | null; mood: 'sleepy' | 'cross' | null }

const PROPS: [Prop, RegExp][] = [
  ['wizard_hat', /(?:巫师|魔法|女巫|尖顶?|派对|生日|圣诞)帽|\b(?:wizard|witch|party|pointed|pointy|santa|birthday)(?:'s)? hats?\b/gi], ['hat', /[小高大]?(?:礼|草|睡|毡)?帽子?|\b(?:top |bowler |straw |cowboy )?hats?\b|\bberets?\b|\bbeanies?\b|\bfedoras?\b/gi],
  ['crown', /[王皇桂]冠|(?<=花|花朵|冰|冰柱|晶|火|火焰|叶子?|金|的)冠|冠冕|头冠|\b(?:crowns?|tiaras?|wreaths?|diadems?)\b/gi], ['scarf', /围巾|领巾|围脖|项圈|\bscar(?:f|ves)\b|\bcollars?\b/gi], ['glasses', /(?:太阳)?眼镜(?!蛇)|墨镜|\b(?:sun)?glasses\b|\bspectacles\b|\bgoggles\b/gi],
  ['bell', /铃铛|铃(?!兰)|钟(?!情|头|声|乳)|\bbells?\b(?! ?flower| pepper)/gi], ['lighthouse', /灯塔|\b(?:lighthouses?|towers?)\b/gi], ['teapot', /(?<=[背驮顶戴拿抱][着了]?[^，。]{0,6})茶壶|茶壶(?=[里中内])|(?<=\b(?:carr(?:y|ies|ying)|with|has|having|wearing|holding|in|inside) (?:\w+ ){0,3})(?:teapots?|kettles?)\b/gi],
  ['bow', /蝴蝶结|领结|\bbow ?ties?\b|\bbows?\b|\bribbons?\b/gi], ['balloon', /气球|\bballoons?\b/gi], ['house', /房子|小屋|屋子|木屋|城堡|\b(?:houses?|huts?|cottages?|castles?)\b/gi], ['village', /村庄|村子|小村|城市|小镇|\b(?:villages?|cit(?:y|ies)|towns?)\b/gi], ['umbrella', /雨伞|阳伞|小伞|\b(?:umbrellas?|parasols?)\b/gi], ['horns', /[鹿犄牛羊]角|(?<!独)角(?!落|色|度)|\b(?:antlers?|horns)\b/gi],
];
const STUFF: [Stuff, string, string][] = [['ice', '冰柱|冰晶|冰|霜', 'icicles?|ice|frost|frozen'], ['crystal', '水晶|晶体|钻石|玻璃', 'crystals?|diamonds?|glass|quartz'], ['flower', '鲜花|花朵|花', 'flowers?|roses?|floral|blossoms?|dais(?:y|ies)'], ['fire', '火焰|火', 'fire|flames?|fiery|burning'], ['wood', '树枝|荆棘|木头|叶子|树叶', 'twigs?|thorns?|branch(?:es)?|wood(?:en)?|lea(?:f|ves)|vines?'], ['star', '星星|星光|星', 'stars?|starlight'], ['gold', '黄金|金', 'gold(?:en)?']];
const STUFF_HUE: Record<Stuff, string> = { ice: '#bfeaff', crystal: '#9fe0ff', flower: '#f58ab8', fire: '#ff8a2a', wood: '#7a5136', star: '#ffe48a', gold: '#f0c040' };
export const HUES: [string, RegExp][] = [
  ['#dd3330', /[鲜深大朱火]?红色?|赤色?|绯|\b(?:red|crimson|scarlet|ruby)\b/gi], ['#f0852c', /橙色?|橘(?:黄|红)?色?|\b(?:orange|ginger|amber)\b/gi], ['#f4cc3c', /黄色?(?!昏|金)|\byellow\b/gi], ['#ecb934', /黄金色?|金色|金黄色?|金(?!属|鱼|星|字)|\bgold(?:en)?\b/gi], ['#48ae4c', /[翠草墨嫩碧深浅]?绿色?(?!洲)|翡翠|\b(?:green|emerald|jade)\b/gi], ['#2fb8b0', /青色|碧色|\b(?:teal|turquoise|cyan)\b/gi],
  ['#2f72e0', /[天海湛深浅宝]?蓝色?|\b(?:blue|azure|sapphire|navy|indigo)\b/gi], ['#8c46da', /[深浅]?紫色?|\b(?:purple|violet|lavender|lilac|magenta)\b/gi], ['#f27fb6', /粉红色?|粉色|粉(?=[嫩的])|\bpink\b/gi], ['#eceaf4', /[雪纯洁银]?白色?(?!天|日|昼)|\b(?:white|snowy|ivory|pale)\b/gi], ['#1a171f', /[漆乌]?黑色?(?!暗|夜)|\b(?:black|ebony|inky)\b/gi], ['#8b90a2', /灰色?(?!烬|尘)|\bgr[ae]y\b/gi], ['#8a5a36', /[棕褐]色?|咖啡色|\b(?:brown|chestnut|chocolate|tan)\b/gi], ['#b9c4d6', /银色?(?!河|白)|\bsilver(?:y)?\b/gi],
];
const EYES = /眼睛?|双眼|双眸|眸子?|\beye[sd]?\b/gi;
const SLEEPY = /困|瞌睡|睡|懒|慵懒|\b(?:sleep(?:y|ing)?|drowsy|lazy|tired|dozing|dreamy)\b/i, CROSS = /暴躁|生气|愤怒|凶|坏脾气|气鼓鼓|\b(?:grumpy|angry|cross|fierce|furious|grouchy|mean|evil)\b/i;
const HEAD = /头[顶上]|顶[着在]|\bon (?:its|his|her|their|the|top of its) heads?\b|\bheads?\b/i;

const TAIL = /\b(?:on|from|at) (?:the (?:tip|end) of )?(?:its|his|her|their|the)? ?tail\b|尾巴?[上尖末]/i;
const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const SMALL = 'tiny|small|little|mini|miniature|stubby', LARGE = 'big|huge|giant|enormous|large|massive';
export function buildOf(text: string): Build {
  const n = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)[ -](?:[a-z]+ ){0,2}leg(?:s|ged)\b|(\d{1,2}|[一两二三四五六七八九十])[条只根][^，。]{0,3}[腿脚]/i.exec(text), said = n ? n[1] ?? n[2] : '', has = (re: string) => new RegExp(re, 'i').test(text);
  const sized = (en: string, zh: string) => (has(`\\b(?:${SMALL}) (?:[a-z]+ ){0,2}${en}\\b|(?:小|迷你|短)[^，。]{0,2}${zh}`) ? 0.5 : has(`\\b(?:${LARGE}) (?:[a-z]+ ){0,2}${en}\\b|(?:大|巨)[^，。]{0,2}${zh}`) ? 1.35 : 1);
  return { legs: Math.min(12, said ? COUNT[said.toLowerCase()] ?? Number(said) : 0), spidery: has('spider legs?|spidery|蜘蛛[的似一样]{0,2}[腿脚]'), wings: sized('wings?', '[翅翼]'), tail: has('\\blong (?:[a-z]+ ){0,2}tail|长长?的?[^，。]{0,3}尾') ? 1.35 : sized('tail', '尾'), striped: has('striped (?:[a-z]+ )?tail|条纹[^，。]{0,2}尾|尾巴?[^，。]{0,4}条纹'), girth: has('\\b(?:fat|chubby|plump|round|tubby|chonky)\\b|胖|圆滚|圆乎|肥') ? 1.22 : has('\\b(?:thin|slim|skinny|slender)\\b|瘦|细长') ? 0.84 : 1 };
}
export interface Said { form: Form; breed: string | null; at: number; end: number }
interface Mark { at: number; end: number }
const over = (a: Mark, c: Mark) => a.at < c.end && c.at < a.end, all = <T>(text: string, table: readonly (readonly [T, RegExp])[]) => table.flatMap(([v, re]) => [...text.matchAll(re)].map((m) => ({ v, at: m.index, end: m.index + m[0].length })));
/** Longest reading wins: a sea horse is not a horse, a bow tie is not a bow. */
const longest = <T extends Mark>(xs: T[]): T[] => xs.filter((x, i) => !xs.some((y, j) => j !== i && over(x, y) && (y.end - y.at > x.end - x.at || (y.end - y.at === x.end - x.at && j < i))));

/** What is worn, and which words that uses up, so “a crown of icicles” is a crown and not a glacier. */
export function props(text: string): { worn: (Worn & Mark)[]; used: Mark[] } {
  const worn: (Worn & Mark)[] = [], used: Mark[] = [];
  for (const h of longest(all(text, PROPS))) {
    const before = text.slice(0, h.at), after = text.slice(h.end); let stuff: Stuff | null = null, from = h.at, to = h.end;
    for (const [s, zh, en] of STUFF) { const a = before.match(new RegExp(`(?:${zh})(?:做成的|做的|编的|制的|的)?$|\\b(?:${en})[ -]+$`, 'i')), c = after.match(new RegExp(`^\\s+(?:made\\s+)?(?:out\\s+)?of\\s+(?:\\w+\\s+)?(?:${en})\\b`, 'i')); if (a) { stuff = s; from = h.at - a[0].length; break; } if (c) { stuff = s; to = h.end + c[0].length; break; } }
    used.push({ at: from, end: to }); worn.push({ prop: h.v, stuff, hue: null, at: h.at, end: h.end });
  }
  return { worn, used };
}
/** Where a named thing goes on the body, and whether one was asked for or several. */
export function placed(text: string, o: Said): Borne {
  const before = text.slice(Math.max(0, o.at - 26), o.at), near = text.slice(Math.max(0, o.at - 8), o.end + 26);
  return { form: o.form, breed: o.breed, hue: null, one: /(?:[一1][只朵颗棵盏座个条株]?[^，。、]{0,5}|\b(?:an?|one|single|its own)\s+(?:[\w-]+\s+){0,2})$/i.test(before) && !/s$/i.test(text.slice(o.at, o.end)), on: HEAD.test(near) ? 'head' : TAIL.test(near) ? 'tail' : 'back' };
}
/** Sort the colours of a sentence onto the nouns they stand in front of. `main` is what the wish is about; everything unclaimed belongs to it. */
export function dressing(text: string, main: Said | null, others: Said[]): Dress & { dye: string[] } {
  const { worn, used } = props(text), borne = others.filter((o) => !used.some((u) => over(u, o))).map((o): Borne & Mark => ({ ...placed(text, o), at: o.at, end: o.end }));
  let eyes: string | null = null; const dye: string[] = [], eye = [...text.matchAll(EYES)].map((m) => ({ at: m.index, end: m.index + m[0].length }));
  const nouns: { m: Mark; take: (hex: string) => void }[] = [...worn.map((w) => ({ m: w, take: (x: string) => { w.hue ??= x; } })), ...borne.map((o) => ({ m: o, take: (x: string) => { o.hue ??= x; } })), ...eye.map((m) => ({ m, take: (x: string) => { eyes ??= x; } })), ...(main ? [{ m: main as Mark, take: (x: string) => { dye.push(x); } }] : [])];
  for (const c of longest(all(text, HUES))) {
    if (used.some((u) => over(u, c)) && worn.some((w) => w.stuff === 'gold')) continue;
    const inside = nouns.find((n) => over(n.m, c)), next = nouns.filter((n) => n.m.at >= c.end).sort((a, d) => a.m.at - d.m.at)[0], clear = next && next.m.at - c.end < 18 && !/[，。；,.;]/.test(text.slice(c.end, next.m.at));
    if (inside) inside.take(c.v); else if (clear) next.take(c.v); else dye.push(c.v);
  }
  return { worn: worn.map(({ prop, stuff, hue, at, end }) => ({ prop, stuff, hue, ...(BURDEN[prop] ? { carried: /背|驮|\b(?:carr(?:y|ies|ying)|back|shell)\b/i.test(text.slice(Math.max(0, at - 24), end + 16)) } : {}) })), coat: dye.length > 0, borne: borne.map(({ at: _a, end: _e, ...o }) => o), eyes, build: buildOf(text), mood: SLEEPY.test(text) ? 'sleepy' : CROSS.test(text) ? 'cross' : null, dye: [...new Set(dye)].slice(0, 2) };
}

const LEAFY: Partial<Record<Form | ObjectForm, true>> = { tree: true, bloom: true, choir: true };
/** A colour asked for by name is the colour it gets. Its essences keep the light it gives off. */
export function dyed(base: Genome['palette'], dye: string[], form: Form | ObjectForm, natural?: string): Genome['palette'] {
  if (!dye.length) return natural ? [blend(natural, base[0], 0.16), base[1], base[2]] : base;
  const [h, s, l] = hexToHsl(dye[0]), grey = s < 0.2, other = dye[1] ?? hslToHex(h + (grey ? 0 : l > 0.5 ? -14 : 14), grey ? s : Math.min(0.95, s * 0.95), l > 0.62 ? l - 0.16 : l + 0.15), light = blend(base[2], hslToHex(h, grey ? 0.12 : 0.9, 0.78), 0.4);
  return LEAFY[form] ? [base[0], dye[0], dye[1] ?? light] : [dye[0], other, light];
}

const CREAM = '#f3e6d0', INK = '#241f30';
function thing(spot: Shape3['back'], o: Borne, first: number, r: () => number, tall: boolean): P[] {
  const k = Math.min(1.5, Math.max(0.62, spot.w)) * (o.on === 'head' ? 1.15 : 1), solo = o.one || o.on !== 'back', many = solo ? 1 : tall ? 4 : 3, n = (a: number, c: number) => a + r() * (c - a);
  const root = (p: P): P => (solo ? { ...p, on: spot.on, at: spot.at, turn: spot.turn ?? 0, tilt: spot.tilt ?? 0, count: 1 } : tall ? { ...p, on: spot.on, at: Math.min(0.9, spot.at), turn: spot.turn ?? 0, tilt: 48, count: many } : { ...p, on: spot.on, at: Math.max(0.16, spot.at - 0.26), turn: spot.turn ?? 0, tilt: 4, count: many, along: true });
  const big = solo ? 1.35 : 0.95, hue = (d: string) => o.hue ?? d;
  switch (o.form) {
    case 'choir': return [root({ shape: 'trunk', size: 0.72 * k * big, stretch: 2, curl: n(-0.2, 0.2), color: CREAM }), { shape: 'bell', on: first, at: 0.86, tilt: 90, size: 1.05 * k * big, stretch: 0.72, color: hue('#e0402f'), glow: 0.12 }, { shape: 'orb', on: first + 1, count: solo ? 7 : 4, at: 0.45, tilt: 0, size: 0.2 * k * big, stretch: 0.4, color: CREAM, glow: 0.1 }];
    case 'tree': return [root({ shape: 'trunk', size: 0.8 * k * big, stretch: 2.8, curl: n(-0.15, 0.15), color: '#6b4630' }), { shape: 'leaf', on: first, count: solo ? 10 : 7, at: 0.94, tilt: 30, size: 0.95 * k * big, stretch: 1.4, curl: 0.3, color: hue('#4fae4a'), glow: 0.06 }, { shape: 'orb', on: first, count: 1, at: 0.98, tilt: 88, size: 0.95 * k * big, stretch: 0.85, color: hue('#5fbd55') }];
    case 'bloom': return [root({ shape: 'tendril', size: 0.95 * k * big, stretch: 3.6, color: '#4e9a48' }), { shape: 'petal', on: first, count: 8, at: 0.98, tilt: 26, size: 0.66 * k * big, stretch: 1.3, curl: -0.2, color: hue('#f58ab8'), glow: 0.12 }, { shape: 'orb', on: first, at: 1, tilt: 90, size: 0.34 * k * big, color: '#ffd45e', glow: 0.4 }];
    case 'spire': return [root({ shape: 'shard', size: 0.95 * k * big, stretch: 2.6, color: hue('#9fe0ff'), glow: 0.3 }), { shape: 'shard', on: first, count: 3, at: 0.08, tilt: 42, size: 0.6 * k * big, stretch: 2.2, color: hue('#9fe0ff'), glow: 0.25 }];
    case 'wisp': return o.breed === 'star' || o.breed === null && !solo ? [root({ shape: 'tendril', size: 0.9 * k, stretch: 5, curl: 0.2, tint: 0 }), { shape: 'lantern', on: first, at: 1, tilt: 88, size: 0.34 * k * big, color: hue('#ffe48a'), glow: 1 }]
      : [root({ shape: 'orb', size: 0.32 * k * big, stretch: 0.5, color: INK }), { shape: 'lantern', on: first, at: 0.9, tilt: 88, size: 0.54 * k * big, stretch: 1.15, color: hue('#ffc65a'), glow: 1 }, { shape: 'orb', on: first + 1, at: 0.94, tilt: 88, size: 0.3 * k * big, stretch: 0.45, color: INK }];
    default: break;
  }
  const wings = o.form === 'moth' && (o.breed === null || ['moth', 'butterfly', 'dragonfly', 'bee'].includes(o.breed));
  if (wings) { const c = o.hue ? { color: o.hue } : { tint: 2 as const }, on = tall ? { on: 0, at: 0.62, turn: 128 } : { on: 0, at: 0.6, turn: 46 }; return [{ shape: 'wing', count: 2, tilt: tall ? 20 : -6, size: 2.1, stretch: 1.15, glow: 0.2, ...c, ...on }, { shape: 'wing', count: 2, tilt: -34, size: 1.5, stretch: 1.25, glow: 0.2, tint: 1, ...on, at: 0.42 }]; }
  // Another creature named in the wish rides along, small, with a face of its own.
  return [{ ...root({ shape: 'orb', size: 0.72 * k * (solo ? 1.1 : 0.8), stretch: 1.05, ...(o.hue ? { color: o.hue } : { tint: 1 as const }) }) }, { shape: 'orb', on: first, at: 0.92, tilt: 86, size: 0.6 * k, ...(o.hue ? { color: o.hue } : { tint: 1 as const }) }, { shape: 'eye', on: first + 1, count: 2, at: 0.6, turn: 34, tilt: 6, size: 0.19 * k, tint: 2, glow: 0.4 }, { shape: o.form === 'moth' ? 'leaf' : 'horn', on: o.form === 'moth' ? first : first + 1, count: 2, at: o.form === 'moth' ? 0.6 : 0.8, turn: 62, tilt: o.form === 'moth' ? -40 : 40, size: 0.34 * k, stretch: 1.3, ...(o.hue ? { color: o.hue } : { tint: 1 as const }) }];
}
const BURDEN: Partial<Record<Prop, true>> = { bell: true, lighthouse: true, teapot: true };
function garment(s: Shape3, w: Worn, first: number): P[] {
  const h = { on: s.head.on, at: s.head.at, turn: s.head.turn ?? 0, tilt: s.head.tilt ?? 0 }, k = Math.max(0.42, s.head.w), hue = (d: string) => w.hue ?? (w.stuff ? STUFF_HUE[w.stuff] : d);
  switch (w.prop) {
    case 'hat': return [{ shape: 'orb', ...h, size: 0.62 * k, stretch: 0.25, color: hue(INK) }, { shape: 'trunk', on: first, at: 0.8, tilt: 90, size: 0.72 * k, stretch: 1.15, color: hue(INK) }, { shape: 'ring', on: first + 1, at: 0.2, tilt: 90, size: 0.72 * k, stretch: 5, tint: 2, glow: 0.35 }];
    case 'wizard_hat': return [{ shape: 'orb', ...h, size: 0.66 * k, stretch: 0.25, color: hue('#4a3ab8') }, { shape: 'spire', on: first, at: 0.7, tilt: 90, size: 1.05 * k, stretch: 1.9, curl: 0.12, color: hue('#4a3ab8') }, { shape: 'lantern', on: first + 1, at: 1, tilt: 86, size: 0.2 * k, tint: 2, glow: 1 }];
    case 'crown': { const soft = w.stuff === 'flower' || w.stuff === 'fire'; return [{ shape: 'ring', ...h, size: 0.8 * k, stretch: 5, color: w.stuff === 'flower' ? '#4e9a48' : hue('#f0c040'), glow: 0.15 }, { shape: soft ? 'petal' : w.stuff === 'wood' ? 'horn' : 'shard', on: first, count: soft ? 9 : 7, at: 0.8, tilt: w.stuff === 'flower' ? 34 : 76, size: (soft ? 0.42 : 0.46) * k, stretch: w.stuff === 'flower' ? 1 : 2, color: hue('#f0c040'), glow: w.stuff === 'fire' || w.stuff === 'star' ? 0.8 : 0.25 }]; }
    case 'scarf': return [{ shape: 'orb', on: s.neck.on, at: s.neck.at, tilt: 90, size: 0.74 * s.neck.w, stretch: 0.36, color: hue('#e2453c') }, { shape: 'ribbon', on: first, at: 0.5, turn: s.tall ? 24 : 150, tilt: s.tall ? -58 : 10, size: 1.1 * s.neck.w, stretch: 2.2, curl: -0.3, color: hue('#e2453c') }];
    case 'glasses': { const e = s.parts.find((p) => p.shape === 'eye') ?? { shape: 'eye' as const, on: h.on, at: 0.66, turn: 40, tilt: 20, size: 0.3 * k }; return [{ ...e, shape: 'ring', count: e.count ?? 2, size: (e.size ?? 0.3) * 1.7, stretch: 4, color: hue(INK), glow: 0.05 }]; }
    case 'bow': return [{ shape: 'orb', ...h, size: 0.26 * k, color: hue('#f2508c') }, { shape: 'petal', on: first, count: 2, at: 0.5, turn: 90, tilt: 14, size: 0.62 * k, stretch: 1.05, color: hue('#f2508c') }];
    case 'umbrella': return [{ shape: 'spire', ...h, size: 1.1 * k, stretch: 5, color: INK }, { shape: 'bell', on: first, at: 0.86, tilt: 90, size: 1.9 * k, stretch: 0.62, color: hue('#e2453c'), glow: 0.08 }];
    case 'horns': return [{ shape: 'horn', on: h.on, count: 2, at: Math.min(0.94, h.at), turn: 40, tilt: s.tall && h.at > 0.9 ? 50 : -12, size: 1.1 * k, stretch: 4, curl: 0.4, color: hue(CREAM), glow: w.stuff ? 0.35 : 0.05 }, { shape: w.stuff === 'crystal' || w.stuff === 'ice' ? 'shard' : 'horn', on: first, count: 3, along: true, at: 0.3, turn: 0, tilt: 26, size: 0.42 * k, stretch: 3, color: hue(CREAM), glow: w.stuff ? 0.35 : 0.05 }];
    case 'balloon': return [{ shape: 'tendril', on: s.back.on, at: s.back.at, turn: s.back.turn ?? 0, tilt: s.back.tilt ?? 0, size: 1.7, stretch: 5, color: CREAM }, { shape: 'orb', on: first, at: 1, tilt: 88, size: 1.05, stretch: 1.15, color: hue('#f0463c'), glow: 0.12 }];
    case 'bell': { const at = w.carried ? { on: s.back.on, at: s.back.at, turn: s.back.turn ?? 0, tilt: s.back.tilt ?? 0 } : { on: s.neck.on, at: s.neck.at, turn: s.tall ? 0 : 180, tilt: s.tall ? 4 : 30 }, z = w.carried ? Math.min(1.5, Math.max(0.9, s.back.w)) : Math.max(0.72, s.neck.w); return [{ shape: 'orb', ...at, size: 0.3 * z, color: hue('#f0c040') }, { shape: 'bell', on: first, at: 0.9, tilt: 90, size: 0.95 * z, stretch: 0.95, color: hue('#f0c040'), glow: 0.1 }, { shape: 'orb', on: first, at: 0.5, turn: 90, tilt: 0, size: 0.26 * z, color: INK }]; }
    case 'lighthouse': { const b = Math.min(1.5, Math.max(0.9, s.back.w)); return [{ shape: 'trunk', on: s.back.on, at: s.back.at, turn: s.back.turn ?? 0, tilt: s.back.tilt ?? 0, size: 0.9 * b, stretch: 2.4, color: hue('#f4efe6') }, { shape: 'ring', on: first, count: 3, along: true, at: 0.2, tilt: 90, size: 0.66 * b, stretch: 3, color: '#d8382f' }, { shape: 'lantern', on: first, at: 0.98, tilt: 88, size: 0.52 * b, stretch: 1.1, color: '#ffd76a', glow: 1 }, { shape: 'spire', on: first + 2, at: 0.8, tilt: 88, size: 0.6 * b, stretch: 0.8, color: '#d8382f' }]; }
    case 'teapot': { const b = Math.min(1.5, Math.max(0.9, s.back.w)); return [{ shape: 'orb', on: s.back.on, at: s.back.at, turn: s.back.turn ?? 0, tilt: s.back.tilt ?? 0, size: 1.25 * b, stretch: 0.85, color: hue('#e2604a') }, { shape: 'trunk', on: first, at: 0.5, turn: 90, tilt: 36, size: 0.5 * b, stretch: 2.4, curl: 0.25, color: hue('#e2604a') }, { shape: 'ring', on: first, at: 0.5, turn: -90, tilt: 0, size: 0.8 * b, stretch: 5, color: hue('#e2604a') }, { shape: 'orb', on: first, at: 0.98, tilt: 88, size: 0.3 * b, color: '#f3e6d0' }]; }
    case 'village': { const b = Math.min(1.4, Math.max(0.8, s.back.w)); return [{ shape: 'trunk', on: s.back.on, at: s.tall ? 0.7 : 0.24, turn: s.back.turn ?? 0, tilt: s.tall ? 52 : s.back.tilt ?? 0, count: s.tall ? 6 : 3, along: !s.tall, size: 0.56 * b, stretch: 0.95, color: hue(CREAM) }, { shape: 'spire', on: first, at: 0.8, tilt: 90, size: 0.74 * b, stretch: 0.85, color: '#c9483a' }, { shape: 'lantern', on: first, count: 2, at: 0.5, turn: 90, tilt: 0, size: 0.14 * b, color: '#ffd27a', glow: 1 }]; }
    case 'house': { const b = Math.min(1.4, Math.max(0.8, s.back.w)); return [{ shape: 'trunk', on: s.back.on, at: s.back.at, turn: s.back.turn ?? 0, tilt: s.back.tilt ?? 0, size: 0.86 * b, stretch: 0.9, color: hue(CREAM) }, { shape: 'spire', on: first, at: 0.8, tilt: 90, size: 1.15 * b, stretch: 0.8, color: '#c9483a' }, { shape: 'lantern', on: first, count: 3, at: 0.5, turn: 90, tilt: 0, size: 0.2 * b, color: '#ffd27a', glow: 1 }]; }
  }
}
const FALLBACK: Partial<Record<Form | ObjectForm, number>> = { strider: 0, serpent: 180, moth: 0, whale: 0, crawler: 0 };
const plain = (form: Form | ObjectForm, parts: P[]): Shape3 => { const lying = FALLBACK[form], w = (parts[0]?.size ?? 1) / Math.sqrt(parts[0]?.stretch ?? 1); return lying === undefined ? { parts, tall: true, head: { on: 0, at: 0.98, tilt: 90, w: Math.max(0.6, w * 0.7) }, back: { on: 0, at: 0.8, turn: 180, tilt: 40, w }, neck: { on: 0, at: 0.6, w } } : { parts, head: { on: 0, at: 0.85, turn: lying, tilt: 0, w: 0.7 }, back: { on: 0, at: 0.5, turn: lying, tilt: 0, w }, neck: { on: 0, at: 0.8, w } }; };

/** Put clothes and burdens on a body. What was asked for stays; ornaments of the body itself make room. */
function put(s: Shape3, d: Dress, seed: number, room = MAX_PARTS): P[] {
  const r = mulberry(seed ^ 0x2c1b), own = s.parts.map((p): P => (p.shape === 'eye' ? { ...p, ...(d.mood ? { curl: d.mood === 'sleepy' ? 0.7 : -0.7 } : {}), ...(d.eyes ? { color: d.eyes } : {}) } : p)), extra: ((first: number) => P[])[] = [];
  for (const w of d.worn.slice(0, 2)) { if (w.prop === 'horns' && s.horns) { for (const i of s.horns) if (own[i]) own[i] = { ...own[i], ...(w.stuff === 'crystal' || w.stuff === 'ice' ? { shape: i === s.horns[0] ? 'spire' : 'shard', glow: 0.45 } : {}), ...(w.hue || w.stuff ? { color: w.hue ?? STUFF_HUE[w.stuff!] } : {}) }; continue; } extra.push((f) => garment(s, w, f)); }
  if (d.coat && s.parts[0]?.color) own.forEach((p, i) => { if (p.color === s.parts[0].color) { const { color: _usual, ...bare } = p; own[i] = { ...bare, tint: 0 }; } });
  const tail = own.findIndex((p, i) => i > 0 && p.on === 0 && (p.count ?? 1) === 1 && !p.along && (p.at ?? 0) <= 0.1 && ['tendril', 'drop', 'leaf', 'petal', 'frond', 'ribbon', 'horn'].includes(p.shape)), m = d.build;
  if (m) {
    const legs = own.findIndex((p, i) => i > 0 && p.on === 0 && p.count === 2 && (p.shape === 'trunk' || p.shape === 'horn') && (s.tall ? (p.tilt ?? 0) <= -70 : Math.abs(p.turn ?? 0) >= 100));
    if (m.girth !== 1 && own[0]) own[0] = { ...own[0], size: (own[0].size ?? 1) * m.girth ** 0.5, stretch: (own[0].stretch ?? 1) / m.girth ** 1.2 };
    if (tail > 0 && m.tail !== 1) own[tail] = { ...own[tail], size: (own[tail].size ?? 1) * m.tail, stretch: Math.min(5, (own[tail].stretch ?? 1) * m.tail) };
    if (legs > 0 && s.tall && m.legs > 2) own[legs] = { ...own[legs], shape: 'horn', count: m.legs, at: 0.16, turn: 12, tilt: -8, size: 1.5, stretch: 5.5, curl: -0.95 };
    else if (legs > 0 && !s.tall && m.legs > 4) for (let i = 0; i < Math.min(3, (m.legs - 4) / 2); i++) extra.push(() => [{ ...own[legs], at: [0.48, 0.33, 0.64][i] }]);
    if (tail > 0 && m.striped) extra.push((f) => (tail < f ? [{ shape: 'ring', on: tail, count: 5, along: true, at: 0.12, tilt: 90, size: 0.62 * (own[tail].size ?? 1) / Math.sqrt(own[tail].stretch ?? 1), stretch: 3, tint: 2 }] : []));
  }
  for (const o of d.borne.slice(0, 2)) extra.push((f) => thing(o.on === 'head' ? s.head : o.on === 'tail' && tail > 0 && tail < f ? { on: tail, at: 0.97, turn: 0, tilt: 70, w: 0.7 } : s.back, o, f, r, !!s.tall));
  const need = extra.reduce((n, f) => n + f(0).length, 0), floor = Math.max(s.head.on, s.back.on, s.neck.on) + 2, body = own.slice(0, Math.max(floor, Math.min(own.length, room - need))); for (const f of extra) { const add = f(body.length); if (body.length + add.length <= room) body.push(...add); } return m && m.wings !== 1 ? body.map((p) => (p.shape === 'wing' ? { ...p, size: (p.size ?? 1) * m.wings } : p)) : body;
}
export function embody(form: Form | ObjectForm, breed: Breed | null, els: Element[], seed: number, d: Dress): Part[] { return fit(tidy(put(breed && breed.form === form ? shape(breed, els, seed) : plain(form, sketch(form, els, seed)), d, seed))); }
/** The places on a living body where things can sit. */
function places(g: Genome): Shape3 {
  const kin = breedOf(g.breed), s = kin ? shape(kin, g.elements, g.seed) : null;
  return s && s.parts.slice(0, 4).every((p, i) => g.parts[i]?.shape === p.shape) && Math.max(s.head.on, s.back.on, s.neck.on) < g.parts.length ? { ...s, parts: g.parts } : plain(g.form, g.parts);
}
/** Room for something new. What the wish dressed it in stays; the body's own small ornaments go first, and never a part others stand on. */
export function makeRoom(g: Genome, most: number): Part[] {
  const s = places(g), kin = breedOf(g.breed), usual = kin ? shape(kin, g.elements, g.seed).parts : [], floor = Math.max(s.head.on, s.back.on, s.neck.on) + 2; let parts = g.parts;
  const born = (p: Part) => !p.color && usual.some((u) => u.shape === p.shape && (u.count ?? 1) === p.count && (u.on ?? 0) === p.on);
  while (parts.length > most) {
    const free = parts.map((_, i) => i).filter((i) => i >= floor && parts[i].shape !== 'eye' && !parts.some((p) => p.on === i)), late = [...free].reverse(), out = late.find((i) => born(parts[i])) ?? free.find((i) => !parts[i].color) ?? free.at(-1); if (out === undefined) return parts.slice(0, most);
    parts = parts.filter((_, i) => i !== out).map((p) => (p.on > out ? { ...p, on: p.on - 1 } : p));
  }
  return parts;
}
export const crownOf = (g: Genome) => places(g).head;
/** New growth on a body that already lives: the added parts only, already pointing at the right places. */
export function grown(g: Genome, d: Dress, seed: number): P[] {
  const n = Math.min(g.parts.length, MAX_PARTS - 4); return put({ ...places(g), parts: g.parts.slice(0, n) }, { ...d, eyes: null, mood: null }, seed).slice(n);
}
