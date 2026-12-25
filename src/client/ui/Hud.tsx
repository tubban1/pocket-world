import { useEffect, useRef, useState } from 'preact/hooks';
import { AXES, AXIS, ELEMENTS, ELEMENT, type Element } from '../../world/elements.ts';
import { ringDistance } from '../../world/elements.ts';
import { RULES } from '../../world/rules.ts';
import { locale, span, t } from '../i18n.ts';
import * as S from '../store.ts';
import { Form, Drop, Glyph, Icon, SkyIcon, Mark } from './icons.tsx';

const L = () => locale.value;
export function Weather({ big }: { big?: boolean }) {
  const c = S.planet.value?.climate; if (!c) return null;
  return <div class={big ? 'weather big' : 'weather'} role="img" aria-label={AXES.map((a) => `${AXIS[a].name[L()]} ${c[a].now}`).join(', ')}>{AXES.map((a) => { const e = ELEMENT[AXIS[a].element], v = c[a]; return <div class="axis" key={a} style={{ '--c': e.color, '--b': e.bright }} title={`${AXIS[a].name[L()]} ${v.now} → ${v.heading}`}>
    {big && <span class="axis-name"><Glyph e={AXIS[a].element} size={16} />{AXIS[a].name[L()]}</span>}<i class="bar"><b style={{ '--v': v.now }} /><s style={{ '--v': v.heading }} /></i>{!big && <small>{AXIS[a].name[L()]}</small>}{big && <span class="axis-say">{v.now}{Math.abs(v.heading - v.now) >= 2 && <em> · {t('heading', { n: v.heading })}</em>}</span>}</div>; })}</div>;
}
export function Top() {
  const p = S.planet.value, v = S.view.value; if (!p || !['home', 'visit', 'arena'].includes(v)) return <div class="top bare"><span class="mark"><Mark />{t('brand')}{L() === 'zh' && <i>{t('brand2')}</i>}</span></div>;
  const open = (k: 'others' | 'planet' | 'agent') => () => { S.touch(); S.panel.value = S.panel.value === k ? '' : k; };
  return <header class="top">
    <button class="world" onClick={v === 'home' ? open('planet') : undefined} disabled={v !== 'home'} aria-label={`${p.name}, ${t('planet')}`}><strong>{v === 'arena' ? S.sight.value.challenge?.title : p.name}</strong><span>{p.biome_name}{S.run.value && S.mine.value && <em> · {t(`run_${S.run.value}`)}</em>}</span><Weather /></button>
    {v === 'home' ? <nav class="tools">{(['others', 'agent', 'planet'] as const).map((k) => <button key={k} class={S.panel.value === k ? 'tool on' : 'tool'} onClick={open(k)} aria-pressed={S.panel.value === k}><Icon n={k} size={22} /><span>{t(k)}</span>{k === 'others' && S.waiting.value > 0 && <b class="dot" aria-label={String(S.waiting.value)}>{S.waiting.value}</b>}</button>)}</nav>
      : <nav class="tools"><button class="tool" onClick={() => void S.goHome()}><Icon n="home" size={22} /><span>{t('mine_home')}</span></button></nav>}
  </header>;
}
/** What the sky is asking for. One line at rest, the whole story when opened. */
export function Ribbon() {
  const e = S.openSky.value; if (!e || !['home', 'visit'].includes(S.view.value) || S.born.value || S.carry.value) return null; const open = S.sky.value === e.event_id, left = Date.parse(e.deadline) - S.clock.value, next = S.sight.value?.next_actions?.[0];
  return <section class={open ? 'ribbon open' : 'ribbon'}><button class="ribbon-line" onClick={() => S.pickSky(e.event_id)} aria-expanded={open}><SkyIcon sky={e.sky} /><span><strong>{e.title}</strong><em>{e.wish_text}</em></span><time>{span(left)}</time></button>
    {open && <div class="ribbon-more"><p>{e.story}</p>{e.reward.length > 0 && <p class="soft">{t('sky_reward')}{L() === 'zh' ? '：' : ': '}{e.reward.join(L() === 'zh' ? '、' : ', ')}</p>}{S.mine.value && !S.run.value && next && next.tool !== 'observe_world' && <button class="do" onClick={() => S.follow(next)}>{next.tool === 'discover_resources' ? next.why : t('do_it')}<Icon n="arrow" size={18} /></button>}</div>}</section>;
}
export const Energy = () => { const e = S.energy.value, arena = S.view.value === 'arena'; return <div class="energy" role="meter" aria-valuenow={e.now} aria-valuemin={0} aria-valuemax={e.max} aria-label={arena ? t('moves', { n: e.now }) : t('energy', { n: e.now, max: e.max })} title={e.next ? t('energy_next', { s: e.next }) : undefined}>{Array.from({ length: e.max }, (_, i) => <i key={i} class={i < e.now ? 'lit' : ''} />)}<span>{arena ? t('moves', { n: e.now }) : t('energy', { n: e.now, max: e.max })}</span></div>; };

