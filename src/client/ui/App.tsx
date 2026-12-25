import { useEffect } from 'preact/hooks';
import { t } from '../i18n.ts';
import * as S from '../store.ts';
import { Birth, Dock, Portrait, Ribbon, Top } from './Hud.tsx';
import { Icon } from './icons.tsx';
import { Arena, Carry, EggPage, Gone, Landing, Offline, SharePage, Visit } from './Pages.tsx';
import { Planet } from './Planet.tsx';
import { Sheet } from './Sheets.tsx';

/** Keep the subject in the part of the picture nothing covers. */
function useRoom() {
  const v = S.view.value, side = S.who.value || S.carry.value?.id || S.panel.value || (S.score.value ? 'score' : ''), title = !!S.born.value || S.film.value, made = S.orbs.value.length > 0, page = ['landing', 'egg', 'share', 'gone'].includes(v);
  useEffect(() => { const set = () => { const s = S.stage, wide = innerWidth >= 900 && innerWidth > innerHeight; if (!s) return;
    if (wide) { if (page || title) s.setInset(page ? -0.21 : -0.22, 0, page ? 0.54 : 0.5, 0.84); else if (side) s.setInset(0.15, 0.02); else s.setInset(0, made ? 0.13 : 0.03, 1, made ? 0.5 : 0.7); return; }
    // On a phone the words take the bottom: measure where they start, and use everything above.
    const words = side ? document.querySelector('.portrait') : title ? document.querySelector('.birth') : page ? document.querySelector('.page-body') : null, top = words && words.getBoundingClientRect().height > 0 ? words.getBoundingClientRect().top + (side ? 20 : 0) : 0, bar = title ? 96 : 76; if (top > bar + 60) s.setInset(0, 0.5 - (bar + top) / 2 / innerHeight, 0.88, (top - bar) / innerHeight); else s.setInset(0, page ? (v === 'landing' || v === 'gone' ? 0.25 : 0.22) : side || title ? 0.24 : made ? 0.18 : 0.05, 1, side || title ? 0.45 : made ? 0.5 : 0.7);
  }; set(); const late = setTimeout(set, 620); addEventListener('resize', set); return () => { clearTimeout(late); removeEventListener('resize', set); }; }, [side, title, made, page, v, S.raising.value === 1]);
}
export function App({ framed }: { framed?: { can: () => boolean; grow: () => void } }) {
  useRoom(); const v = S.view.value, film = S.film.value, up = S.raising.value, said = S.said.value;
  useEffect(() => { if (!said) return; const x = setTimeout(() => { if (S.said.value === said) S.said.value = null; }, 2600 + said.text.length * 70); return () => clearTimeout(x); }, [said]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !S.panel.value) S.stepBack(); }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);
  return <div class={`app v-${v}${film ? ' film' : ''}${S.panel.value ? ' has-sheet' : ''}${S.born.value ? ' has-birth' : ''}${S.who.value || S.carry.value || S.score.value ? ' has-side' : ''}`}>
    <Planet /><div class={S.dark.value ? 'dark on' : 'dark'} /><div class="bars" aria-hidden="true"><i /><i /></div>
    {v !== 'offline' && (S.dark.value || (up < 1 && !film)) && <div class="rising" role="status" style={{ '--v': up * 100 }}><i /><span>{S.dark.value && S.telling.value ? S.telling.value : t('loading')}</span></div>}
    <div class="hud" inert={film || undefined}><Top /><Ribbon /><Arena /><Dock /><Visit /><Portrait /><Carry /></div>
    <Birth />{v === 'landing' ? <Landing /> : v === 'egg' ? <EggPage /> : v === 'share' && !S.born.value ? <SharePage /> : v === 'gone' ? <Gone /> : v === 'offline' ? <Offline /> : null}
    <Sheet />{S.caption.value && <p class="caption" role="status">{S.caption.value}</p>}{S.plain.value && v !== 'boot' && <p class="plain-note">{t('no_gl')}</p>}<div class="says" role="status" aria-live="polite">{said && <p key={said.id}>{said.text}</p>}</div>
    {framed?.can() && <button class="grow" onClick={framed.grow} aria-label={t('full')}><Icon n="wide" /></button>}</div>;
}
