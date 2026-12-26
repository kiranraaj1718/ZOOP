/**
 * The outside availability check of the deployed site (infrastructure verification D9): the page, the service
 * worker and the API's liveness answer 200 within the time limit, and readiness is closed to visitors (401).
 * Read-only, no login, nothing personal. GitHub runs it every hour (.github/workflows/uptime.yml) once the workflow
 * is on the default branch; any free uptime service can call the same addresses instead.
 *
 *   node scripts/load/uptime-check.mjs https://<site> [--limit-ms 3000]
 */
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export const CHECKS = Object.freeze([
  { name: 'page', path: '/', expect: 200 },
  { name: 'service worker', path: '/sw.js', expect: 200 },
  { name: 'API liveness', path: '/api/v1/health', expect: 200 },
  { name: 'readiness closed to visitors', path: '/api/v1/health/ready', expect: 401 },
]);

export async function checkSite(site, { limitMs = 3000, fetchImpl = fetch } = {}) {
  const base = new URL(site);
  const results = [];
  for (const check of CHECKS) {
    const started = performance.now();
    let status = null;
    let error = null;
    try {
      const response = await fetchImpl(new URL(check.path, base), {
        redirect: 'manual',
        signal: AbortSignal.timeout(limitMs * 3),
      });
      status = response.status;
      await response.arrayBuffer();
    } catch (failure) {
      error = failure.name === 'TimeoutError' ? 'no answer in time' : 'not reachable';
    }
    const ms = Math.round(performance.now() - started);
    results.push({ ...check, status, ms, error, ok: status === check.expect && ms <= limitMs });
  }
  return { site: base.origin, ok: results.every((result) => result.ok), results };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { 'limit-ms': { type: 'string', default: '3000' } },
  });
  if (!positionals[0]) throw new Error('Give the site address, for example https://zoop.example.org');
  const report = await checkSite(positionals[0], { limitMs: Number(values['limit-ms']) });
  for (const result of report.results)
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}: ${result.error ?? `HTTP ${result.status}`} in ${result.ms} ms`);
  process.exitCode = report.ok ? 0 : 1;
}
