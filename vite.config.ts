import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
export default defineConfig({ plugins: [preact()], publicDir: 'src/client/public', build: { outDir: 'dist/web', emptyOutDir: true, target: 'es2022' }, server: { port: 5199, strictPort: true, watch: { ignored: ['**/dist/**', '**/.scratch/**', '**/build/**', '**/evidence/**'] } } });
