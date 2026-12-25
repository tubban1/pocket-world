import { hash32 } from '../domain/rng.ts';
import type { Locale, NpcRole, Trait } from '../domain/types.ts';

/** Small overheard moments. `a` speaks first. A visitor matches 'player' or their temperament. */
type Who = NpcRole | Trait | 'player';
export interface SceneSpec { id: string; a: Who; b: Who; zh: Array<[0 | 1, string]>; en: Array<[0 | 1, string]> }

export const SCENES: SceneSpec[] = [
  { id: 'honey_limit', a: 'shopkeeper', b: 'host', zh: [[0, '今天的蜂蜜面包限量三个。'], [1, '我会把这件事宣布得像一场灾难。']], en: [[0, 'Only three honey loaves today.'], [1, 'I shall announce it like a catastrophe.']] },
  { id: 'new_land', a: 'explorer', b: 'gardener', zh: [[0, '我发现了一片新大陆！'], [1, '那是我的菜地。你每周二都会发现它。']], en: [[0, 'I have discovered a new continent!'], [1, 'That is my vegetable patch. You discover it every Tuesday.']] },
  { id: 'spare_screw', a: 'repairer', b: 'shopkeeper', zh: [[0, '咖啡机修好了。'], [1, '那这颗螺丝呢？'], [0, '……纪念品。']], en: [[0, 'The coffee machine is fixed.'], [1, 'And this screw?'], [0, '…A souvenir.']] },
  { id: 'the_bill', a: 'postman', b: 'host', zh: [[0, '你有一封信。'], [1, '念给全镇听！'], [0, '是账单。']], en: [[0, 'A letter for you.'], [1, 'Read it to the whole town!'], [0, 'It is a bill.']] },
  { id: 'from_the_roof', a: 'postman', b: 'gardener', zh: [[0, '从屋顶看，花园像一块补丁。'], [1, '你上过屋顶？'], [0, '……别人告诉我的。']], en: [[0, 'From the roof, the garden looks like a patch.'], [1, 'You went on the roof?'], [0, '…Someone told me.']] },
  { id: 'compass', a: 'explorer', b: 'repairer', zh: [[0, '我的指南针一直指着你。'], [1, '哦，是我口袋里的磁铁。']], en: [[0, 'My compass keeps pointing at you.'], [1, 'Oh. That is the magnet in my pocket.']] },
  { id: 'mint_moves', a: 'gardener', b: 'shopkeeper', zh: [[0, '薄荷说想搬到窗边。'], [1, '薄荷说的？'], [0, '它昨天朝那边歪了一点。']], en: [[0, 'The mint would like to move to the window.'], [1, 'It said so?'], [0, 'It leaned that way yesterday.']] },
  { id: 'great_explorer', a: 'host', b: 'explorer', zh: [[0, '请欢迎，本镇最伟大的探险家！'], [1, '我只是来问路的。']], en: [[0, 'Please welcome our greatest explorer!'], [1, 'I only came to ask for directions.']] },
  { id: 'wheels', a: 'repairer', b: 'postman', zh: [[0, '要不要给你的邮包装个轮子？'], [1, '那信会跑得比我快。']], en: [[0, 'Shall I put wheels on your mailbag?'], [1, 'Then the letters would outrun me.']] },
  { id: 'flour_mountain', a: 'explorer', b: 'shopkeeper', zh: [[0, '地图上说这里有座雪山。'], [1, '那是我昨天洒的面粉。']], en: [[0, 'The map says there is a snowy mountain here.'], [1, 'That is the flour I spilled yesterday.']] },
  { id: 'dramatic_flowers', a: 'host', b: 'gardener', zh: [[0, '今晚的花能开得更有戏剧性一点吗？'], [1, '它们说会考虑。']], en: [[0, 'Could the flowers bloom more dramatically tonight?'], [1, 'They say they will consider it.']] },
  { id: 'singing_can', a: 'repairer', b: 'gardener', zh: [[0, '洒水壶修好了，现在会唱歌。'], [1, '……它以前不唱歌。']], en: [[0, 'The watering can is fixed. It sings now.'], [1, '…It did not sing before.']] },
  { id: 'the_usual', a: 'shopkeeper', b: 'player', zh: [[0, '老样子？'], [1, '我第一次来。'], [0, '那从今天起就有老样子了。']], en: [[0, 'The usual?'], [1, 'It is my first time here.'], [0, 'Then today we start your usual.']] },
  { id: 'seeds_asleep', a: 'gardener', b: 'player', zh: [[0, '嘘。'], [1, '怎么了？'], [0, '种子在睡觉。']], en: [[0, 'Shh.'], [1, 'What is it?'], [0, 'The seeds are asleep.']] },
  { id: 'cricket_tuning', a: 'repairer', b: 'player', zh: [[0, '你听，灯杆里有只蟋蟀。'], [1, '要修吗？'], [0, '不，要给它调音。']], en: [[0, 'Listen. A cricket in the lamppost.'], [1, 'Does it need fixing?'], [0, 'No. Tuning.']] },
  { id: 'no_letter', a: 'postman', b: 'player', zh: [[0, '今天没有你的信。'], [1, '哦。'], [0, '所以我画了一张。']], en: [[0, 'No letters for you today.'], [1, 'Oh.'], [0, 'So I drew you one.']] },
  { id: 'which_left', a: 'explorer', b: 'player', zh: [[0, '一直往左走就不会迷路。'], [1, '你的左还是我的左？'], [0, '……难怪。']], en: [[0, 'Keep left and you can never get lost.'], [1, 'Your left or mine?'], [0, '…That explains a lot.']] },
  { id: 'you_are_it', a: 'host', b: 'player', zh: [[0, '你来得正好！'], [1, '有什么活动吗？'], [0, '你来了，这就是活动。']], en: [[0, 'You are right on time!'], [1, 'Is something happening?'], [0, 'You arrived. That is what is happening.']] },
  { id: 'snail_race', a: 'curious', b: 'curious', zh: [[0, '你也在看那只蜗牛？'], [1, '它刚才超过我了。']], en: [[0, 'Are you watching that snail too?'], [1, 'It just overtook me.']] },
  { id: 'listening', a: 'curious', b: 'quiet', zh: [[0, '你在听什么？'], [1, '在听你停下来。']], en: [[0, 'What are you listening to?'], [1, 'You, stopping.']] },
  { id: 'sit_longer', a: 'social', b: 'quiet', zh: [[0, '我可以坐这儿吗？'], [1, '可以。……可以多坐一会儿。']], en: [[0, 'May I sit here?'], [1, 'Yes. …You may sit a while.']] },
  { id: 'both_talking', a: 'social', b: 'social', zh: [[0, '我正想找人说话！'], [1, '我也正想找人说话！']], en: [[0, 'I was just looking for someone to talk to!'], [1, 'So was I!']] },
  { id: 'where_moon_falls', a: 'curious', b: 'social', zh: [[0, '月亮要是掉下来，会掉在哪？'], [1, '人最多的地方。它喜欢热闹。']], en: [[0, 'If the moon fell, where would it land?'], [1, 'Wherever the crowd is. It likes company.']] },
  { id: 'nice_talk', a: 'quiet', b: 'quiet', zh: [[0, '……'], [1, '……'], [0, '今天聊得很开心。']], en: [[0, '…'], [1, '…'], [0, 'What a nice talk.']] },
];
export const SCENE = new Map(SCENES.map((s) => [s.id, s]));

export interface Speaker { role: NpcRole | null; trait: Trait }
const matches = (w: Who, s: Speaker) => (s.role ? w === s.role : w === 'player' || w === s.trait);

/** Returns the scene and whether the initiator speaks first. */
export function pickScene(a: Speaker, b: Speaker, ...seed: Array<string | number>): { id: string; swapped: boolean } | null {
  const fits = SCENES.flatMap((s) => [
    ...(matches(s.a, a) && matches(s.b, b) ? [{ id: s.id, swapped: false }] : []),
    ...(matches(s.a, b) && matches(s.b, a) ? [{ id: s.id, swapped: true }] : []),
  ]);
  return fits.length ? fits[hash32('scene', ...seed) % fits.length] : null;
}
export const sceneLines = (id: string, locale: Locale) => SCENE.get(id)?.[locale] ?? [];
