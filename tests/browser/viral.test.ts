import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { act, base, decide, shot, text, visitor } from './visitor.ts';

test('a stranger decides, a friend steps in from the link, and both see one ending', async () => {
  const a = await visitor(); await shot(a.page, '01-first-visit-desktop', 1500);
  await decide(a.page); await act(a.page, '叫一个朋友来'); await a.page.waitForSelector('input.url'); const link = await a.page.inputValue('input.url'); expect(link).toMatch(new RegExp(`^${base}/i/[A-Za-z0-9_-]{16,}$`)); await shot(a.page, '02-invite-link-desktop');
  const [picture] = await Promise.all([a.page.waitForEvent('download', { timeout: 30_000 }), act(a.page, '存下图片')]); await picture.saveAs('evidence/screenshots/11-invitation-picture.png'); expect(readFileSync('evidence/screenshots/11-invitation-picture.png').subarray(1, 4).toString()).toBe('PNG');
  const head = await (await fetch(link, { headers: { 'accept-language': 'zh-CN' } })).text(); expect(head).toMatch(/og:image" content="[^"]+\/card\/i\/[^"]+\.png/); expect(head).toContain('在等你做决定');
  const b = await visitor({ w: 390, h: 844, path: new URL(link).pathname }); expect(head).toContain(`og:description" content="${await text(b.page, 'h1')}`); await shot(b.page, '03-friend-opens-invite-phone', 1500);
  const t0 = Date.now(); await decide(b.page, 1); await b.page.waitForSelector('main.ending'); await a.page.waitForSelector('main.ending', { timeout: 15_000 }); console.log(`both screens show the ending ${Date.now() - t0} ms after the friend chose`);
  expect(await text(a.page, 'main.ending h2')).toBe(await text(b.page, 'main.ending h2')); expect(await a.page.locator('main.ending .roads li').count()).toBe(2); await Promise.all([shot(a.page, '04-ending-desktop'), shot(b.page, '05-ending-phone')]);
});
test('a finished story becomes a card, and a stranger who opens it tries another road', async () => {
  const b = await visitor({ w: 390, h: 844 }); await decide(b.page); await act(b.page, '我自己来收尾'); await b.page.waitForSelector('main.ending', { timeout: 20_000 });
  await act(b.page, '做成故事卡'); await act(b.page, '做好了'); await b.page.waitForSelector('.poster.ready', { timeout: 20_000 }); await shot(b.page, '06-story-card-phone'); const [picture] = await Promise.all([b.page.waitForEvent('download', { timeout: 30_000 }), act(b.page, '存下图片')]); await picture.saveAs('evidence/screenshots/12-story-card-picture.png'); await act(b.page, '复制链接'); const card = await b.page.evaluate(() => navigator.clipboard.readText()); expect(card).toMatch(/\/s\//); await b.context.close();
  const c = await visitor({ w: 390, h: 844, path: new URL(card).pathname }); await shot(c.page, '07-stranger-opens-story-card-phone', 1500); await decide(c.page); await c.page.waitForSelector('main.ending', { timeout: 15_000 }); await shot(c.page, '08-another-road-phone'); expect((await text(c.page, 'main.ending h2')).length).toBeGreaterThan(1);
});
test('a link that was taken back leads into town instead of a dead end', async () => {
  const a = await visitor(); await decide(a.page); await act(a.page, '叫一个朋友来'); await a.page.waitForSelector('input.url'); const link = await a.page.inputValue('input.url'); await act(a.page, '收回邀请'); await a.page.waitForSelector('main.story .seats');
  const b = await visitor({ w: 390, h: 844, path: new URL(link).pathname, expectErrors: true }); expect(await text(b.page, '.notice')).toContain('这盏灯已经熄了'); expect(await b.page.locator('.ticket').count()).toBe(2); await shot(b.page, '09-invite-taken-back-phone');
});
test('a neighbour fills the seat when no friend is around', async () => {
  const a = await visitor({ lang: 'en' }); await decide(a.page); await a.page.getByRole('button', { name: /^Ask / }).click(); await a.page.waitForSelector('main.ending', { timeout: 30_000 }); await shot(a.page, '10-ending-with-neighbour-en');
});
