import { batch, computed, signal } from '@preact/signals';
import { TEMPLATE, hookIndex } from '../domain/events.ts';
import { worldClock } from '../domain/map.ts';
import { APPEARANCES, TRAITS, type AppearanceId, type ChoiceId, type LocationId, type NpcRole, type OutcomeCode, type TemplateId, type Trait } from '../domain/types.ts';
import { Refusal, Unreachable, uuid, type Me, type Transport } from './api.ts';
import { locale, pack, say } from './i18n.ts';

export interface Person { character_id: string; kind: 'PLAYER' | 'NPC'; nickname: string; appearance_id: AppearanceId; location_id: LocationId; travel: { path: LocationId[]; started_at: string; arrive_at: string } | null; npc_role: NpcRole | null; trait: Trait; look_seed: number; activity: { kind: 'rest' | 'gather'; started_at: string; ends_at: string } | null }
export interface Self extends Person { mode: 'MANUAL' | 'RULE' | 'AI'; paused: boolean; version: number; control_epoch: number; energy: number; inventory: { item_id: any; quantity: number }[]; policy: any; guest_expires_at: string | null; saved?: boolean }
export interface Seat { slot_id: string; slot_name: string; filled_by: 'PLAYER' | 'NPC' | 'ECHO' | null; character_id: string | null; name: string | null; has_chosen: boolean; choice_id: ChoiceId | null }
export interface Story { event_id: string; template_id: TemplateId; state: 'OPEN' | 'ACTIVE' | 'RESOLVED' | 'EXPIRED' | 'CANCELLED'; version: number; deadline: string; location_id: LocationId; open_slots: number; outcome_code: OutcomeCode | null; eligible_choices: ChoiceId[]; my_slot: string | null; title: string; hook: string; participants: Seat[]; my_clue: string | null; my_choice: ChoiceId | null; created_by_me: boolean; can_finish_solo: boolean; seats_reserved: boolean; ending_id: any; ending_title: string | null; ending_text: string | null; decor: ChoiceId | null; my_ending_is_new: boolean }
export interface Mark { spot: any; event_id: string; outcome_code: OutcomeCode; ending_id: string; decor: ChoiceId | null; names: string[]; placed_at: string; version: number }
export interface Gift { gift_id: string; status: string; version: number; item_id: any; from_character_id: string; from_name: string; to_character_id: string; expires_at: string }
export type Panel = { k: 'idle' } | { k: 'hidden' } | { k: 'place'; id: LocationId } | { k: 'person'; id: string } | { k: 'story'; id: string } | { k: 'mark'; id: string } | { k: 'ending'; id: string } | { k: 'share'; id: string } | { k: 'link'; id: string } | { k: 'book'; tab: 'diary' | 'album' | 'friends' } | { k: 'me' } | { k: 'auto' } | { k: 'save' } | { k: 'away'; lines: string[] };

export const phase = signal<'loading' | 'offline' | 'landing' | 'invite' | 'card' | 'town'>('loading');
export const self = signal<Self | null>(null), people = signal<Person[]>([]), stories = signal<Story[]>([]), marks = signal<Mark[]>([]), gifts = signal<Gift[]>([]);
export const panel = signal<Panel>({ k: 'idle' }), busy = signal(false), toast = signal<{ text: string; id: number } | null>(null), lost = signal(false), wideView = signal(false), cinema = signal(false), pulse = signal(0);
export const features = signal<Me['features']>({ login: false, ai: false }), signedIn = signal(false), choices = signal<Self[]>([]), invite = signal<any>(null), publicCard = signal<any>(null), notice = signal<'gone' | 'full' | null>(null), links = signal<Record<string, { public_id: string; url: string }>>({}), shares = signal<Record<string, any>>({}), heard = signal<string[]>([]);
export const draft = signal<{ nickname: string; appearance_id: AppearanceId; trait: Trait; look_seed: number }>({ nickname: '', appearance_id: 'fox', trait: 'curious', look_seed: 1 });
export const autopilot = computed(() => !!self.value && self.value.mode !== 'MANUAL' && !self.value.paused);
export const mine = computed(() => stories.value.find((s) => s.my_slot && (s.state === 'OPEN' || s.state === 'ACTIVE')) ?? null);
export const others = computed(() => people.value.filter((p) => p.character_id !== self.value?.character_id));
export const lastMoon = computed<OutcomeCode | null>(() => [...marks.value].filter((m) => ['FOUND', 'REPAIRED', 'CANDLE_FEST'].includes(m.outcome_code)).sort((a, b) => b.placed_at.localeCompare(a.placed_at))[0]?.outcome_code ?? null);

