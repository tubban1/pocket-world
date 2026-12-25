import { ELEMENT, type Element, type Locale, type Text } from './elements.ts';
import { AURAS, FORMS, POWER, clamp, type Aura, type Form, type Genome, type Motion, type ObjectForm, type Power, type Skin, type Trait, TRAITS, OBJECT_FORMS } from './genome.ts';
import { mulberry } from './sketch.ts';

/** What the free rules can hear in a sentence. Words only suggest looks and leanings; they can never ask for luck or goods. */
export interface Hints { forms: Form[]; objects: ObjectForm[]; skins: Skin[]; motions: Motion[]; auras: Aura[]; traits: Trait[] }
const FORM_WORDS: [Form, RegExp][] = [
  ['tree', /树|木|森|枝|藤|榕|松|\btree|\boak|\bwillow|\bvine|\bbranch/i], ['medusa', /水母|伞|jelly|medusa|umbrella/i], ['serpent', /蛇|龙|蛟|鳗|蜿蜒|serpent|snake|dragon|\beel|wyrm/i],
  ['strider', /鹿|马|狼|狐|猫|行者|长腿|高脚|兽|\bdeer|\bwolf|\bfox|\bcat|\bhorse|strider|walker|beast|\bcrane|heron/i], ['moth', /蝶|蛾|鸟|蜂|蜻蜓|翅|羽|moth|butterfl|\bbird|\bbee|wing|dragonfly|\bowl/i],
  ['bloom', /花|莲|荷|玫瑰|绽|兰|菊|flower|bloom|lotus|rose|orchid|blossom|lily/i], ['spire', /水晶|晶体|晶簇|冰柱|尖塔|石英|crystal|quartz|\bshard|icicle|spike/i], ['shell', /螺|贝|壳|蜗|龟|shell|snail|nautilus|turtle|\bclam/i],
  ['choir', /蘑菇|菌|珊瑚|苔|群落|合唱|mushroom|fung|coral|\bmoss|colony|choir|cluster/i], ['whale', /鲸|鱼|鳐|海豚|鲨|whale|\bfish|\bray\b|dolphin|shark|leviathan/i], ['wisp', /火|焰|灯|灵|精灵|幽|鬼|星|flame|\bfire|wisp|spirit|ghost|\blamp|\bstar|\bsoul/i],
  ['crawler', /虫|甲|蟹|蝎|蜈蚣|犀|蜥|beetle|\bcrab|insect|\bbug|centipede|lizard|scorpion|armadillo|\bants?\b/i],
];
const OBJECT_WORDS: [ObjectForm, RegExp][] = [['beacon', /灯塔|灯|塔|beacon|lighthouse|tower|\blamp/i], ['arch', /拱|门|桥|arch|gate|bridge|portal/i], ['bell', /钟|铃|铎|bell|chime|gong/i], ['well', /井|泉|池|盆|well|spring|fountain|pool|basin/i], ['nest', /巢|窝|床|篮|nest|cradle|basket|bed/i], ['obelisk', /碑|柱|石|方尖|镜|钟表|obelisk|monolith|pillar|stone|mirror|clock/i]];
const SKIN_WORDS: [Skin, RegExp][] = [['jelly', /果冻|透明|水做|胶|jelly|gel|slime|watery/i], ['glass', /玻璃|水晶|冰|琉璃|glass|crystal|\bice|quartz/i], ['bark', /树皮|木|藤|bark|wood|root/i], ['stone', /石|岩|陶|stone|rock|clay|granite|marble/i], ['velvet', /绒|毛茸|软|velvet|fur|soft|fluffy|moss/i], ['metal', /金属|铜|铁|银|金|机械|metal|brass|iron|silver|gold|copper|mechan|clockwork/i], ['plume', /羽|绒毛|feather|plume|down/i], ['ember', /熔|岩浆|火|烧|炭|lava|magma|molten|ember|burn|coal|fire/i], ['cloud', /云|雾|烟|棉|cloud|mist|fog|smoke|cotton/i], ['scale', /鳞|甲|scale|armou?r|plated/i]];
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
export function listen(text: string): Hints { return { forms: heard(text, FORM_WORDS), objects: heard(text, OBJECT_WORDS), skins: heard(text, SKIN_WORDS), motions: heard(text, MOTION_WORDS), auras: heard(text, AURA_WORDS), traits: heard(text, TRAIT_WORDS) }; }

