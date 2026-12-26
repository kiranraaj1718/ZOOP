import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    // From 20:00 in Kolkata the tests see the next morning's clock, so their routes fit into the day.
    setupFiles: ['tests/setup/evening-clock.js'],
    // The integration tests share one test database, so files run one after another.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 20_000,
  },
});
