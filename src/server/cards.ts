import { Resvg, initWasm } from '@resvg/resvg-wasm';
import qrcode from 'qrcode-generator';
import { cast, invitationView, publicStory } from '../app/queries.ts';
import { sha256 } from '../app/secrets.ts';
import type { App } from '../app/store.ts';
import { PACK, fill } from '../content/index.ts';
import type { Locale } from '../domain/types.ts';
import { asset } from './assets.ts';
import { likeness, type Light } from './likeness.ts';
import { esc } from './pages.ts';

interface Picture { w: number; h: number; people: { x: number; y: number; unit: number; light: Light }[] }
type Look = Parameters<typeof likeness>[0];
interface Slice { file: string; ranges: [number, number][] }
let engine: Promise<void> | null = null, pictures: Record<string, Picture> | null = null, widths: Record<string, number> | null = null, slices: Slice[] | null = null, own: Set<string> | null = null;
const json = (f: string) => JSON.parse(asset(`cards/${f}`).toString('utf8'));
const WORDS = {
  zh: { seat: '{name}留了一个位置给你', friend: '一位朋友', call: '不用注册，选了就看到结局', road: '换作你，会怎么选？', scan: '扫一扫，走进来', over: '这个故事有过一个结局：{ending}', other: '另一条路，由你来走' },
  en: { seat: '{name} kept a seat for you', friend: 'A friend', call: 'Choose how it ends', road: 'What would you have done?', scan: 'Scan to step in', over: 'This ended once as: {ending}', other: 'The other road is yours' },
};
/** Our own words live in one small font. A visitor's name may need a few more slices of the full face. */
function fonts(text: string) { slices ??= json('fonts/index.json') as Slice[]; widths ??= json('fonts/widths.json') as Record<string, number>; own ??= new Set(asset('cards/fonts/chars.txt').toString('utf8')); const need = new Set<string>(); for (const ch of text) if (!own.has(ch)) { const n = ch.codePointAt(0)!, s = slices.find((x) => x.ranges.some(([a, b]) => n >= a && n <= b)); if (s) need.add(s.file); } return [asset('cards/fonts/underlamp-regular.ttf'), asset('cards/fonts/underlamp-bold.ttf'), ...[...need].map((f) => asset(`cards/fonts/${f}`))].map((b) => new Uint8Array(b)); }
const em = (s: string) => { widths ??= json('fonts/widths.json') as Record<string, number>; let n = 0; for (const ch of s) n += widths[ch] ?? 1; return n; };
const NO_START = new Set('，。！？、：；”’』」》）…,.!?:;)');
/** Break where a reader would: between Chinese characters, between English words, never before closing punctuation. */
export function wrap(text: string, size: number, width: number, max: number): string[] {
  const parts = text.match(/[\u2E80-\uFFEF“‘《（『「]|[^\s\u2E80-\uFFEF“‘《（『「]+|\s+/gu) ?? [], out: string[] = []; let line = '';
  for (const p of parts) { if (/^\s+$/.test(p)) { if (line) line += ' '; continue; } if (!line || em(line + p) * size <= width + (NO_START.has(p[0]) ? size * 0.9 : 0)) { line += p; continue; }
    if (!NO_START.has(p[0])) { out.push(line.trimEnd()); line = p; continue; } let keep = [...line], moved = ''; do moved = keep.pop()! + moved; while (keep.length > 1 && NO_START.has(moved[0])); out.push(keep.join('').trimEnd()); line = moved + p; }
  if (line.trim()) out.push(line.trimEnd()); if (out.length <= max) return out; const last = [...out[max - 1]]; while (last.length && em(`${last.join('')}…`) * size > width) last.pop(); return [...out.slice(0, max - 1), `${last.join('').replace(/[，。,.\s]+$/, '')}…`];
}
/** A headline never leaves one or two characters alone on its last line: break after punctuation when both halves fit, else even the lines out. */
export function headline(text: string, size: number, width: number, max: number): string[] {
  const base = wrap(text, size, width, max); if (base.length < 2 || base.at(-1)!.endsWith('…')) return base;
  if (base.length === 2) { const cuts = [...text.matchAll(/[，。！？：；]/g)].map((m) => m.index + 1).filter((i) => i < text.length).map((i) => [text.slice(0, i), text.slice(i)]).filter((p) => p.every((x) => wrap(x, size, width, 2).length === 1)); if (cuts.length) return cuts.sort((a, b) => Math.abs(a[0].length - a[1].length) - Math.abs(b[0].length - b[1].length))[0]; }
  for (let w = width * 0.55; w < width; w += size / 4) { const even = wrap(text, size, w, max); if (even.length === base.length && !even.at(-1)!.endsWith('…')) return even; }
  return base;
}
const text = (lines: string[], x: number, y: number, size: number, o: { fill?: string; bold?: boolean; lead?: number; anchor?: string } = {}) => lines.map((l, i) => `<text x="${x}" y="${(y + i * size * (o.lead ?? 1.4)).toFixed(1)}" font-size="${size}" fill="${o.fill ?? '#263c35'}"${o.bold ? ` font-family="'Underlamp Bold',Underlamp,'LXGW WenKai Lite'"` : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''}>${esc(l)}</text>`).join('');
const lamp = (x: number, y: number, s: number, c: string) => `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${c}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2v2.1M7.2 11.4C7.4 8 9 5.6 12 5.4c3 .2 4.7 2.6 4.8 6zM5.9 11.5h12.3M10 14.4c.2 2.7 3.8 2.8 4 .1M12 19v1.8M6.5 17l-1.3 1.4M17.6 17l1.3 1.3"/></g>`;
function code(url: string, x: number, y: number, size: number) { const q = qrcode(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(), k = size / n; let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${(x + c * k).toFixed(2)} ${(y + r * k).toFixed(2)}h${(k + 0.05).toFixed(2)}v${(k + 0.05).toFixed(2)}h-${(k + 0.05).toFixed(2)}z`; return `<rect x="${x - 14}" y="${y - 14}" width="${size + 28}" height="${size + 28}" rx="14" fill="#fffdf7"/><path d="${d}" fill="#22342d"/>`; }
const tape = (x: number, y: number, w: number, r: number) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 0L${w} 0L${w - 5} 9L${w} 18L${w - 5} 27L${w} 36L0 36L5 27L0 18L5 9Z" fill="#e0a088" fill-opacity=".86"/></g>`;

/** The picture: a photograph of the town with the actual residents standing in it. `empty` keeps one place for the reader. */
function scene(name: string, shape: 'wide' | 'tall', who: Look[], empty: boolean, dx = 0, dy = 0) {
  pictures ??= json('art/index.json') as Record<string, Picture>; const p = pictures[`${name}-${shape}`], places = p.people.map((s, i) => ({ s, look: who[i] as Look | undefined, blank: empty && i === who.length })).filter((x) => x.look || x.blank).sort((a, b) => a.s.y - b.s.y);
  return `<image x="${dx}" y="${dy}" width="${p.w}" height="${p.h}" href="data:image/jpeg;base64,${asset(`cards/art/${name}-${shape}.jpg`).toString('base64')}"/>` + places.map(({ s, look, blank }) => {
    const l = likeness(look ?? { species: 'cat', seed: 0, trait: 'quiet', role: null }, s.light, s.unit, look ? 0.16 + ((look.seed % 7) - 3) * 0.05 : 0.1, blank), x = dx + s.x, y = dy + s.y, r = s.unit * 0.46;
    return `<ellipse cx="${x - s.light.sun.d[0] * r * 0.5}" cy="${y - r * 0.05}" rx="${r * 1.12}" ry="${r * 0.6}" fill="url(#shade)"/>${blank ? `<ellipse cx="${x}" cy="${y}" rx="${r * 1.2}" ry="${r * 0.72}" fill="none" stroke="#fff3cf" stroke-width="3.5" stroke-dasharray="9 8" stroke-linecap="round"/>` : ''}<image x="${(x - l.foot[0]).toFixed(1)}" y="${(y - l.foot[1]).toFixed(1)}" width="${l.w}" height="${l.h}" href="data:image/png;base64,${l.png.toString('base64')}"/>`;
  }).join('');
}
const DEFS = '<defs><radialGradient id="shade"><stop offset="0" stop-color="#2a1c10" stop-opacity=".5"/><stop offset=".6" stop-color="#2a1c10" stop-opacity=".24"/><stop offset="1" stop-color="#2a1c10" stop-opacity="0"/></radialGradient><linearGradient id="fade" x1="0" x2="1"><stop offset="0" stop-color="#20140a" stop-opacity=".34"/><stop offset="1" stop-color="#20140a" stop-opacity="0"/></linearGradient><clipPath id="frame"><rect x="40" y="40" width="1000" height="760" rx="20"/></clipPath></defs>';
interface Words { over: string; title: string; body: string; lines: string[]; call: string; scan: string; url: string; big: boolean }
function wide(l: Locale, t: Words, art: string) {
  const W = 500, title = headline(t.title, t.big ? 54 : 40, W, t.big ? 2 : 5), ts = t.big ? 54 : 40, body = t.body ? wrap(t.body, 27, W, 7 - title.length) : [], lead = 1.32, h = 62 + 46 + title.length * ts * lead + (body.length ? 14 + body.length * 27 * 1.55 : 0) + 30 + 62, y0 = Math.round((630 - h) / 2) + 4;
  let y = y0 + 66; const a = text(wrap(t.over, 25, W, 1), 82, y, 25, { fill: '#a8632a' }); y += 26 + ts * 0.95; const b = text(title, 82, y, ts, { bold: true, lead }); y += (title.length - 1) * ts * lead + 27 + 32; const c = body.length ? text(body, 82, y, 27, { lead: 1.55, fill: '#3f5249' }) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Underlamp,'LXGW WenKai Lite'">${DEFS}${art}<rect width="760" height="630" fill="url(#fade)"/><rect x="44" y="${y0 + 8}" width="576" height="${h}" rx="26" fill="#1c1109" fill-opacity=".28"/><rect x="40" y="${y0}" width="576" height="${h}" rx="26" fill="#fcf7ec"/>${tape(270, y0 - 17, 124, -2)}${a}${b}${c}<path d="M82 ${y0 + h - 78}H574" stroke="#ddd0b4" stroke-width="2.5" stroke-dasharray="1 8" stroke-linecap="round"/>${lamp(76, y0 + h - 60, 1.5, '#44684e')}${text([PACK[l].town], 120, y0 + h - 33, 26, { bold: true, fill: '#44684e' })}${text([t.call], 574, y0 + h - 33, 23, { fill: '#5d6d63', anchor: 'end' })}</svg>`;
}
function tall(l: Locale, t: Words, art: string) {
  const ts = t.big ? 68 : 50, title = headline(t.title, ts, 960, t.big ? 1 : 2), small = t.big ? 52 : 44, fitted = title.at(-1)!.endsWith('…') ? headline(t.title, small, 960, t.big ? 2 : 3) : title, size = fitted === title ? ts : small, low = fitted.length > 2, body = wrap(t.body, 35, low ? 740 : 960, t.big || low ? 3 : 2); let y = 880; const parts = [text(wrap(t.over, 30, 960, 1), 60, y, 30, { fill: '#a8632a' })];
  y += 22 + size; parts.push(text(fitted, 60, y, size, { bold: true, lead: 1.28 })); y += (fitted.length - 1) * size * 1.28 + 60; parts.push(text(body, 60, y, 35, { lead: 1.52, fill: '#3f5249' })); y += (body.length - 1) * 35 * 1.52 + 56; const room = Math.max(0, Math.min(t.lines.length, Math.floor((1226 - y) / 42) + 1)); parts.push(...t.lines.slice(0, room).map((x, i) => text(wrap(x, 28, 640, 1), 84, y + i * 42, 28, { fill: '#5d6d63' }))); if (room) parts.push(`<path d="M64 ${y - 22}V${y + (room - 1) * 42 + 4}" stroke="#d6a55b" stroke-width="4" stroke-dasharray="1 9" stroke-linecap="round"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350" font-family="Underlamp,'LXGW WenKai Lite'">${DEFS}<rect width="1080" height="1350" fill="#fcf7ec"/><g clip-path="url(#frame)">${art}</g>${tape(800, 20, 140, 2)}<rect x="58" y="58" width="${88 + em(PACK[l].town) * 30}" height="60" rx="30" fill="#fcf7ec" fill-opacity=".92"/>${lamp(68, 68, 1.65, '#44684e')}${text([PACK[l].town], 114, 99, 30, { bold: true, fill: '#44684e' })}${parts.join('')}${code(t.url, 862, 1118, 164)}${text([t.call], 60, 1296, 34, { bold: true, fill: '#44684e' })}${text([t.scan], 944, 1322, 23, { fill: '#5d6d63', anchor: 'middle' })}</svg>`;
}
type StoryView = Pick<Awaited<ReturnType<typeof publicStory>>, 'template_id' | 'title' | 'ending_text' | 'roads' | 'url' | 'outcome_code'>; type InviteView = Awaited<ReturnType<typeof invitationView>>['event'];
const place = (shape: 'wide' | 'tall') => [shape === 'tall' ? 40 : 0, shape === 'tall' ? 40 : 0] as const;
async function finish(l: Locale, shape: 'wide' | 'tall', t: Words, picture: () => string) { engine ??= initWasm(new Uint8Array(asset('cards/resvg.wasm'))); await engine; const buffers = fonts(t.over + t.title + t.body + t.lines.join('')); return paint((shape === 'tall' ? tall : wide)(l, t, picture()), buffers); }
export function drawStory(l: Locale, shape: 'wide' | 'tall', v: StoryView, who: Look[]) {
  const L = WORDS[l], lines = v.roads.filter((x) => x.choice_id).map((x) => fill(l === 'zh' ? '{a}{b}。' : '{a} {b}.', { a: x.name ?? PACK[l].someone, b: PACK[l].choice[x.choice_id!].did }));
  return finish(l, shape, { over: PACK[l].tpl[v.template_id].title, title: v.title, body: v.ending_text, lines, call: L.road, scan: L.scan, url: v.url, big: true }, () => scene(v.outcome_code, shape, who, false, ...place(shape)));
}
export function drawInvite(l: Locale, shape: 'wide' | 'tall', e: InviteView, url: string) {
  const L = WORDS[l], who: Look[] = e.inviter ? [{ species: e.inviter.appearance_id, seed: e.inviter.look_seed, trait: e.inviter.trait, role: null }] : [];
  return finish(l, shape, { over: e.ending_title ? fill(L.over, { ending: e.ending_title }) : fill(L.seat, { name: e.public_character_name ?? L.friend }), title: e.hook, body: e.clue ?? '', lines: [], call: e.ending_title ? L.other : L.call, scan: L.scan, url, big: false }, () => scene(e.template_id, shape, who, e.joinable || e.echo_available, ...place(shape)));
}
export async function card(i: { app: App; locale: Locale; shape: 'wide' | 'tall'; kind: 'invite' | 'story'; public_id: string }): Promise<Uint8Array> {
  const q = i.app.db.q, r = { app: i.app, locale: i.locale };
  if (i.kind === 'story') return drawStory(i.locale, i.shape, await publicStory(r, q, i.public_id), await cast(q, await eventOf(q, i.public_id)));
  const v = await invitationView(r, q, i.public_id); return drawInvite(i.locale, i.shape, v.event, v.url);
}
const eventOf = async (q: App['db']['q'], id: string) => (await q('SELECT event_id FROM pw.story_shares WHERE public_id_hash=$1', [sha256(`story:${id}`)]))[0].event_id as string;
function paint(svg: string, fontBuffers: Uint8Array[]) { const r = new Resvg(svg, { font: { fontBuffers, defaultFontFamily: 'Underlamp', loadSystemFonts: false } as any }), img = r.render(), png = img.asPng(); img.free(); r.free(); return png; }
/** The picture shown when the front page itself is shared. */
export const townCard = (l: Locale) => { const t = PACK[l].tpl.moon_lantern; return finish(l, 'wide', { over: t.title, title: t.hooks[0], body: PACK[l].tagline, lines: [], call: WORDS[l].call, scan: '', url: '', big: false }, () => scene('moon_lantern', 'wide', [{ species: 'fox', seed: 4243, trait: 'curious', role: null }], true)); };
