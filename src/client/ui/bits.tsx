import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ChoiceId } from '../../domain/types.ts';
import { pack, say, span } from '../i18n.ts';
import type { Town } from '../scene/engine.ts';
import { busy, now, self, type Person, type Seat } from '../store.ts';

export const stage = signal<Town | null>(null);
/** Drawn for this town: one pen, round ends, slightly unsteady. */
const INK: Record<string, string> = {
  lamp: 'M12 3.2v2.1M7.2 11.4C7.4 8 9 5.6 12 5.4c3 .2 4.7 2.6 4.8 6zM5.9 11.5h12.3M10 14.4c.2 2.7 3.8 2.8 4 .1M12 19v1.8M6.5 17l-1.3 1.4M17.6 17l1.3 1.3',
  book: 'M12 6.6C10 5.1 7.3 4.6 4.3 4.9v13.2c3-.3 5.700.2 7.700 1.700 2-1.500 4.700-2 7.700-1.700V4.900c-3-.3-5.700.2-7.700 1.700zM12 6.700v13', close: 'M6.300 6.200l11.500 11.700M17.800 6.300L6.200 17.800', share: 'M12 14.800V4.200M8.300 7.600L12 4l3.800 3.600M5.300 12.600v5.600c0 1 .7 1.600 1.600 1.600h10.300c1 0 1.600-.7 1.600-1.600v-5.600',
  copy: 'M9 8.600h9.200c.6 0 1 .4 1 1v9c0 .6-.4 1-1 1H9c-.6 0-1-.4-1-1v-9c0-.6.4-1 1-1zM5.700 15.300c-.6 0-1-.5-1-1V5.500c0-.6.4-1 1-1h8.700c.5 0 1 .4 1 1', image: 'M4.600 5.600h14.900v12.900H4.600zM5 16l4.300-4.200 3.400 3.300 2.600-2.200 4 3.600M14.900 9.300a.9.900 0 1 0 .1 0', map: 'M4.500 6.300l5-1.700 5 1.900 5-1.700v13l-5 1.700-5-1.900-5 1.700zM9.500 4.700v12.800M14.500 6.600v12.700',
  print: 'M8.200 13.900c1.500-.1 2.600 1.300 2.500 2.900-.1 1.500-1.100 2.600-2.400 2.600-1.400-.1-2.300-1.300-2.200-2.900.1-1.500.9-2.600 2.100-2.600zM5.300 11.900v.1M7.300 10.500v.1M9.600 10.600v.1M11.400 12.100v.1M16 6.900c1.300 0 2.300 1.200 2.200 2.600-.1 1.400-1 2.400-2.200 2.300-1.200 0-2-1.100-2-2.500.1-1.400.9-2.400 2-2.400zM13.500 5v.1M15.300 3.800v.1M17.400 3.900v.1M19 5.200v.1', heart: 'M12 19.300C6.700 15.700 4.300 12.700 4.600 9.300c.4-3.900 5.300-4.800 7.400-1.300 2.200-3.500 7.100-2.500 7.400 1.300.3 3.500-2.200 6.500-7.400 10z', check: 'M5.500 12.700l4.200 4.200 9-9.600', more: 'M6 12v.1M12 12v.1M18 12v.1', big: 'M14.500 4.700h5v5M9.500 19.300h-5v-5M19.300 4.900l-6 6M4.700 19.100l6-6', leaf: 'M5 19c1.500-4.600 4-7.900 8.200-10.300M7 15.600C4.900 9.500 9.600 4.600 19.300 4.800c.5 9.300-4.900 14.200-12.300 10.800z', pen: 'M5 19.200l1-4.200L16.300 4.700l3.100 3.100L9.200 18.100zM14.200 6.900l3 3',
};
export const Icon = ({ n, size = 22 }: { n: keyof typeof INK | string; size?: number }) => <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={INK[n]} /></svg>;
export const Button = ({ kind = 'main', on, children, disabled, type }: { kind?: 'main' | 'plain' | 'text' | 'warn'; on?: () => unknown; children: ComponentChildren; disabled?: boolean; type?: 'submit' }) => <button type={type ?? 'button'} class={`btn ${kind}`} disabled={disabled || busy.value} onClick={on ? () => void on() : undefined}>{children}</button>;
export function Face({ p, size = 52 }: { p: Pick<Person, 'appearance_id' | 'look_seed' | 'trait' | 'npc_role'> | null; size?: number }) { return p && stage.value ? <img class="face" width={size} height={size} src={stage.value.portrait({ species: p.appearance_id, seed: p.look_seed, trait: p.trait, role: p.npc_role })} alt="" /> : <span class="face empty" style={{ width: `${size}px`, height: `${size}px` }} />; }
/** Re-render while something is counting. */
export function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]); }
export function Left({ until }: { until: string }) { useTick(); return <>{say('ends_in', { t: span(Date.parse(until) - now()) })}</>; }
export function Tickets({ legend, options, on }: { legend: string; options: ChoiceId[]; on: (c: ChoiceId) => unknown }) {
  const [picked, pick] = useState<ChoiceId | null>(null); useEffect(() => { if (!busy.value) pick(null); }, [busy.value]);
  return <fieldset class="tickets" disabled={busy.value}><legend>{legend}</legend>{options.map((c) => <button type="button" key={c} class={`ticket ${picked === c ? 'picked' : ''}`} onClick={() => { pick(c); void on(c); }}><b>{pack().choice[c].label}</b><span>{pack().choice[c].desc}</span></button>)}</fieldset>;
}
export function Seats({ seats, look }: { seats: Seat[]; look: (id: string | null) => any }) {
  return <ul class="seats">{seats.filter((s) => s.filled_by || s.slot_id !== 'decorator').map((s) => { const me = s.character_id && s.character_id === self.value?.character_id; return <li key={s.slot_id} class={s.filled_by ? 'taken' : 'free'}><Face p={look(s.character_id)} size={48} /><div><b>{me ? say('you') : s.name ?? say('seat_empty')}</b><small>{s.slot_name}{s.filled_by ? ` · ${s.has_chosen ? say('decided') : say('undecided')}` : ''}</small></div></li>; })}</ul>;
}
export function Toggle({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ComponentChildren }) { return <label class="toggle"><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.currentTarget.checked)} /><i aria-hidden="true" /><span>{children}</span></label>; }
/** Move focus to the new heading when the person opened something, so keyboards and screen readers follow along. */
export function Heading({ children, level = 2 }: { children: ComponentChildren; level?: 1 | 2 }) { const r = useRef<HTMLHeadingElement>(null); useEffect(() => { if (document.activeElement && document.activeElement !== document.body) r.current?.focus({ preventScroll: true }); }, []); const H = `h${level}` as 'h1'; return <H ref={r} tabIndex={-1}>{children}</H>; }
export async function copyText(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { const a = document.createElement('textarea'); a.value = t; a.className = 'sr'; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } }
