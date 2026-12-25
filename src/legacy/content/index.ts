import { clueIndex } from '../domain/events.ts';
import { hash32, pick } from '../domain/rng.ts';
import type { ChoiceId, EndingId, ItemId, Locale, LocationId, NpcRole, OutcomeCode, TemplateId, Trait } from '../domain/types.ts';
import { en } from './en.ts';
import type { DiaryKind, Pack } from './pack.ts';
import { sceneLines } from './scenes.ts';
import { zh } from './zh.ts';

export type { DiaryKind, Pack } from './pack.ts';
export { sceneLines } from './scenes.ts';
export const PACK: Record<Locale, Pack> = { zh, en };
export const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export const clueText = (l: Locale, t: TemplateId, slot: string, seed: number) => {
  const c = PACK[l].tpl[t].slots[slot].clues;
  return c[clueIndex(seed, slot, c.length)];
};
export const hookText = (l: Locale, t: TemplateId, i: number) => PACK[l].tpl[t].hooks[i] ?? PACK[l].tpl[t].hooks[0];

/** `names` is ordered by seat. The first name is always someone who really decided. */
export function endingText(l: Locale, id: EndingId, names: string[]) {
  const e = PACK[l].ending[id];
  const someone = PACK[l].someone;
  return { title: e.title, text: fill(e.text, { a: names[0] ?? someone, b: names[1] ?? someone }) };
}
export function joinNames(l: Locale, names: string[]) {
  const n = names.length ? names : [PACK[l].someone];
  return l === 'zh' ? n.join('和') : n.length < 2 ? n[0] : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
}
export function npcReply(l: Locale, role: NpcRole, affinity: number, gossip: { outcome: OutcomeCode; names: string[] } | null, ...seed: Array<string | number>) {
  if (gossip && hash32('gossip', ...seed) % 3 === 0) return fill(PACK[l].gossip[gossip.outcome], { names: joinNames(l, gossip.names) });
  const level = affinity >= 10 ? 2 : affinity >= 3 ? 1 : 0;
  return pick(PACK[l].greet[role][level], 'greet', ...seed);
}
export interface DiaryParams {
  loc?: LocationId; item?: ItemId; who?: string; who_id?: string; who_role?: NpcRole; story?: TemplateId; slot?: string;
  choice?: ChoiceId; ending?: EndingId; scene?: string; said?: string;
}
export function diaryText(l: Locale, kind: DiaryKind, trait: Trait, p: DiaryParams, seed: number): string {
  const c = PACK[l];
  const src = c.diary[kind];
  const lines = Array.isArray(src) ? src : src[trait];
  const scene = p.scene ? sceneLines(p.scene, l) : [];
  const last = scene.length ? scene[scene.length - 1][1] : p.said ?? '';
  return fill(pick(lines, seed), {
    loc: p.loc ? c.loc[p.loc] : '', item: p.item ? c.item[p.item].name : '',
    who: p.who_role ? c.npc[p.who_role].name : p.who ?? c.someone,
    story: p.story ? c.tpl[p.story].title : '', slot: p.story && p.slot ? c.tpl[p.story].slots[p.slot]?.name ?? '' : '',
    did: p.choice ? c.choice[p.choice].did : '', ending: p.ending ? c.ending[p.ending].title : '',
    line: last ? (l === 'zh' ? `“${last}”` : `“${last}”`) : '',
  }).trim();
}
/** Quick lines a visitor may say to anyone, including people they have not met. */
export const PHRASES: Record<Locale, string[]> = {
  zh: ['你好呀。', '最近镇上有什么新鲜事？', '今天的光很好看。', '一起走走？', '谢谢你。'],
  en: ['Hello there.', 'Any news around town?', 'The light is lovely today.', 'Walk with me?', 'Thank you.'],
};