export const FORMS_OF: Record<Element, Form[]> = { seed: ['tree', 'bloom', 'choir'], tide: ['medusa', 'whale', 'shell'], moon: ['moth', 'medusa', 'choir'], wind: ['moth', 'serpent', 'whale'], crystal: ['spire', 'shell', 'crawler'], ember: ['wisp', 'crawler', 'serpent'], bolt: ['strider', 'spire', 'serpent'], echo: ['choir', 'shell', 'strider'] };
const AURA_OF: Record<Element, Aura> = { seed: 'petals', tide: 'bubbles', moon: 'motes', wind: 'snow', crystal: 'motes', ember: 'ash', bolt: 'sparks', echo: 'rings' };
export const POWER_OF: Record<Element, Power[]> = { seed: ['bear', 'pollinate', 'shelter'], tide: ['drink', 'cool', 'bear'], moon: ['dream', 'mend', 'cool'], wind: ['wander', 'cool', 'pollinate'], crystal: ['glow', 'shelter', 'bear'], ember: ['warm', 'glow', 'bear'], bolt: ['conduct', 'warm', 'bear'], echo: ['sing', 'mend', 'pollinate'] };
const POWER_WORDS: Partial<Record<Trait, Power>> = { luminous: 'glow', conductive: 'conduct', singing: 'sing', armored: 'shelter', nocturnal: 'dream', gentle: 'mend', blooming: 'pollinate', frozen: 'cool', molten: 'warm', aquatic: 'drink', fruiting: 'bear', wandering: 'wander', swarming: 'pollinate' };
const MOTION_OF: Record<Form | ObjectForm, Motion> = { tree: 'sway', medusa: 'pulse', serpent: 'coil', strider: 'stride', moth: 'flutter', bloom: 'sway', spire: 'still', shell: 'pulse', choir: 'sway', whale: 'drift', wisp: 'orbit', crawler: 'stride', beacon: 'still', arch: 'still', bell: 'sway', well: 'still', nest: 'still', obelisk: 'still' };

export interface Reading { form: Form | ObjectForm; skin: Skin | null; motion: Motion; aura: Aura; stature: number; traits: Trait[]; powers: Power[] }
/** Turn a wish into a build. Same words, same essences and same seed always read the same way. */
export function read(kind: 'life' | 'object', concept: string, asked: Trait[], els: Element[], seed: number): Reading {
  const h = listen(concept), r = mulberry(seed ^ 0x51f), any = <T>(l: readonly T[]) => l[Math.floor(r() * l.length)], traits = [...new Set([...asked, ...h.traits])].slice(0, 6);
  const main = els[Math.floor(r() * els.length)], form: Form | ObjectForm = kind === 'object' ? h.objects[0] ?? any(OBJECT_FORMS) : h.forms[0] ?? any(FORMS_OF[main]);
  const has = (t: Trait) => traits.includes(t);
  const wanted = traits.map((t) => POWER_WORDS[t]).filter((p): p is Power => !!p), natural = els.map((e) => any(POWER_OF[e])), powers = [...new Set([...wanted, ...natural])].filter((p) => kind === 'life' || !['bear', 'wander', 'pollinate'].includes(p)).slice(0, els.length === 3 ? 3 : 2);
  const motion = h.motions[0] ?? (has('floating') ? 'drift' : has('winged') && kind === 'life' ? 'flutter' : MOTION_OF[form]);
  return {
    form, skin: h.skins[0] ?? (has('translucent') ? 'glass' : has('armored') ? 'scale' : has('molten') ? 'ember' : has('ancient') ? 'stone' : null), motion, aura: h.auras[0] ?? (r() < 0.62 ? AURA_OF[main] : 'none'),
    stature: clamp(2 + (els.length === 3 ? 1 : 0) + (has('colossal') ? 1 : 0) - (has('tiny') ? 1 : 0), 1, 4), traits, powers: powers.length ? powers : [kind === 'object' ? 'glow' : 'bear'],
  };
}
void AURAS; void FORMS; void TRAITS;