export let api: Transport;
let offset = 0, cursor = 0, timer: ReturnType<typeof setTimeout> | undefined, misses = 0, polling: Promise<void> | null = null, chain: Promise<unknown> = Promise.resolve();
export const now = () => Date.now() + offset;
export const hour = () => worldClock(now()).hour;
/** Scene events the stage listens to; state stays in signals, moments travel here. */
export const moments = { say: (_id: string, _text: string, _delay: number) => {}, look: (_at: any, _w?: number) => {}, cheer: (_id: string) => {} };
const memory = { get: (k: string) => { try { return localStorage.getItem(`pw.${k}`); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(`pw.${k}`, v); } catch { /* private mode or sandbox */ } } };
export const seenStory = (id: string) => (memory.get('endings') ?? '').includes(id.slice(0, 8));
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const sync_ = (iso: string) => { offset = Date.parse(iso) - Date.now(); };

export function tell(text: string) { toast.value = { text, id: Date.now() }; const id = toast.value.id; setTimeout(() => { if (toast.value?.id === id) toast.value = null; }, 2600 + text.length * 60); }
const explain = (e: unknown) => { if (e instanceof Refusal) tell(e.message); else if (e instanceof Unreachable) tell(say('offline')); else { console.error(e); tell(say('offline')); } };

export function reroll() {
  const r = crypto.getRandomValues(new Uint32Array(4)), old = draft.value; let species = APPEARANCES[r[0] % APPEARANCES.length]; if (species === old.appearance_id && old.nickname) species = APPEARANCES[(APPEARANCES.indexOf(species) + 1 + (r[0] >>> 8) % 6) % APPEARANCES.length];
  const names = pack().nicknames.filter((n) => n !== old.nickname); draft.value = { nickname: names[r[1] % names.length], appearance_id: species, trait: TRAITS[r[2] % TRAITS.length], look_seed: r[3] >>> 1 };
}
export const landingHook = () => { const t = pack().tpl.moon_lantern; return { title: t.title, hook: t.hooks[hookIndex('moon_lantern', lastMoon.value)], clue: t.slots.investigator.clues[0], ask: t.slots.investigator.ask, choices: [...TEMPLATE.moon_lantern.slots[0].choices] as ChoiceId[] }; };

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────
export async function sync() {
  const s = await api.tool('get_world_snapshot', { character_id: self.value!.character_id }); sync_(s.server_time); cursor = s.cursor;
  batch(() => { self.value = { ...self.value, ...s.my_character }; people.value = s.characters; stories.value = s.events; marks.value = s.marks; gifts.value = s.gifts; });
}
function upsert<T>(list: T[], item: T, key: keyof T) { const i = list.findIndex((x) => x[key] === item[key]); return i < 0 ? [...list, item] : list.map((x, n) => (n === i ? item : x)); }
function hear(d: { lines: { speaker_id: string; text: string }[]; location_id: string }) {
  d.lines.forEach((l, i) => { moments.say(l.speaker_id, l.text, i * 2100); }); const name = (id: string) => people.value.find((p) => p.character_id === id)?.nickname ?? '';
  heard.value = [...heard.value, ...d.lines.map((l) => `${name(l.speaker_id)}: ${l.text}`)].slice(-20);
}
function apply(changes: any[], fresh: boolean) {
  const ended: string[] = [];
  batch(() => {
    for (const c of changes) {
      const d = c.data; if (!d) continue;
      if (c.type === 'character_changed' || c.type === 'mode_changed') {
        if (d.gone) people.value = people.value.filter((p) => p.character_id !== c.entity_id);
        else { if (d.character_id === self.value?.character_id && d.version !== undefined) self.value = { ...self.value!, ...d }; people.value = upsert(people.value, d, 'character_id'); }
      } else if (c.type === 'event_changed') {
        const was = stories.value.find((s) => s.event_id === d.event_id); if (was && was.version > d.version) continue; stories.value = upsert(stories.value, d, 'event_id');
        if (d.my_slot && d.state === 'RESOLVED' && was?.state !== 'RESOLVED') ended.push(d.event_id); if (d.my_slot && d.state === 'EXPIRED' && was && was.state !== 'EXPIRED' && panel.value.k === 'story') panel.value = { k: 'story', id: d.event_id };
      } else if (c.type === 'mark_changed') marks.value = upsert(marks.value, d, 'spot');
      else if (c.type === 'gift_changed') gifts.value = d.status === 'OPEN' ? upsert(gifts.value, d, 'gift_id') : gifts.value.filter((g) => g.gift_id !== d.gift_id);
      else if (c.type === 'scene_played' && fresh && Date.parse(c.occurred_at) > now() - 20_000) hear(d);
    }
  });
  for (const id of ended) void reveal(id);
}
async function read() {
  if (!self.value) return;
  for (let more = true, n = 0; more && n < 6; n++) {
    let u: any;
    try { u = await api.tool('get_world_updates', { character_id: self.value.character_id, after_cursor: cursor }); } catch (e) { if (e instanceof Refusal && e.code === 'cursor_expired') { await sync(); return; } throw e; }
    sync_(u.server_time); cursor = u.next_cursor; apply(u.changes, true); more = u.has_more;
  }
}
/** One read at a time. Callers that need the very latest wait for a read that began after they asked. */
export async function poll() { while (polling) await polling.catch(() => {}); polling = read(); try { await polling; misses = 0; lost.value = false; pulse.value++; memory.set('seen', String(now())); } finally { polling = null; } }
function schedule() {
  clearTimeout(timer); const lively = !!mine.value || !!self.value?.travel || !!self.value?.activity;
  timer = setTimeout(async () => { if (!document.hidden) { try { await poll(); } catch (e) { if (e instanceof Refusal && ['expired', 'not_found', 'unauthorized'].includes(e.code)) { self.value = null; void boot(api); return; } if (++misses > 1) lost.value = true; } } schedule(); }, document.hidden ? 15_000 : misses ? Math.min(20_000, 2500 * 2 ** misses) : lively ? 1800 : 3000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && self.value) void poll().catch(() => {}).then(schedule); });
