/**
 * Photographs the real town for story cards: one picture per outcome and per unanswered story, wide and tall.
 * Also records where people stand in each picture and what light falls there, so the server can add the actual residents.
 * Needs a browser with a GPU, so the results are kept in the repository. Usage: tsx scripts/art.ts [CODE …]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

type View = [number, number, number];
interface Shot { h: number; mark?: [string, string]; pin?: [string, string]; wide: View; tall: View; people: [number, number][] }
const SHOTS: Record<string, Shot> = {
  FOUND: { h: 19.5, mark: ['square_lantern', 'FOUND'], wide: [0.4, 0.4, 10.5], tall: [0.6, -0.85, 10.6], people: [[0.1, 2.3], [2.0, 1.9], [-1.5, 1.6]] },
  REPAIRED: { h: 19.9, mark: ['square_lantern', 'REPAIRED'], wide: [0.4, 0.4, 10.5], tall: [0.6, -0.85, 10.6], people: [[0.1, 2.3], [2.0, 1.9], [-1.5, 1.6]] },
  CANDLE_FEST: { h: 20.8, mark: ['pond_candles', 'CANDLE_FEST'], wide: [3.4, 3.4, 11], tall: [3.6, 3.2, 9.4], people: [[1.35, 3.1], [2.35, 5.25], [0.7, 4.6]] },
  TREEHOUSE: { h: 18.2, mark: ['garden_tree', 'TREEHOUSE'], wide: [-10, 5.2, 11], tall: [-9.7, 4.6, 10.4], people: [[-8.7, 6.4], [-7.5, 5.6], [-9.9, 6.9]] },
  GARDEN_HIDEOUT: { h: 18.8, mark: ['garden_hut', 'GARDEN_HIDEOUT'], wide: [-7.6, 8.4, 9.5], tall: [-7.7, 8.3, 8], people: [[-6.95, 9.5], [-5.4, 9.1], [-6.9, 7.7]] },
  DELIVERED: { h: 8.8, mark: ['cafe_mail', 'DELIVERED'], wide: [6.9, -2.6, 9.5], tall: [7.0, -2.6, 8], people: [[5.75, -2.1], [7.9, -2.0], [6.8, -1.2]] },
  RETURNED_SAFE: { h: 17.9, mark: ['cafe_mail', 'RETURNED_SAFE'], wide: [6.9, -2.6, 9.5], tall: [7.0, -2.6, 8], people: [[5.75, -2.1], [7.9, -2.0], [6.8, -1.2]] },
  moon_lantern: { h: 19.2, pin: ['moon_lantern', 'square'], wide: [0.6, 0.3, 10.5], tall: [0.8, -0.85, 10.6], people: [[0.1, 2.3], [1.9, 1.9], [-1.5, 1.6]] },
  treehouse: { h: 9.5, pin: ['treehouse', 'garden'], wide: [-8, 5.6, 11], tall: [-8, 5.4, 9.4], people: [[-7.6, 6.9], [-6.1, 6.6], [-8.8, 6.6]] },
  mystery_parcel: { h: 16.8, pin: ['mystery_parcel', 'cafe'], wide: [5.6, -2.4, 10], tall: [5.6, -2.4, 8.6], people: [[4.9, -1.7], [6.35, -0.9], [4.0, -2.4]] },
};
const only = process.argv.slice(2), out = 'art/cards', index = existsSync(`${out}/index.json`) ? JSON.parse(readFileSync(`${out}/index.json`, 'utf8')) : {}; mkdirSync(out, { recursive: true }); mkdirSync('src/client/public/art', { recursive: true });
const vite = await createServer({ server: { port: 5207, strictPort: true, hmr: false }, logLevel: 'error' }); await vite.listen();
const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const save = (f: string, url: string) => writeFileSync(f, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
for (const [shape, w, h] of [['wide', 1200, 630], ['tall', 1000, 760]] as const) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); p.on('pageerror', (e) => console.log('pageerror', e.message)); await p.goto('http://localhost:5207/lab.html?cast=none'); await p.waitForFunction('window.ready===true', null, { timeout: 40000 });
  for (const [code, s] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(code)) continue; const v = s[shape];
    const got: any = await p.evaluate(`(() => { const t = window.town; t.pause(); t.dpr = 2; t.people([]); t.setMarks(${JSON.stringify(s.mark ? [{ id: code, spot: s.mark[0], outcome_code: s.mark[1], ending_id: `${s.mark[1]}.quiet`, decor: s.mark[0].startsWith('garden') ? 'flags' : null, label: '' }] : [])}); t.stories(${JSON.stringify(s.pin ? [{ id: code, template: s.pin[0], at: s.pin[1], mine: true, title: '' }] : [])});
      for (const m of t.marks.values()) m.born = -1e6; t.time(${s.h}, true); t.inset(${shape === 'wide' ? '{ l: 500 }' : '{ b: 70 }'}); t.goal = { x: ${v[0]}, z: ${v[1]}, w: ${v[2]} }; t.view = { ...t.goal }; t.resize(); t.t = 3; t.frame(2);
      const cut = (cw, ch, type, q) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; const src = t.canvas, r = Math.max(cw / src.width, ch / src.height), sw = cw / r, sh = ch / r; x.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, cw, ch); return c.toDataURL(type, q); };
      const lin = (c, k) => [c.r * k, c.g * k, c.b * k], sun = t.sun.position, n = Math.hypot(sun.x, sun.y, sun.z);
      return { image: cut(${w}, ${h}, 'image/jpeg', 0.88), thumb: cut(320, 240, 'image/webp', 0.86), people: ${JSON.stringify(s.people)}.map(([x, z]) => { const y = t.ground(x, z), a = t.project([x, y, z]), u = t.project([x, y + 1, z]); return { x: +a.x.toFixed(1), y: +a.y.toFixed(1), unit: +((a.y - u.y) / Math.cos(0.72)).toFixed(1), light: { sun: { c: lin(t.sun.color, t.sun.intensity), d: [sun.x / n, sun.y / n, sun.z / n] }, sky: lin(t.sky.color, t.sky.intensity), ground: lin(t.sky.groundColor, t.sky.intensity), lamps: t.lampLights.filter((l) => l.l.intensity > 0.05 && Math.hypot(l.l.position.x - x, l.l.position.z - z) < l.l.distance).map((l) => ({ p: [l.l.position.x - x, l.l.position.y - y, l.l.position.z - z], c: lin(l.l.color, l.l.intensity), reach: l.l.distance, decay: l.l.decay })) } }; }) }; })()`);
    save(`${out}/${code}-${shape}.jpg`, got.image); if (shape === 'tall' && s.mark) save(`src/client/public/art/${code}.webp`, got.thumb);
    index[`${code}-${shape}`] = { w, h, people: JSON.parse(JSON.stringify(got.people, (_k, x) => (typeof x === 'number' ? +x.toFixed(4) : x))) }; console.log(code, shape, got.people.map((q: any) => `${q.x},${q.y} @${q.unit}`).join('  '));
  }
  await p.close();
}
if (!only.length || only.includes('town')) { const p = await b.newPage({ viewport: { width: 1280, height: 860 } }); await p.goto('http://localhost:5207/lab.html?cast=none'); await p.waitForFunction('window.ready===true', null, { timeout: 40000 }); for (const [n, hour] of [['day', 12], ['night', 22.5]] as const) save(`src/client/public/art/town-${n}.webp`, await p.evaluate(`(() => { const t = window.town; t.pause(); t.people([]); t.stories([]); t.time(${hour}, true); t.look('square', undefined, true); t.t = 3; t.frame(2); const c = document.createElement('canvas'); c.width = 960; c.height = 645; c.getContext('2d').drawImage(t.canvas, 0, 0, 960, 645); return c.toDataURL('image/webp', 0.55); })()`)); await p.close(); }
writeFileSync(`${out}/index.json`, JSON.stringify(index)); await b.close(); await vite.close(); process.exit(0);
