import { parentPort, workerData } from 'node:worker_threads';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import type { Locale } from '../world/elements.ts';
import { picture, type Scene } from '../render/picture.ts';
import { asset } from './assets.ts';
import { png } from './png.ts';

/** Draws one share picture. Runs in a thread of its own when the built file is there, so nobody else waits for it. */
const W = 1200, H = 630;
interface Slice { file: string; ranges: [number, number][] }
export interface Words { over: string; title: string; body: string; badge?: string; call: string }
let engine: Promise<void> | null = null, widths: Record<string, number> | null = null, slices: Slice[] | null = null, own: Set<string> | null = null;
const json = (f: string) => JSON.parse(asset(`cards/fonts/${f}`).toString('utf8')), esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** The game's own words live in small fonts. A name someone typed may need a few more slices of the full face. */
function fonts(text: string): Uint8Array[] {
  slices ??= json('index.json') as Slice[]; own ??= new Set(asset('cards/fonts/chars.txt').toString('utf8')); const need = new Set<string>();
  for (const ch of text) if (!own.has(ch)) { const n = ch.codePointAt(0)!, s = slices.find((x) => x.ranges.some(([a, b]) => n >= a && n <= b)); if (s) need.add(s.file); }
  return ['pocket-kai.ttf', 'pocket-kai-bold.ttf', 'bricolage.ttf', 'bricolage-bold.ttf', ...need].map((f) => new Uint8Array(asset(`cards/fonts/${f}`)));
}
const em = (s: string) => { widths ??= json('widths.json') as Record<string, number>; let n = 0; for (const ch of s) n += widths[ch] ?? 1; return n; };
const NO_START = new Set('，。！？、：；”’』」》）…,.!?:;)');
/** Break where a reader would: between Chinese characters, between English words, never before closing punctuation. */
export function wrap(text: string, size: number, width: number, max: number): string[] {
  const parts = text.match(/[\u2E80-\uFFEF“‘《（『「]|[^\s\u2E80-\uFFEF“‘《（『「]+|\s+/gu) ?? [], out: string[] = []; let line = '';
  for (const p of parts) {
    if (/^\s+$/.test(p)) { if (line) line += ' '; continue; } if (!line || em(line + p) * size <= width + (NO_START.has(p[0]) ? size * 0.9 : 0)) { line += p; continue; }
    if (!NO_START.has(p[0])) { out.push(line.trimEnd()); line = p; continue; } let keep = [...line], moved = ''; do moved = keep.pop()! + moved; while (keep.length > 1 && NO_START.has(moved[0])); out.push(keep.join('').trimEnd()); line = moved + p;
  }
  if (line.trim()) out.push(line.trimEnd()); if (out.length <= max) return out; const last = [...out[max - 1]]; while (last.length && em(`${last.join('')}…`) * size > width) last.pop(); return [...out.slice(0, max - 1), `${last.join('').replace(/[，。,.\s]+$/, '')}…`];
}
/** A headline breaks after punctuation when both halves fit; otherwise its lines are evened out, so the last is never a lone character. */
export function headline(text: string, size: number, width: number, max: number): string[] {
  const base = wrap(text, size, width, max); if (base.length < 2 || base.at(-1)!.endsWith('…')) return base;
  const cuts = [...text.matchAll(/[，。！？：；,.!?]\s*/g)].map((m) => m.index + m[0].length).filter((i) => i < text.length).map((i) => [text.slice(0, i).trim(), text.slice(i)]).filter((c) => c.every((x) => wrap(x, size, width, 2).length === 1)); if (cuts.length) return cuts.sort((a, b) => Math.abs(a[0].length - a[1].length) - Math.abs(b[0].length - b[1].length))[0];
  for (let w = width * 0.5; w < width; w += size / 4) { const even = wrap(text, size, w, max); if (even.length === base.length && !even.at(-1)!.endsWith('…')) return even; } return base;
}
export const MARK = `<circle cx="32" cy="40" r="17" fill="url(#m1)"/><path d="M11.500 47.500C20 55 47 50 55.500 34" fill="none" stroke="#fff3d6" stroke-width="2.600" stroke-linecap="round" opacity=".9"/><path d="M32 6.500c5 0 8.300 6.600 8.300 11.300 0 4.300-3.500 7-8.300 7s-8.300-2.700-8.300-7C23.700 13.100 27 6.500 32 6.500z" fill="url(#m2)"/>`, MARK_DEFS = `<linearGradient id="m1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7df5dc"/><stop offset=".55" stop-color="#3f7fe0"/><stop offset="1" stop-color="#4b2a9c"/></linearGradient><linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#ffb9a0"/></linearGradient>`;
function overlay(l: Locale, t: Words): string {
  const zh = l === 'zh', bold = zh ? `font-family="Pocket Kai Bold, Bricolage Grotesque 96pt ExtraBold, LXGW WenKai Lite"` : `font-family="Bricolage Grotesque 96pt ExtraBold, Pocket Kai Bold, LXGW WenKai Lite" font-weight="750"`, plain = zh ? 'Pocket Kai, LXGW WenKai Lite' : 'Bricolage Grotesque 96pt ExtraBold, Pocket Kai, LXGW WenKai Lite', room = 560, x = 64;
  let ts = 84, title = headline(t.title, ts, room, 2); if (title.length > 1 || title.at(-1)!.endsWith('…')) { ts = 64; title = headline(t.title, ts, room, 3); } const body = wrap(t.body, 28, room - 20, title.length > 2 ? 2 : 3), lead = 1.16; if (body.length > 1) body.splice(0, body.length, ...headline(t.body, 28, room - 20, title.length > 2 ? 2 : 3));
  const high = 40 + title.length * ts * lead + 14 + body.length * 42; let y = Math.max(96, (H - 92 - high) / 2 + 30); const line = (s: string, yy: number, size: number, more: string) => `<text x="${x}" y="${yy.toFixed(1)}" font-size="${size}" ${more}>${esc(s)}</text>`, parts: string[] = [];
  if (t.badge) { const w = em(t.badge) * 22 + 36; parts.push(`<rect x="${x}" y="${y - 62}" width="${w}" height="36" rx="18" fill="#ffe9b0"/><text x="${x + 18}" y="${y - 36.500}" font-size="22" fill="#3a2400">${esc(t.badge)}</text>`); y += 14; }
  parts.push(line(wrap(t.over, 26, room, 1)[0] ?? '', y, 26, 'fill="#ffffff" fill-opacity=".86"')); y += 18 + ts * 0.92; for (const s of title) { parts.push(line(s, y, ts, `${bold} fill="#ffffff"`)); y += ts * lead; } y += 40 - ts * lead + 14; for (const s of body) { parts.push(line(s, y, 28, 'fill="#ffffff" fill-opacity=".92"')); y += 42; }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${plain}"><defs>${MARK_DEFS}<linearGradient id="f" x1="0" x2="1"><stop offset="0" stop-color="#070a1c" stop-opacity=".8"/><stop offset=".55" stop-color="#070a1c" stop-opacity=".5"/><stop offset="1" stop-color="#070a1c" stop-opacity="0"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#070a1c" stop-opacity="0"/><stop offset="1" stop-color="#070a1c" stop-opacity=".62"/></linearGradient></defs><rect width="800" height="${H}" fill="url(#f)"/><rect y="${H - 170}" width="${W}" height="170" fill="url(#g)"/>${parts.join('')}<g transform="translate(${x - 8} ${H - 88}) scale(.86)">${MARK}</g><text x="${x + 54}" y="${H - 52}" font-size="25" fill="#ffffff"><tspan font-family="Bricolage Grotesque 96pt ExtraBold" font-weight="750">Pocket World</tspan><tspan dx="14" fill-opacity=".85">${esc(t.call)}</tspan></text></svg>`;
}
export async function compose(l: Locale, t: Words, s: Scene, fill: number): Promise<Uint8Array> {
  engine ??= initWasm(new Uint8Array(asset('cards/resvg.wasm'))); await engine; const p = await picture(s, { width: W, height: H, fine: 2, x: 0.73, y: 0.5, fill }), r = new Resvg(overlay(l, t), { font: { fontBuffers: fonts(t.over + t.title + t.body + t.call + (t.badge ?? '')), defaultFontFamily: 'Pocket Kai', loadSystemFonts: false } as any }), img = r.render(), ink = img.pixels;
  for (let i = 0; i < p.rgba.length; i += 4) { const k = 255 - ink[i + 3]; for (let c = 0; c < 3; c++) p.rgba[i + c] = Math.min(255, ink[i + c] + ((p.rgba[i + c] * k) / 255)); } img.free(); r.free(); return png(W, H, p.rgba);
}
if (parentPort && workerData?.painter) parentPort.on('message', (m: { id: number; l: Locale; t: Words; s: Scene; fill: number }) => { compose(m.l, m.t, m.s, m.fill).then((png) => parentPort!.postMessage({ id: m.id, png }), (e) => parentPort!.postMessage({ id: m.id, error: String(e?.message ?? e) })); });