/** The pocket. Essences of one kind sit together; touching one lifts it out. Two or three out, and there is a wish to write. */
export function Dock() {
  const list = S.units.value, picked = S.orbs.value, busy = S.busy.value, by = ELEMENTS.map((e) => ({ e, all: list.filter((u) => u.element === e) })).filter((g) => g.all.length), next = S.sight.value?.next_actions?.find((n: any) => n.tool !== 'create_life' || list.length >= 2);
  if (!S.mine.value || !['home', 'arena'].includes(S.view.value) || S.who.value || S.born.value || S.carry.value || S.score.value) return null;
  if (S.run.value) return <div class="dock run"><p>{t(`run_${S.run.value}`)}</p><button class="do" onClick={() => void S.control('manual')} disabled={!!busy}>{t('take')}</button></div>;
  const lift = (g: { all: typeof list }) => { const free = g.all.find((u) => !picked.includes(u.resource_id)); if (free && picked.length < 3) S.toggle(free.resource_id); else { const last = [...picked].reverse().find((id) => g.all.some((u) => u.resource_id === id)); if (last) S.toggle(last); } };
  return <div class={picked.length ? 'dock making' : 'dock'}>
    {picked.length > 0 ? <Vessel /> : S.place.value ? <Land /> : next && !S.sky.value ? next.tool === 'observe_world' ? <p class="next resting">{next.why}</p> : <button class="next" onClick={() => S.follow(next)} disabled={!!busy}><span>{next.why}</span><Icon n="arrow" size={18} /></button> : null}
    <div class="pocket" role="group" aria-label={t('pocket')}>{by.length ? by.map((g) => { const out = g.all.filter((u) => picked.includes(u.resource_id)).length; return <button key={g.e} class={out ? 'orb out' : 'orb'} onClick={() => lift(g)} aria-pressed={out > 0} aria-label={`${ELEMENT[g.e].name[L()]} ×${g.all.length}`} style={{ '--c': ELEMENT[g.e].color, '--b': ELEMENT[g.e].bright }}><Drop e={g.e} /><span class="orb-name">{ELEMENT[g.e].name[L()]}</span>{g.all.length > 1 && <b>{g.all.length}</b>}</button>; }) : <p class="soft">{t('empty')}</p>}</div><Energy /></div>;
}
function Vessel() {
  const c = S.chosen.value, m = S.mix.value, cost = RULES.cost.create, busy = S.busy.value, ready = c.length >= 2 && S.energy.value.now >= (S.view.value === 'arena' ? 1 : cost), box = useRef<HTMLTextAreaElement>(null), where = S.land(S.place.value);
  return <div class="vessel"><div class="mixing">{c.map((u, i) => <button key={u.resource_id} class="slot" onClick={() => S.toggle(u.resource_id)} aria-label={`${t('clear')} ${u.name}`} style={{ '--i': i }}><Drop e={u.element} size={52} /></button>)}{c.length < 2 && <span class="slot hollow" />}<p class={m ? `mix ${m}` : 'mix'}>{m ? t(`t_${m}`) : t('pick_more')}</p></div>
    {c.length >= 2 && <Form class="wish"><textarea ref={box} rows={2} maxLength={300} value={S.concept.value} placeholder={S.spark.value} aria-label={t('wish')} onInput={(e) => { S.concept.value = e.currentTarget.value; S.touch(); }} />
      <div class="wish-row"><button type="button" class="ghost" onClick={() => { S.ideaSeed.value++; S.concept.value = ''; }}><Icon n="dice" size={18} />{t('another')}</button><div class="pair" role="group">{(['life', 'object'] as const).map((k) => <button type="button" key={k} aria-pressed={S.kind.value === k} onClick={() => { S.kind.value = k; }}>{t(k)}</button>)}</div>{where && <span class="soft where">{where.name}</span>}<button type="button" data-go class="do strong" disabled={!ready || !!busy} onClick={() => void S.make()}>{busy === 'make' ? t('waking') : t('wake')}</button></div></Form>}</div>;
}
function Land() {
  const r = S.land(S.place.value); if (!r) return null; const busy = S.busy.value;
  return <div class="land"><div class="land-say"><strong>{r.name}</strong><span class="soft">{r.lives ? t('lives_here', { n: r.lives }) : t('nobody_here')}</span></div><div class="may"><span class="soft">{t('may')}</span>{r.leans.map((e: Element) => <span key={e} title={ELEMENT[e].name[L()]}><Drop e={e} size={26} /></span>)}</div>{S.mine.value && <button class="do strong" onClick={() => void S.seek(r.region_id)} disabled={!!busy || S.energy.value.now < 1 || S.units.value.length >= RULES.bag}><Icon n="search" size={18} />{busy === 'seek' ? t('seeking') : t('seek')}</button>}</div>;
}

