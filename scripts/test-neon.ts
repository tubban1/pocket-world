/** `npm run test:neon [files…]` — the engine and MCP suites against the real Neon branch, each file in its own throw-away schema. The address is read from .env.local and never printed. */
import { spawn } from 'node:child_process';
import { loadEnv } from '../src/dev/stack.ts';
loadEnv(); const url = process.env.DATABASE_URL_UNPOOLED; if (!url) throw new Error('DATABASE_URL_UNPOOLED is not set');
const files = process.argv.slice(2), hide = (s: string) => s.replace(/postgres(ql)?:\/\/[^\s'"]+/g, 'postgresql://***');
const p = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...(files.length ? files : ['domain', 'concurrency', 'identity', 'mcp', 'story']), '--maxWorkers=3', '--testTimeout=420000', '--hookTimeout=180000', '--reporter=verbose'], { env: { ...process.env, TEST_DATABASE_URL: url }, stdio: ['ignore', 'pipe', 'pipe'] });
p.stdout.on('data', (d) => process.stdout.write(hide(String(d)))); p.stderr.on('data', (d) => process.stderr.write(hide(String(d)))); p.on('exit', (c) => process.exit(c ?? 1));
