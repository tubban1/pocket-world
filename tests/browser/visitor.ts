import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, afterEach, inject } from 'vitest';
export const base = inject('base'), host = inject('host');
let browser: Browser | null = null; const open: BrowserContext[] = [], trouble: string[] = [], tongue = new WeakMap<BrowserContext, string>();
export const launch = async () => (browser ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }));
export interface Visitor { page: Page; context: BrowserContext; w: number }
export interface Want { w?: number; h?: number; lang?: 'zh' | 'en'; path?: string; /** Reduced motion: the picture stands still, everything else is the same. */ calm?: boolean; expectErrors?: boolean; url?: string; scale?: number; ready?: boolean; csp?: boolean }
/** A separate person: own cookies, own screen, own language. Unexpected page errors fail the test. */
export async function visitor(o: Want = {}): Promise<Visitor> {
  const w = o.w ?? 1280, phone = w < 600, b = await launch(), context = await b.newContext({ viewport: { width: w, height: o.h ?? (phone ? 844 : 800) }, locale: o.lang === 'zh' ? 'zh-CN' : 'en-US', deviceScaleFactor: o.scale ?? (phone ? 2 : 1), hasTouch: phone, isMobile: phone, reducedMotion: o.calm === false ? 'no-preference' : 'reduce', permissions: ['clipboard-read', 'clipboard-write'], bypassCSP: o.csp === false }), page = await context.newPage(); open.push(context); tongue.set(context, o.lang ?? 'en');
  if (!o.expectErrors) { page.on('pageerror', (e) => trouble.push(`pageerror ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error' && (!m.location().url || m.location().url.startsWith(base)) && !/status of 405/.test(m.text())) trouble.push(`console ${m.text()} ${m.location().url}`); }); }
  await page.goto(o.url ?? base + (o.path ?? '/')); if (o.ready !== false) await ready(page); return { page, context, w };
}
/** The words are there and the planet has risen behind them. */
export const ready = async (p: Page) => { await p.locator('.app').waitFor({ state: 'attached', timeout: 60_000 }); await p.waitForTimeout(150); await p.locator('.rising').waitFor({ state: 'detached', timeout: 60_000 }); };
/** The one thing a newcomer does. */
export async function wish(p: Page, text: string) { await p.locator('form.first textarea').fill(text); await p.locator('form.first button.strong').click(); await born(p); }
export const born = (p: Page) => p.locator('.birth .row button.strong').waitFor({ timeout: 60_000 });
export const on = async (p: Page) => { await p.locator('.birth .row button.strong').click(); await p.locator('.birth').waitFor({ state: 'detached' }); };
export const tool = (p: Page, n: 'others' | 'agent' | 'planet') => p.locator(`.tool:nth-child(${{ others: 1, agent: 2, planet: 3 }[n]})`).click();
/** Run code in the page through the debugger, so the page keeps its real Content-Security-Policy. */
export const look = async <T>(p: Page, code: string): Promise<T> => { const c = await p.context().newCDPSession(p); try { const r = await c.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value as T; } finally { await c.detach().catch(() => {}); } };
export const shot = async (p: Page, name: string, settle = 300) => { await p.waitForTimeout(settle); await p.screenshot({ path: `evidence/screenshots/${name}.jpg`, type: 'jpeg', quality: 86, mask: [p.locator('.copy code', { hasText: /pw[a-z]_/ })], maskColor: '#3b3358' }); }; // never photograph a key
/** The same person asking the server directly, for setting a scene or checking what is really stored. */
export async function api(p: Page, name: string, input: Record<string, unknown> = {}): Promise<any> { const r = await p.context().request.post(`${base}/api/tools/${name}`, { data: input, headers: { origin: base, 'x-pocket': '1', 'x-pocket-locale': tongue.get(p.context())! } }); return r.json(); }
export const me = async (p: Page) => (await (await p.context().request.get(`${base}/api/me`)).json()).data;
export const planet = async (p: Page, detail?: 'full') => (await api(p, 'observe_world', { world_id: (await me(p)).world_id, ...(detail ? { detail } : {}) })).data;
export async function act(p: Page, name: string, input: Record<string, unknown> = {}) { const v = (await planet(p)).planet; return api(p, name, { world_id: v.world_id, idempotency_key: randomUUID(), expected_version: v.world_version, control_epoch: v.control_epoch, ...input }); }
afterEach(async ({ task }) => { if (task.result?.state === 'fail') for (const [i, c] of open.entries()) for (const p of c.pages()) { await p.screenshot({ path: `.scratch/shots/fail-${task.name.slice(0, 40).replace(/\W+/g, '-')}-${i}.png`, timeout: 8000 }).catch(() => {}); console.error(`page ${i}: ${await look(p, `document.body.innerText.slice(0, 400) + ' | lost ' + !!(window.__stage && window.__stage.lost)`).catch((e) => e.message)}`); } await Promise.all(open.splice(0).map((c) => c.close().catch(() => {}))); const t = trouble.splice(0); if (t.length) throw new Error(`Unexpected errors in the page:\n${t.join('\n')}`); });
afterAll(async () => { await browser?.close(); browser = null; });
