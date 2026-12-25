import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/browser/**/*.test.ts'], globalSetup: ['tests/browser/global.ts'], testTimeout: 150_000, hookTimeout: 60_000, pool: 'forks', maxWorkers: 2, expect: { poll: { timeout: 12_000 } } } });
