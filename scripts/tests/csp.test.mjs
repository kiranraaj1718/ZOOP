import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { APP_POLICY, toHeader } from '../../shared/csp.js';

// The Caddy server of docs/18 must send the same policy as the one the browser check ran with.
test('the Caddyfile in the deployment plan carries the shared content security policy', () => {
  const plan = readFileSync(new URL('../../docs/18-deployment-plan.md', import.meta.url), 'utf8');
  const header = /header Content-Security-Policy "([^"]+)"/.exec(plan)?.[1];
  assert.equal(header, toHeader(APP_POLICY));
});

test('the app policy runs no inline or outside scripts and is not framed', () => {
  assert.deepEqual(APP_POLICY['script-src'], ["'self'"]);
  assert.deepEqual(APP_POLICY['object-src'], ["'none'"]);
  assert.deepEqual(APP_POLICY['frame-ancestors'], ["'none'"]);
});
