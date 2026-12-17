/** Runs the k6 load test against the running backend. */
import { spawnSync } from 'node:child_process';
import { loadEnv } from './lib/env.mjs';
import { fromRoot, programs } from './lib/paths.mjs';

const env = loadEnv();
const backend = `http://${env.BACKEND_HOST}:${env.BACKEND_PORT}`;
const { status } = spawnSync(
  programs.k6,
  ['run', '--quiet', '--env', `BACKEND_URL=${backend}`, fromRoot('scripts', 'load', 'foundation.js')],
  // Usage reporting to the makers of k6 is switched off.
  { stdio: 'inherit', windowsHide: true, env: { ...process.env, K6_NO_USAGE_REPORT: 'true' } },
);
process.exit(status ?? 1);