addEventListener('offline', () => { if (self.value) lost.value = true; }); addEventListener('online', () => { if (self.value) void poll().catch(() => {}).then(schedule); });

// ── Doing ───────────────────────────────────────────────────────────────────────────────────────
/** Every write carries what we last saw. If only that was out of date and the decision still means the same, look again and repeat it once. */
async function write(name: string, extra: Record<string, unknown> = {}, event?: string): Promise<any> {
  const run = async () => {
    const attempt = () => { const c = self.value!, e = event ? stories.value.find((s) => s.event_id === event) : null; return api.tool(name, { character_id: c.character_id, expected_version: c.version, control_epoch: c.control_epoch, idempotency_key: uuid(), ...(event ? { event_id: event, expected_event_version: e?.version ?? 0 } : {}), ...extra }); };
    const before = event ? stories.value.find((s) => s.event_id === event) : null;
    try { return await attempt(); } catch (e) {
      if (!(e instanceof Refusal) || !['conflict', 'mode_conflict'].includes(e.code) || e.latest === undefined) throw e;
      await sync(); const after = event ? stories.value.find((s) => s.event_id === event) : null; if (before && (!after || after.my_slot !== before.my_slot || after.my_choice !== before.my_choice || !['OPEN', 'ACTIVE'].includes(after.state) && name !== 'create_story_share')) throw e; return attempt();
    }
  };
  const p = chain.catch(() => {}).then(run); chain = p; const d = await p;
  if (d.receipt?.entity_id === self.value?.character_id) self.value = { ...self.value!, version: Math.max(self.value!.version, d.receipt.version), control_epoch: d.receipt.control_epoch ?? self.value!.control_epoch };
  if (d.character) self.value = { ...self.value!, ...d.character }; if (d.event?.participants) stories.value = upsert(stories.value, d.event as Story, 'event_id'); return d;
}
/** Wrap a person's action: one at a time, visible while it runs, honest when it fails. */
export async function doing<T>(f: () => Promise<T>): Promise<T | undefined> { if (busy.value) return; busy.value = true; try { return await f(); } catch (e) { explain(e); if (self.value) void poll().catch(() => {}); } finally { busy.value = false; } }

