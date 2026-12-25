import { ELEMENT, type Element, type Locale, type Text } from './elements.ts';
import { AURAS, FORMS, POWER, clamp, type Aura, type Form, type Genome, type Motion, type ObjectForm, type Power, type Skin, type Trait, TRAITS, OBJECT_FORMS } from './genome.ts';
import { mulberry } from './sketch.ts';
import { BREEDS, breedOf, breedsOf } from './breeds.ts';
import { dressing, props, type Dress, type Said } from './dress.ts';

/** What the free rules can hear in a sentence. Words only suggest looks and leanings; they can never ask for luck or goods. */
export interface Hints { /** Bodies named in the sentence, the one it is about first. */ said: Said[]; forms: Form[]; objects: ObjectForm[]; skins: Skin[]; motions: Motion[]; auras: Aura[]; traits: Trait[] }
/** Words for whole families. Animals with a body of their own are in breeds.ts. */
const FORM_WORDS: [Form, RegExp][] = [
  ['tree', /树|森林|森|林|木|枝|藤|榕|松|柳|竹|\btrees?\b|\boaks?\b|\bwillows?\b|\bvines?\b|\bbranch(?:es)?\b|\bforests?\b|\bwoods\b|\bpines?\b|\bbamboo\b/gi], ['bloom', /[花草]|\b(?:blooms?|gardens?|meadows?|grass(?:es)?|flowerbeds?)\b/gi],
  ['spire', /水晶|晶体|晶簇|晶石|冰柱|冰川|尖塔|石英|\bcrystals?\b|\bquartz\b|\bshards?\b|\bicicles?\b|\bspikes?\b|\bglaciers?\b/gi], ['choir', /珊瑚|苔藓?|群落|合唱|\bcorals?\b|\bmoss(?:es)?\b|\bcolon(?:y|ies)\b|\bchoirs?\b/gi],
  ['wisp', /火焰|火|焰|灯笼?|精灵|灵火|灵魂|\bflames?\b|\bfires?\b|\bwisps?\b|\bspirits?\b|\blamps?\b|\blanterns?\b|\bsouls?\b|\bcandles?\b/gi], ['crawler', /山|岛屿?|\bmountains?\b|\bislands?\b|\bhills?\b/gi], ['whale', /巨鳍|\bsea monsters?\b/gi],
];
/** “Spider legs” and “猫耳朵” name a part, not a second animal. */
const PART_AFTER = /^(?:['’]s)?[ -](?:legs?|feet|paws?|claws?|wings?|ears?|tails?|faces?|heads?|noses?|snouts?|beaks?|tusks?|trunks?|fins?|shells?|fur|skin|stripes?|spots?|teeth|fangs?|bod(?:y|ies)|eyes?)\b|^的?(?:腿|脚|爪|翅膀?|翼|耳朵?|尾巴?|脸|鼻子?|嘴|牙|皮|毛|壳|身|条纹|斑)/i;
/** What a family word grows when no animal was named. */
const USUAL: Partial<Record<Form, string>> = { strider: 'beast', crawler: 'turtle', whale: 'whale', moth: 'bird', medusa: 'jellyfish', serpent: 'snake', shell: 'shell', bloom: 'flower', tree: 'tree' };
const OBJECT_WORDS: [ObjectForm, RegExp][] = [['beacon', /灯塔|灯|塔|beacon|lighthouse|tower|\blamp/i], ['arch', /拱|门|桥|arch|gate|bridge|portal/i], ['bell', /钟|铃|铎|bell|chime|gong/i], ['well', /井|泉|池|盆|well|spring|fountain|pool|basin/i], ['nest', /巢|窝|床|篮|nest|cradle|basket|bed/i], ['obelisk', /碑|柱|石|方尖|镜|钟表|obelisk|monolith|pillar|stone|mirror|clock/i]];
const SKIN_WORDS: [Skin, RegExp][] = [['jelly', /果冻|透明|水做|胶|jelly|gel|slime|watery/i], ['glass', /玻璃|水晶|冰|琉璃|glass|crystal|\bice|quartz/i], ['bark', /树皮|木|藤|bark|wood|root/i], ['stone', /石|岩|陶|stone|rock|clay|granite|marble/i], ['velvet', /绒|毛茸|软|velvet|fur|soft|fluffy|moss/i], ['metal', /机器|robot|android|金属|铜|铁|银|金|机械|metal|brass|iron|silver|gold|copper|mechan|clockwork/i], ['plume', /羽|绒毛|feather|plume|down/i], ['ember', /熔|岩浆|火|烧|炭|lava|magma|molten|ember|burn|coal|fire/i], ['cloud', /云|雾|烟|棉|cloud|mist|fog|smoke|cotton/i], ['scale', /鳞|甲|scale|armou?r|plated/i]];
const MOTION_WORDS: [Motion, RegExp][] = [['pulse', /心跳|呼吸|脉动|跳动|puls|breath|beat|throb/i], ['flutter', /扑|振翅|颤|flutter|flap|quiver|tremb/i], ['orbit', /绕|环绕|旋转|orbit|circl|revolv|spin/i], ['stride', /走|行|踱|walk|stride|step|march|wander/i], ['coil', /盘|缠|蜿蜒|扭|coil|twist|slither|writh/i], ['drift', /漂|浮|飘|悬|drift|float|hover|glid/i], ['sway', /摇|摆|随风|sway|swing|rock/i], ['still', /静止|不动|沉睡|motionless|still|sleep/i]];
const AURA_WORDS: [Aura, RegExp][] = [['sparks', /火花|电|闪|雷|spark|lightning|electric|static|thunder/i], ['petals', /花瓣|落花|petal|blossom/i], ['bubbles', /泡|bubble|foam/i], ['ash', /灰|烟|烬|\bash|smoke|cinder|soot/i], ['snow', /雪|霜|冰|snow|frost|ice/i], ['rings', /波纹|回声|歌|音|钟|echo|ripple|song|sound|\bring|music|hum/i], ['motes', /萤|星|尘|光点|firefl|mote|dust|star|glow|pollen|spore/i]];
const TRAIT_WORDS: [Trait, RegExp][] = [
  ['luminous', /光|亮|灯|萤|星|glow|light|lumin|bright|shin|lantern/i], ['colossal', /巨|大得|庞|山一样|colossal|giant|huge|enormous|mountain|massive|titan/i], ['tiny', /小小|微|迷你|指尖|tiny|small|little|mini|thumb/i], ['winged', /翅|翼|飞|wing|fly|flight/i],
  ['rooted', /根|扎|root|ground/i], ['aquatic', /水|海|潮|鱼|湖|雨|water|sea|ocean|tide|rain|aqua/i], ['conductive', /电|雷|导|闪|electr|lightning|conduct|thunder|charge|static/i], ['singing', /唱|歌|鸣|音|笛|铃|sing|song|hum|music|choir|whistl|chime|bell/i],
  ['armored', /甲|壳|盾|铠|armou?r|shell|shield|plated/i], ['translucent', /透明|半透|玻璃|水晶|transparent|translucent|glass|clear/i], ['many_eyed', /眼|目光|eyes?\b|watchful|seer/i], ['spiral', /螺旋|漩|卷|spiral|swirl|vortex|helix/i],
  ['nocturnal', /夜|月|黑暗|影|梦|night|moon|dark|shadow|dream|nocturn/i], ['gentle', /温柔|安静|轻|善|gentle|quiet|calm|kind|soft|sooth/i], ['fierce', /凶|猛|怒|利|fierce|wild|angry|sharp|predat|savage/i], ['blooming', /花|绽|开|bloom|flower|blossom|petal/i],
  ['frozen', /冰|霜|雪|冻|ice|frost|froz|snow|cold/i], ['molten', /火|熔|岩浆|烧|热|fire|lava|molten|burn|heat|magma/i], ['floating', /浮|悬|飘|漂|float|hover|drift|weightless|levitat/i], ['swarming', /群|成千|无数|蜂|swarm|flock|thousand|many|colony/i],
  ['ancient', /古|老|远古|千年|化石|ancient|old|fossil|eternal|elder/i], ['mirrored', /镜|映|反射|mirror|reflect/i], ['fruiting', /果|种子|结|fruit|seed|berr|nectar|honey/i], ['wandering', /漫游|流浪|旅|迁|wander|roam|travel|nomad|migrat/i],
];
const heard = <T>(s: string, table: [T, RegExp][]) => table.map(([v, re]) => [v, s.search(re)] as const).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([v]) => v);
/**
 * Which body a wish is about. Chinese puts the thing itself last in its phrase, English puts it last before "with", "that", "of"…
 * so "一只背着森林的老鹿" and "an old deer with a forest on its back" are both a deer first and a forest second.
 */
function bodies(text: string): Said[] {
  const find = (form: Form, breed: string | null, re: RegExp) => [...text.matchAll(re)].map((m): Said => ({ form, breed, at: m.index, end: m.index + m[0].length })), { used } = props(text);
  const all = [...BREEDS.flatMap((b) => find(b.form, b.id, b.hear)), ...FORM_WORDS.flatMap(([form, re]) => find(form, null, re))].filter((x) => !used.some((u) => x.at < u.end && u.at < x.end));
  let hits = all.filter((x, i) => !all.some((y, j) => j !== i && y.at < x.end && x.at < y.end && (y.end - y.at > x.end - x.at || (y.end - y.at === x.end - x.at && (y.breed !== null) >= (x.breed !== null) && j < i)))); if (!hits.length) return [];
  const parted = hits.filter((x) => x.breed && PART_AFTER.test(text.slice(x.end))), whole = hits.filter((x) => !parted.includes(x)), alone = whole.some((x) => x.breed && !/^(?:wings?|翅膀?|翼)$/i.test(text.slice(x.at, x.end))); if (parted.length && alone) hits = whole;
  // “A robot rabbit” is a rabbit made of metal; “a teapot robot” is a teapot that walks.
  const near = (x: Said, y: Said) => /^[\s-]?$/.test(text.slice(Math.min(x.end, y.end), Math.max(x.at, y.at))); hits = hits.filter((x) => x.breed !== 'robot' || !hits.some((y) => y !== x && y.breed && near(x, y)));
  const stops = [...text.matchAll(/[，。；！？、,.;!?:：\n]|\s(?:with|that|which|who|whose|carrying|wearing|holding|riding|made|of|on|in|from|where|like|as|and|for|under|has|having|growing)\s/gi)].map((m) => m.index); let from = 0;
  // “猫尾巴上挂着灯笼” is about the cat; “鸟背上的乌龟” is about the turtle.
  for (const x of hits) { const rest = /^[^，。；！？、,.;!?:：\n]*/.exec(text.slice(x.end))![0]; if (x.breed && !rest.slice(1).includes('的') && /^的?(?:(?:头|背|尾巴?|身子?|肩膀?|脖子|翅膀|手|爪子?|嘴|肚子)[上里中尖顶]|[正在]*[挂戴背驮抱拿提叼顶长骑带]着?)/.test(rest)) stops.push(x.end); } stops.sort((a, b) => a - b); const said: Said[] = [];
  // Within a phrase the last thing named is the thing itself, and whatever stands right before it belongs to it.
  for (const stop of [...stops, text.length]) { said.push(...hits.filter((x) => x.at >= from && x.at < stop).sort((a, b) => b.end - a.end)); from = stop; }
  return said.filter((x, i) => said.findIndex((y) => y.form === x.form && y.breed === x.breed) === i);
}
export function listen(text: string): Hints { const said = bodies(text); return { said, forms: [...new Set(said.map((x) => x.form))], objects: heard(text, OBJECT_WORDS), skins: heard(text, SKIN_WORDS), motions: heard(text, MOTION_WORDS), auras: heard(text, AURA_WORDS), traits: heard(text, TRAIT_WORDS) }; }

export const FORMS_OF: Record<Element, Form[]> = { seed: ['tree', 'bloom', 'choir'], tide: ['medusa', 'whale', 'shell'], moon: ['moth', 'medusa', 'choir'], wind: ['moth', 'serpent', 'whale'], crystal: ['spire', 'shell', 'crawler'], ember: ['wisp', 'crawler', 'serpent'], bolt: ['strider', 'spire', 'serpent'], echo: ['choir', 'shell', 'strider'] };
const AURA_OF: Record<Element, Aura> = { seed: 'petals', tide: 'bubbles', moon: 'motes', wind: 'snow', crystal: 'motes', ember: 'ash', bolt: 'sparks', echo: 'rings' };
export const POWER_OF: Record<Element, Power[]> = { seed: ['bear', 'pollinate', 'shelter'], tide: ['drink', 'cool', 'bear'], moon: ['dream', 'mend', 'cool'], wind: ['wander', 'cool', 'pollinate'], crystal: ['glow', 'shelter', 'bear'], ember: ['warm', 'glow', 'bear'], bolt: ['conduct', 'warm', 'bear'], echo: ['sing', 'mend', 'pollinate'] };
const POWER_WORDS: Partial<Record<Trait, Power>> = { luminous: 'glow', conductive: 'conduct', singing: 'sing', armored: 'shelter', nocturnal: 'dream', gentle: 'mend', blooming: 'pollinate', frozen: 'cool', molten: 'warm', aquatic: 'drink', fruiting: 'bear', wandering: 'wander', swarming: 'pollinate' };
const MOTION_OF: Record<Form | ObjectForm, Motion> = { tree: 'sway', medusa: 'pulse', serpent: 'coil', strider: 'stride', moth: 'flutter', bloom: 'sway', spire: 'still', shell: 'pulse', choir: 'sway', whale: 'drift', wisp: 'orbit', crawler: 'stride', beacon: 'still', arch: 'still', bell: 'sway', well: 'still', nest: 'still', obelisk: 'still' };

/** A power asked for by its own name is heard as that power, in either language. */
const POWER_SAID: [Power, RegExp][] = [['bear', /挂果|结果|bears? fruit|fruiting/i], ['conduct', /引导|导电|\bconduct/i], ['shelter', /庇护|遮蔽|shelter/i], ['pollinate', /授粉|pollinat/i], ['sing', /歌唱|\bsings?\b|singing/i], ['glow', /照明|照亮|lights? up|\bglow/i], ['drink', /汲水|吸水|\bdrinks?\b/i], ['warm', /发热|变暖|\bwarm/i], ['cool', /降温|变凉|\bcool/i], ['dream', /织梦|\bdream/i], ['mend', /安抚|调解|\bmend/i], ['wander', /漫游|\bwander/i]];
export const powersIn = (text: string, traits: Trait[] = heard(text, TRAIT_WORDS)): Power[] => [...new Set([...heard(text, POWER_SAID), ...traits.map((t) => POWER_WORDS[t]).filter((p): p is Power => !!p)])];
export interface Reading { form: Form | ObjectForm; breed: string | null; /** False when no word named a body, so the essences chose. */ named: boolean; dress: Dress; /** Colours it asked for. */ dye: string[]; skin: Skin | null; /** The wish itself says what it is made of. */ stuff: boolean; motion: Motion; aura: Aura; stature: number; traits: Trait[]; powers: Power[] }
/** Nobody named an animal: any of the family may wake. Plants and lights mostly stay themselves. */
export const rolled = (form: Form, roll: number): string | null => { const all = breedsOf(form).filter((b) => b.id !== 'folk' && b.id !== 'robot' && b.id !== 'snowman' && b.id !== 'teapot'), many: (string | null)[] = [...all.map((b) => b.id), ...(form in USUAL && form !== 'bloom' && form !== 'tree' ? [] : [null, null, null])]; return many.length ? many[Math.floor(roll * many.length)] : null; };
/** Turn a wish into a build. Same words, same essences and same seed always read the same way. */
export function read(kind: 'life' | 'object', concept: string, asked: Trait[], els: Element[], seed: number): Reading {
  const h = listen(concept), r = mulberry(seed ^ 0x51f), any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)], traits = [...new Set([...asked, ...h.traits])].slice(0, 6);
  const main = els[Math.floor(r() * els.length)], who = kind === 'life' ? h.said[0] ?? null : null, form: Form | ObjectForm = kind === 'object' ? h.objects[0] ?? any(OBJECT_FORMS) : who?.form ?? any(FORMS_OF[main]), { dye, ...dress } = dressing(concept, who, h.said.slice(1));
  const breed = kind === 'object' ? null : who ? who.breed ?? USUAL[who.form] ?? null : rolled(form as Form, r()), kin = breedOf(breed);
  const has = (t: Trait) => traits.includes(t);
  const wanted = powersIn(concept, traits), natural = els.map((e) => any(POWER_OF[e])), powers = [...new Set([...wanted, ...natural])].filter((p) => kind === 'life' || !['bear', 'wander', 'pollinate'].includes(p)).slice(0, els.length === 3 ? 3 : 2);
  const motion = h.motions[0] ?? (has('floating') ? 'drift' : has('winged') && kind === 'life' ? 'flutter' : MOTION_OF[form]);
  return {
    form, breed, named: kind === 'object' ? h.objects.length > 0 : !!who, dress: kind === 'object' ? { ...dress, worn: [], borne: [], mood: null } : dress, dye, skin: h.skins[0] ?? (has('translucent') ? 'glass' : has('armored') ? 'scale' : has('molten') ? 'ember' : has('ancient') && !kin ? 'stone' : kin?.skin && r() < 0.72 ? kin.skin : null), stuff: h.skins.length > 0 || has('translucent'), motion, aura: h.auras[0] ?? (r() < 0.62 ? AURA_OF[main] : 'none'),
    stature: clamp(2 + (els.length === 3 ? 1 : 0) + (has('colossal') ? 1 : 0) - (has('tiny') ? 1 : 0), 1, 4), traits, powers: powers.length ? powers : [kind === 'object' ? 'glow' : 'bear'],
  };
}
void AURAS; void FORMS; void TRAITS;

