import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { backendReady } from '../lib/service-list.mjs';
import { verifyStartup } from '../services.mjs';

describe('local startup readiness', () => {
  let origin;
  let response;
  const server = createServer((req, res) => {
    if (req.url !== '/api/v1/health/ready') return res.end('live');
    res.writeHead(response.code ?? 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(response));
  });
  before(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());
  const ready = {
    deployment: 'serving',
    status: 'ready',
    services: [{ name: 'database', required: true, status: 'up' }],
  };
  it('requires the current database result even when HTTP stays 200', async () => {
    for (response of [
      { status: 'ok' },
      { ...ready, services: [] },
      { ...ready, services: [{ name: 'database', status: 'down' }] },
      { ...ready, status: 'unavailable' },
      { ...ready, deployment: 'starting' },
      { ...ready, code: 503 },
    ])
      assert.equal(await backendReady(origin), false);
  });
  it('accepts an optional outage but refuses a required outage', async () => {
    response = { ...ready, status: 'degraded', services: [...ready.services, { name: 'cache', status: 'down' }] };
    assert.equal(await backendReady(origin), true);
    response.services[1].required = true;
    assert.equal(await backendReady(origin), false);
  });
  it('checks both paths before advertising the application URL', async () => {
    const backend = { name: 'backend', ready: async () => true, readinessHint: 'Check settings.' };
    const services = [backend, { name: 'frontend', url: origin }];
    response = ready;
    await verifyStartup(services);
    response = { status: 'ok' };
    await assert.rejects(verifyStartup(services), /frontend/);
    backend.ready = async () => false;
    await assert.rejects(verifyStartup(services), /database/);
    await verifyStartup([services[1]]);
  });
});