export const walk = (to: LocationId) => doing(async () => { await write('move_character', { location_id: to }); await poll(); panel.value = { k: 'idle' }; moments.look('me'); });
export const stop = () => doing(async () => { await write('cancel_travel'); await poll(); });
export const rest = () => doing(async () => { await write('rest_character'); await poll(); });
export const gather = () => doing(async () => { await write('gather_resource', { resource_id: self.value!.location_id === 'woods' ? 'wood' : 'reeds' }); await poll(); });
export const craft = () => doing(async () => { await write('craft_item', { recipe_id: 'lantern_ornament' }); await poll(); tell(pack().item.souvenir_lantern.desc); });
export const talk = (id: string, message: string) => doing(async () => { await write('talk_character', { target_character_id: id, message }); await poll(); });
export const give = (id: string, item_id: string) => doing(async () => { await write('offer_gift', { target_character_id: id, item_id }); await poll(); tell(say('gift_sent', { name: people.value.find((p) => p.character_id === id)?.nickname ?? '' })); });
export const answerGift = (g: Gift, accept: boolean) => doing(async () => { await write('respond_gift', { gift_id: g.gift_id, expected_gift_version: g.version, accept }); gifts.value = gifts.value.filter((x) => x.gift_id !== g.gift_id); await poll(); });
export const block = (id: string) => doing(async () => { await write('block_character', { target_character_id: id, blocked: true }); panel.value = { k: 'idle' }; tell(say('blocked')); });
export const report = (id: string, category: string) => doing(async () => { await write('report_content', { target_character_id: id, category }); tell(say('reported')); });
export const setAuto = (on: boolean, policy?: any) => doing(async () => {
  await write('set_control_mode', { mode: on ? 'RULE' : 'MANUAL', paused: false, ...(policy ? { policy } : {}) }); await poll(); panel.value = { k: 'idle' }; const c = self.value!;
  if (on) { const lines = pack().diary.handed_over as Record<Trait, string[]>; moments.say(c.character_id, lines[c.trait][0], 300); } else { moments.cheer(c.character_id); tell(say('took', { name: c.nickname })); }
});

export const start = (template: TemplateId) => doing(async () => { const d = await write('start_event', { template_id: template }); panel.value = { k: 'story', id: d.event.event_id }; await poll(); });
export const join = (id: string) => doing(async () => { await write('join_event', {}, id); panel.value = { k: 'story', id }; await poll(); });
export const choose = (id: string, choice: ChoiceId) => doing(async () => { const d = await write('submit_choice', { choice_id: choice }, id); chosen(d.event); });
export const solo = (id: string) => doing(async () => { const s = stories.value.find((x) => x.event_id === id)!; const d = await write('submit_choice', { choice_id: s.my_choice, solo_finish: true }, id); chosen(d.event); });
export const leave = (id: string) => doing(async () => { await write('leave_event', {}, id); await poll(); stories.value = stories.value.filter((s) => s.event_id !== id); panel.value = { k: 'idle' }; });
function chosen(e: Story) { if (e.state === 'RESOLVED') void reveal(e.event_id); else { moments.cheer(self.value!.character_id); moments.say(self.value!.character_id, say('first_line'), 150); void poll().catch(() => {}); } }

const HELPERS: Record<TemplateId, NpcRole[]> = { moon_lantern: ['postman', 'host', 'repairer', 'explorer'], treehouse: ['gardener', 'explorer', 'shopkeeper', 'repairer'], mystery_parcel: ['postman', 'shopkeeper', 'host', 'gardener'] };
export const helper = (s: Story) => { const taken = new Set(stories.value.filter((x) => x.state === 'OPEN' || x.state === 'ACTIVE').flatMap((x) => x.participants.map((p) => p.character_id))); return HELPERS[s.template_id].map((r) => people.value.find((p) => p.npc_role === r)).find((p) => p && !taken.has(p.character_id)) ?? null; };
export const askNeighbor = (s: Story) => doing(async () => {
  let last: unknown; const first = helper(s)?.npc_role;
  for (const role of [first, ...HELPERS[s.template_id].filter((r) => r !== first)]) { if (!role) continue; try { await write('invite_neighbor', { npc_role: role }, s.event_id); await poll(); return; } catch (e) { last = e; if (!(e instanceof Refusal) || e.code !== 'resource_unavailable') throw e; } } throw last;
});
export const makeLink = (id: string) => doing(async () => { const d = await write('create_invitation', {}, id); links.value = { ...links.value, [id]: { public_id: d.public_id, url: d.url } }; panel.value = { k: 'link', id }; await poll(); });
export const dropLink = (id: string) => doing(async () => { await write('revoke_invitation', { public_id: links.value[id].public_id }, id); const { [id]: _, ...rest } = links.value; links.value = rest; await poll(); panel.value = { k: 'story', id }; });
export const makeShare = (id: string, consent: boolean) => doing(async () => { const d = await write('create_story_share', { consent_public_nickname: consent }, id); shares.value = { ...shares.value, [id]: { ...d, at: Date.now() } }; });
export const dropShare = (id: string) => doing(async () => { await write('revoke_story_share', { public_id: shares.value[id].public_id }, id); const { [id]: _, ...rest } = shares.value; shares.value = rest; tell(say('taken_down')); panel.value = { k: 'idle' }; });

