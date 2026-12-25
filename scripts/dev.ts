/** `npm run dev` — local PostgreSQL 18, the application, scheduler, local sign-in and hot-reloading client. `--neon` uses .env.local instead, `--built` serves the client in dist/ as production would, `--fresh` starts with an empty local database. */
import { createServer } from 'vite';
import { stack } from '../src/dev/stack.ts';
const has = (f: string) => process.argv.includes(f), neon = has('--neon'), built = has('--built'), s = await stack({ port: 4180, publicPort: built ? 4180 : 5199, pgPort: 54329, idpPort: 4181, neon, fresh: has('--fresh'), quiet: !has('--log') });
const vite = built ? null : await createServer({ server: { port: 5199, strictPort: true, proxy: Object.fromEntries(['/api', '/mcp', '/auth', '/oauth', '/card', '/og', '/healthz', '/.well-known'].map((p) => [p, { target: 'http://127.0.0.1:4180', changeOrigin: false }])) } });
await vite?.listen(); console.log(`The planet is up: http://localhost:${built ? 4180 : 5199}  (${neon ? 'Neon' : 'local PostgreSQL 18'})`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void Promise.resolve(vite?.close()).then(() => s.close()).then(() => process.exit(0)); });
