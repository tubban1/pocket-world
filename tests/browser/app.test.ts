import type { FrameLocator, Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { base, host, look, on, planet, shot, tool, visitor, wish } from './visitor.ts';

/** The reference host is a real MCP client with the official app-bridge. It proves the protocol, not ChatGPT itself. */
const at = (o: { tool?: string; args?: unknown; bearer?: string; block?: boolean; lang?: string; max?: number } = {}) => `${host}/host.html?${new URLSearchParams({ server: base, tool: o.tool ?? 'open_world', args: JSON.stringify(o.args ?? {}), lang: o.lang ?? 'en-US', max: String(o.max ?? 620), ...(o.bearer ? { bearer: o.bearer } : {}), ...(o.block ? { block: '1' } : {}) })}`;
const inside = async (page: Page): Promise<FrameLocator> => { const f = page.frameLocator('iframe'); await f.locator('.app').waitFor({ state: 'attached', timeout: 60_000 }); await page.waitForTimeout(200); await f.locator('.rising').waitFor({ state: 'detached', timeout: 60_000 }); return f; };
const events = (page: Page) => look<[string, any][]>(page, 'window.events');

describe('the planet inside an AI client', () => {
  it('a stranger makes a life without leaving the conversation, and the conversation never sees their secret', async () => {
    const { page } = await visitor({ url: at(), ready: false }), f = await inside(page); await shot(page, '40-mcp-app-inline', 900); await f.locator('form.first textarea').fill('a jellyfish that rings like a bell'); await f.locator('form.first button.strong').click(); await f.locator('.birth .row button.strong').waitFor({ timeout: 60_000 }); await shot(page, '41-mcp-app-birth', 700); await f.locator('.birth .row button.strong').click();
    await expect.poll(async () => (await events(page)).filter(([k]) => k === 'modelContext').length).toBeGreaterThan(0); const told = (await events(page)).filter(([k]) => k === 'modelContext').at(-1)![1]; expect(told.structuredContent).toMatchObject({ mode: 'manual', lives: 1 }); expect(JSON.stringify(await events(page))).not.toMatch(/pwk_|pwg_|x-pocket-guest|secret/i);
    expect(await look<string>(page, `document.querySelector('iframe').getAttribute('sandbox')`)).toBe('allow-scripts');
    await f.locator('.grow').click(); await expect.poll(() => look<boolean>(page, `document.querySelector('iframe').classList.contains('full')`)).toBe(true); await shot(page, '42-mcp-app-fullscreen', 1200); expect(await f.locator('.grow').count()).toBe(0);
  });
  it('when the agent already looks after a planet, the frame shows that one and acts on it through the host', async () => {
    const owner = await visitor(); await wish(owner.page, 'a slow lantern whale'); await on(owner.page); await tool(owner.page, 'agent'); await owner.page.locator('.sheet .block .row button.strong').first().click(); await expect.poll(async () => (await owner.page.locator('.sheet').innerText()).includes('Authorization')).toBe(true); const bearer = (await owner.page.locator('.sheet code').allInnerTexts()).map((s) => s.trim()).find((s) => /^pw/.test(s))!, v = (await planet(owner.page)).planet;
    const { page } = await visitor({ url: at({ bearer, args: { world_id: v.world_id } }), ready: false }), f = await inside(page); expect(await f.locator('.world strong').innerText()).toBe(v.name); await f.locator('.dock.run button').click(); await expect.poll(async () => (await planet(owner.page)).planet.mode).toBe('manual'); await shot(page, '43-mcp-app-own-planet', 700);
  });
  it('an egg opened by the model hatches in the frame', async () => {
    const a = await visitor(); await wish(a.page, 'a stag with crystal antlers'); await on(a.page); await tool(a.page, 'planet'); await a.page.locator('.folk button').first().click(); await a.page.locator('.portrait .acts .line').first().click(); await a.page.locator('.carry').waitFor(); const id = (await a.page.locator('.carry .copy code').innerText()).trim().split('/').at(-1)!;
    const { page } = await visitor({ url: at({ tool: 'preview_gift', args: { gift_id: id }, lang: 'zh-CN' }), ready: false }), f = await inside(page); await shot(page, '44-mcp-app-egg', 900); await f.locator('.egg-page button.strong').click(); await f.locator('.birth .row button.strong').waitFor({ timeout: 60_000 }); expect(await f.locator('.birth h1').innerText()).toBeTruthy();
  });
  it('a host that forbids our network still gets a planet to look at, and nobody is told a lie about it', async () => {
    const { page } = await visitor({ url: at({ block: true }), ready: false, expectErrors: true }), f = await inside(page); expect(await f.locator('form.first').count()).toBe(1); await f.locator('form.first button.strong').click(); await expect.poll(() => f.locator('.says').innerText(), { timeout: 30_000 }).toMatch(/Cannot reach/); await shot(page, '45-mcp-app-blocked-network');
  });
});
