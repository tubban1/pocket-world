import { existsSync, mkdirSync } from 'node:fs';
import { createServer as net } from 'node:net';
import { createServer } from 'vite';
import type { TestProject } from 'vitest/node';
import { stack } from '../../src/dev/stack.ts';
declare module 'vitest' { export interface ProvidedContext { base: string; host: string; idp: string } }
const free = () => new Promise<number>((ok) => { const s = net().listen(0, () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });
/** The built application on its own origin, a real PostgreSQL 18 (or Neon with BROWSER_DB=neon, in a schema of its own), the scheduler, a local sign-in provider, and a separate origin that plays the AI client. */
export default async function setup(project: TestProject) {
  for (const f of ['dist/web/index.html', 'dist/app/planet.html', 'dist/cards/painter.mjs']) if (!existsSync(f)) throw new Error(`${f} is missing. Run npm run build first.`);
  mkdirSync('evidence/screenshots', { recursive: true }); mkdirSync('evidence/results', { recursive: true }); const [port, pgPort, idpPort, hostPort] = [await free(), await free(), await free(), await free()], neon = process.env.BROWSER_DB === 'neon', schema = neon ? `pw_browser_${Date.now().toString(36)}` : undefined;
  const s = await stack({ port, pgPort, idpPort, neon, schema, fresh: true, quiet: true }), vite = await createServer({ server: { port: hostPort, strictPort: true, hmr: false }, logLevel: 'error' }); await vite.listen();
  project.provide('base', `http://localhost:${port}`); project.provide('host', `http://localhost:${hostPort}`); project.provide('idp', `http://localhost:${idpPort}`);
  return async () => { await vite.close(); await s.close(); };
}
