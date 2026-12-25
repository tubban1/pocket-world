import { expect, test } from 'vitest';
import { base, host, shot, visitor } from './visitor.ts';
// Emulated pixel density doubles Playwright's click position inside a cross-process frame (checked against a true 2× screen, where clicks land), so this file stays at 1×.
const at = (qs: string) => `${host}/host.html?server=${encodeURIComponent(base)}&${qs}`;

test('the town plays inside a sandboxed MCP Apps frame without exposing the visitor’s secret', async () => {
  const { page } = await visitor({ w: 760, h: 860, url: at('lang=zh-CN'), card: false, expectErrors: true }), f = page.frameLocator('iframe'), secrets = new Set<string>(); page.on('request', (r) => { const s = r.headers()['x-pocket-guest']; if (s) secrets.add(s); });
  await f.locator('main.card').waitFor({ timeout: 25_000 }); await shot(page, '20-mcp-app-inline', 1500); await f.locator('.ticket').first().click(); await f.locator('main.story .seats').waitFor(); await page.waitForTimeout(1500); await shot(page, '21-mcp-app-story');
  const events = await page.evaluate('window.events') as [string, any][], context = events.filter(([k]) => k === 'modelContext'); expect(context.length).toBeGreaterThan(0); expect(secrets.size).toBe(1); for (const s of secrets) expect(JSON.stringify(events)).not.toContain(s); expect(JSON.stringify(events)).not.toContain('pwg_');
  await f.locator('header .round').first().click(); await page.waitForTimeout(800); expect(await page.locator('iframe.full').count()).toBe(1); await shot(page, '22-mcp-app-fullscreen');
});
test('a frame that may not reach our server still shows the town and an honest way on', async () => {
  const { page } = await visitor({ w: 420, h: 780, scale: 1, url: at('lang=en&block=1'), card: false, expectErrors: true }), f = page.frameLocator('iframe'); await f.locator('main.card .notice').waitFor({ timeout: 25_000 }); await shot(page, '23-mcp-app-blocked');
  await f.getByRole('button', { name: 'Open on the web' }).click(); await expect.poll(async () => (await page.evaluate('window.events') as [string, any][]).find(([k]) => k === 'openLink')?.[1]).toBe(base);
});
test('an invitation opened by the model goes straight to the friend’s seat', async () => {
  const a = await visitor(); await a.page.locator('.ticket').first().click(); await a.page.waitForSelector('main.story .seats'); await a.page.getByRole('button', { name: '叫一个朋友来' }).click(); await a.page.waitForSelector('input.url'); const id = (await a.page.inputValue('input.url')).split('/').pop();
  const { page } = await visitor({ w: 760, h: 860, url: at(`lang=zh-CN&tool=get_invitation&args=${encodeURIComponent(JSON.stringify({ public_id: id }))}`), card: false, expectErrors: true }), f = page.frameLocator('iframe'); await f.locator('main.invite').waitFor({ timeout: 25_000 }); await shot(page, '24-mcp-app-invitation', 1500); await f.locator('.ticket').first().click(); await f.locator('main.ending').waitFor({ timeout: 25_000 });
});
