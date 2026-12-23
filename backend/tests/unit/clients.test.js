import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createAiClient } from '../../src/services/aiClient.js';
import { createOsrmClient, createOsrmRouter } from '../../src/services/osrmClient.js';
import { captureLogs } from '../helpers/app.js';

const servers = [];

/** Starts a small local server that stands in for OSRM or the AI service. */
async function serve(handler) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const unavailable = { code: 'SERVICE_UNAVAILABLE', status: 503 };

describe('road routing client', () => {
  it('sends longitude first and reads the closest road', async () => {
    let path;
    const baseUrl = await serve((req, res) => {
      path = req.url;
      res.end(JSON.stringify({ waypoints: [{ location: [76.95, 11.01], name: 'Avinashi Road', distance: 4.2 }] }));
    });
    const result = await createOsrmClient({ baseUrl }).nearest([76.9558, 11.0168]);
    expect(path).toBe('/nearest/v1/driving/76.9558,11.0168');
    expect(result).toEqual({ location: [76.95, 11.01], road: 'Avinashi Road', distanceMeters: 4.2 });
  });

  it('gives no distance for places that the loaded map does not cover', async () => {
    const far = [{ distance: 12 }, { distance: 350_000 }];
    const route = { geometry: {}, distance: 0, duration: 0, legs: [] };
    const answer = { routes: [route], waypoints: far, distances: [[0]], durations: [[0]], sources: far };
    const client = createOsrmClient({ baseUrl: await serve((_req, res) => res.end(JSON.stringify(answer))) });
    const places = [
      [80.2, 13.1],
      [80.3, 13.1],
    ];
    await expect(client.route(places)).rejects.toMatchObject({ code: 'OUTSIDE_MAP' });
    await expect(client.table(places)).rejects.toMatchObject({ code: 'OUTSIDE_MAP' });
  });

  it.each([
    ['an error status', (_req, res) => res.writeHead(400).end('{}')],
    ['a reply that is not JSON', (_req, res) => res.end('<html>')],
    ['no reply', () => {}],
  ])('reports %s as unavailable', async (_name, handler) => {
    const client = createOsrmClient({ baseUrl: await serve(handler), timeout: 200 });
    await expect(client.nearest([76, 11])).rejects.toMatchObject(unavailable);
  });

  it('reports a refused connection as unavailable', async () => {
    await expect(createOsrmClient({ baseUrl: 'http://127.0.0.1:9' }).nearest([76, 11])).rejects.toMatchObject(unavailable);
  });

  it('routes requests to the matching city OSRM service by coordinate or explicit city key', async () => {
    const calls = [];
    const cbeUrl = await serve((req, res) => {
      calls.push({ city: 'coimbatore', url: req.url });
      res.end(JSON.stringify({ waypoints: [{ location: [76.95, 11.01], name: 'Avinashi Road', distance: 5 }] }));
    });
    const chnUrl = await serve((req, res) => {
      calls.push({ city: 'chennai', url: req.url });
      res.end(JSON.stringify({ waypoints: [{ location: [80.23, 13.06], name: 'Anna Salai', distance: 4 }] }));
    });
    const router = createOsrmRouter({
      cities: {
        coimbatore: { key: 'coimbatore', name: 'Coimbatore', serviceArea: [76.845, 10.905, 77.075, 11.13] },
        chennai: { key: 'chennai', name: 'Chennai', serviceArea: [80.1, 12.94, 80.33, 13.165] },
      },
      defaultCity: 'coimbatore',
      clientsByCity: {
        coimbatore: createOsrmClient({ baseUrl: cbeUrl }),
        chennai: createOsrmClient({ baseUrl: chnUrl }),
      },
    });
    expect(router.hasCity('coimbatore')).toBe(true);
    expect(router.hasCity('chennai')).toBe(true);
    expect(router.hasCity('madurai')).toBe(false);
    expect((await router.nearest([76.9558, 11.0168])).road).toBe('Avinashi Road');
    expect((await router.nearest([80.2302, 13.0604])).road).toBe('Anna Salai');
    expect((await router.forCity('chennai').nearest([80.2302, 13.0604])).road).toBe('Anna Salai');
    expect(() => router.forCity('madurai')).toThrow(/madurai/i);
    expect(calls.map((c) => c.city)).toEqual(['coimbatore', 'chennai', 'chennai']);
  });
});

describe('AI client', () => {
  it('sends the internal key and the request ID', async () => {
    let headers;
    const baseUrl = await serve((req, res) => {
      headers = req.headers;
      res.end('{"status":"ok"}');
    });
    await createAiClient({ baseUrl, internalKey: 'the-key', logger: captureLogs().logger }).health('request-1');
    expect(headers).toMatchObject({ 'x-internal-key': 'the-key', 'x-request-id': 'request-1' });
  });

  it('logs a wrong key as a configuration problem, without the key', async () => {
    const { logger, lines } = captureLogs();
    const baseUrl = await serve((_req, res) => res.writeHead(401).end('{}'));
    await expect(createAiClient({ baseUrl, internalKey: 'the-key', logger }).health()).rejects.toMatchObject(unavailable);
    expect(lines[0].msg).toContain('AI_INTERNAL_KEY');
    expect(JSON.stringify(lines)).not.toContain('the-key');
  });
});
