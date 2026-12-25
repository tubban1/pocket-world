/** How fast the built site is on this machine: first visit and return visit, frames per second while everything moves, and memory. Also saves a filmstrip of one birth. Writes evidence/results/speed.md and evidence/planets/birth-filmstrip.jpg. Close other programs first; the numbers describe whatever machine runs it. */
import { cpus, totalmem } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { stack } from '../src/dev/stack.ts';
const port = 4345, s = await stack({ port, pgPort: 54392, idpPort: 4346, fresh: true, quiet: true, login: false, worker: false }), b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms)), base = `http://localhost:${port}`;
const rows: string[] = [], look = async (p: Page) => { const c = await p.context().newCDPSession(p); return async (code: string): Promise<any> => { const r = await c.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; }; };
/** Frames that really reached the screen, counted by the browser, not by our own loop. */
const frames = (ev: (c: string) => Promise<any>, ms: number) => ev(`new Promise((ok) => { const at = []; const f = (t) => { at.push(t); if (t - at[0] < ${ms}) requestAnimationFrame(f); else { const d = at.slice(1).map((x, i) => x - at[i]).sort((a, b) => a - b); ok({ fps: Math.round((at.length - 1) / (at.at(-1) - at[0]) * 10000) / 10, p95: Math.round(d[Math.floor(d.length * 0.95)]), scale: window.__stage.report().scale }); } }; requestAnimationFrame(f); })`);
let gpu = '', film: Buffer[] = [], ok = true; const speeds: number[] = [];
for (const v of [{ name: 'laptop 1280×720', width: 1280, height: 720, dpr: 1, touch: false }, { name: 'phone-sized 390×844, two pixels per point', width: 390, height: 844, dpr: 2, touch: true }]) {
  const c = await b.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.dpr, hasTouch: v.touch, isMobile: v.touch, locale: 'en-US' }), open = async () => { const p = await c.newPage(), t = Date.now(); let bytes = 0; const cdp = await c.newCDPSession(p); await cdp.send('Network.enable'); cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; }); await p.goto(base); await p.locator('.page h1').waitFor(); const words = Date.now() - t; await p.locator('.rising').waitFor({ state: 'detached', timeout: 60_000 }); return { p, words, drawn: Date.now() - t, bytes }; };
  const first = await open(); await first.p.close(); const back = await open(), p = back.p, ev = await look(p); gpu = await ev('window.__stage.report().gpu'); await p.locator('form.first textarea').fill('an old turtle that carries a garden of glass'); const t = Date.now(); await p.locator('form.first button.strong').click(); await p.locator('.birth h1').waitFor({ timeout: 60_000 }); const named = Date.now() - t; await p.locator('.birth .row button.strong').click(); await nap(9_000);
  const whole = await frames(ev, 10_000); await ev(`window.__stage.focus([...window.__stage.residents.keys()][0], 1)`); await nap(2_500); const near = await frames(ev, 10_000), rep = await ev('window.__stage.report()'), heap = await ev('Math.round(performance.memory.usedJSHeapSize / 1048576)'); speeds.push(whole.fps, near.fps);
  rows.push(`| ${v.name} | ${first.words} / ${first.drawn} ms, ${Math.round(first.bytes / 1024)} KB | ${back.words} / ${back.drawn} ms | ${named} ms | ${whole.fps} fps (95% of frames under ${whole.p95} ms) at ${Math.round(whole.scale * 100)}% | ${near.fps} fps (${near.p95} ms) at ${Math.round(near.scale * 100)}% | ${Math.round(rep.triangles / 1000)}k in ${rep.calls} calls | ${heap} MB |`);
  if (!v.touch) { const id = await ev('[...window.__stage.residents.keys()][0]'); await ev(`(() => { for (const e of document.querySelectorAll('.app > *:not(.space), .scrim, .tag')) e.style.visibility = 'hidden'; })()`); await ev(`void window.__stage.birth('${id}', ['tide', 'seed'], 5.2)`); const t1 = Date.now(); for (let i = 0; i < 8; i++) { film.push(await p.screenshot({ type: 'jpeg', quality: 82 })); await nap(Math.max(0, t1 + (i + 1) * 720 - Date.now())); } }
  await c.close();
}
mkdirSync('evidence/planets', { recursive: true }); mkdirSync('evidence/results', { recursive: true }); const sheet = await (await b.newContext({ viewport: { width: 1920, height: 540 } })).newPage(); await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(4,480px)">${film.map((x) => `<img width="480" height="270" style="display:block" src="data:image/jpeg;base64,${x.toString('base64')}">`).join('')}</body>`); await nap(400); await sheet.screenshot({ path: 'evidence/planets/birth-filmstrip.jpg', type: 'jpeg', quality: 84 });
ok = speeds.every((x) => x >= 30); const md = `# Speed

${new Date().toISOString()}. Reference device: ${cpus()[0].model.trim()}, ${Math.round(totalmem() / 2 ** 30)} GB, ${gpu.replace(/\s*\(0x[^)]*\)/, '')}, real Edge without a window. The server and its database ran on the same machine, so network time is not included. The phone row is this laptop pretending to be a phone, not a phone.

| Screen | First visit: words / planet drawn | Return visit | Press to a named creature | Whole planet | One creature | Triangles | Script memory |
|---|---|---|---|---|---|---|---|
${rows.join('\n')}

The renderer lowers its resolution when a device cannot keep up; the percentage is what it settled on. Target: 30 frames per second. Result: **${ok ? 'PASS' : 'FAIL'}**.
`;
writeFileSync('evidence/results/speed.md', md); console.log(md); await b.close(); await s.close(); process.exit(ok ? 0 : 1);
