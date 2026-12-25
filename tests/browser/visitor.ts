import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, afterEach, inject } from 'vitest';
export const base = inject('base'), host = inject('host');
let browser: Browser | null = null; const open: BrowserContext[] = [], trouble: string[] = [];
export const launch = async () => (browser ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }));
export interface Visitor { page: Page; context: BrowserContext }
/** A separate person: own cookies, own screen, own language. Unexpected page errors fail the test. */
export async function visitor(o: { w?: number; h?: number; lang?: 'zh' | 'en'; path?: string; calm?: boolean; expectErrors?: boolean; card?: boolean; url?: string; scale?: number } = {}): Promise<Visitor> {
  const w = o.w ?? 1280, b = await launch(), context = await b.newContext({ viewport: { width: w, height: o.h ?? 800 }, locale: o.lang === 'en' ? 'en-US' : 'zh-CN', deviceScaleFactor: o.scale ?? (w < 600 ? 2 : 1), hasTouch: w < 600, reducedMotion: o.calm ? 'reduce' : 'no-preference', permissions: ['clipboard-read', 'clipboard-write'] }), page = await context.newPage(); open.push(context); await context.addInitScript(REST);
  if (!o.expectErrors) { page.on('pageerror', (e) => trouble.push(`pageerror ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error' && (!m.location().url || m.location().url.startsWith(base))) trouble.push(`console ${m.text()} ${m.location().url}`); }); }
  await page.goto(o.url ?? base + (o.path ?? '/')); if (o.card !== false) await page.waitForSelector('main.card', { timeout: 25_000 }); return { page, context };
}
/** Several towns drawing at once would only measure this machine's graphics chip, so a scene moves while it is being photographed and rests otherwise. Game logic keeps running. */
const REST = `(() => { let town; Object.defineProperty(window, '__town', { configurable: true, get: () => town, set: (t) => { town = t; if (!window.__posing) t.pause(); } }); })()`;
export const shot = async (p: Page, name: string, settle = 900) => { for (const f of p.frames()) if (await f.locator('.stage').count()) { await f.waitForSelector('.stage.lit', { state: 'attached', timeout: 25_000 }); await f.evaluate('window.__town.play()'); } await p.waitForTimeout(settle); await p.screenshot({ path: `evidence/screenshots/${name}.jpg`, type: 'jpeg', quality: 86 }); for (const f of p.frames()) await f.evaluate('window.__town?.pause()'); };
export const text = (p: Page, sel: string) => p.locator(sel).first().innerText();
/** Pick the first road on the landing or invitation card and wait for the story. */
export const decide = async (p: Page, n = 0) => { await p.locator('.ticket').nth(n).click(); await p.waitForSelector('main.story .seats, main.ending', { timeout: 20_000 }); };
export const act = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
/** Set the hour of the scene for a picture. The world itself keeps its own time. */
export const light = (p: Page, hour: number) => p.waitForSelector('.stage.lit', { state: 'attached', timeout: 25_000 }).then(() => p.evaluate(`window.__town.time(${hour}, true); window.__town.time = () => {}`));
afterEach(async () => { await Promise.all(open.splice(0).map((c) => c.close().catch(() => {}))); const t = trouble.splice(0); if (t.length) throw new Error(`Unexpected errors in the page:\n${t.join('\n')}`); });
afterAll(async () => { await browser?.close(); browser = null; });
