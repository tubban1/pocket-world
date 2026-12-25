/** Development aid: draw sample cards without a database. `tsx scripts/cards-preview.ts [zh|en]` */
import { writeFileSync } from 'node:fs';
import { PACK, endingText, hookText } from '../src/content/index.ts';
import { TEMPLATE, ALL_ENDINGS } from '../src/domain/events.ts';
import type { EndingId, Locale, OutcomeCode, TemplateId } from '../src/domain/types.ts';
import { drawInvite, drawStory } from '../src/server/cards.ts';
const l = (process.argv[2] ?? 'zh') as Locale, names = l === 'zh' ? ['豆沙', '青梅'] : ['Biscuit', 'Clover'], url = 'https://pocket.world2.co/s/AbCdEfGhIjKlMnOpQrStUv', of = (o: OutcomeCode): TemplateId => (['FOUND', 'REPAIRED', 'CANDLE_FEST'].includes(o) ? 'moon_lantern' : ['TREEHOUSE', 'GARDEN_HIDEOUT'].includes(o) ? 'treehouse' : 'mystery_parcel');
const looks = [{ species: 'fox', seed: 4243, trait: 'curious', role: null }, { species: 'bird', seed: 90121, trait: 'social', role: null }, { species: 'badger', seed: 1000, trait: 'quiet', role: 'repairer' }] as any[];
for (const code of ['FOUND', 'CANDLE_FEST', 'TREEHOUSE', 'GARDEN_HIDEOUT', 'DELIVERED', 'RETURNED_SAFE', 'REPAIRED'] as OutcomeCode[]) for (const shape of ['wide', 'tall'] as const) {
  const id = ALL_ENDINGS.filter((e) => e.startsWith(code))[code.length % 3] as EndingId, t = of(code), e = endingText(l, id, names), slots = TEMPLATE[t].slots.filter((s) => !s.optional), at = Date.now();
  writeFileSync(`.scratch/shots/card-${l}-${code}-${shape}.png`, await drawStory(l, shape, { template_id: t, outcome_code: code, title: e.title, ending_text: e.text, url, roads: slots.map((s, i) => ({ slot_name: '', name: names[i], filled_by: 'PLAYER', choice_id: s.choices[0] })) as any }, looks.slice(0, code === 'TREEHOUSE' ? 3 : 2))); console.log(code, shape, Date.now() - at, 'ms');
}
for (const t of ['moon_lantern', 'treehouse', 'mystery_parcel'] as TemplateId[]) for (const shape of ['wide', 'tall'] as const) writeFileSync(`.scratch/shots/card-${l}-${t}-${shape}.png`, await drawInvite(l, shape, { template_id: t, hook: hookText(l, t, Number(process.argv[3] ?? 0)), clue: PACK[l].tpl[t].slots[TEMPLATE[t].slots[1].id].clues[0], public_character_name: names[0], joinable: true, echo_available: false, ending_title: null, inviter: { appearance_id: 'fox', look_seed: 4243, trait: 'curious', has_chosen: true } } as any, url));