const MOOD = { thriving: 'c_thriving', content: 'c_content', restless: 'c_restless', dormant: 'c_dormant' } as const, RARE = ['common', 'uncommon', 'rare', 'exceptional'] as const;
export const Rarity = ({ r }: { r: (typeof RARE)[number] }) => <span class={`rarity ${r}`}>{RARE.slice(0, RARE.indexOf(r) + 1).map((x) => <i key={x} />)}{t(`r_${r}`)}</span>;
/** One life, close up. */
export function Portrait() {
  const b = S.being(S.who.value), [wish, setWish] = useState(''); useEffect(() => setWish(''), [S.who.value]); if (!b || S.carry.value) return null; const list = S.units.value, mine = S.mine.value && !S.run.value, busy = S.busy.value, fits = (e: Element) => b.elements.some((x: Element) => ringDistance(x, e) < 4), kinds = ELEMENTS.filter((e) => list.some((u) => u.element === e)), pick = S.chosen.value[0], grown = b.stage >= RULES.maxStage, rest = b.can_lay_at ? Date.parse(b.can_lay_at) - S.clock.value : 0, home = S.view.value === 'home', parents = b.parents.map((id: string) => S.being(id)).filter(Boolean);
  return <aside class="portrait" aria-label={b.name}><button class="x" onClick={S.letGo} aria-label={t('close')}><Icon n="close" /></button>
    <p class="kicker">{b.form_name}<Rarity r={b.rarity} /></p><h2>{b.name}</h2><p class="story">{b.story}</p>
    <ul class="powers">{b.powers.map((p: any) => <li key={p.id}><strong>{p.name}</strong><span>{p.does}</span></li>)}{b.mutations.map((m: any) => <li key={m.id} class="mut"><strong>{m.name}</strong><span>{t('mutated')}</span></li>)}</ul>
    <div class={`comfort ${b.mood}`}><i style={{ '--v': b.comfort }} /><span>{b.status === 'dreaming' ? t('dreaming') : t(MOOD[b.mood as keyof typeof MOOD])}</span><span class="soft">{t('stage', { n: b.stage })} · {t('likes')} {Object.entries(b.likes).map(([a, n]) => t('likes_v', { axis: AXIS[a as 'heat'].name[L()], n: Math.round(n as number) })).join(L() === 'zh' ? '，' : ', ')}</span></div>
    {parents.length > 0 && <p class="soft kin">{t('parents')} {parents.map((p: any) => <button key={p.entity_id} class="text" onClick={() => S.pickBeing(p.entity_id)}>{p.name}</button>)}</p>}
    {mine && b.status !== 'dreaming' && (grown ? <p class="soft">{t('grown')}</p> : kinds.length > 0 && <div class="feed"><p class="soft">{kinds.some(fits) ? t('feed') : t('clash_all')}</p><div class="pocket small">{kinds.map((e) => <button key={e} class={pick?.element === e ? 'orb out' : 'orb'} disabled={!fits(e)} aria-pressed={pick?.element === e} aria-label={ELEMENT[e].name[L()]} onClick={() => { const u = list.find((x) => x.element === e)!; S.orbs.value = pick?.element === e ? [] : [u.resource_id]; }} style={{ '--c': ELEMENT[e].color, '--b': ELEMENT[e].bright }}><Drop e={e} size={38} /></button>)}</div>
      {pick && <Form><input value={wish} maxLength={100} placeholder={t('want')} aria-label={t('want')} onInput={(e) => setWish(e.currentTarget.value)} /><button type="button" data-go class="do strong" disabled={!!busy || S.energy.value.now < (S.view.value === 'arena' ? 1 : RULES.cost.evolve)} onClick={() => void S.feed(b.entity_id, pick.resource_id, wish)}>{t('feed_with', { name: pick.name })}</button></Form>}</div>)}
    {S.mine.value && home && b.status !== 'dreaming' && <div class="acts">{mine && b.kind === 'life' && <button class="line" onClick={() => void S.lay(b.entity_id)} disabled={!!busy || rest > 0 || S.energy.value.now < 1}><Icon n="egg" /><span>{rest > 0 ? t('lay_rest', { m: Math.ceil(rest / 60_000) }) : t('lay')}</span></button>}<button class="line" onClick={() => void S.show(b.entity_id)} disabled={!!busy || !!S.run.value}><Icon n="share" /><span>{t('show')}</span></button></div>}
  </aside>;
}
/** A birth is introduced the way a film introduces its lead: the name, large, over the picture. */
/** How many ems the longest word of a name takes, so it is set as large as the picture allows and never cut off. */
export const wide = (name: string) => ({ '--w': Math.max(4, ...name.split(/\s+/).map((w) => [...w].reduce((n, c) => n + (/[\u2e80-\uffff]/.test(c) ? 1.03 : 0.62), 0))).toFixed(2) });
export function Birth() {
  const x = S.born.value; if (!x) return null; const b = x.entity, r = x.receipt?.delta?.registry;
  return <section class="birth" aria-live="polite"><p class="kicker">{b.form_name}<Rarity r={b.rarity} /></p><h1 class="name" style={wide(b.name)}>{b.name}</h1><p class="story">{b.story}</p>
    <p class="gifts">{b.powers.map((p: any) => <span key={p.id}><strong>{p.name}</strong> {p.does}</span>)}{b.mutations.map((m: any) => <span key={m.id} class="mut"><strong>{m.name}</strong> {t('mutated')}</span>)}</p>{r?.first ? <p class="first">{t('first')}</p> : r?.seen > 1 ? <p class="soft">{t('seen_n', { n: r.seen })}</p> : null}
    {!S.film.value && <div class="row"><button class="do strong" onClick={S.carryOn}>{t('on')}</button>{S.view.value === 'home' && !S.run.value && <button class="ghost" onClick={() => void S.show(b.entity_id)}><Icon n="share" size={18} />{t('show')}</button>}{!S.plain.value && <button class="ghost" onClick={() => void S.again()}><Icon n="again" size={18} />{t('replay')}</button>}</div>}</section>;
}
