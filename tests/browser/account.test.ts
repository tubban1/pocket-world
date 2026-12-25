import { expect, test } from 'vitest';
import { act, base, decide, shot, text, visitor, type Visitor } from './visitor.ts';
const signIn = async ({ page }: Visitor, who: string) => { await page.waitForSelector('input[name=as]'); await page.fill('input[name=as]', who); await page.click('button'); };

test('a guest signs in, keeps the same character, and finds it again on another device', async () => {
  const a = await visitor(), who = `keeper-${Date.now()}`; await decide(a.page); const name = await text(a.page, '.self b'); await a.page.click('.close'); await a.page.click('.self'); await a.page.waitForSelector('main.me'); await shot(a.page, '30-character-card'); await act(a.page, '登录并保存'); await a.page.waitForSelector('main.save'); await shot(a.page, '31-keep-character');
  await a.page.click('main.save a.btn'); await signIn(a, who); await a.page.waitForSelector('main.save'); expect(new URL(a.page.url()).search).toBe(''); await a.page.click('main.save button.btn.main'); await expect.poll(() => a.page.locator('main.save').count()).toBe(0); expect((await a.context.cookies()).some((c) => c.name === 'pw_guest')).toBe(false);
  const b = await visitor({ w: 390, h: 844 }); await b.page.getByRole('link', { name: /登录找回/ }).click(); await signIn(b, who); await b.page.waitForSelector('.self'); expect(await b.page.locator('.self').getAttribute('aria-label')).toContain(name); await b.page.click('.self'); await b.page.waitForSelector('main.me'); expect(await text(b.page, 'main.me')).toContain('已经保存'); await shot(b.page, '32-found-again-on-phone');
  const other = await visitor(); expect(await other.page.locator('.self').count()).toBe(0);
});
test('a visitor who only reloads is still themselves, and can leave for good', async () => {
  const a = await visitor(); await decide(a.page); const name = await text(a.page, '.self b'); await a.page.reload(); await a.page.waitForSelector('main.story .seats'); expect(await text(a.page, '.self b')).toBe(name);
  await a.page.click('.close'); await a.page.click('.self'); await act(a.page, '删除这个角色'); await a.page.locator('.btn.warn').click(); await a.page.waitForSelector('main.landing'); await a.page.reload(); await a.page.waitForSelector('main.landing'); expect(a.page.url()).toBe(`${base}/`);
});
