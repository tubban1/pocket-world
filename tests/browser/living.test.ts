import { expect, test } from 'vitest';
import { act, decide, light, shot, text, visitor } from './visitor.ts';

test('handing over, being away, and taking the character back', async () => {
  const a = await visitor(); await decide(a.page); await act(a.page, '我自己来收尾'); await a.page.waitForSelector('main.ending', { timeout: 20_000 }); await act(a.page, '回到镇上'); await a.page.click('.self'); await a.page.click('main.me .row'); await a.page.waitForSelector('main.auto'); await shot(a.page, '40-hand-over'); await act(a.page, /^交给/);
  await expect.poll(() => text(a.page, '.self small')).toBe('自己生活中'); await a.page.reload(); await a.page.waitForSelector('.self.auto'); await shot(a.page, '41-living-on-its-own'); await act(a.page, '我来接手'); await expect.poll(() => text(a.page, '.self small')).toBe('听你的');
});
test('walking across town, meeting a neighbour and hearing them answer', async () => {
  const a = await visitor(); await decide(a.page); await a.page.click('.close'); await a.page.evaluate("[...document.querySelectorAll('.tag.place')].find((e) => e.textContent === '大麦咖啡馆').click()"); await act(a.page, '走过去'); await a.page.waitForSelector('progress'); await shot(a.page, '42-walking', 2500); await a.page.waitForSelector('progress', { state: 'detached', timeout: 25_000 });
  // Barley has a life too, and may have strolled off meanwhile. Then the card offers to go after her, so do what a player would.
  for (let i = 0; i < 5; i++) {
    await a.page.evaluate("[...document.querySelectorAll('.tag.person')].find((e) => e.textContent === '大麦').click()"); await a.page.waitForSelector('main.person');
    if (await a.page.waitForSelector('main.person .phrases', { timeout: 1500 }).catch(() => null)) break;
    await act(a.page, '走过去找大麦'); await a.page.waitForSelector('progress'); await a.page.waitForSelector('progress', { state: 'detached', timeout: 40_000 });
  }
  await a.page.locator('.phrases button').first().click(); await expect.poll(() => a.page.locator('[role=log] p').count(), { timeout: 10_000 }).toBeGreaterThan(1); await a.page.waitForSelector('.bubble', { state: 'attached' }); await shot(a.page, '43-talking-to-barley', 1200);
});
test('the town by night, from the diary to the album', async () => {
  const a = await visitor({ w: 390, h: 844 }); await light(a.page, 22); await shot(a.page, '44-landing-night-phone', 1400); await decide(a.page); await act(a.page, '我自己来收尾'); await a.page.waitForSelector('main.ending', { timeout: 20_000 }); await shot(a.page, '45-ending-night-phone'); await act(a.page, '回到镇上'); await a.page.getByRole('button', { name: '日记本' }).click(); await a.page.waitForSelector('.diary'); await shot(a.page, '46-diary-night-phone'); await a.page.getByRole('tab', { name: /结局/ }).click(); await a.page.waitForSelector('.won img'); expect(await a.page.locator('.won').count()).toBe(1); expect(await a.page.locator('.won, .blank').count()).toBe(21); await shot(a.page, '47-album-night-phone'); await a.page.click('.close'); await a.page.getByRole('button', { name: '看看全镇' }).click(); await shot(a.page, '48-whole-town-night-phone', 2200);
});
test('losing the connection is said plainly and mends itself', async () => {
  const a = await visitor({ expectErrors: true }); await decide(a.page); await a.context.setOffline(true); await expect.poll(() => a.page.locator('.toast').innerText(), { timeout: 40_000, interval: 500 }).toMatch(/重新|连/); await shot(a.page, '49-reconnecting', 300); await a.context.setOffline(false); await expect.poll(() => a.page.locator('.toast p').count(), { timeout: 30_000, interval: 500 }).toBe(0);
});
test('a town that cannot be reached offers another try', async () => {
  const b = await visitor({ expectErrors: true }); await b.page.route('**/api/**', (r) => r.abort()); await b.page.reload(); const again = b.page.getByRole('button', { name: /再试/ }); await again.waitFor({ timeout: 20_000 }); await shot(b.page, '50-offline', 300); await b.page.unroute('**/api/**'); await again.click(); await b.page.waitForSelector('main.landing');
});
