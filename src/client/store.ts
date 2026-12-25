import { batch, computed, signal } from '@preact/signals';
import { BIOME, ELEMENT, tension, type Biome, type Element } from '../world/elements.ts';
import { idea } from '../world/dream.ts';
import { RULES } from '../world/rules.ts';
import { Refusal, Unreachable, uuid, type Me, type Transport } from './api.ts';
import { locale, t } from './i18n.ts';
import type { ScenePlanet, Stage } from './scene/stage.ts';
import { chime } from './sound.ts';

export type View = 'boot' | 'landing' | 'egg' | 'share' | 'visit' | 'home' | 'arena' | 'offline' | 'gone';
export const view = signal<View>('boot'), sight = signal<any>(null), me = signal<Me | null>(null), panel = signal<'' | 'others' | 'planet' | 'agent'>(''), door = signal<Transport>(null!);
/** What the player is holding and looking at. Everything on screen follows from these. */
export const orbs = signal<string[]>([]), kind = signal<'life' | 'object'>('life'), concept = signal(''), place = signal<string | null>(null), who = signal<string | null>(null), sky = signal<string | null>(null), busy = signal('');
export const born = signal<{ entity: any; receipt?: any; from?: string } | null>(null), film = signal(false), said = signal<{ text: string; id: number } | null>(null), caption = signal(''), raising = signal(0), /** Between two planets there is only dark. */ dark = signal(false), plain = signal(false), clock = signal(Date.now()), log = signal<any[]>([]), carry = signal<{ kind: 'egg' | 'share'; id: string; url: string; entity: any; look?: any } | null>(null), gift = signal<any>(null), shown = signal<any>(null), score = signal<any>(null), key = signal<{ key?: string; expires_at?: string } | null>(null), ideaSeed = signal(Math.floor(Math.random() * 1e6));
export const planet = computed(() => sight.value?.planet ?? null), mine = computed(() => !!sight.value?.owner), units = computed<{ resource_id: string; element: Element; name: string }[]>(() => (mine.value ? planet.value?.resources ?? [] : [])), chosen = computed(() => orbs.value.map((id) => units.value.find((u) => u.resource_id === id)).filter((u) => !!u)), mix = computed(() => (chosen.value.length > 1 ? tension(chosen.value.map((u) => u.element)) : null));
export const being = (id: string | null) => planet.value?.entities.find((e: any) => e.entity_id === id) ?? null, land = (id: string | null) => planet.value?.regions.find((r: any) => r.region_id === id) ?? null, openSky = computed(() => planet.value?.events.find((e: any) => e.status === 'open') ?? null), run = computed(() => (planet.value?.mode === 'manual' || !planet.value?.mode ? null : planet.value.mode as 'rule' | 'external' | 'hosted'));
/** Energy keeps coming back while you watch, at the rate the server uses. */
export const energy = computed(() => { const e = planet.value?.energy; if (!e) return { now: 0, max: 10, next: 0 }; const at = e.next_at ? Date.parse(e.next_at) : 0; if (!at) return { now: e.now, max: e.max, next: 0 }; const over = clock.value - at, more = over < 0 ? 0 : 1 + Math.floor(over / RULES.energyMs), now = Math.min(e.max, e.now + more); return { now, max: e.max, next: now >= e.max ? 0 : Math.max(1, Math.ceil((RULES.energyMs - ((((over % RULES.energyMs) + RULES.energyMs) % RULES.energyMs) || 0)) / 1000)) }; });
export const spark = computed(() => { const c = chosen.value.map((u) => u.element); return c.length ? idea(c, ideaSeed.value + c.reduce((n, e) => n * 9 + e.length + e.charCodeAt(0), 7), kind.value).text[locale.value] : ''; });
export const waiting = computed(() => { const b = sight.value?.inbox; if (!b) return 0; return b.trades.filter((x: any) => !x.mine).length + b.challenges.filter((x: any) => !x.mine && x.status === 'asked').length + b.collisions.filter((x: any) => !x.mine && x.status === 'asked').length; });

export let stage: Stage | null = null; let home: string | null = null, cursor = 0, soon: ReturnType<typeof setTimeout> | undefined, touched = 0, own = new Set<string>(), left = 0;
export const setStage = (s: Stage | null) => { stage = s; };
export const touch = () => { touched = Date.now(); };
export const say = (text: string) => { said.value = { text, id: Math.random() }; };
const storage = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* a frame without storage still works */ } return null; };
const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** Waits as long as the picture needs, and not at all when nothing moves. */
const pace = (ms: number) => (stage && !stage.still ? stage.beat(ms / 1000) : Promise.resolve());
function trouble(e: unknown) { if (e instanceof Refusal) say(e.message); else if (e instanceof Unreachable) say(t('offline')); else { console.error(e); say(t('offline')); } }