const SPOT_OF: Record<OutcomeCode, string> = { FOUND: 'square_lantern', REPAIRED: 'square_lantern', CANDLE_FEST: 'pond_candles', TREEHOUSE: 'garden_tree', GARDEN_HIDEOUT: 'garden_hut', DELIVERED: 'cafe_mail', RETURNED_SAFE: 'cafe_mail' };
/** An ending deserves a moment: put the interface away, let the camera find what changed in town, then tell it. */
const revealing = new Set<string>();
export async function reveal(id: string) {
  if (revealing.has(id)) return; revealing.add(id); const s = stories.value.find((x) => x.event_id === id); if (!s?.outcome_code) return;
  memory.set('endings', `${memory.get('endings') ?? ''},${id.slice(0, 8)}`.slice(-900)); cinema.value = true; panel.value = { k: 'hidden' }; moments.look({ spot: SPOT_OF[s.outcome_code] }); await Promise.all([poll().catch(() => {}), wait(1900)]); if (self.value) moments.cheer(self.value.character_id); cinema.value = false; panel.value = { k: 'ending', id };
}

// ── Arriving ────────────────────────────────────────────────────────────────────────────────────
async function arrive(invitation_id?: string) {
  if (self.value) return; const d = draft.value; await api.prepare();
  const r = await api.tool('create_guest_character', { nickname: d.nickname, appearance_id: d.appearance_id, traits: d.trait, look_seed: d.look_seed, locale: locale.value, idempotency_key: uuid(), ...(invitation_id ? { invitation_id } : {}) }); self.value = r.character; await sync();
}
function settleIn() { phase.value = 'town'; if (api.kind === 'web' && location.pathname !== '/') history.replaceState(null, '', '/'); schedule(); }
/** The first minute: one choice makes the character real, opens the story and commits the decision. */
export const begin = (choice: ChoiceId) => doing(async () => {
  await arrive(); let id: string;
  try { const d = await write('start_event', { template_id: 'moon_lantern' }); id = d.event.event_id; panel.value = { k: 'story', id }; const r = await write('submit_choice', { choice_id: choice }, id); chosen(r.event); } finally { settleIn(); }
});
/** A friend’s seat, or the road they did not take. */
export const accept = (source: { public_id: string; template_id: TemplateId; joinable: boolean; event_id?: string; version?: number; slot_id: string | null }, choice: ChoiceId) => doing(async () => {
  await arrive(source.joinable ? source.public_id : undefined);
  if (mine.value && mine.value.event_id !== source.event_id) { settleIn(); panel.value = { k: 'story', id: mine.value.event_id }; tell(say('chose', { did: pack().tpl[mine.value.template_id].title })); return; }
  try {
    let id = source.event_id;
    if (source.joinable) { const c = self.value!, d = await api.tool('join_event', { character_id: c.character_id, expected_version: c.version, control_epoch: c.control_epoch, idempotency_key: uuid(), event_id: id, expected_event_version: source.version, invitation_id: source.public_id, ...(source.slot_id ? { slot_id: source.slot_id } : {}) }).catch(async (e) => {
      if (!(e instanceof Refusal) || e.latest === undefined) throw e; await sync(); const again = await api.tool('get_invitation', { public_id: source.public_id }), n = self.value!; if (!again.event.joinable) throw e;
      return api.tool('join_event', { character_id: n.character_id, expected_version: n.version, control_epoch: n.control_epoch, idempotency_key: uuid(), event_id: id, expected_event_version: again.event.version, invitation_id: source.public_id, ...(again.event.slot_id ? { slot_id: again.event.slot_id } : {}) }); });
      await sync(); stories.value = upsert(stories.value, d.event as Story, 'event_id'); id = d.event.event_id; } else { const d = await write('start_event', { template_id: source.template_id, echo_of: source.public_id }); id = d.event.event_id; }
    panel.value = { k: 'story', id: id! }; const r = await write('submit_choice', { choice_id: choice }, id); settleIn(); chosen(r.event);
  } catch (e) { settleIn(); panel.value = { k: 'idle' }; throw e; }
});
export const enter = () => doing(async () => { await arrive(); panel.value = { k: 'idle' }; settleIn(); moments.look('me'); });