// ── Names and sentences ─────────────────────────────────────────────────────────────────────────
const ZH_HEAD: Record<Element, string[]> = { seed: ['青', '芽', '蔓', '苍'], tide: ['汐', '澜', '沫', '涓'], moon: ['霁', '魄', '夜', '朔'], wind: ['岚', '翎', '拂', '迴'], crystal: ['璃', '棱', '霜', '璇'], ember: ['烬', '炎', '灼', '赤'], bolt: ['霆', '掣', '烁', '震'], echo: ['鸣', '籁', '铃', '吟'] };
const ZH_TAIL: Record<Form | ObjectForm, string[]> = { tree: ['枝', '木', '冠'], medusa: ['伞', '母', '裳'], serpent: ['蛟', '蛇', '索'], strider: ['足', '鹿', '行者'], moth: ['蛾', '蝶', '翼'], bloom: ['花', '莲', '萼'], spire: ['簇', '笋', '锋'], shell: ['螺', '贝', '蜗'], choir: ['菌', '珊', '苔'], whale: ['鲸', '鳐', '鲲'], wisp: ['灵', '火', '魂'], crawler: ['甲', '虫', '犰'], beacon: ['塔', '灯'], arch: ['门', '拱'], bell: ['钟', '铎'], well: ['井', '泉'], nest: ['巢', '窠'], obelisk: ['碑', '柱'] };
const EN_HEAD: Record<Element, string[]> = { seed: ['Fern', 'Sprig', 'Moss', 'Bud'], tide: ['Tide', 'Brine', 'Foam', 'Eddy'], moon: ['Dusk', 'Lune', 'Night', 'Pale'], wind: ['Gale', 'Zephyr', 'Drift', 'Lark'], crystal: ['Prism', 'Frost', 'Quartz', 'Facet'], ember: ['Cinder', 'Kiln', 'Coal', 'Flare'], bolt: ['Volt', 'Flash', 'Arc', 'Static'], echo: ['Chime', 'Hum', 'Lull', 'Choral'] };
const EN_TAIL: Record<Form | ObjectForm, string[]> = { tree: ['bough', 'wood', 'crown'], medusa: ['veil', 'bell', 'drifter'], serpent: ['wyrm', 'coil', 'eel'], strider: ['strider', 'hart', 'stilt'], moth: ['moth', 'wing', 'flit'], bloom: ['bloom', 'lily', 'petal'], spire: ['spire', 'spine', 'thorn'], shell: ['shell', 'whorl', 'snail'], choir: ['cap', 'coral', 'choir'], whale: ['whale', 'fin', 'ray'], wisp: ['wisp', 'flame', 'soul'], crawler: ['beetle', 'claw', 'back'], beacon: ['light', 'tower'], arch: ['gate', 'arch'], bell: ['bell', 'gong'], well: ['well', 'spring'], nest: ['nest', 'cradle'], obelisk: ['stone', 'pillar'] };
export function coin(g: Pick<Genome, 'elements' | 'form' | 'seed' | 'breed'>): Text {
  const kin = breedOf(g.breed)?.tails;
  const r = mulberry(g.seed ^ 0x9e37), of = <T>(l: T[]) => l[Math.floor(r() * l.length)], [a, b = a] = g.elements, two = a !== b && r() < 0.6;
  return { zh: of(ZH_HEAD[a]) + (two ? of(ZH_HEAD[b]) : '') + of(kin?.zh ?? ZH_TAIL[g.form]), en: (of(EN_HEAD[a]) + of(kin?.en ?? EN_TAIL[g.form])).replace(/(.)\1\1/g, '$1$1') };
}
const ZH_FORM: Record<Form | ObjectForm, string> = { tree: '树', medusa: '浮伞', serpent: '长蛇', strider: '走兽', moth: '有翼者', bloom: '花', spire: '活晶簇', shell: '螺壳', choir: '菌群', whale: '巨鳍', wisp: '灵火', crawler: '披甲兽', beacon: '灯塔', arch: '拱门', bell: '钟', well: '泉井', nest: '巢', obelisk: '石碑' };
const EN_FORM: Record<Form | ObjectForm, string> = { tree: 'tree', medusa: 'drifting bell', serpent: 'serpent', strider: 'walking beast', moth: 'winged one', bloom: 'flower', spire: 'living crystal', shell: 'shell-dweller', choir: 'colony', whale: 'great-finned swimmer', wisp: 'flame', crawler: 'armoured crawler', beacon: 'beacon', arch: 'arch', bell: 'bell', well: 'spring', nest: 'nest', obelisk: 'standing stone' };
const ZH_SKIN: Record<Skin, string> = { jelly: '半透明的', glass: '玻璃质的', bark: '木纹的', stone: '石头的', velvet: '绒面的', metal: '金属的', plume: '覆着羽毛的', ember: '烧红的', cloud: '云絮般的', scale: '披鳞的' };
const EN_SKIN: Record<Skin, string> = { jelly: 'translucent', glass: 'glassy', bark: 'woody', stone: 'stone', velvet: 'velvet', metal: 'metal', plume: 'feathered', ember: 'smouldering', cloud: 'cloud-soft', scale: 'scaled' };
export const FORM_NAME = (f: Form | ObjectForm): Text => ({ zh: ZH_FORM[f], en: EN_FORM[f] });
/** What it is called: the animal if it is one, otherwise the family. */
export const KIND = (g: Pick<Genome, 'form' | 'breed'>): Text => breedOf(g.breed)?.name ?? FORM_NAME(g.form);
const an = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);
/** Said by the engine when nobody described the creature. Every clause is true of the build. */
export function blurb(g: Genome): Text {
  const p = g.powers[0], zh: Record<Power, string> = { bear: '安稳时会结果', conduct: '会引走雷电', shelter: '替邻居挡天气', pollinate: '让身边的生命彼此靠近', sing: '整夜低唱', glow: '照亮周围', drink: '把多余的水喝掉', warm: '身边总是暖的', cool: '身边总是凉的', dream: '白天也带着夜色', mend: '能劝开争执', wander: '从不久留' };
  const en: Record<Power, string> = { bear: 'that fruits when it is at ease', conduct: 'that leads lightning away', shelter: 'that keeps the weather off its neighbours', pollinate: 'that draws lives together', sing: 'that hums all night', glow: 'that lights its surroundings', drink: 'that drinks spare water', warm: 'that is always warm to be near', cool: 'that is always cool to be near', dream: 'that carries night into the day', mend: 'that settles quarrels', wander: 'that never stays long' };
  return { zh: `${ZH_SKIN[g.skin]}${KIND(g).zh}，${zh[p]}。`, en: `A ${EN_SKIN[g.skin]} ${KIND(g).en} ${en[p]}.` };
}
const IDEA_ZH: Record<Element, [first: string, then: string]> = { seed: ['会生根的', '走到哪里就在哪里扎根'], tide: ['带着潮汐的', '肚子里有一片潮汐'], moon: ['只在暗处醒来的', '天一亮就睡着'], wind: ['一阵风就能带走的', '从不在一个地方过夜'], crystal: ['会折射光的', '身上落满碎光'], ember: ['胸口烧着炭的', '靠近它就觉得暖'], bolt: ['把闪电养在身上的', '打雷的时候最高兴'], echo: ['会回答声音的', '整夜小声哼歌'] };
const IDEA_EN: Record<Element, string> = { seed: 'takes root wherever it stops', tide: 'carries a tide in its belly', moon: 'wakes only in the dark', wind: 'never spends two nights in one place', crystal: 'bends light as it moves', ember: 'keeps a coal burning in its chest', bolt: 'raises lightning as a pet', echo: 'answers every sound' };
/** Plain things to picture for the families that are not animals. */
const MUSE: Partial<Record<Form, [zh: string, en: string][]>> = {
  tree: [['一棵*老榕树', 'An old oak'], ['一棵*柳树', 'A willow']], bloom: [['一朵*莲花', 'A lotus'], ['一朵*向日葵', 'A sunflower']], spire: [['一簇*水晶', 'A cluster of crystals'], ['一座*冰柱', 'An icicle']], choir: [['一丛*珊瑚', 'A patch of coral']], wisp: [['一团*灵火', 'A wandering flame']],
};
const HUE_IDEA: [zh: string, en: string][] = [['红色的', 'red'], ['蓝色的', 'blue'], ['紫色的', 'purple'], ['绿色的', 'green'], ['金色的', 'golden'], ['粉色的', 'pink'], ['白色的', 'white']], SHY = new Set(['folk', 'beast', 'shell', 'bird', 'sun', 'moon']);
function muse(form: Form, r: () => number): [zh: string, en: string] {
  const any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)], kin = breedsOf(form).filter((b) => !SHY.has(b.id)), own = MUSE[form] ?? [], k = Math.floor(r() * (kin.length + own.length)); if (k >= kin.length) return own[k - kin.length];
  const b = kin[k], hue = r() < 0.4 ? any(HUE_IDEA) : null; return [`一${b.m}*${hue?.[0] ?? ''}${b.name.zh}`, an(`${hue ? `${hue[1]} ` : ''}${b.name.en}`).replace(/^a/, 'A')];
}
/** A starting idea for people who would rather point than write, and for the free autopilot. */
export function idea(els: Element[], seed: number, kind: 'life' | 'object' = 'life'): { text: Text; form: Form | ObjectForm } {
  const r = mulberry(seed), form = kind === 'object' ? OBJECT_FORMS[Math.floor(r() * OBJECT_FORMS.length)] : FORMS_OF[els[Math.floor(r() * els.length)]][Math.floor(r() * 3)], [a, b = a] = r() < 0.5 ? els : [...els].reverse(), m = kind === 'life' ? muse(form as Form, r) : [`一座*${ZH_FORM[form]}`, `A ${EN_FORM[form]}`];
  return { form, text: { zh: `${m[0].replace('*', IDEA_ZH[a][0])}${b !== a ? `，${IDEA_ZH[b][1]}` : ''}`, en: `${m[1]} that ${IDEA_EN[a]}${b !== a ? ` and ${IDEA_EN[b]}` : ''}` } };
}
export const powerNames = (ps: Power[], l: Locale) => ps.map((p) => POWER[p].name[l]);
export const elementNames = (es: Element[], l: Locale) => es.map((e) => ELEMENT[e].name[l]);
