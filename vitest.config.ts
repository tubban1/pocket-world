import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['tests/*.test.ts'], globalSetup: ['tests/global.ts'], testTimeout: 60_000, hookTimeout: 60_000, pool: 'threads', reporters: process.env.CI ? ['default', 'json'] : ['default'] },
});
