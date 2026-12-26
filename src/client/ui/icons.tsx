import type { ComponentChildren } from 'preact';
import { ELEMENT, type Element } from '../../world/elements.ts';

/** Some hosts show us in a frame that may not submit forms, and there the browser drops the submit event without a word. So nothing here submits: the button marked `data-go` is pressed, by hand or with Enter. */
export const Form = ({ class: c, children }: { class?: string; children: ComponentChildren }) => <form class={c} onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key !== 'Enter' || e.shiftKey || e.isComposing || (e.target as HTMLElement).tagName === 'BUTTON') return; e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('button[data-go]:not(:disabled)')?.click(); }}>{children}</form>;

/** Drawn for this game on one 24-unit grid with one pen. */
const Line = ({ children, size = 20, label }: { children: ComponentChildren; size?: number; label?: string }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>{children}</svg>;
const GLYPH: Record<Element, ComponentChildren> = {
  seed: <><path d="M12 20v-7" /><path d="M12 14c-4.6.3-6.7-2-7-6.200 4.500-.100 6.900 2 7 6.200Z" /><path d="M12 12.500c.200-4 2.500-6.200 7-6.500-.100 4.600-2.500 6.700-7 6.500Z" /></>,
  tide: <><path d="M4 10.500c2.700-3.300 5.300-3.300 8 0s5.300 3.300 8 0" /><path d="M4 15.500c2.700-3.300 5.300-3.300 8 0s5.300 3.300 8 0" /></>,
  moon: <path d="M18.500 14.800A7.600 7.600 0 0 1 9.300 5.400a7.300 7.300 0 1 0 9.200 9.400Z" />,
  wind: <><path d="M4 9.500h9.500a2.500 2.500 0 1 0-2.400-3.200" /><path d="M4 13.500h13.200a2.700 2.700 0 1 1-2.600 3.500" /></>,
  crystal: <><path d="M12 4l5.500 6L12 20.500 6.500 10 12 4Z" /><path d="M6.500 10h11M12 4v16.500" /></>,
  ember: <><path d="M12 3.800c.6 3.400 5.200 5.400 5.200 10A5.200 5.200 0 0 1 12 19.600a5.200 5.200 0 0 1-5.200-5.500c0-2.200 1.200-3.500 2.200-4.700.4 1.300 1 1.900 1.900 2.200-.4-2.900 0-5.500 1.100-7.800Z" /></>,
  bolt: <path d="M13.200 3.800 6.500 13.200h5l-1 7 7-9.900h-5.100l.8-6.500Z" />,
  echo: <><circle cx="12" cy="12" r="1.600" /><path d="M8.300 15.700a5.200 5.200 0 0 1 0-7.400M15.700 8.300a5.200 5.200 0 0 1 0 7.400M5.400 18.600a9.300 9.300 0 0 1 0-13.200M18.600 5.400a9.300 9.300 0 0 1 0 13.200" /></>,
};
export const Glyph = ({ e, size = 20 }: { e: Element; size?: number }) => <Line size={size}>{GLYPH[e]}</Line>;
/** An essence: a drop of coloured light with its sign suspended inside. */
export const Drop = ({ e, size = 44 }: { e: Element; size?: number }) => { const s = ELEMENT[e], id = `d-${e}`; return (
  <svg class="drop" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <defs><radialGradient id={id} cx="38%" cy="30%" r="78%"><stop offset="0" stop-color={s.bright} /><stop offset=".46" stop-color={s.color} /><stop offset="1" stop-color="#05070d" /></radialGradient></defs>
    <circle cx="24" cy="24" r="21" fill={`url(#${id})`} /><circle cx="24" cy="24" r="20.600" fill="none" stroke={s.bright} stroke-opacity=".55" stroke-width=".9" /><path d="M10.500 19c1.800-5.400 5.900-8.600 11.300-9.300" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.200" stroke-linecap="round" />
    <g transform="translate(12.500 13) scale(.96)" fill="none" stroke="#fff" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round">{GLYPH[e]}</g>
  </svg>); };
const SKY: Record<string, ComponentChildren> = {
  storm: <><path d="M7 13.500a3.800 3.800 0 0 1 .4-7.600 5 5 0 0 1 9.400 1.300 3.200 3.200 0 0 1 .3 6.300" /><path d="M12.800 11 10 15.500h3.600L11 20.500" /></>, bloom: <><circle cx="12" cy="12" r="2.200" /><path d="M12 9.800c-2-2.600-1.500-5 0-6.300 1.500 1.300 2 3.700 0 6.300ZM12 14.200c2 2.600 1.500 5 0 6.300-1.500-1.300-2-3.700 0-6.300ZM9.800 12c-2.600 2-5 1.500-6.300 0 1.300-1.500 3.700-2 6.300 0ZM14.200 12c2.600-2 5-1.500 6.300 0-1.300 1.500-3.700 2-6.300 0Z" /></>,
  eclipse: <><circle cx="12" cy="12" r="7.500" /><path d="M14.800 5.200a7.500 7.500 0 0 0 0 13.600" /><path d="M20.800 9.500l1.200-.5M20.800 14.500l1.200.5" /></>, starfall: <><path d="M19 4 9.500 13.500M20 10l-5 5M13.500 4.500l-4 4" /><path d="M7 14.200l.9 1.900 2 .3-1.500 1.400.4 2-1.800-1-1.800 1 .4-2-1.500-1.400 2-.3.900-1.900Z" /></>,
  tide: GLYPH.tide, frost: <path d="M12 3.500v17M4.600 7.800l14.800 8.400M19.400 7.800 4.600 16.200M9.800 4.900 12 7l2.200-2.100M9.800 19.100 12 17l2.200 2.100" />, heatwave: <><circle cx="12" cy="8.500" r="3.600" /><path d="M12 2v1M5.500 8.500h-1M19.500 8.500h-1M7.400 3.900l.7.7M16.600 3.900l-.7.700M5 16c2.300-1.800 4.700-1.800 7 0s4.700 1.800 7 0M5 20c2.300-1.800 4.700-1.800 7 0s4.700 1.800 7 0" /></>,
  aurora: <><path d="M5 18c1-6-1-8 1-12M9.500 19c1-6-1-9 1-14M14 19c1-6-1-9 1-14M18.500 18c1-6-1-8 1-12" /></>, hush: <><path d="M4 12h2M18 12h2M9 12h.01M12 12h.01M15 12h.01" /><path d="M6.500 6.500a7.800 7.800 0 0 1 11 0M6.500 17.500a7.800 7.800 0 0 0 11 0" /></>,
  quake: <path d="M3 12h3.500l2-6 3 12.500 3-9.500 1.800 3H21" />, chorus: GLYPH.echo, comet: <><circle cx="17" cy="7" r="2.600" /><path d="M14.800 8.800 4 19.500M13.700 6.500 6 12M17.600 10.300 12 18" /></>,
};
export const SkyIcon = ({ sky, size = 22 }: { sky: string; size?: number }) => <Line size={size}>{SKY[sky] ?? SKY.starfall}</Line>;
const UI = {
  others: <><circle cx="8.500" cy="13.500" r="4.700" /><circle cx="18" cy="6.500" r="2.500" /><path d="M13.500 12.200c2.500-1 4-2.200 4.300-3.200M3.900 14.300c-1.300 1.500-1.700 2.900-1 3.700 1.300 1.500 5.700 0 9.700-3.300" /></>, planet: <><circle cx="12" cy="12" r="7.800" /><path d="M4.600 10c3-.4 4.200 1.300 6.800 1 2.800-.400 2.900-3 7.200-3.700M6.800 17.800c1.500-1.600 3.900-1.700 5.700-.8 2.200 1 4 .6 6.600-1.400" /></>,
  agent: <><rect x="5" y="8" width="14" height="10.500" rx="4" /><path d="M12 8V4.800M9.500 12.500v1.500M14.500 12.500v1.500M2.800 12v3M21.200 12v3" /><circle cx="12" cy="3.900" r=".9" /></>, close: <path d="M6 6l12 12M18 6 6 18" />, dice: <><path d="M5 9.500 12 5.700l7 3.800v6.900l-7 3.900-7-3.900V9.500ZM5 9.500l7 3.700 7-3.700M12 13.200v7.100" /></>, arrow: <path d="M5 12h13.500M13 6.500 18.500 12 13 17.500" />,
  egg: <><path d="M12 3.800c3.300 0 6.200 5.300 6.200 9.700a6.200 6.200 0 0 1-12.400 0c0-4.400 2.900-9.700 6.200-9.700Z" /><path d="M6.200 14l2.300-1.800 2 2 2-2.300 2.200 2.200 3.200-2.100" /></>, share: <><path d="M12 14.500V4M8 7.500 12 3.800l4 3.700" /><path d="M6.500 11.500H5v8.300h14v-8.300h-1.500" /></>, again: <><path d="M5.500 12a6.600 6.600 0 1 0 2.200-4.900" /><path d="M7.800 3.500v3.900h3.900" /></>, link: <><path d="M10 14a3.700 3.700 0 0 0 5.300 0l3-3a3.700 3.700 0 1 0-5.300-5.300l-1 1" /><path d="M14 10a3.700 3.700 0 0 0-5.300 0l-3 3a3.700 3.700 0 1 0 5.300 5.300l1-1" /></>,
  save: <><path d="M12 4v10.500M8 11l4 3.700L16 11" /><path d="M5 16.500v3.300h14v-3.300" /></>, wide: <path d="M4 9V4.500h4.500M20 9V4.500h-4.500M4 15v4.500h4.500M20 15v4.500h-4.500" />, home: <path d="M4.500 11.500 12 5l7.500 6.500M6.800 10v9h10.400v-9" />, sound: <><path d="M4.500 9.800v4.400h3l4 3.600V6.200l-4 3.600h-3Z" /><path d="M15 9.200a4.200 4.200 0 0 1 0 5.600M17.700 6.700a7.800 7.800 0 0 1 0 10.600" /></>, search: <><circle cx="10.500" cy="10.500" r="5.500" /><path d="m14.700 14.700 4.800 4.800" /></>,
};
export const Icon = ({ n, size = 20 }: { n: keyof typeof UI; size?: number }) => <Line size={size}>{UI[n]}</Line>;
/** The game's mark: an egg resting on a small planet. */
export const Mark = ({ size = 26 }: { size?: number }) => <svg class="logo" width={size} height={size} viewBox="8 4 48 56" aria-hidden="true"><defs><linearGradient id="mk1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7df5dc" /><stop offset=".55" stop-color="#3f7fe0" /><stop offset="1" stop-color="#4b2a9c" /></linearGradient><linearGradient id="mk2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0" /><stop offset="1" stop-color="#ffb9a0" /></linearGradient></defs><circle cx="32" cy="40" r="17" fill="url(#mk1)" /><path d="M11.5 47.5C20 55 47 50 55.5 34" fill="none" stroke="#fff3d6" stroke-width="2.6" stroke-linecap="round" opacity=".9" /><path d="M32 6.5c5 0 8.300 6.600 8.300 11.300 0 4.300-3.500 7-8.300 7s-8.300-2.700-8.300-7C23.700 13.100 27 6.500 32 6.500z" fill="url(#mk2)" /></svg>;