// ── Drawing ─────────────────────────────────────────────────────────────────────────────────────
const NEUTRAL = { heat: 50, water: 50, light: 50, charge: 50, song: 50 };
const scenery = (p: any, egg?: ScenePlanet['egg']): ScenePlanet => ({ world_id: p.world_id ?? 'guest', biome: p.biome, look: p.look, regions: p.regions, climate: p.climate ? Object.fromEntries(Object.entries(p.climate).map(([k, v]: any) => [k, v.now])) as any : { ...NEUTRAL, ...BIOME[p.biome as Biome].climate }, entities: (p.entities ?? []).filter((e: any) => e.genome), marks: p.marks ?? [], events: (p.events ?? []).filter((e: any) => e.status === 'open'), visitor: sight.value?.inbox?.collisions.find((c: any) => c.status === 'met' && Date.parse(c.ends_at) > Date.now())?.planet ?? null, egg: egg ?? null });
let egg: ScenePlanet['egg'] = null;
/** One planet never turns into another in plain view: the old one is covered first, and whoever asked uncovers the new one when the camera is in place. */
async function draw(p: any, keep = false) {
  if (stage) { const x = scenery(p, egg), swap = stage.swaps(x), covered = swap ? (dark.value ? Promise.resolve() : sleep(stage.still ? 60 : 650)) : undefined; if (swap) dark.value = true; raising.value = 0.02; try { await stage.show(x, (k) => { raising.value = 0.02 + k * 0.96; }, covered); } finally { raising.value = 1; if (!keep) dark.value = false; } } else raising.value = 1; paint(p.biome);
}
/** The words around the planet take their light from it. */
function paint(b: Biome) { const e = ELEMENT[BIOME[b].native], s = document.documentElement.style; s.setProperty('--glow', e.bright); s.setProperty('--deep', { ocean: '#04161f', crystal: '#120d26', volcanic: '#1a0b0f', garden: '#0a1a1c' }[b]); s.setProperty('--ink', { ocean: '#e2fbf8', crystal: '#f4ecff', volcanic: '#fff0e2', garden: '#f6fbe8' }[b]); document.querySelector('meta[name=theme-color]')?.setAttribute('content', { ocean: '#04161f', crystal: '#120d26', volcanic: '#1a0b0f', garden: '#0a1a1c' }[b]); }

// ── Looking ─────────────────────────────────────────────────────────────────────────────────────
function take(d: any) { const fresh = (d.history ?? []).filter((x: any) => x.seq > cursor); batch(() => { sight.value = d; if (fresh.length) { log.value = [...log.value, ...fresh].slice(-60); cursor = fresh.at(-1).seq; } orbs.value = orbs.value.filter((id) => d.planet.resources?.some((u: any) => u.resource_id === id)); if (who.value && !d.planet.entities.some((e: any) => e.entity_id === who.value)) who.value = null; }); return fresh; }
const observe = (id: string) => door.value.tool('observe_world', { world_id: id, detail: 'full', ...(cursor && id === planet.value?.world_id ? { cursor } : {}) });
export async function refresh(quiet = false): Promise<any[]> { const id = planet.value?.world_id; if (!id) return []; try { const d = await observe(id); if (planet.value?.world_id !== id) return []; const fresh = take(d); await draw(d.planet); me.value = me.value && { ...me.value }; if (!quiet) void watch(fresh); return fresh; } catch (e) { if (e instanceof Refusal && e.reason === 'cursor') { cursor = 0; return []; } if (!quiet) return []; throw e; } }
/** Things done by someone else while you watch: the camera goes there, one line says what happened, and you get your view back. */
async function watch(fresh: any[]) {
  const seen = fresh.filter((x) => ['born', 'evolved', 'hatched', 'twin', 'sky_met', 'sky_opened', 'sky_passed', 'egg_hatched_away', 'traded'].includes(x.kind) && !x.refs?.some((r: string) => own.has(r))).slice(-3); if (!seen.length) return;
  if (film.value || panel.value || orbs.value.length || born.value || carry.value || who.value || Date.now() - touched < 5000) { const s = seen.at(-1); say(s.text); return; }
  const start = touched; for (const f of seen) { if (touched !== start) break; caption.value = f.text; const b = being(f.refs?.[0]), e = planet.value?.events.find((x: any) => x.event_id === f.refs?.[0]); if (b && stage) { if (f.kind === 'evolved') { stage.focus(b.entity_id, 1.6); await pace(1100); stage.evolveGlow(b.entity_id); } else void stage.birth(b.entity_id, b.elements, 4.6); chime(b.elements); } else if (e && stage) stage.skyView(e.event_id, 2.2); await sleep(6000); } caption.value = ''; if (touched === start && stage) stage.overview(3);
}
function poll() { clearTimeout(soon); soon = setTimeout(async () => { if (!document.hidden && !busy.value && !film.value && (view.value === 'home' || view.value === 'visit' || view.value === 'landing') && planet.value) await refresh().catch(() => {}); poll(); }, run.value && mine.value ? 6000 : 20_000); }
export function begin() { setInterval(() => { clock.value = Date.now(); }, 1000); poll(); document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > 15_000 && view.value === 'home') void refresh().catch(() => {}); }); }

