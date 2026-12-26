import { describe, expect, it } from 'vitest';
import { PACK, clueText, diaryText, endingText, hookText } from '../../src/legacy/content/index.ts';
import { SCENE, sceneLines } from '../../src/legacy/content/scenes.ts';
import { ALL_ENDINGS, TEMPLATE, blend, readyToResolve, resolve } from '../../src/legacy/domain/events.ts';
import { lastNode, recover, shortestPath, worldClock } from '../../src/legacy/domain/map.ts';
import { decide, type Mind, type Scene } from '../../src/legacy/domain/mind.ts';
import { DEFAULT_POLICY, LOCATIONS, TEMPLATES, TRAITS, type ChoiceId } from '../../src/legacy/domain/types.ts';

describe('story rules', () => {
  const table: Record<string, string> = {
    'moon_lantern woods verify': 'FOUND', 'moon_lantern woods backup': 'CANDLE_FEST', 'moon_lantern cafe verify': 'REPAIRED', 'moon_lantern cafe backup': 'CANDLE_FEST',
    'treehouse canopy wood': 'TREEHOUSE', 'treehouse canopy reeds': 'GARDEN_HIDEOUT', 'treehouse ground wood': 'GARDEN_HIDEOUT', 'treehouse ground reeds': 'GARDEN_HIDEOUT',
    'mystery_parcel square open_clue': 'DELIVERED', 'mystery_parcel garden ask_postman': 'DELIVERED', 'mystery_parcel square ask_postman': 'RETURNED_SAFE', 'mystery_parcel garden open_clue': 'RETURNED_SAFE',
  };
  it('A02 every combination of core choices reaches the outcome documented in docs/02', () => {
    let n = 0;
    for (const t of TEMPLATES) {
      const [a, b] = TEMPLATE[t].slots;
      for (const x of a.choices) for (const y of b.choices) {
        for (const ta of TRAITS) for (const tb of TRAITS) for (let seed = 0; seed < 5; seed++) {
          const r = resolve(t, [{ slot_id: a.id, choice_id: x, trait: ta }, { slot_id: b.id, choice_id: y, trait: tb }], seed)!;
          expect(r.outcome).toBe(table[`${t} ${x} ${y}`]);
          if (ta === tb) expect(r.ending).toBe(`${r.outcome}.${ta}`); else expect([ta, tb]).toContain(r.ending.split('.')[1]);
        }
        n++;
      }
    }
    expect(n).toBe(12);
  });
  it('in every story each person can change the outcome, whatever the other one did or can still do', () => {
    for (const t of TEMPLATES) {
      const [a, b] = TEMPLATE[t].slots;
      const out = (x: ChoiceId, y: ChoiceId) => resolve(t, [{ slot_id: a.id, choice_id: x, trait: 'quiet' }, { slot_id: b.id, choice_id: y, trait: 'quiet' }], 1)!.outcome;
      expect(b.choices.some((y) => out(a.choices[0], y) !== out(a.choices[1], y)), `${t}: first seat matters`).toBe(true);
      expect(a.choices.some((x) => out(x, b.choices[0]) !== out(x, b.choices[1])), `${t}: second seat matters`).toBe(true);
    }
  });
  it('a missing choice uses the documented fallback; nobody choosing ends without an outcome', () => {
    expect(resolve('moon_lantern', [{ slot_id: 'observer', choice_id: 'verify', trait: 'quiet' }], 1)!.outcome).toBe('FOUND');
    expect(resolve('moon_lantern', [{ slot_id: 'investigator', choice_id: 'cafe', trait: 'quiet' }], 1)!.outcome).toBe('CANDLE_FEST');
    expect(resolve('moon_lantern', [{ slot_id: 'investigator', choice_id: null, trait: 'quiet' }], 1)).toBeNull();
    expect(readyToResolve('treehouse', [{ slot_id: 'designer', choice_id: 'canopy', trait: 'quiet' }, { slot_id: 'materials', choice_id: 'wood', trait: 'quiet' }])).toBe(true);
    expect(readyToResolve('treehouse', [{ slot_id: 'designer', choice_id: 'canopy', trait: 'quiet' }, { slot_id: 'materials', choice_id: 'wood', trait: 'quiet' }, { slot_id: 'decorator', choice_id: null, trait: 'quiet' }])).toBe(false);
  });
  it('the ending’s colour comes from the people who chose, with a stable tie-break', () => {
    expect(blend(['quiet', 'quiet', 'social'], 7)).toBe('quiet');
    expect(blend(['curious', 'social'], 99)).toBe(blend(['curious', 'social'], 99));
    expect(ALL_ENDINGS).toHaveLength(21);
  });
});
describe('map and time', () => {
  it('walks the shortest road and stops at the last place truly reached', () => {
    expect(shortestPath('home', 'woods')).toEqual(['home', 'square', 'garden', 'woods']);
    const t = { path: shortestPath('cafe', 'woods'), started_at: 0, arrive_at: 30_000 };
    expect([lastNode(t, 9_999), lastNode(t, 10_000), lastNode(t, 25_000), lastNode(t, 99_000)]).toEqual(['cafe', 'square', 'garden', 'woods']);
  });
  it('energy recovers by itself to a floor, never past it, and keeps the remainder', () => {
    expect(recover(10, 0, 150_000)).toEqual({ energy: 14, at: 120_000 });
    expect(recover(59, 0, 600_000).energy).toBe(60);
    expect(recover(80, 0, 600_000).energy).toBe(80);
    expect(worldClock(0).phase).toBe('night');
  });
});
describe('behaviour', () => {
  const mind: Mind = { id: 'm', role: null, trait: 'curious', location: 'square', energy: 80, bag: {}, gatherReady: true, policy: DEFAULT_POLICY, tick: 0, hour: 12 };
  const scene: Scene = { nearby: [], event: null, joinable: [], startable: ['moon_lantern'] };
  it('same mind and moment give the same decision; temperaments drift to different places', () => {
    for (let tick = 0; tick < 50; tick++) expect(decide({ ...mind, tick }, scene)).toEqual(decide({ ...mind, tick }, scene));
    const goes = (trait: Mind['trait']) => { const n: Record<string, number> = {}; for (let tick = 0; tick < 3000; tick++) { const i = decide({ ...mind, trait, tick }, { ...scene, startable: [] }); if (i.kind === 'move') n[i.to] = (n[i.to] ?? 0) + 1; } return n; };
    expect(goes('curious').woods).toBeGreaterThan(goes('social').woods * 2);
    expect(goes('social').cafe).toBeGreaterThan(goes('quiet').cafe);
  });
  it('autopilot respects its limits and leaves big decisions to its person until the last moment', () => {
    const strict = { ...DEFAULT_POLICY, allow_social: false, allow_public_events: false, allowed_locations: ['square', 'cafe'] as never };
    for (let tick = 0; tick < 500; tick++) {
      const i = decide({ ...mind, tick, policy: strict }, { ...scene, nearby: [{ id: 'n', role: 'host', affinity: 5, sinceChatMs: null, open: true, wantsGift: false }], joinable: [{ id: 'e', slot_id: 's', waitedMs: 1 }] });
      expect(['wait', 'move', 'rest', 'gather', 'craft']).toContain(i.kind);
      if (i.kind === 'move') expect(['square', 'cafe']).toContain(i.to);
    }
    const event = { id: 'e', template: 'moon_lantern' as const, slot_id: 'observer', chosen: false, msLeft: 300_000, eligible: ['verify', 'backup'] as ChoiceId[] };
    expect(decide(mind, { ...scene, event }).kind).not.toBe('choose');
    expect(decide(mind, { ...scene, event: { ...event, msLeft: 60_000 } }).kind).toBe('choose');
  });
});
describe('words, in both languages', () => {
  it('every clue, hook, ending, diary line and scene exists and leaves no placeholder behind', () => {
    for (const l of ['zh', 'en'] as const) {
      for (const t of TEMPLATES) {
        for (let i = 0; i < PACK[l].tpl[t].hooks.length; i++) expect(hookText(l, t, i).length).toBeGreaterThan(4);
        for (const s of TEMPLATE[t].slots) { for (let seed = 0; seed < 4; seed++) expect(clueText(l, t, s.id, seed)).toBeTruthy(); for (const c of s.choices) expect(PACK[l].choice[c].label).toBeTruthy(); }
      }
      for (const e of ALL_ENDINGS) { const x = endingText(l, e, ['Ada', 'Bo']); expect(x.title && x.text).toBeTruthy(); expect(x.text).not.toMatch(/[{}]/); }
      for (const loc of LOCATIONS) expect(PACK[l].loc[loc]).toBeTruthy();
      for (const kind of Object.keys(PACK[l].diary)) for (const trait of TRAITS) for (let seed = 0; seed < 3; seed++)
        expect(diaryText(l, kind as never, trait, { loc: 'cafe', item: 'wood', who: 'Bo', story: 'treehouse', slot: 'designer', choice: 'wood', ending: 'FOUND.quiet', said: 'hi' }, seed)).not.toMatch(/[{}]|undefined/);
      for (const id of SCENE.keys()) expect(sceneLines(id, l).length).toBeGreaterThan(1);
    }
    expect(PACK.zh.tpl.moon_lantern.hooks.length).toBe(PACK.en.tpl.moon_lantern.hooks.length);
  });
});
