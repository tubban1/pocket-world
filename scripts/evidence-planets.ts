/** Twelve seeds on each of the four biomes, drawn by the built site in a real browser from planets the real engine grew. Three views each: the whole planet, one creature, one stretch of land. Contact sheets go to evidence/planets, numbers to evidence/results/planets.md. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { stack } from '../src/dev/stack.ts';
import { planet } from '../src/game/view.ts';
import { blankWorld } from '../src/game/store.ts';
import { idea } from '../src/world/dream.ts';
import { BIOMES, type Biome } from '../src/world/elements.ts';
import { Turn, create, judge } from '../src/world/engine.ts';
import { genesis } from '../src/world/state.ts';
const T0 = Date.parse('2026-12-25T04:00:00Z'), SEEDS = Number(process.argv[2] ?? 12), only = process.argv[3]?.split(',') as Biome[] | undefined, port = 4340;
/** A planet a few minutes old: three creatures, each from two essences and the wish the game itself would suggest for them. */
function grown(seed: string, biome: Biome) { const p = genesis({ id: randomUUID(), seed, now: T0, biome, units: 6 }); p.energy = 10; for (let i = 0; i < 3 && p.units.length > 1; i++) { const t = new Turn(p, T0 + i * 60_000), [a, b] = p.units; create(t, 'life', { resource_ids: [a.id, b.id], concept: idea([a.element, b.element], p.look + p.draws).text.en, traits: [], region_id: p.regions[i].id }); judge(t); } const v: any = planet(blankWorld(p, {}), 'en', T0 + 200_000, { owner: true, detail: 'full' }); return { world_id: v.world_id, biome, look: v.look, regions: v.regions, climate: Object.fromEntries(Object.entries(v.climate).map(([k, x]: any) => [k, x.now])), entities: v.entities, marks: v.marks ?? [], events: [], visitor: null, egg: null }; }
const s = await stack({ port, pgPort: 54391, idpPort: 4341, fresh: true, quiet: true, login: false, worker: false }), b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), W = 1280, H = 800;
const c = await b.newContext({ viewport: { width: W, height: H }, reducedMotion: 'reduce', deviceScaleFactor: 1 }), page = await c.newPage(), errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); }); await page.goto(`http://localhost:${port}/`); await page.locator('.app').waitFor({ state: 'attached' }); await page.waitForTimeout(300); await page.locator('.rising').waitFor({ state: 'detached', timeout: 60_000 });
const cdp = await c.newCDPSession(page), run = async (code: string): Promise<any> => { const r = await cdp.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
// Only the picture: words and buttons are looked at in the browser suite.
const bare = `(() => { for (const e of document.querySelectorAll('.app > *:not(.space), .scrim, .tag')) e.style.visibility = 'hidden'; window.__stage.setInset(0, 0, 1, 1); })()`; await run(bare);
const shots = new Map<string, Buffer[]>(), hashes: { key: string; bits: number[] }[] = [], raise: number[] = [], moved: string[] = [], views: number[] = [];
const bits = async (jpg: Buffer) => run(`(async () => { const i = new Image(); i.src = 'data:image/jpeg;base64,${jpg.toString('base64')}'; await i.decode(); const c = document.createElement('canvas'); c.width = 12; c.height = 8; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 12, 8); return [...x.getImageData(0, 0, 12, 8).data].filter((_, k) => k % 4 < 3); })()`), apart = (a: number[], z: number[]) => Math.sqrt(a.reduce((n, x, i) => n + (x - z[i]) ** 2, 0) / a.length);
/** Not after a fixed time but after the scene has drawn the new view, however busy the machine is. */
const grab = async () => { await page.waitForTimeout(260); await run('(async () => { const s = window.__stage, from = s.frames; while (s.frames < from + 3) await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); })()'); return page.screenshot({ type: 'jpeg', quality: 80 }); };
for (const biome of only ?? BIOMES) for (let i = 0; i < SEEDS; i++) {
  const key = `${biome}-${i + 1}`, w = grown(`evidence-${key}`, biome), where = `JSON.stringify(${JSON.stringify(w.entities.map((e: any) => e.entity_id))}.map((id) => window.__stage.residents.get(id).c.root.position.toArray().map((x) => Math.round(x * 1000))))`; const ms = await run(`(async () => { const t = performance.now(); await window.__stage.show(${JSON.stringify(w)}); return Math.round(performance.now() - t); })()`); raise.push(ms); const at = await run(where), set: Buffer[] = [];
  await run(bare); await run('window.__stage.overview(0)'); set.push(await grab()); await run(`window.__stage.focus(${JSON.stringify(w.entities[0].entity_id)}, 0)`); set.push(await grab()); await run(`window.__stage.region(${JSON.stringify(w.regions[1].region_id)}, 0)`); set.push(await grab()); shots.set(key, set); const h = await Promise.all(set.map(bits)); hashes.push({ key, bits: h[0] }); views.push(Math.min(apart(h[0], h[1]), apart(h[1], h[2]), apart(h[0], h[2])));
  if (i === 0) { await run(`window.__stage.show(${JSON.stringify({ ...w, look: w.look + 1 })})`); await run(`window.__stage.show(${JSON.stringify(w)})`); if ((await run(where)) !== at) moved.push(key); } process.stdout.write(`${key} ${ms} ms\n`);
}
// Closest pair of planets: the same number says how far apart two shots of one planet from two sides would be.
let near = { d: 1e9, a: '', b: '' }; for (let i = 0; i < hashes.length; i++) for (let j = 0; j < i; j++) { const d = apart(hashes[i].bits, hashes[j].bits); if (d < near.d) near = { d, a: hashes[j].key, b: hashes[i].key }; }
mkdirSync('evidence/planets', { recursive: true }); mkdirSync('evidence/results', { recursive: true }); const sheet = await c.newPage(), save = async (name: string, imgs: Buffer[], cols: number, w: number) => { const h = Math.round((w * H) / W); await sheet.setViewportSize({ width: cols * w, height: Math.ceil(imgs.length / cols) * h }); await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${w}px)">${imgs.map((x) => `<img width="${w}" height="${h}" style="display:block" src="data:image/jpeg;base64,${x.toString('base64')}">`).join('')}</body>`); await sheet.waitForTimeout(400); await sheet.screenshot({ path: `evidence/planets/${name}.jpg`, type: 'jpeg', quality: 82 }); };
for (const biome of only ?? BIOMES) { const all = [...shots].filter(([k]) => k.startsWith(`${biome}-`)).map(([, v]) => v); await save(`${biome}-12-seeds`, all.map((x) => x[0]), 4, 480); await save(`${biome}-lives`, all.map((x) => x[1]), 4, 480); await save(`${biome}-land`, all.map((x) => x[2]), 4, 480); }
const sorted = [...raise].sort((a, z) => a - z), mem: any = await cdp.send('Runtime.getHeapUsage'), rep = await run('window.__stage.report()'), many = hashes.length, pass = !errors.length && !moved.length && near.d > 6 && Math.min(...views) > 10;
const md = `# Procedural planets

${new Date().toISOString()}. ${many} planets (${SEEDS} seeds on each of ${(only ?? BIOMES).length} biomes), grown by the real engine and drawn by the built site in real Edge at ${W}×${H}, one after another in the same page. GPU: ${rep.gpu.replace(/\s*\(0x[^)]*\)/, '')}.

| Check | Result |
|---|---|
| Contact sheets | \`evidence/planets/<biome>-12-seeds.jpg\`, \`-lives.jpg\`, \`-land.jpg\` |
| Three views of one planet, least difference between any two (0–255, 12×8 picture) | ${Math.min(...views).toFixed(1)} |
| Two most alike planets of all ${(many * (many - 1)) / 2} pairs | ${near.a} and ${near.b}, ${near.d.toFixed(1)} apart |
| Creatures in exactly the same place after another planet was shown in between | ${moved.length ? `NO: ${moved.join(', ')}` : 'yes, every biome'} |
| Raising a planet, shaders already warm | median ${sorted[Math.floor(many / 2)]} ms, slowest ${sorted[many - 1]} ms |
| JavaScript heap after ${many} planets | ${Math.round(mem.usedSize / 1048576)} MB |
| Errors in the page | ${errors.length} |

Result: **${pass ? 'PASS' : 'FAIL'}**. The numbers only prove that the pictures differ and come back the same. Whether they are beautiful is for people to say; see the review.
${errors.slice(0, 5).map((e) => `\n- ${e}`).join('')}`;
writeFileSync('evidence/results/planets.md', md); console.log(md); await b.close(); await s.close(); process.exit(pass ? 0 : 1);