export async function goHome(fly = true) {
  const id = home ?? (await door.value.me()).world_id; if (!id) { view.value = 'landing'; return; } home = id; drop(); cursor = 0; log.value = []; const d = await observe(id); take(d); egg = null; gift.value = shown.value = score.value = null; await draw(d.planet); view.value = 'home'; const visits = Number(storage(`pw_v:${id}`) ?? 0), since = Number(storage(`pw_t:${id}`) ?? 0); storage(`pw_v:${id}`, String(visits + 1)); storage(`pw_t:${id}`, String(Date.now()));
  if (fly) { stage?.opening(since, visits); const news = (d.memory?.notable ?? []).filter((x: any) => Date.parse(x.at) > since).at(-1); if (since && Date.now() - since > 60_000 && news) { caption.value = `${t('since')}${locale.value === 'zh' ? '：' : ': '}${news.text}`; setTimeout(() => { caption.value = ''; }, 7000); } }
}
export async function visitWorld(id: string) { if (busy.value) return; busy.value = 'go'; try { const d = await observe(id); cursor = 0; log.value = []; egg = null; batch(() => { drop(); panel.value = ''; view.value = d.owner ? 'home' : 'visit'; take(d); }); await draw(d.planet); stage?.opening(0, Math.floor(Math.random() * 9)); } catch (e) { trouble(e); } busy.value = ''; }
async function backdrop(id: string | null) { if (id) try { const d = await observe(id); take(d); await draw(d.planet); stage?.opening(0, 0, 5, true); } catch { /* the page still works without a planet behind it */ } if (raising.value < 1) await draw({ biome: 'garden', look: 7, regions: [{ region_id: 'a', lat: 8, lon: 10 }, { region_id: 'b', lat: 30, lon: 90 }] }); }

/** Where this visit starts: a gift, a discovery, someone's planet, your own planet, or an empty line waiting for a wish. */
export async function boot() {
  const d = door.value, path = /^\/([esv])\/([^/]+)/.exec(d.kind === 'web' ? location.pathname : ''), given = (d as any).opened, [k, id] = path ? [path[1], path[2]] : given?.gift_id ? ['e', given.gift_id] : given?.share_id ? ['s', given.share_id] : ['', ''];
  try {
    me.value = await d.me(); home = me.value.world_id;
    if (d.kind === 'web' && /[?&]keep=1/.test(location.search) && me.value.signed_in && me.value.guest && d.keep) { await d.keep().then(() => say(t('kept')), trouble); me.value = await d.me(); home = me.value.world_id; history.replaceState(null, '', '/'); }
    if (k === 'e') { d.track('egg_open'); const g = await d.tool('preview_gift', { gift_id: id }); gift.value = g; if (g.status !== 'open') { view.value = 'gone'; await backdrop(me.value.showcase); return; } egg = { look: g.look, region_id: g.from.regions[1]?.region_id ?? g.from.regions[0].region_id }; await draw(g.from); view.value = 'egg'; stage?.opening(0, 0, 5); return; }
    if (k === 's') { d.track('share_open'); const s = await d.tool('view_discovery', { share_id: id }); shown.value = s; const p = { ...s.planet, entities: [s.entity] }; await draw(p); view.value = 'share'; if (stage) { stage.opening(0, 1, 0.1); void stage.birth(s.entity.entity_id, s.entity.elements, 5.2); } return; }
    if (k === 'v') { await visitWorld(id); if (planet.value) return; }
    if (home) { await goHome(); return; }
    d.track('landing'); view.value = 'landing'; await backdrop(me.value.showcase);
  } catch (e) { if (e instanceof Unreachable) view.value = 'offline'; else { view.value = 'gone'; await backdrop(me.value?.showcase ?? null); } }
}

