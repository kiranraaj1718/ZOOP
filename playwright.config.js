import { defineConfig } from '@playwright/test';
import { loadEnv } from './scripts/lib/env.mjs';

const env = loadEnv();
// The browser tests write E2E records into the simulated data of the running platform. On Atlas that is the
// shared cloud copy, so they run there only when asked for: E2E_ON_ATLAS=true.
if (env.MONGODB_TARGET === 'atlas' && process.env.E2E_ON_ATLAS !== 'true')
  throw new Error('The platform uses MongoDB Atlas. Run the browser tests on the local database, or set E2E_ON_ATLAS=true.');

/** Browser tests against the running platform. Start it first with "npm start". */
export default defineConfig({
  testDir: 'frontend/tests/e2e',
  outputDir: 'test-results',
  // Removes the accounts that the tests created.
  globalTeardown: './frontend/tests/e2e/cleanup.js',
  reporter: [['list']],
  retries: 0,
  // All tests come from one address. With 6 or 4 workers on a fast machine they passed the backend's limit of 600
  // requests a minute at times, and refused requests broke tests. 3 stay below it without lifting the limit.
  workers: 3,
  use: {
    baseURL: `http://127.0.0.1:${env.FRONTEND_PORT}`,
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
