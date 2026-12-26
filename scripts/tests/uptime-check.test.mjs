import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { checkSite } from '../load/uptime-check.mjs';

/** The outside availability check (D9) against a local stand-in for the site. */
async function site(answers) {
  const server = createServer((req, res) => {
    const status = answers[req.url] ?? 404;
    res.writeHead(status).end('x');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('passes when the page, the service worker and liveness answer, and readiness is closed', async () => {
  const stand = await site({ '/': 200, '/sw.js': 200, '/api/v1/health': 200, '/api/v1/health/ready': 401 });
  const report = await checkSite(stand.url, { limitMs: 2000 });
  await stand.close();
  assert.equal(report.ok, true);
  assert.deepEqual(
    report.results.map((result) => result.status),
    [200, 200, 200, 401],
  );
});

test('fails when the API is down or readiness is open to anyone', async () => {
  const stand = await site({ '/': 200, '/sw.js': 200, '/api/v1/health': 502, '/api/v1/health/ready': 200 });
  const report = await checkSite(stand.url, { limitMs: 2000 });
  await stand.close();
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.results.filter((result) => !result.ok).map((result) => result.name),
    ['API liveness', 'readiness closed to visitors'],
  );
});

test('fails, without throwing, when the site cannot be reached', async () => {
  const report = await checkSite('http://127.0.0.1:9', { limitMs: 500 });
  assert.equal(report.ok, false);
  assert.ok(report.results.every((result) => result.error));
});