// ── Acting ──────────────────────────────────────────────────────────────────────────────────────
const NO_VERSION = new Set(['set_control_mode', 'set_world_settings']), BARE = new Set(['stop_hosting', 'finish_challenge', 'delete_world']);
/** One request, one key. If the planet moved on in between, look again and try once more; if the last birth is still settling, wait the few seconds; anything else is the player's decision. */
async function act(tool: string, input: Record<string, unknown>, again = true): Promise<any> {
  const p = planet.value; touch(); try {
    return await door.value.tool(tool, { world_id: p.world_id, ...(BARE.has(tool) ? {} : { idempotency_key: uuid(), control_epoch: p.control_epoch, ...(NO_VERSION.has(tool) ? {} : { expected_version: p.world_version }) }), ...input });
  } catch (e) { if (again && e instanceof Refusal && (e.reason === 'stale' || (e.reason === 'epoch' && !run.value))) { await refresh(true); return act(tool, input, false); } if (again && e instanceof Refusal && e.reason === 'settling') { await sleep(5_200); return act(tool, input); } throw e; }
}
async function doing(name: string, f: () => Promise<void>) { if (busy.value) return; busy.value = name; try { await f(); } catch (e) { film.value = dark.value = false; trouble(e); if (e instanceof Refusal) await refresh(true).catch(() => {}); } finally { busy.value = ''; } }
/** The wish, shown in the dark while its planet is being made. */
export const telling = signal('');
export function drop() { batch(() => { orbs.value = []; concept.value = ''; place.value = who.value = sky.value = null; born.value = carry.value = null; caption.value = ''; }); }

