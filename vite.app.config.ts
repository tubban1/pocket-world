import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
/** One self-contained document for MCP Apps hosts. Fonts come from our own origin, which the resource declares in its CSP. */
export default defineConfig({
  plugins: [preact(), viteSingleFile({ removeViteModuleLoader: true }), { name: 'fonts-from-origin', enforce: 'post', generateBundle(_o, b) { for (const f of Object.values(b)) if (f.type === 'asset' && typeof f.source === 'string') f.source = f.source.replaceAll('url(/fonts/', 'url(__POCKET_ORIGIN__/fonts/').replaceAll('url(/art/', 'url(__POCKET_ORIGIN__/art/'); } }],
  publicDir: false, build: { outDir: 'dist/app', emptyOutDir: true, target: 'es2022', rollupOptions: { input: 'app.html' }, assetsInlineLimit: 0 },
});
