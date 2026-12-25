/** `npm run build:vercel` — the finished build as Vercel Build Output API v3: an allow-list of public files plus one function. Nothing else from the repository is published. */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { PAGE_CSP } from '../src/server/http.ts';
const out = '.vercel/output', fn = `${out}/functions/app.func`, PUBLIC = ['index.html', 'icon.svg', 'icon-180.png', 'assets', 'art', 'fonts'];
for (const f of ['dist/web/index.html', 'dist/app/town.html', 'dist/cards/resvg.wasm']) if (!existsSync(f)) throw new Error(`${f} is missing. Run npm run build first.`);
rmSync(out, { recursive: true, force: true }); mkdirSync(fn, { recursive: true }); mkdirSync(`${out}/static`, { recursive: true });
for (const p of PUBLIC) cpSync(`dist/web/${p}`, `${out}/static/${p}`, { recursive: true });
await build({ entryPoints: ['src/server/vercel.ts'], outfile: `${fn}/index.mjs`, bundle: true, minify: true, keepNames: true, platform: 'node', target: 'node22', format: 'esm', logLevel: 'warning', external: ['pg-native'], banner: { js: "import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);" } });
cpSync('dist/cards', `${fn}/dist/cards`, { recursive: true }); cpSync('dist/app', `${fn}/dist/app`, { recursive: true }); mkdirSync(`${fn}/dist/web`, { recursive: true }); cpSync('dist/web/index.html', `${fn}/dist/web/index.html`);
writeFileSync(`${fn}/package.json`, '{"type":"module"}');
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60, memory: 1024, regions: [process.env.POCKET_REGION || 'pdx1'] }, null, 2));
const safe = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000; includeSubDomains' };
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [
  { src: '/(?:index\\.html)?', headers: { ...safe, 'content-security-policy': PAGE_CSP, 'cache-control': 'no-cache' }, continue: true },
  { src: '/assets/.*', headers: { ...safe, 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
  { src: '/(?:fonts|art)/.*', headers: { ...safe, 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=604800' }, continue: true },
  { handle: 'filesystem' }, { src: '/.*', dest: '/app' },
] }, null, 2));
console.log(`Vercel output ready: ${PUBLIC.length} public entries, 1 function`);
