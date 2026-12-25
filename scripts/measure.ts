/** Loading and drawing on this machine, with the built application, local PostgreSQL and a cold browser each time. Writes evidence/results/performance.md. Run it with nothing else busy. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { stack } from '../src/dev/stack.ts';
const s = await stack({ port: 4330, pgPort: 54330, idpPort: 4331, fresh: true, quiet: true }), rows: string[] = []; let gpu = '', edge = '';
for (const [name, w, h, scale] of [['桌面 1280×800', 1280, 800, 1], ['手机 390×844，2 倍像素', 390, 844, 2]] as const) {
  const seen: number[][] = []; let fps = '';
  for (let i = 0; i < 3; i++) {
    const b = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); edge = b.version(); const p = await (await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale })).newPage(), t = Date.now(); await p.goto('http://localhost:4330/'); await p.waitForSelector('.ticket'); const card = Date.now() - t; await p.waitForSelector('.stage.lit', { state: 'attached' }); seen.push([card, Date.now() - t]);
    if (i === 2) { await p.waitForTimeout(1200); fps = await p.evaluate(`new Promise((ok) => { const d = []; let last = performance.now(); const f = (n) => { d.push(n - last); last = n; if (d.length < 240) requestAnimationFrame(f); else { d.shift(); d.sort((a, b) => a - b); ok(Math.round(1000 / (d.reduce((a, b) => a + b, 0) / d.length)) + ' fps，P95 帧间隔 ' + d[Math.floor(d.length * 0.95)].toFixed(1) + ' ms'); } }; requestAnimationFrame(f); })`) as string; gpu = await p.evaluate(`(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()`) as string; }
    await b.close();
  }
  const mid = (k: number) => seen.map((x) => x[k]).sort((a, b) => a - b)[1]; rows.push(`| ${name} | ${mid(0)} ms | ${mid(1)} ms | ${fps} |`);
}
const size = (d: string) => readdirSync(d, { recursive: true }).map(String).filter((f) => /\.(js|css|html|woff2)$/.test(f)).map((f) => { const b = readFileSync(`${d}/${f}`), z = f.endsWith('woff2') ? b.length : gzipSync(b).length; return [f.replaceAll('\\', '/'), z] as const; }), web = size('dist/web'), app = gzipSync(readFileSync('dist/app/town.html')).length, kb = (n: number) => `${Math.round(n / 1024)} KB`;
writeFileSync('evidence/results/performance.md', `# 加载与帧率\n\n${new Date().toISOString()}，构建产物，本机网络，每次都是全新的浏览器（无缓存），取 3 次中位数。Edge ${edge} 无头模式；${cpus()[0].model.trim()}；${gpu}。这是一台普通笔记本的结果，不代表真实手机或真实网络。\n\n| 屏幕 | 能读能选 | 小镇亮起 | 画面 |\n|---|---|---|---|\n${rows.join('\n')}\n\n压缩后体积（gzip，字体原样）：网页合计 ${kb(web.reduce((a, [, n]) => a + n, 0))}（${web.map(([f, n]) => `${f.split('/').pop()} ${kb(n)}`).join('，')}）；MCP App 单文件 ${kb(app)}。\n`);
await s.close(); console.log(readFileSync('evidence/results/performance.md', 'utf8')); process.exit(0);
