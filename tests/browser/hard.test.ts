import { describe, expect, it } from 'vitest';
import { base, born, look, me, on, planet, ready, shot, tool, visitor, wish } from './visitor.ts';

describe('when things go wrong', () => {
  it('without WebGL the same planet is a painted picture, and everything can still be done', async () => {
    const { page } = await visitor({ path: '/?nogl=1', lang: 'zh' }); expect(await page.locator('.plain-note').count()).toBe(1); await wish(page, '一只背着花园的老龟'); await page.waitForTimeout(9000); await shot(page, '20-no-webgl-desktop-zh'); await on(page); expect((await planet(page)).planet.entities).toHaveLength(1);
    const lit = await look<number>(page, `(() => { const c = document.querySelector('canvas.flat'), x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < x.length; i += 4004) seen.add((x[i] >> 4) * 256 + (x[i + 1] >> 4) * 16 + (x[i + 2] >> 4)); return seen.size; })()`); expect(lit, 'a real picture has many colours').toBeGreaterThan(40);
  });
  it('the graphics chip is taken away and given back', async () => {
    const { page } = await visitor({ calm: false }); await look(page, `window.__x = document.querySelector('canvas.planet').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__x.loseContext()`); await page.waitForTimeout(700); await look(page, 'window.__x.restoreContext()'); await page.waitForTimeout(6000);
    const r = await look<any>(page, 'window.__stage.report()'); expect(r.triangles).toBeGreaterThan(50_000); const a = (await page.screenshot({ clip: { x: 700, y: 200, width: 400, height: 400 } })).toString('base64'); await page.waitForTimeout(1500); expect((await page.screenshot({ clip: { x: 700, y: 200, width: 400, height: 400 } })).toString('base64')).not.toBe(a);
  });
  it('a lost connection says so, loses nothing, and goes on when it is back', async () => {
    const { page, context } = await visitor({ w: 390, expectErrors: true, lang: 'zh' }); await wish(page, '会发光的鹤'); await on(page); const v = (await planet(page)).planet; await context.setOffline(true); await page.locator('.next').click(); if (await page.locator('.portrait form button.strong').count()) await page.locator('.portrait form button.strong').click(); else if (await page.locator('.vessel button.strong').count()) await page.locator('.vessel button.strong').click();
    await expect.poll(() => page.locator('.says').innerText()).toContain('连不上'); await shot(page, '21-connection-lost-phone-zh'); await context.setOffline(false); expect((await planet(page)).planet.world_version).toBe(v.world_version);
    await context.setOffline(true); await page.goto(base).catch(() => {}); await context.setOffline(false); await page.goto(base); await ready(page); expect((await me(page)).world_id).toBe(v.world_id);
  });
  it('a server that does not answer at first gets a page with one way forward', async () => {
    const { page } = await visitor({ expectErrors: true, ready: false, path: '/healthz' }); await page.route('**/api/me', (r) => r.abort()); await page.goto(base); await page.locator('.offline h1').waitFor({ timeout: 30_000 }); await shot(page, '22-cannot-reach-desktop-en'); await page.unroute('**/api/me'); await page.locator('.offline button').click(); await page.locator('form.first').waitFor({ timeout: 60_000 });
  });
});

describe('for everyone', () => {
  it('everything can be done with a keyboard, and the focus comes back where it was', async () => {
    const { page } = await visitor(), at = () => look<string>(page, `(() => { const e = document.activeElement; return (e.className || e.tagName) + '|' + (e.getAttribute('aria-label') || e.innerText || '').slice(0, 40) })()`), to = async (want: RegExp) => { for (let i = 0; i < 40; i++) { if (want.test(await at())) return; await page.keyboard.press('Tab'); } throw new Error(`${want} cannot be reached with Tab; stopped at ${await at()}`); };
    await to(/TEXTAREA/); await page.keyboard.type('a heron made of blue glass'); await page.keyboard.press('Enter'); await born(page); await to(/do strong/); await page.keyboard.press('Enter'); await page.locator('.birth').waitFor({ state: 'detached' });
    await to(/tool.*Planet/); await page.keyboard.press('Enter'); await page.locator('.sheet').waitFor(); await to(/^BUTTON/); await page.keyboard.press('Escape'); await page.locator('.sheet').waitFor({ state: 'detached' }); expect(await at()).toMatch(/tool.*Planet/);
    const ring = await look<string>(page, `getComputedStyle(document.activeElement).outlineStyle + getComputedStyle(document.activeElement).boxShadow`); expect(ring).not.toBe('nonenone');
  });
  it('reduced motion: the picture holds still and nothing slides', async () => {
    const { page } = await visitor(); await wish(page, 'a slow lantern whale'); await page.waitForTimeout(1500); const clip = { x: 640, y: 100, width: 560, height: 400 }, a = await page.screenshot({ clip }), b = (await page.waitForTimeout(1500), await page.screenshot({ clip })); expect(a.equals(b)).toBe(true); expect(await look<number>(page, 'document.getAnimations().filter((a) => a.playState === "running").length')).toBe(0);
  });
  it('no sideways scrolling, no tiny buttons and no nameless ones, at four widths and with the page zoomed to 200%', async () => {
    for (const [w, h, big] of [[320, 640, 0], [390, 844, 0], [768, 1024, 0], [1280, 800, 0], [640, 400, 1]] as const) {
      const { page, context } = await visitor({ w, h, lang: w % 4 ? 'zh' : 'en', scale: big ? 2 : undefined });
      const check = async (where: string) => { const bad = await look<string[]>(page, `(() => { const out = []; if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page is ' + document.documentElement.scrollWidth + ' wide'); for (const e of document.querySelectorAll('button, a[href], input, textarea')) { const r = e.getBoundingClientRect(); if (!r.width || getComputedStyle(e).visibility === 'hidden' || e.closest('[inert]')) continue; const n = (e.getAttribute('aria-label') || e.innerText || [...(e.labels || [])].map((l) => l.innerText).join() || e.placeholder || '').trim(); if (!n) out.push('nameless ' + e.outerHTML.slice(0, 80)); if (Math.min(r.width, r.height) < 24) out.push('small ' + n + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); if (r.left < -1 || r.right > innerWidth + 1) out.push('cut off: ' + n + ' ' + Math.round(r.left) + '–' + Math.round(r.right)); } return out; })()`); expect(bad, `${where} at ${w}`).toEqual([]); };
      const tag = `${w}${big ? '-zoomed-200' : ''}`; await check('landing'); await shot(page, `30-landing-${tag}`); await wish(page, w % 4 ? '头顶蘑菇的章鱼' : 'a stag with crystal antlers'); await page.waitForTimeout(400); await check('birth'); await shot(page, `31-birth-${tag}`); await on(page); await check('planet'); await shot(page, `32-planet-${tag}`, 700);
      for (const n of ['others', 'agent', 'planet'] as const) { await tool(page, n); await page.waitForTimeout(200); await check(n); if (n === 'planet') { await shot(page, `33-sheet-${tag}`); await page.locator('.folk button').first().click(); } else await page.locator('.sheet .x').click(); } await page.locator('.portrait h2').waitFor(); await page.waitForTimeout(900); await check('portrait'); await shot(page, `34-portrait-${tag}`, 700); await context.close();
    }
  }, 400_000);
});
