import { defineConfig } from 'vitest/config';
/** Two projects: the pure rules need no database and finish in seconds; everything else runs on a real PostgreSQL. */
export default defineConfig({
  test: {
    testTimeout: 60_000, hookTimeout: 60_000, pool: 'threads',
    // Each file opens a dozen connections at once, and Windows starts only a few PostgreSQL processes a second.
    maxWorkers: 4,
    projects: [
      { extends: true, test: { name: 'rules', include: ['tests/rules/*.test.ts'] } },
      { extends: true, test: { name: 'game', include: ['tests/*.test.ts'], globalSetup: ['tests/global.ts'] } },
      { extends: true, test: { name: 'legacy', include: ['tests/legacy/*.test.ts'], globalSetup: ['tests/global.ts'] } },
    ],
  },
});
