/**
 * Read-only check of the deployed site (docs/review/deployment-guide.md, section 12). No login, no data written,
 * nothing the rate limit counts against people: the pages come from Caddy, and the health addresses are answered
 * before the rate limit.
 *
 *   k6 run --env SITE_URL=https://<web-domain> scripts/load/deployed-site.js
 *
 * Checks, for 10 simultaneous visitors over about 4 minutes: the page, one built script, the service worker and the
 * backend's liveness answer; that readiness names nothing without a login (DR-21); and the response times.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';

const site = (__ENV.SITE_URL ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(site)) throw new Error('Set SITE_URL, for example --env SITE_URL=https://bell.up.railway.app');

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '3m', target: 10 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate<0.01'],
    // From India to Singapore, with TLS: the page and liveness should stay well under a second.
    'http_req_duration{kind:page}': ['p(95)<800'],
    'http_req_duration{kind:api}': ['p(95)<800'],
  },
};

/** Finds one built script in the page once, so every visitor does not download it again (a browser caches it). */
export function setup() {
  const page = http.get(`${site}/`);
  const asset = (page.body ?? '').match(/\/assets\/[^"']+\.js/)?.[0] ?? null;
  return { asset };
}

export default function ({ asset }) {
  const page = http.get(`${site}/`, { tags: { kind: 'page' } });
  check(page, {
    'page answers 200': (r) => r.status === 200,
    'page has the security policy': (r) => (r.headers['Content-Security-Policy'] ?? '').startsWith("default-src 'self'"),
    'page is revalidated': (r) => r.headers['Cache-Control'] === 'no-cache',
  });

  if (asset && exec.vu.iterationInScenario === 0) {
    const script = http.get(`${site}${asset}`, { tags: { kind: 'page' } });
    check(script, { 'built script is cached for a year': (r) => (r.headers['Cache-Control'] ?? '').includes('immutable') });
  }

  const worker = http.get(`${site}/sw.js`, { tags: { kind: 'page' } });
  check(worker, { 'service worker answers 200': (r) => r.status === 200 });

  const live = http.get(`${site}/api/v1/health`, { tags: { kind: 'api' } });
  check(live, {
    'backend is live': (r) => r.status === 200 && (r.body ?? '').includes('"status":"ok"'),
    'API answers are not stored': (r) => r.headers['Cache-Control'] === 'no-store',
  });

  // Through the public site, readiness needs a login with system.read; it must not name the services (DR-21).
  const ready = http.get(`${site}/api/v1/health/ready`, { tags: { kind: 'api' }, responseCallback: http.expectedStatuses(401) });
  check(ready, { 'readiness is hidden without a login': (r) => r.status === 401 && !/database|routing/.test(r.body ?? '') });

  sleep(2);
}
