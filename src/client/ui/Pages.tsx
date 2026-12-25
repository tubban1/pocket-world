import { useState } from 'preact/hooks';
import { idea } from '../../world/dream.ts';
import { ELEMENTS, type Element } from '../../world/elements.ts';
import { locale, setLocale, span, t } from '../i18n.ts';
import * as S from '../store.ts';
import { Icon } from './icons.tsx';
import { Rarity } from './Hud.tsx';

const L = () => locale.value;
/** The only thing asked of anyone: what should be alive? */
export function Wish({ autofocus }: { autofocus?: boolean }) {
  const [text, setText] = useState(''), [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6)), busy = S.busy.value === 'first', pair = (n: number): Element[] => [ELEMENTS[(seed + n * 3) % 8], ELEMENTS[(seed * 7 + n * 5 + 1) % 8]], ideas = [0, 1, 2].map((n) => idea(pair(n), seed + n * 97).text[L()]);
  return <form class="first" onSubmit={(e) => { e.preventDefault(); void S.firstWish(text.trim() || ideas[0]); }}>
    <div class="ask"><textarea rows={2} maxLength={300} value={text} placeholder={ideas[0]} aria-label={t('wish')} autoFocus={autofocus} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void S.firstWish(text.trim() || ideas[0]); } }} /><button class="do strong" disabled={!!S.busy.value}>{busy ? t('waking') : t('wake')}</button></div>
    <div class="ideas">{ideas.slice(1).map((x) => <button type="button" key={x} onClick={() => setText(x)}>{x}</button>)}<button type="button" class="ghost" onClick={() => { setSeed(seed + 13); setText(''); }}><Icon n="dice" size={18} />{t('another')}</button></div></form>;
}
const Tongue = () => <button class="tongue" onClick={() => { const l = L() === 'zh' ? 'en' : 'zh'; setLocale(l); S.door.value.locale = l; if (S.gift.value || S.shown.value) location.reload(); }}>{t('lang')}</button>;
export function Landing() {
  const m = S.me.value, p = S.planet.value; return <main class="page landing"><Tongue /><div class="page-body"><h1><span>{t('land_1')}</span><span>{t('land_2')}</span></h1><Wish /><p class="soft">{t('no_signup')} {t('land_sub')}</p>{m && <p class="agent-line"><Icon n="agent" size={18} />{t('agent_line')}<button class="text" onClick={() => void S.copy(m.mcp_url)}><code>{m.mcp_url.replace(/^https?:\/\//, '')}</code>{t('copy')}</button></p>}{p?.house && <p class="soft watching">{t('watching', { name: p.name })}</p>}</div></main>;
}
export function EggPage() {
  const g = S.gift.value; if (!g) return null; return <main class="page egg-page"><Tongue /><div class="page-body"><p class="kicker">{t('egg_from', { planet: g.from.name })}</p><h1 class="long"><span>{t('egg_t', { name: g.parent.name })}</span></h1><p>{t('egg_sub')}</p>{g.mine ? <><p class="soft">{t('egg_mine')}</p><button class="do strong" onClick={() => location.assign('/')}>{t('mine_home')}</button></> : <><button class="do strong big" disabled={!!S.busy.value} onClick={() => void S.hatch()}>{S.busy.value === 'hatch' ? t('hatching') : t('hatch')}</button><p class="soft">{t('no_signup')} {t('closes', { t: span(Date.parse(g.expires_at) - S.clock.value) })}</p></>}</div></main>;
}
export function SharePage() {
  const s = S.shown.value; if (!s) return null; const b = s.entity, home = S.me.value?.world_id; return <main class="page share-page"><Tongue /><div class="page-body"><p class="kicker">{t('share_of', { planet: s.planet.name })}<Rarity r={b.rarity} /></p><h1 class={[...b.name].length > (L() === 'zh' ? 6 : 12) ? 'long' : ''}><span>{b.name}</span></h1><p class="story">{b.story}</p><p class="gifts">{b.powers.map((p: any) => <span key={p.id}><strong>{p.name}</strong> {p.does}</span>)}</p>{s.first_of_kind ? <p class="first">{t('first')}</p> : s.seen > 1 ? <p class="soft">{t('seen_n', { n: s.seen })}</p> : null}{home ? <button class="do strong big" onClick={() => location.assign('/')}>{t('mine_home')}</button> : <><p class="ask-line">{t('make_mine')}</p><Wish /></>}</div></main>;
}
export function Gone() { const egg = S.gift.value || /^\/e\//.test(location.pathname), home = S.me.value?.world_id; return <main class="page landing"><Tongue /><div class="page-body"><h1 class="long"><span>{egg ? t('egg_gone') : t('open_gone')}</span></h1><p>{egg ? t('egg_gone_sub') : t('land_sub')}</p>{home ? <button class="do strong big" onClick={() => location.assign('/')}>{t('mine_home')}</button> : <Wish />}</div></main>; }
export const Offline = () => <main class="page offline"><div class="page-body"><h1 class="long"><span>{t('offline')}</span></h1><button class="do strong big" onClick={() => location.reload()}>{t('retry')}</button></div></main>;

/** A link worth sending, with the picture that will travel with it. */
export function Carry() {
  const c = S.carry.value, [drawn, setDrawn] = useState(''); if (!c) return null; const card = `${c.url.replace(/\/([es])\/([^/]+)$/, '/card/$1/$2.png')}?lang=${L()}`;
  return <aside class="portrait carry"><button class="x" onClick={S.putAway} aria-label={t('close')}><Icon n="close" /></button><h2>{t(c.kind === 'egg' ? 'egg_ready' : 'share_ready')}</h2><figure class={drawn === card ? '' : 'drawing'}><img src={card} width="1200" height="630" alt={drawn === card ? c.entity.name : ''} loading="eager" onLoad={() => setDrawn(card)} />{drawn !== card && <figcaption>{t('drawing')}</figcaption>}</figure><p class="soft">{t(c.kind === 'egg' ? 'egg_note' : 'share_note')}</p><div class="copy"><code>{c.url.replace(/^https?:\/\//, '')}</code></div><div class="row"><button class="do strong" onClick={() => void S.passOn(c)}>{t(matchMedia('(pointer: coarse)').matches && 'share' in navigator ? 'send' : 'link')}</button>{S.door.value.kind === 'web' && <a class="do" href={card} download={`${c.entity.name}.png`}>{t('card')}</a>}<button class="text" onClick={() => void S.revoke(c.kind, c.id)}>{t('take_back')}</button></div></aside>;
}
/** The goal of a run while it lasts, and how it was scored when it is over. */
export function Arena() {
  const a = S.planet.value?.arena, ch = S.sight.value?.challenge, r = S.score.value; if (S.view.value !== 'arena') return null;
  if (r) { const s = r.score, rows = [['s_goal', s.objective, 60], ['s_eff', s.efficiency, 20], ['s_div', s.diversity, 20]] as const; return <aside class="portrait score"><p class="kicker">{r.title}</p><h2 class="total">{s.total}</h2>{rows.map(([k, v, max]) => <div class="score-row" key={k}><span>{t(k)}</span><i style={{ '--v': (v / max) * 100 }} /><b>{v}</b></div>)}<p class="soft">{t('replay_note')}</p><p class="soft seed">{t('seed')} <code>{r.seed}</code></p><button class="do strong" onClick={() => void S.goHome()}>{t('arena_leave')}</button></aside>; }
  return a ? <section class="ribbon arena"><div class="ribbon-line"><span><strong>{ch?.ask}</strong><em>{t('arena_prog', { n: Math.round(a.progress * 100) })} · {t('score')} {a.score.total}</em></span><button class="do" disabled={!!S.busy.value} onClick={() => void S.finish()}>{t('arena_end')}</button></div><i class="meter" style={{ '--v': a.progress * 100 }} /></section> : null;
}
export function Visit() { const p = S.planet.value; return S.view.value === 'visit' && p && !S.who.value ? <div class="dock visit"><p>{t('visiting', { planet: p.name })}</p><button class="do strong" onClick={() => void S.goHome()}>{t(S.me.value?.world_id ? 'mine_home' : 'make_mine')}</button></div> : null; }
