/** Small load test that shows k6 works. Phase 14 adds the full test from the specification. */
import http from 'k6/http';
import { check } from 'k6';

const base = __ENV.BACKEND_URL;

export const options = {
  vus: 10,
  duration: '15s',
  thresholds: { http_req_failed: ['rate==0'], http_req_duration: ['p(95)<250'], checks: ['rate==1'] },
};

export default function () {
  const live = http.get(`${base}/api/v1/health`);
  check(live, { 'backend answers': (response) => response.status === 200 });
  const ready = http.get(`${base}/api/v1/health/ready`);
  check(ready, { 'every service is up': (response) => response.json('status') === 'ready' });
}
