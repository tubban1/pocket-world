import { effect } from '@preact/signals';
import { TEMPLATE } from '../domain/events.ts';
import { LOCATIONS, type LocationId, type TemplateId } from '../domain/types.ts';
import { locale, pack, say } from './i18n.ts';
import type { Person as Figurine, Town } from './scene/engine.ts';
import { autopilot, draft, hour, invite, marks, mine, moments, now, panel, people, phase, publicCard, self, stories, wideView, type Person } from './store.ts';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The scene shows what the store knows, and turns taps into panels. It holds no game rules. */
export async function mountStage(canvas: HTMLCanvasElement, layer: HTMLElement): Promise<Town> {
  const { Town } = await import('./scene/engine.ts'), town = await Town.create(canvas, layer, { calm: calm() }); town.now = now;
  const look = (p: Person): Figurine => ({ id: p.character_id, name: p.nickname, species: p.appearance_id, seed: p.look_seed, trait: p.trait, role: p.npc_role, at: p.travel ? p.travel.path.at(-1)! : p.location_id, path: p.travel?.path ?? null, started: p.travel ? Date.parse(p.travel.started_at) : 0, arrive: p.travel ? Date.parse(p.travel.arrive_at) : 0, doing: p.activity && Date.parse(p.activity.ends_at) > now() ? p.activity.kind : null, me: p.character_id === self.peek()?.character_id });
  const stageAt = (): LocationId => (phase.value === 'invite' && invite.value ? TEMPLATE[invite.value.event.template_id as TemplateId].location : 'square');
  effect(() => {
    const cast = people.value.map(look), d = draft.value;
    if (phase.value === 'landing' || phase.value === 'invite') {
      if (!self.value) cast.push({ id: 'draft', name: d.nickname, species: d.appearance_id, seed: d.look_seed, trait: d.trait, role: null, at: stageAt(), path: null, started: 0, arrive: 0, doing: null, me: true });
      const host = invite.value?.event.inviter; if (phase.value === 'invite' && host) { const twin = cast.findIndex((p) => !p.me && !p.role && p.species === host.appearance_id && p.seed === host.look_seed); if (twin >= 0) cast.splice(twin, 1); cast.push({ id: 'host', name: invite.value.event.public_character_name ?? say('a_friend'), species: host.appearance_id, seed: host.look_seed, trait: host.trait, role: null, at: stageAt(), path: null, started: 0, arrive: 0, doing: null, me: false }); }
    }
    town.people(cast);
  });
  effect(() => { town.setMarks(marks.value.map((m) => ({ id: m.event_id, spot: m.spot, outcome_code: m.outcome_code, ending_id: m.ending_id, decor: m.decor, label: `${pack().spot[m.spot as keyof ReturnType<typeof pack>['spot']]} · ${pack().ending[m.ending_id as keyof ReturnType<typeof pack>['ending']]?.title ?? ''}` }))); });
  effect(() => { town.stories(phase.value === 'landing' ? [{ id: 'hook', template: 'moon_lantern', at: 'square', mine: true, title: pack().tpl.moon_lantern.title }] : phase.value === 'invite' && invite.value ? [{ id: 'hook', template: invite.value.event.template_id, at: stageAt(), mine: true, title: invite.value.event.title }] : phase.value !== 'town' ? [] : stories.value.filter((s) => s.state === 'OPEN' || s.state === 'ACTIVE').filter((s) => s.my_slot || s.open_slots > 0).sort((a, b) => Number(!!b.my_slot) - Number(!!a.my_slot)).filter((s, i, all) => all.findIndex((o) => o.location_id === s.location_id) === i).map((s) => ({ id: s.event_id, template: s.template_id, at: s.location_id, mine: !!s.my_slot, title: s.title }))); });
  effect(() => { locale.value; town.words({ place: Object.fromEntries(LOCATIONS.map((l) => [l, pack().loc[l]])) as Record<LocationId, string>, goto: (p) => say('goto', { place: p }) }); });
  town.onNight = (g) => { document.documentElement.classList.toggle('night', g > 0.62); }; town.time(hour(), true); setInterval(() => town.time(hour()), 2000);
  const me = () => { const c = self.peek(); town.look(c ? { person: c.character_id } : 'square'); };
  moments.say = (id, text, delay) => town.say(id, text, delay); moments.cheer = (id) => town.cheer(id); moments.look = (at, w) => { wideView.value = false; if (at === 'me') me(); else town.look(at, w); };
  town.onPick = (p) => {
    if (phase.peek() !== 'town') { if (p.kind === 'person') town.cheer(p.id); return; } if (panel.peek().k === 'hidden' || panel.peek().k === 'ending') return;
    if (p.kind === 'person') { panel.value = p.id === self.peek()?.character_id ? { k: 'me' } : { k: 'person', id: p.id }; if (p.id !== self.peek()?.character_id) town.look({ person: p.id }); }
    if (p.kind === 'place') { panel.value = { k: 'place', id: p.id }; town.look(p.id); } if (p.kind === 'story') { panel.value = { k: 'story', id: p.id }; const s = stories.peek().find((x) => x.event_id === p.id); if (s) town.look(s.location_id); } if (p.kind === 'mark') { panel.value = { k: 'mark', id: p.id }; const m = marks.peek().find((x) => x.event_id === p.id); if (m) town.look({ spot: m.spot }); }
  };
  let first = true; effect(() => { const p = phase.value, c = publicCard.value, i = invite.value; if (p === 'loading' || p === 'offline') return; if (p === 'landing') town.look('square', undefined, first); if (p === 'invite' && i) town.look(TEMPLATE[i.event.template_id as TemplateId].location, undefined, first); if (p === 'card' && c) town.look(TEMPLATE[c.template_id as TemplateId].location, undefined, first); if (p === 'town' && first) { const s = self.peek(); town.look(s?.location_id ?? 'square', undefined, true); } first = false; });
  effect(() => { if (wideView.value) town.look('town'); });
  /** Follow the character while it walks; let go as soon as the person looks elsewhere. */
  setInterval(() => { const c = self.peek(), k = panel.peek().k; if (c?.travel && phase.peek() === 'town' && k === 'idle' && !wideView.peek()) town.follow(c.character_id); }, 400);
  void autopilot; void mine; town.begin(); (window as any).__town = town; return town;
}
