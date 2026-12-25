/** `npm run dev` — local PostgreSQL 18, the application, scheduler, local sign-in and hot-reloading client. `--neon` uses .env.local instead. */
import { createServer } from 'vite';
import { stack } from '../src/dev/stack.ts';
const neon = process.argv.includes('--neon'), quiet = !process.argv.includes('--log'), s = await stack({ port: 4180, publicPort: 5199, pgPort: 54329, idpPort: 4181, neon, quiet });
const vite = await createServer({ server: { port: 5199, strictPort: true, proxy: Object.fromEntries(['/api', '/mcp', '/auth', '/oauth', '/card', '/healthz', '/.well-known'].map((p) => [p, { target: 'http://127.0.0.1:4180', changeOrigin: false }])) } });
await vite.listen(); console.log(`Underlamp is lit: http://localhost:5199  (${neon ? 'Neon' : 'local PostgreSQL 18'})`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void vite.close().then(() => s.close()).then(() => process.exit(0)); });
