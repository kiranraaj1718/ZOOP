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
  // Refuses to start unless the frontend talks to this checkout's backend on a local database (F-26).
  globalSetup: './frontend/tests/e2e/guard.js',
  globalTeardown: './frontend/tests/e2e/cleanup.js',
  reporter: [['list']],
  retries: 0,
  // Authenticated requests are bucketed per verified user ID while unauthenticated IP limits stay strict,
  // allowing 4 parallel workers safely without relaxing production security.
  workers: 4,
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
