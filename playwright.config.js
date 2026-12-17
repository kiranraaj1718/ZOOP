import { defineConfig } from '@playwright/test';
import { loadEnv } from './scripts/lib/env.mjs';

/** Browser tests against the running platform. Start it first with "npm start". */
export default defineConfig({
  testDir: 'frontend/tests/e2e',
  outputDir: 'test-results',
  // Removes the accounts that the tests created.
  globalTeardown: './frontend/tests/e2e/cleanup.js',
  reporter: [['list']],
  retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${loadEnv().FRONTEND_PORT}`,
    // The installed Chrome is used, so no browser is downloaded.
    channel: 'chrome',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'tablet', use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
