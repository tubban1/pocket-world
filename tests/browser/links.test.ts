import { describe, expect, it } from 'vitest';
import { base, born, look, me, on, planet, ready, shot, tool, visitor, wish } from './visitor.ts';

const link = async (p: any) => `http://${(await p.locator('.carry .copy code').innerText()).trim()}`;
const settle = (p: any) => p.waitForTimeout(1200);
describe('links that travel', () => {
  it('an egg opens on another device, hatches into someone new there, and only once', async () => {
    const a = await visitor({ lang: 'zh' }); await wish(a.page, '会飞的鲸，背上开满花'); await on(a.page); const mother = (await planet(a.page)).planet.entities[0]; await tool(a.page, 'planet'); await a.page.locator('.folk button').first().click(); await a.page.locator('.portrait .acts .line').first().click(); await a.page.locator('.carry').waitFor(); const url = await link(a.page); expect(url).toMatch(new RegExp(`^${base}/e/`));
    // The picture that travels is a real drawing of this egg.
    await a.page.locator('.carry figure:not(.drawing) img').waitFor({ timeout: 60_000 }); await shot(a.page, '11-egg-ready-desktop-zh', 900); await a.page.locator('.carry .row button.strong').click(); await a.page.bringToFront(); expect(await look(a.page, 'navigator.clipboard.readText()')).toBe(url);
    const b = await visitor({ w: 390, url }); expect(await b.page.locator('.page h1').innerText()).toContain('left you an egg'); await shot(b.page, '12-egg-opened-phone-en', 900); expect((await me(b.page)).world_id).toBeNull();
    const c = await visitor({ url, lang: 'zh' }); // a third person already has it open
    await b.page.locator('.egg-page button.strong').click(); await born(b.page); await shot(b.page, '13-hatched-phone-en', 900); const child = (await planet(b.page)).planet.entities[0]; expect(child.form).toBe(mother.form); expect(child.name).not.toBe(mother.name); expect(b.page.url()).toBe(`${base}/`);
    await c.page.locator('.egg-page button.strong').click(); await expect.poll(async () => (await c.page.locator('.says').innerText()).length > 0 || (await c.page.locator('.page h1').innerText()).includes('不在')).toBe(true); expect((await planet(b.page)).planet.entities).toHaveLength(1); const late = await me(c.page); if (late.world_id) expect((await planet(c.page)).planet.entities).toHaveLength(0); await c.context.close(); const kept = (await planet(b.page)).planet.world_id; await b.context.close();
    const d = await visitor({ w: 768, h: 1024, url, lang: 'zh', expectErrors: true }); expect(await d.page.locator('.page h1').innerText()).toContain('不在这里'); await shot(d.page, '14-egg-gone-tablet-zh', 600); expect(await d.page.locator('form.first').count()).toBe(1);
    await a.page.reload(); await ready(a.page); await tool(a.page, 'others'); await expect.poll(() => a.page.locator('.mail').last().innerText()).toContain('孵化'); expect(await a.page.locator('.mail').last().innerText()).not.toContain(kept);
  });
  it('a shared creature stands on its own planet for anyone, until its owner takes the link back', async () => {
    const a = await visitor({ w: 390 }); await wish(a.page, 'an old turtle carrying a garden'); await a.page.locator('.birth .row .ghost').first().click(); await a.page.locator('.carry').waitFor({ timeout: 30_000 }); const url = await link(a.page), name = (await planet(a.page)).planet.entities[0].name; expect(url).toMatch(new RegExp(`^${base}/s/`));
    const b = await visitor({ url }); await b.page.locator('.share-page').waitFor({ timeout: 30_000 }); expect(await b.page.locator('.page h1').innerText()).toBe(name); await settle(b.page); await shot(b.page, '15-shared-creature-desktop-en'); const text = await b.page.locator('body').innerText(); expect(text).not.toContain((await me(a.page)).world_id);
    await wish(b.page, 'a jellyfish that rings like a bell'); expect((await planet(b.page)).planet.entities).toHaveLength(1); // seeing one makes one
    await a.page.locator('.carry button.text').click(); await a.page.locator('.carry').waitFor({ state: 'detached' }); const c = await visitor({ url, expectErrors: true }); expect(await c.page.locator('form.first').count()).toBe(1); expect(await c.page.locator('body').innerText()).not.toContain(name);
  });
});