async function resume() {
  const last = Number(memory.get('seen') ?? 0); await sync(); settleIn(); moments.look('me');
  const live = mine.value; if (live) { panel.value = { k: 'story', id: live.event_id }; }
  if (!last || now() - last < 8 * 60_000) return;
  const d = await api.tool('get_diary', { character_id: self.value!.character_id, limit: 30 }).catch(() => null), lines = (d?.entries ?? []).filter((e: any) => Date.parse(e.occurred_at) > last).map((e: any) => e.text).slice(0, 4);
  if (lines.length) panel.value = { k: 'away', lines };
}
async function preview() { const w = await api.tool('open_world', {}); sync_(w.server_time); batch(() => { people.value = w.characters; marks.value = w.marks; }); }

export async function boot(t: Transport, opened?: { invite?: any; card?: any }) {
  api = t; clearTimeout(timer); if (!draft.value.nickname) reroll();
  try {
    const route = t.kind === 'web' ? /^\/([is])\/([A-Za-z0-9_-]{16,128})$/.exec(location.pathname) : null;
    const [me] = await Promise.all([t.me(), preview()]); features.value = me.features; signedIn.value = me.signed_in; choices.value = me.characters; self.value = me.characters[0] ?? null;
    const landing = async () => { if (self.value) { await resume(); if (new URLSearchParams(location.search).has('save') && me.signed_in && !self.value.saved) { history.replaceState(null, '', '/'); panel.value = { k: 'save' }; } } else phase.value = 'landing'; };
    if (route?.[1] === 'i' || opened?.invite) {
      try {
        const v = opened?.invite ?? (await t.tool('get_invitation', { public_id: route![2] })); t.track('invite_open', v.event.event_id); if (self.value) await sync(); const own = stories.value.find((s) => s.event_id === v.event.event_id && s.my_slot);
        if (own) { links.value = { [own.event_id]: { public_id: v.public_id, url: v.url } }; settleIn(); panel.value = own.state === 'RESOLVED' ? { k: 'ending', id: own.event_id } : own.created_by_me && own.open_slots ? { k: 'link', id: own.event_id } : { k: 'story', id: own.event_id }; return; }
        if (v.event.joinable || v.event.echo_available) { invite.value = v; phase.value = 'invite'; return; } notice.value = 'full';
      } catch (e) { if (!(e instanceof Refusal)) throw e; notice.value = 'gone'; }
      await landing(); return;
    }
    if (route?.[1] === 's' || opened?.card) { try { publicCard.value = opened?.card ?? (await t.tool('get_public_story', { public_id: route![2] })); if (self.value) await sync(); phase.value = 'card'; return; } catch (e) { if (!(e instanceof Refusal)) throw e; notice.value = 'gone'; } }
    await landing();
  } catch (e) { console.error(e); phase.value = 'offline'; }
}
/** Back to the front door after deletion or sign-out. */
export async function restart() { clearTimeout(timer); batch(() => { self.value = null; stories.value = []; gifts.value = []; links.value = {}; shares.value = {}; panel.value = { k: 'idle' }; draft.value = { ...draft.value, nickname: '' }; phase.value = 'loading'; }); await boot(api); }
export const save = () => doing(async () => { const d = await api.save(self.value!); self.value = { ...self.value!, ...d.character, saved: true }; choices.value = [self.value!]; signedIn.value = true; await sync(); schedule(); panel.value = { k: 'idle' }; tell(say('kept', { name: self.value!.nickname })); });
export const signOut = () => doing(async () => { await api.signOut!(); }).then(restart);
export const erase = () => doing(async () => { const c = self.value!; await write(c.saved ? 'delete_character' : 'delete_guest_character', c.saved ? { confirm: true } : {}); tell(say('deleted', { name: c.nickname })); return true; }).then((ok) => (ok ? restart() : undefined));
export const pickCharacter = (c: Self) => doing(async () => { self.value = c; panel.value = { k: 'idle' }; await sync(); schedule(); moments.look('me'); });
