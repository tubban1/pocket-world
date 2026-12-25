/**
 * Two outputs from the LXGW WenKai Lite slices (OFL-1.1):
 *  - one small woff2 per weight holding exactly the characters our own words use, for the web and the MCP App;
 *  - every slice as TTF plus an index, so the card renderer can load just the slices a visitor's name needs.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import opentype from 'opentype.js';
import subsetFont from 'subset-font';

const PKG = 'node_modules/lxgw-wenkai-lite-webfont';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const words = () => { const s = new Set<string>(Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i))); for (const f of walk('src').filter((x) => /\.(ts|tsx|html)$/.test(x))) for (const ch of readFileSync(f, 'utf8')) if (ch.charCodeAt(0) > 0x9f) s.add(ch); return s; };
interface Slice { file: string; ranges: [number, number][] }
const slices = (weight: 'regular' | 'bold'): Slice[] => [...readFileSync(`${PKG}/lxgwwenkailite-${weight}.css`, 'utf8').matchAll(/url\('\.\/files\/([^']+)'\)[\s\S]*?unicode-range:\s*([^;}]+)/g)]
  .map((m) => ({ file: m[1], ranges: m[2].split(',').map((r) => { const [a, b] = r.trim().slice(2).split('-'); return [parseInt(a, 16), parseInt(b ?? a, 16)] as [number, number]; }) }));
const ttf = async (file: string, text?: string) => subsetFont(readFileSync(`${PKG}/files/${file}`), text ?? '', { targetFormat: 'sfnt', noLayoutClosure: true });
const within = (s: Slice, ch: string) => { const n = ch.codePointAt(0)!; return s.ranges.some(([a, b]) => n >= a && n <= b); };

const chars = [...words()], out = 'build/fonts'; mkdirSync(`${out}/slices`, { recursive: true });
for (const weight of ['regular', 'bold'] as const) {
  const all = slices(weight), glyphs: any[] = [], seen = new Set<string>(); let units = 1000, asc = 880, desc = -120;
  for (const s of all) {
    const mine = chars.filter((c) => within(s, c) && !seen.has(c)); if (!mine.length) continue;
    const buf = await ttf(s.file, mine.join('')), f = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer); units = f.unitsPerEm; asc = f.ascender; desc = f.descender;
    if (!glyphs.length) glyphs.push(new opentype.Glyph({ name: '.notdef', advanceWidth: units / 2, path: new opentype.Path() } as any));
    for (const c of mine) { const g = f.charToGlyph(c); if (!g || g.index === 0) continue; seen.add(c); glyphs.push(new opentype.Glyph({ name: `u${c.codePointAt(0)!.toString(16)}`, unicode: c.codePointAt(0), advanceWidth: g.advanceWidth, path: g.path } as any)); }
  }
  // The face has no curly apostrophe; English needs one, so it borrows the straight one.
  const straight = glyphs.find((g) => g.unicode === 0x27); if (straight && !seen.has('’')) { seen.add('’'); glyphs.push(new opentype.Glyph({ name: 'u2019', unicode: 0x2019, advanceWidth: straight.advanceWidth, path: straight.path } as any)); }
  const font = new opentype.Font({ familyName: 'Underlamp', styleName: weight === 'bold' ? 'Bold' : 'Regular', unitsPerEm: units, ascender: asc, descender: desc, glyphs } as any);
  const web = await subsetFont(Buffer.from(font.toArrayBuffer()), [...seen].join(''), { targetFormat: 'woff2' });
  writeFileSync(`${out}/underlamp-${weight}.woff2`, web); const card = new opentype.Font({ familyName: weight === 'bold' ? 'Underlamp Bold' : 'Underlamp', styleName: 'Regular', unitsPerEm: units, ascender: asc, descender: desc, glyphs } as any); writeFileSync(`${out}/underlamp-${weight}.ttf`, await subsetFont(Buffer.from(card.toArrayBuffer()), [...seen].join(''), { targetFormat: 'sfnt' }));
  if (weight === 'bold') writeFileSync(`${out}/chars.txt`, [...seen].join('')), writeFileSync(`${out}/widths.json`, JSON.stringify(Object.fromEntries(glyphs.filter((g) => g.unicode && g.advanceWidth < units * 0.98).map((g) => [String.fromCodePoint(g.unicode), +(g.advanceWidth / units).toFixed(3)]))));
  const missing = chars.filter((c) => !seen.has(c)); console.log(`${weight}: ${seen.size} characters, ${(web.length / 1024).toFixed(0)} KB${missing.length ? `, not in font: ${missing.join('')}` : ''}`);
}
const index: { file: string; ranges: [number, number][] }[] = [];
for (const s of slices('regular')) {
  const all = s.ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)); if (all.every((n) => n > 0xffff)) continue; // no pictographs: names never use them
  const name = s.file.replace('.woff2', '.ttf'); writeFileSync(`${out}/slices/${name}`, await ttf(s.file, String.fromCodePoint(...all))); index.push({ file: name, ranges: s.ranges });
}
writeFileSync(`${out}/slices/index.json`, JSON.stringify(index)); writeFileSync(`${out}/OFL.txt`, readFileSync(`${PKG}/OFL.txt`));
console.log(`${index.length} slices, ${(walk(`${out}/slices`).reduce((n, f) => n + statSync(f).size, 0) / 1048576).toFixed(1)} MB for the card renderer`);