export const seek = (region: string) => doing('seek', async () => {
  place.value = region; stage?.region(region, 1.3); const r = await act('discover_resources', { region_id: region }), f = r.delta.found; await refresh(true); for (const x of f) stage?.discoverAt(region, x.element); if (f[0]) { chime([f[0].element], 0.6); say(t('found', { name: f.map((x: any) => ELEMENT[x.element as Element].name[locale.value]).join('、') })); }
});
export const make = () => doing('make', async () => {
  const ids = [...orbs.value], els = chosen.value.map((u) => u.element), region = place.value; film.value = true; const text = concept.value.trim() || spark.value, r = await act(kind.value === 'object' ? 'create_object' : 'create_life', { resource_ids: ids, concept: text, traits: [], ...(region ? { region_id: region } : {}) }); await reveal(r, els);
});
/** Everything that brings a new body onto the planet ends here: the essences fall in, it unfolds, and it is introduced by name. */
async function reveal(r: any, els: Element[], from?: string, fall = false) {
  const e = r.delta.entity; own.add(e.entity_id); for (const x of r.delta.sky_resolved ?? []) own.add(x.event_id); batch(() => { orbs.value = []; concept.value = ''; place.value = null; panel.value = ''; caption.value = ''; film.value = true; }); await refresh(true); touch(); const fly = fall ? 3.6 : 1.7; if (stage) { if (fall) stage.above(e.entity_id); dark.value = false; void stage.birth(e.entity_id, els, 5.2, fly); } if (fall) await pace((fly - 1.7) * 1000); chime(els, 1); await pace(2300); born.value = { entity: being(e.entity_id) ?? e, receipt: r, from }; await pace(3200); film.value = false; if (r.delta.sky_resolved?.length) say(r.delta.sky_resolved.map((x: any) => `「${x.title}」${t('sky_met')}`).join(' '));
}
export async function again() { const b = born.value; if (!b || !stage || film.value) return; film.value = true; const e = b.entity; born.value = null; void stage.birth(e.entity_id, e.elements, 5.2); chime(e.elements, 1); await pace(2300); born.value = b; await pace(3000); film.value = false; }
export const carryOn = () => { born.value = null; if (view.value === 'share') return; stage?.overview(2.6); };
export const feed = (entity: string, unit: string, wish: string) => doing('feed', async () => {
  const r = await act('evolve_entity', { entity_id: entity, resource_id: unit, desired_trait: wish.trim() }); own.add(entity); await refresh(true); const e = being(entity); if (!e) return; stage?.focus(entity, 1.2); stage?.evolveGlow(entity); chime(e.elements, 1); say([t('fed', { name: e.name }), ...r.delta.gained.mutations.map((m: string) => `${t('mutated')} · ${e.mutations.find((x: any) => x.id === m)?.name ?? m}`)].join(' · '));
});
/** The very first wish: a planet is made for it, and the creature is the first thing that happens there. */
export const firstWish = (text: string) => doing('first', async () => {
  telling.value = text.trim();
  const d = door.value; await d.prepare(); film.value = true; stage?.depart(2.2); const gone = pace(1300).then(() => { if (film.value) dark.value = !!stage; }); let s = await d.tool('join_world', {}); me.value = await d.me(); home = s.planet.world_id; cursor = 0; log.value = []; gift.value = shown.value = null; egg = null; if (!s.planet.entities.every((e: any) => e.genome)) s = await observe(home!);
  take(s); if (d.kind === 'web') history.replaceState(null, '', '/');
  const next = s.next_actions.find((n: any) => n.tool === 'create_life'), ids: string[] = next?.arguments.resource_ids ?? s.planet.resources.slice(0, 2).map((u: any) => u.resource_id); orbs.value = ids; const els = chosen.value.map((u) => u.element);
  // One shot: away from the planet that was being watched, through the dark, and down to the place where the wish wakes. The creature is made meanwhile.
  const made = act('create_life', { resource_ids: ids, concept: text.trim() || next?.arguments.concept || '', traits: [] }); made.catch(() => {}); await gone; await draw(s.planet, true); view.value = 'home';
  try { await reveal(await made, els, undefined, true); } catch (e) { film.value = dark.value = false; stage?.overview(2.6); concept.value = text; throw e; } finally { storage(`pw_v:${home}`, '1'); storage(`pw_t:${home}`, String(Date.now())); }
});
export const hatch = () => doing('hatch', async () => {
  const g = gift.value, d = door.value; await d.prepare(); const r = await d.tool('claim_egg', { gift_id: g.gift_id, idempotency_key: uuid() }); me.value = await d.me(); home = r.world_id; film.value = true; if (stage) { stage.faceEgg(1.2); await pace(700); stage.crack(); chime(g.look.elements, 1); await pace(1250); telling.value = ''; dark.value = true; await pace(450); }
  cursor = 0; log.value = []; const s = await observe(home!); egg = null; gift.value = null; take(s); if (d.kind === 'web') history.replaceState(null, '', '/'); await draw(s.planet, true); view.value = 'home'; await reveal(r, r.delta.entity.elements, r.delta.from.name, true);
});
export const lay = (entity: string) => doing('lay', async () => { const r = await act('create_egg_gift', { entity_id: entity }), b = being(entity); await refresh(true); egg = { look: r.delta.look, region_id: b.region_id }; await draw(planet.value); stage?.faceEgg(1.8); who.value = null; carry.value = { kind: 'egg', id: r.delta.gift_id, url: r.delta.url, entity: b, look: r.delta.look }; });
export const show = (entity: string) => doing('show', async () => { const r = await act('share_discovery', { entity_id: entity, visibility: 'unlisted' }); carry.value = { kind: 'share', id: r.delta.share_id, url: r.delta.url, entity: being(entity) }; stage?.focus(entity, 1.4); born.value = null; await refresh(true); });
/** One key, one step back: whatever stands in front goes first. */
export const stepBack = () => { if (film.value) return; if (carry.value) putAway(); else if (who.value) letGo(); };
export const putAway = () => { const was = carry.value; carry.value = null; if (was?.kind === 'egg') { egg = null; void draw(planet.value); } if (who.value) stage?.focus(who.value, 1.4); else stage?.overview(2.2); };
export const revoke = (k: 'egg' | 'share', id: string) => doing('revoke', async () => { await act('revoke_link', { kind: k, link_id: id }); say(t('taken')); if (carry.value) putAway(); await refresh(true); });
export const passOn = async (c: { kind: string; url: string }) => { door.value.track('share_intent'); if (navigator.share && matchMedia('(pointer: coarse)').matches) try { await navigator.share({ url: c.url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } await copy(c.url); };
export async function copy(text: string) { try { await navigator.clipboard.writeText(text); say(t('copied')); } catch { say(t('copy_fail')); } }

// ── Others ──────────────────────────────────────────────────────────────────────────────────────
export const reply = (what: 'trade' | 'collision' | 'challenge', id: string, accept: boolean) => doing('reply', async () => {
  const r = what === 'trade' ? await act('respond_trade', { offer_id: id, accept }) : what === 'collision' ? await act('respond_collaboration', { request_id: id, accept }) : await act('respond_challenge', { invitation_id: id, accept });
  if (r.delta.entity) await reveal(r, r.delta.entity.elements); else await refresh(true); if (r.delta.arena_id) await enter(r.delta.arena_id);
});
export const reach = (what: 'collision' | 'challenge', target: string) => doing('reach', async () => { if (what === 'collision') await act('collaborate', { target_world_id: target, proposal: '' }); else await act('challenge_agent', { target_world_id: target, challenge_id: 'new' }); say(t('asked')); await refresh(true); });
export const barter = (target: string, give: string, get: string) => doing('reach', async () => { await act('offer_trade', { target_world_id: target, offered_ids: [give], requested_ids: [get] }); say(t('asked')); await refresh(true); });
async function enter(id: string) { const d = await observe(id); cursor = 0; log.value = []; batch(() => { panel.value = ''; view.value = 'arena'; drop(); take(d); }); await draw(d.planet); score.value = d.challenge?.finished ? d.challenge : null; stage?.opening(0, 2); }
export const visitWorldArena = (id: string) => doing('arena', () => enter(id));
export const play = () => doing('arena', async () => { const ch = sight.value.challenge; if (ch.mine?.arena_id) return enter(ch.mine.arena_id); const r = await act('play_challenge', { challenge_id: 'today' }); await enter(r.delta.arena_id); });
export const finish = () => doing('arena', async () => { const r = await act('finish_challenge', {}); score.value = r; drop(); });
export const control = (mode: 'manual' | 'rule' | 'external', goal?: string) => doing('control', async () => { await act('set_control_mode', { mode, ...(goal !== undefined ? { goal } : {}) }); await refresh(true); say(t(mode === 'manual' ? 'm_manual_d' : mode === 'rule' ? 'm_rule_d' : 'm_external_d')); });
export const settings = (v: { name?: string; open?: boolean; goal?: string }) => doing('settings', async () => { await act('set_world_settings', v); await refresh(true); });
export const makeKey = (off: boolean) => doing('key', async () => { const r = await door.value.agentKey!(off); key.value = off ? null : r; if (off) { say(t('ag_off_ok')); await act('set_control_mode', { mode: 'manual' }); } else if (planet.value.mode !== 'external') await act('set_control_mode', { mode: 'external' }); await refresh(true); });
export const remove = () => doing('kill', async () => { await act('delete_world', { confirm: 'delete' }); home = null; sight.value = null; drop(); panel.value = ''; me.value = await door.value.me(); say(t('killed')); view.value = 'landing'; await backdrop(me.value.showcase); });

// ── Pointing ────────────────────────────────────────────────────────────────────────────────────
export function toggle(id: string) { touch(); const at = orbs.value.indexOf(id); orbs.value = at >= 0 ? orbs.value.filter((x) => x !== id) : orbs.value.length >= 3 ? orbs.value : [...orbs.value, id]; }
export function pickLand(id: string) { touch(); batch(() => { place.value = id; who.value = null; sky.value = null; born.value = null; }); stage?.region(id); }
export function pickBeing(id: string) { touch(); batch(() => { who.value = id; place.value = null; sky.value = null; born.value = null; panel.value = ''; orbs.value = []; }); stage?.focus(id); }
export function pickSky(id: string) { touch(); batch(() => { sky.value = sky.value === id ? null : id; who.value = place.value = null; born.value = null; }); if (sky.value) stage?.skyView(id); else stage?.overview(); }
export function letGo() { touch(); if (carry.value) return putAway(); const had = who.value || place.value || sky.value || born.value; batch(() => { who.value = place.value = sky.value = null; born.value = null; }); if (had) stage?.overview(); }
/** Take a suggestion: do it when it is one tap, lay it out when it leaves something to say. */
export function follow(n: any) { touch(); const a = n.arguments; if (n.tool === 'discover_resources') void seek(a.region_id); else if (n.tool === 'create_life') batch(() => { who.value = null; sky.value = null; kind.value = 'life'; orbs.value = a.resource_ids; concept.value = a.concept ?? ''; if (a.region_id) { place.value = a.region_id; stage?.region(a.region_id); } }); else if (n.tool === 'evolve_entity') { pickBeing(a.entity_id); orbs.value = [a.resource_id]; } else if (n.tool === 'create_egg_gift') pickBeing(a.entity_id); }
