import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { act, born, me, on, planet, ready, shot, tool, visitor, wish } from './visitor.ts';

describe('one person, one planet', () => {
  it('a stranger has a living creature within thirty seconds, with one sentence and one press', async () => {
    const t0 = Date.now(), { page } = await visitor({ calm: false, lang: 'zh', ready: false }); await page.locator('.page h1').waitFor(); const words = Date.now() - t0;
    await page.locator('form.first textarea').fill('一只背着花园的老龟'); await page.locator('form.first button.strong').click(); await page.locator('.birth h1').waitFor({ timeout: 60_000 }); const alive = Date.now() - t0, name = await page.locator('.birth h1').innerText();
    await born(page); await shot(page, '02-birth-desktop-zh', 600); expect(alive).toBeLessThan(30_000); expect(await page.locator('.birth .story').innerText()).toBe('一只背着花园的老龟');
    writeFileSync('evidence/results/first-life.json', JSON.stringify({ measured: 'real Edge, cold cache, built client, local server', words_ms: words, creature_named_ms: alive, presses: 1, account: false, tutorial: false }, null, 1));
    // It is stored, not remembered by the page: the same planet and the same creature after a reload, and nobody else has them.
    const v = (await planet(page)).planet; expect(v.entities.map((e: any) => e.name)).toEqual([name]); expect(v.entities[0].form).toBe('crawler'); await page.reload(); await ready(page); await tool(page, 'planet'); expect(await page.locator('.folk strong').allInnerTexts()).toEqual([name]); expect(await page.locator('.sheet .goal input').first().inputValue()).toBe(v.name);
    const other = await visitor({ lang: 'zh' }); expect(await other.page.locator('form.first').count()).toBe(1); expect((await me(other.page)).world_id).toBeNull();
  });
  it('gather, mix, feed: each step is on the planet, costs what the rules say and changes the picture', async () => {
    const { page } = await visitor(); await wish(page, 'a stag with crystal antlers'); await on(page); let p = (await planet(page)).planet; expect(p.energy.now).toBe(8); const first = p.entities[0];
    await tool(page, 'planet'); await page.locator('.lands button').first().click(); const held = async () => (await planet(page)).planet.resources.length; await page.locator('.land button.strong').click(); await expect.poll(held).toBeGreaterThan(1); const one = await held(); expect(one).toBeLessThanOrEqual(3); /* one, or now and then two at once */ await expect.poll(() => page.locator('.land button.strong').isEnabled()).toBe(true); await page.locator('.land button.strong').click(); await expect.poll(held).toBeGreaterThan(one); const both = await held(); expect(both).toBeLessThanOrEqual(one + 2);
    await page.keyboard.press('Escape'); await page.locator('canvas.planet').press('Escape'); await page.locator('.pocket .orb').first().click(); const kinds = await page.locator('.pocket .orb').count(); await page.locator('.pocket .orb').nth(kinds > 1 ? 1 : 0).click(); await page.locator('.vessel textarea').fill('a tide pool with a small moon asleep in it'); await shot(page, '04-mixing-desktop'); await page.locator('.vessel button.strong').click(); await born(page); await on(page);
    p = (await planet(page)).planet; expect(p.entities).toHaveLength(2); expect(p.resources).toHaveLength(both - 2);
    // Feeding: look for something this creature can take, then give it a wish.
    const fits = page.locator('.portrait .orb:not([disabled])').first(), open = async () => { await tool(page, 'planet'); await page.locator('.folk button', { hasText: first.name }).click(); await page.locator('.portrait h2').waitFor(); }; await open();
    for (let i = 0; i < 3 && !(await fits.count()); i++) { await act(page, 'discover_resources', { region_id: p.regions[i].region_id }); await page.reload(); await ready(page); await open(); }
    const had = (await planet(page)).planet; await fits.click(); await page.locator('.portrait form input').fill('wings'); await page.locator('.portrait form button.strong').click(); await expect.poll(async () => (await planet(page)).planet.entities.find((e: any) => e.entity_id === first.entity_id).stage).toBe(2); const now = (await planet(page)).planet; expect(now.resources).toHaveLength(had.resources.length - 1); expect(now.energy.now).toBeLessThan(had.energy.now); await expect.poll(() => page.locator('.portrait .comfort').innerText()).toContain('2');
    await shot(page, '05-portrait-desktop-en');
  });
  it('today’s challenge runs from the first move to a score that is written down once', async () => {
    const { page } = await visitor(); await wish(page, 'a moth that carries a lamp'); await on(page); await tool(page, 'others'); await page.locator('.daily button.strong').click(); await page.locator('.ribbon.arena').waitFor(); await ready(page); await shot(page, '07-challenge-desktop');
    for (let i = 0; i < 2; i++) { await page.locator('.next').click(); if (await page.locator('.vessel button.strong').count()) { await page.locator('.vessel button.strong').click(); await born(page); await on(page); } await page.waitForTimeout(400); }
    await page.locator('.ribbon.arena button.do').click(); await page.locator('.score .total').waitFor(); const total = Number(await page.locator('.score .total').innerText()); expect(total).toBeGreaterThan(0); expect(total).toBeLessThanOrEqual(100); await shot(page, '08-score-desktop');
    await page.locator('.score button.strong').click(); await ready(page); await tool(page, 'others'); await expect.poll(() => page.locator('.board .me b').first().innerText()).toBe(String(total)); expect(await page.locator('.daily button.strong').isEnabled() && (await page.locator('.daily button.strong').innerText())).toContain(String(total));
  });
  it('two planets brush past each other and both keep a child', async () => {
    const a = await visitor(), b = await visitor({ w: 390 }); await wish(a.page, 'a whale with a lighthouse'); await on(a.page); await wish(b.page, 'an owl made of storm clouds'); await on(b.page); const home = await planet(b.page); await act(b.page, 'set_world_settings', { open: true, expected_version: undefined });
    const r = await act(a.page, 'collaborate', { target_world_id: home.planet.world_id, proposal: 'let us make something that sings' }); expect(r.status, JSON.stringify(r)).toBe('ok');
    await b.page.reload(); await ready(b.page); await expect.poll(() => b.page.locator('.tool .dot').count()).toBe(1); await tool(b.page, 'others'); expect(await b.page.locator('.mail').first().innerText()).toContain('let us make something that sings'); await shot(b.page, '09-asked-phone'); await b.page.locator('.mail button.strong').first().click(); await born(b.page); await shot(b.page, '10-twin-phone'); const child = await b.page.locator('.birth h1').innerText();
    expect((await planet(a.page)).planet.entities.map((e: any) => e.name)).toContain(child); expect((await planet(b.page)).planet.entities.map((e: any) => e.name)).toContain(child);
  });
});