// ── Names and sentences ─────────────────────────────────────────────────────────────────────────
const ZH_HEAD: Record<Element, string[]> = { seed: ['青', '芽', '蔓', '苍'], tide: ['汐', '澜', '沫', '涓'], moon: ['霁', '魄', '夜', '朔'], wind: ['岚', '翎', '拂', '迴'], crystal: ['璃', '棱', '霜', '璇'], ember: ['烬', '炎', '灼', '赤'], bolt: ['霆', '掣', '烁', '震'], echo: ['鸣', '籁', '铃', '吟'] };
const ZH_TAIL: Record<Form | ObjectForm, string[]> = { tree: ['枝', '木', '冠'], medusa: ['伞', '母', '裳'], serpent: ['蛟', '蛇', '索'], strider: ['足', '鹿', '行者'], moth: ['蛾', '蝶', '翼'], bloom: ['花', '莲', '萼'], spire: ['簇', '笋', '锋'], shell: ['螺', '贝', '蜗'], choir: ['菌', '珊', '苔'], whale: ['鲸', '鳐', '鲲'], wisp: ['灵', '火', '魂'], crawler: ['甲', '虫', '犰'], beacon: ['塔', '灯'], arch: ['门', '拱'], bell: ['钟', '铎'], well: ['井', '泉'], nest: ['巢', '窠'], obelisk: ['碑', '柱'] };
const EN_HEAD: Record<Element, string[]> = { seed: ['Fern', 'Sprig', 'Moss', 'Bud'], tide: ['Tide', 'Brine', 'Foam', 'Eddy'], moon: ['Dusk', 'Lune', 'Night', 'Pale'], wind: ['Gale', 'Zephyr', 'Drift', 'Lark'], crystal: ['Prism', 'Frost', 'Quartz', 'Facet'], ember: ['Cinder', 'Kiln', 'Coal', 'Flare'], bolt: ['Volt', 'Flash', 'Arc', 'Static'], echo: ['Chime', 'Hum', 'Lull', 'Choral'] };
const EN_TAIL: Record<Form | ObjectForm, string[]> = { tree: ['bough', 'wood', 'crown'], medusa: ['veil', 'bell', 'drifter'], serpent: ['wyrm', 'coil', 'eel'], strider: ['strider', 'hart', 'stilt'], moth: ['moth', 'wing', 'flit'], bloom: ['bloom', 'lily', 'petal'], spire: ['spire', 'spine', 'thorn'], shell: ['shell', 'whorl', 'snail'], choir: ['cap', 'coral', 'choir'], whale: ['whale', 'fin', 'ray'], wisp: ['wisp', 'flame', 'soul'], crawler: ['beetle', 'claw', 'back'], beacon: ['light', 'tower'], arch: ['gate', 'arch'], bell: ['bell', 'gong'], well: ['well', 'spring'], nest: ['nest', 'cradle'], obelisk: ['stone', 'pillar'] };
export function coin(g: Pick<Genome, 'elements' | 'form' | 'seed'>): Text {
  const r = mulberry(g.seed ^ 0x9e37), of = <T>(l: T[]) => l[Math.floor(r() * l.length)], [a, b = a] = g.elements, two = a !== b && r() < 0.6;
  return { zh: of(ZH_HEAD[a]) + (two ? of(ZH_HEAD[b]) : '') + of(ZH_TAIL[g.form]), en: of(EN_HEAD[a]) + of(EN_TAIL[g.form]) };
}
const ZH_FORM: Record<Form | ObjectForm, string> = { tree: '树', medusa: '浮伞', serpent: '长蛇', strider: '高脚兽', moth: '翼虫', bloom: '花', spire: '活晶簇', shell: '螺壳', choir: '菌群', whale: '巨鳍', wisp: '灵火', crawler: '甲虫', beacon: '灯塔', arch: '拱门', bell: '钟', well: '泉井', nest: '巢', obelisk: '石碑' };
const EN_FORM: Record<Form | ObjectForm, string> = { tree: 'tree', medusa: 'drifting bell', serpent: 'serpent', strider: 'long-legged beast', moth: 'winged thing', bloom: 'flower', spire: 'living crystal', shell: 'shell-dweller', choir: 'colony', whale: 'great-finned swimmer', wisp: 'flame', crawler: 'armoured crawler', beacon: 'beacon', arch: 'arch', bell: 'bell', well: 'spring', nest: 'nest', obelisk: 'standing stone' };
const ZH_SKIN: Record<Skin, string> = { jelly: '半透明的', glass: '玻璃质的', bark: '木纹的', stone: '石头的', velvet: '绒面的', metal: '金属的', plume: '覆着羽毛的', ember: '烧红的', cloud: '云絮般的', scale: '披鳞的' };
const EN_SKIN: Record<Skin, string> = { jelly: 'translucent', glass: 'glassy', bark: 'woody', stone: 'stone', velvet: 'velvet', metal: 'metal', plume: 'feathered', ember: 'smouldering', cloud: 'cloud-soft', scale: 'scaled' };
export const FORM_NAME = (f: Form | ObjectForm): Text => ({ zh: ZH_FORM[f], en: EN_FORM[f] });
/** Said by the engine when nobody described the creature. Every clause is true of the build. */
export function blurb(g: Genome): Text {
  const p = g.powers[0], zh: Record<Power, string> = { bear: '安稳时会结果', conduct: '会引走雷电', shelter: '替邻居挡天气', pollinate: '让身边的生命彼此靠近', sing: '整夜低唱', glow: '照亮周围', drink: '把多余的水喝掉', warm: '身边总是暖的', cool: '身边总是凉的', dream: '白天也带着夜色', mend: '能劝开争执', wander: '从不久留' };
  const en: Record<Power, string> = { bear: 'that fruits when it is at ease', conduct: 'that leads lightning away', shelter: 'that keeps the weather off its neighbours', pollinate: 'that draws lives together', sing: 'that hums all night', glow: 'that lights its surroundings', drink: 'that drinks spare water', warm: 'that is always warm to be near', cool: 'that is always cool to be near', dream: 'that carries night into the day', mend: 'that settles quarrels', wander: 'that never stays long' };
  return { zh: `${ZH_SKIN[g.skin]}${ZH_FORM[g.form]}，${zh[p]}。`, en: `A ${EN_SKIN[g.skin]} ${EN_FORM[g.form]} ${en[p]}.` };
}
const IDEA_ZH: Record<Element, string> = { seed: '会生根的', tide: '身体里有潮汐的', moon: '只在暗处张开的', wind: '一阵风就能带走的', crystal: '会折射光的', ember: '胸口烧着炭的', bolt: '把闪电养在身上的', echo: '会回答声音的' };
const IDEA_EN: Record<Element, string> = { seed: 'that takes root anywhere', tide: 'with a tide inside its body', moon: 'that opens only in the dark', wind: 'light enough to ride the wind', crystal: 'that bends light', ember: 'with coals in its chest', bolt: 'that keeps lightning as a pet', echo: 'that answers every sound' };
/** A starting idea for people who would rather point than write, and for the free autopilot. */
export function idea(els: Element[], seed: number, kind: 'life' | 'object' = 'life'): { text: Text; form: Form | ObjectForm } {
  const r = mulberry(seed), form = kind === 'object' ? OBJECT_FORMS[Math.floor(r() * OBJECT_FORMS.length)] : FORMS_OF[els[Math.floor(r() * els.length)]][Math.floor(r() * 3)], [a, b = a] = r() < 0.5 ? els : [...els].reverse();
  const big = r() < 0.18 && kind === 'life';
  return { form, text: { zh: `${big ? '一只巨大的' : '一个'}${IDEA_ZH[a]}${ZH_FORM[form]}${b !== a ? `，也${IDEA_ZH[b].replace(/的$/, '')}` : ''}`, en: `A ${big ? 'colossal ' : ''}${EN_FORM[form]} ${IDEA_EN[a]}${b !== a ? ` and ${IDEA_EN[b].replace(/^that |^with /, (m) => (m === 'with ' ? 'has ' : ''))}` : ''}` } };
}
export const powerNames = (ps: Power[], l: Locale) => ps.map((p) => POWER[p].name[l]);
export const elementNames = (es: Element[], l: Locale) => es.map((e) => ELEMENT[e].name[l]);
