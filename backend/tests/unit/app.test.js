import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/utils/errors.js';
import { loadConfig } from '../../src/config/env.js';
import { unitEnv } from '../helpers/config.js';
import { createTestApp } from '../helpers/app.js';

/** Calls an address that needs a login. */
const get = (app, path) => request(app).get(`/api/v1${path}`).set('Authorization', 'Bearer test');

const failing =
  (message = 'down') =>
  async () => {
    throw new Error(message);
  };

describe('health checks', () => {
  it('answers the basic check without contacting other services', async () => {
    const { app } = createTestApp({ services: { database: { check: failing() } } });
    const response = await request(app).get('/api/v1/health').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('is ready when everything is up, and reports that ETAs use the baseline', async () => {
    const { app } = createTestApp();
    const { body } = await request(app).get('/api/v1/health/ready').expect(200);
    expect(body.status).toBe('ready');
    expect(body.services.find((service) => service.name === 'ai').info.etaMethod).toBe('baseline');
  });

  it.each([
    ['cache', { cache: { check: failing() } }],
    ['ai', { aiClient: { health: failing() } }],
    ['routing', { osrmClient: { nearest: failing() } }],
  ])('stays usable but degraded when %s is down', async (name, services) => {
    const { app } = createTestApp({ services });
    const { body } = await request(app).get('/api/v1/health/ready').expect(200);
    expect(body.status).toBe('degraded');
    expect(body.services.filter((service) => service.status === 'down').map((service) => service.name)).toEqual([name]);
  });

  it('is ready when the cache is switched off on purpose', async () => {
    const { app } = createTestApp({ services: { cache: { enabled: false } } });
    const { body } = await request(app).get('/api/v1/health/ready').expect(200);
    expect(body.status).toBe('ready');
    expect(body.services.find((service) => service.name === 'cache').status).toBe('off');
  });

  it('is unavailable, and not ready to go live, when the database was never reached since the start', async () => {
    const { app } = createTestApp({ services: { database: { check: failing() } } });
    const { body } = await request(app).get('/api/v1/health/ready').expect(503);
    expect(body).toMatchObject({ status: 'unavailable', deployment: 'starting' });
  });

  describe('DR-40: a database outage after the start does not fail the platform check', () => {
    const toggled = () => {
      const state = { up: true };
      return {
        state,
        database: { check: async () => (state.up ? { ok: true } : Promise.reject(new Error('Atlas unreachable'))) },
      };
    };

    it('keeps answering 200 with the outage in the body, then reports the recovery', async () => {
      const { state, database } = toggled();
      const { app, lines } = createTestApp({ services: { database, cacheMs: 0 } });
      expect((await request(app).get('/api/v1/health/ready').expect(200)).body).toMatchObject({
        status: 'ready',
        deployment: 'serving',
      });
      state.up = false;
      const down = (await request(app).get('/api/v1/health/ready').expect(200)).body;
      expect(down).toMatchObject({ status: 'unavailable', deployment: 'serving' });
      expect(down.services.find((service) => service.name === 'database').status).toBe('down');
      // Liveness is the process only.
      await request(app).get('/api/v1/health').expect(200);
      state.up = true;
      expect((await request(app).get('/api/v1/health/ready').expect(200)).body.status).toBe('ready');
      expect(JSON.stringify(lines)).toContain('Atlas unreachable');
    });

    it('answers 503 again whenever the database is down when HEALTH_READY_AFTER_FIRST_SUCCESS is false', async () => {
      const { state, database } = toggled();
      const { app } = createTestApp({ services: { database, cacheMs: 0, readyAfterFirstSuccess: false } });
      await request(app).get('/api/v1/health/ready').expect(200);
      state.up = false;
      expect((await request(app).get('/api/v1/health/ready').expect(503)).body).toMatchObject({ deployment: 'serving' });
    });

    it('turns on by default and can be switched off by the setting', () => {
      expect(loadConfig({ ...unitEnv }).HEALTH_READY_AFTER_FIRST_SUCCESS).toBe(true);
      expect(loadConfig({ ...unitEnv, HEALTH_READY_AFTER_FIRST_SUCCESS: 'false' }).HEALTH_READY_AFTER_FIRST_SUCCESS).toBe(false);
    });
  });

  it("detects that another city's map is loaded", async () => {
    const { app } = createTestApp({ services: { osrmClient: { nearest: async () => ({ distanceMeters: 350_000 }) } } });
    const { body } = await request(app).get('/api/v1/health/ready');
    expect(body.services.find((service) => service.name === 'routing').status).toBe('down');
  });

  it('logs the reason for a failure but does not return it', async () => {
    const { app, lines } = createTestApp({ services: { cache: { check: failing('connect 10.0.0.5:6379') } } });
    const { text } = await request(app).get('/api/v1/health/ready');
    expect(text).not.toContain('10.0.0.5');
    expect(JSON.stringify(lines)).toContain('10.0.0.5');
  });

  it('gives up on a service that never answers', async () => {
    const { app } = createTestApp({ services: { cache: { check: () => new Promise(() => {}) } } });
    const { body } = await request(app).get('/api/v1/health/ready').expect(200);
    expect(body.status).toBe('degraded');
  });

  describe('push configuration readiness (C-5)', () => {
    const prodEnv = {
      NODE_ENV: 'production',
      BCRYPT_COST: '12',
      TRUST_PROXY: '1',
      MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    };
    const fakeServiceAccount = Buffer.from(
      JSON.stringify({
        project_id: 'bell-test-project',
        client_email: 'bell-test@example.iam.gserviceaccount.com',
        private_key: 'SECRET-PRIVATE-KEY-VALUE-DO-NOT-LEAK',
      }),
    ).toString('base64');

    it('reports push as off in development and test when unconfigured, without degrading readiness', async () => {
      for (const env of [{ NODE_ENV: 'development' }, { NODE_ENV: 'test' }]) {
        const { app } = createTestApp({ env });
        const { body } = await request(app).get('/api/v1/health/ready').expect(200);
        expect(body.status).toBe('ready');
        expect(body.services.find((service) => service.name === 'push')).toEqual({
          name: 'push',
          required: false,
          status: 'off',
          latencyMs: null,
          info: { configured: false, requiredInProduction: false },
        });
      }
    });

    it('never lets a production deployment go live while push is unconfigured (503, final audit P1-1), without a secret leak', async () => {
      const { app, lines } = createTestApp({ env: prodEnv, services: { cacheMs: 0 } });
      // The database is up, yet the deployment stays "starting": the hosting's check keeps failing, so it never goes live.
      for (let round = 0; round < 2; round++) {
        const { body, text } = await request(app).get('/api/v1/health/ready').expect(503);
        expect(body).toMatchObject({ status: 'unavailable', deployment: 'starting' });
        expect(body.services.find((service) => service.name === 'database').status).toBe('up');
        expect(body.services.find((service) => service.name === 'push')).toEqual({
          name: 'push',
          required: true,
          status: 'down',
          latencyMs: null,
          info: { configured: false, requiredInProduction: true },
        });
        expect(text).not.toContain('private_key');
      }
      expect(JSON.stringify(lines)).not.toContain('private_key');
      expect(lines.some((line) => line.check === 'push')).toBe(true);
      // Liveness is the process only: the hosting does not restart it in a loop for a missing setting.
      await request(app).get('/api/v1/health').expect(200);
    });

    it('requires push in production by default, and lifts it only with PUSH_REQUIRED=false (test containers)', async () => {
      expect(loadConfig({ ...unitEnv, ...prodEnv }).PUSH_REQUIRED).toBe(true);
      expect(loadConfig({ ...unitEnv, ...prodEnv, PUSH_REQUIRED: '' }).PUSH_REQUIRED).toBe(true);
      expect(loadConfig({ ...unitEnv }).PUSH_REQUIRED).toBe(false);
      const { app } = createTestApp({ env: { ...prodEnv, PUSH_REQUIRED: 'false' } });
      const { body } = await request(app).get('/api/v1/health/ready').expect(200);
      expect(body.status).toBe('ready');
      expect(body.services.find((service) => service.name === 'push')).toMatchObject({ required: false, status: 'off' });
    });

    it('reports push as up in production when configured, with zero credentials leaked', async () => {
      const { app, lines } = createTestApp({ env: { ...prodEnv, FCM_SERVICE_ACCOUNT_JSON: fakeServiceAccount } });
      const { body, text } = await request(app).get('/api/v1/health/ready').expect(200);
      expect(body).toMatchObject({ status: 'ready', deployment: 'serving' });
      const push = body.services.find((service) => service.name === 'push');
      expect(push).toMatchObject({ name: 'push', required: true, status: 'up', info: { configured: true } });
      for (const secret of [
        fakeServiceAccount,
        'SECRET-PRIVATE-KEY-VALUE-DO-NOT-LEAK',
        'bell-test@example',
        'bell-test-project',
      ]) {
        expect(text).not.toContain(secret);
        expect(JSON.stringify(lines)).not.toContain(secret);
      }
    });
  });
});

describe('errors', () => {
  it('returns the standard shape for unknown addresses', async () => {
    const { app } = createTestApp();
    const { body, headers } = await request(app).get('/api/v1/nothing').expect(404);
    expect(body.error).toMatchObject({ code: 'NOT_FOUND', requestId: headers['x-request-id'] });
  });

  it('explains invalid JSON and oversized requests', async () => {
    const { app } = createTestApp();
    const post = (body) => request(app).post('/api/v1/x').set('Content-Type', 'application/json').send(body);
    expect((await post('{bad').expect(400)).body.error.code).toBe('INVALID_JSON');
    expect((await post(JSON.stringify({ a: 'x'.repeat(200_000) })).expect(413)).body.error.code).toBe('TOO_LARGE');
  });

  it('hides unexpected errors from users and logs them', async () => {
    const { app, lines } = createTestApp({ routes: { schools: { list: failing('secret path C:/x') } } });
    const { body, text } = await get(app, '/schools').expect(500);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(text).not.toContain('secret path');
    expect(lines.some((line) => line.err?.message === 'secret path C:/x')).toBe(true);
  });

  it('passes on expected errors', async () => {
    const list = async () => {
      throw new AppError(404, 'NOT_FOUND', 'Nothing here.');
    };
    const { app } = createTestApp({ routes: { schools: { list } } });
    const { body } = await get(app, '/schools').expect(404);
    expect(body.error.message).toBe('Nothing here.');
  });
});

describe('protection', () => {
  it('sets security headers and does not name the framework', async () => {
    const { app } = createTestApp();
    const { headers } = await get(app, '/city').expect(200);
    // Data only: nothing may load or run, and no page may frame an answer.
    expect(headers['content-security-policy']).toBe(
      "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'",
    );
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
    expect(headers['cache-control']).toBe('no-store');
  });

  it('allows the configured website and no other', async () => {
    const { app } = createTestApp();
    const origin = async (value) => (await get(app, '/city').set('Origin', value)).headers['access-control-allow-origin'];
    expect(await origin('http://127.0.0.1:5173')).toBe('http://127.0.0.1:5173');
    expect(await origin('https://evil.test')).toBeUndefined();
  });

  it('refuses requests of other applications, also those on this computer', async () => {
    const { app } = createTestApp();
    // Any address behind the host check; liveness itself is answered before it (DR-01, see below).
    const send = (headers) => request(app).get('/api/v1/health/ready').set(headers);
    for (const headers of [{ Origin: 'http://localhost:3999' }, { Host: 'other-app.test' }, { Origin: 'null' }]) {
      const { body } = await send(headers).expect(403);
      expect(body.error.code).toBe('FOREIGN_REQUEST');
    }
    await send({ Host: '127.0.0.1:4100', Origin: 'http://127.0.0.1:4100' }).expect(200);
  });

  it('shows readiness to the private network and to users with system.read only (DR-21)', async () => {
    const { app } = createTestApp();
    // A caller through a proxy may be anyone on the internet: without a login it is refused, without a hint.
    const relayed = { 'X-Forwarded-For': '203.0.113.7' };
    const anonymous = await request(app).get('/api/v1/health/ready').set(relayed).expect(401);
    expect(JSON.stringify(anonymous.body)).not.toMatch(/database|cache|routing/);
    const signedIn = await request(app)
      .get('/api/v1/health/ready')
      .set({ ...relayed, Authorization: 'Bearer test' });
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.services.map((service) => service.name)).toContain('database');
    // Directly from this computer (the platform's private network works the same way).
    await request(app).get('/api/v1/health/ready').expect(200);
  });

  describe("the hosting's health checker (HEALTHCHECK_HOSTS, DR-01)", () => {
    const RAILWAY = 'healthcheck.railway.app';
    const probing = () => createTestApp({ env: { HEALTHCHECK_HOSTS: RAILWAY } }).app;

    it('reaches both health addresses with its own host name', async () => {
      const app = probing();
      const live = await request(app).get('/api/v1/health').set('Host', RAILWAY).expect(200);
      expect(live.body.status).toBe('ok');
      const ready = await request(app).get('/api/v1/health/ready').set('Host', `${RAILWAY}:8080`).expect(200);
      expect(ready.body.status).toBe('ready');
      await request(app).head('/api/v1/health').set('Host', RAILWAY.toUpperCase()).expect(200);
    });

    it('reaches nothing else, and nothing with an Origin or another method', async () => {
      const app = probing();
      const refused = [
        request(app).get('/api/v1/city').set('Host', RAILWAY),
        request(app).get('/api/v1/health/').set('Host', RAILWAY),
        request(app).get('/api/v1/healthz').set('Host', RAILWAY),
        request(app).get('/api/v1/docs/').set('Host', RAILWAY),
        request(app).post('/api/v1/auth/login').set('Host', RAILWAY).send({}),
        request(app).post('/api/v1/health').set('Host', RAILWAY),
        request(app)
          .get('/api/v1/health')
          .set({ Host: RAILWAY, Origin: `https://${RAILWAY}` }),
        request(app).get('/api/v1/health').set('Host', `evil.${RAILWAY}`),
        request(app).get('/api/v1/health').set('Host', `${RAILWAY}.evil.test`),
      ];
      for (const call of refused) expect((await call.expect(403)).body.error.code).toBe('FOREIGN_REQUEST');
    });

    it('is refused when no checker is configured, as before', async () => {
      const { app } = createTestApp();
      const { body } = await request(app).get('/api/v1/health').set('Host', RAILWAY).expect(403);
      expect(body.error.code).toBe('FOREIGN_REQUEST');
    });

    it('does not change who the API and live updates serve', async () => {
      const app = probing();
      await request(app).get('/api/v1/health').set({ Host: '127.0.0.1:4100', Origin: 'http://127.0.0.1:5173' }).expect(200);
      const foreign = await request(app).get('/api/v1/health').set('Host', 'other-app.test').expect(403);
      expect(foreign.body.error.code).toBe('FOREIGN_REQUEST');
    });

    it('reads readiness through a relay too, while a relayed caller without login still gets nothing (DR-21)', async () => {
      const app = probing();
      const relayed = { 'X-Forwarded-For': '203.0.113.7' };
      const ready = await request(app)
        .get('/api/v1/health/ready')
        .set({ ...relayed, Host: RAILWAY })
        .expect(200);
      expect(ready.body.services.map((service) => service.name)).toContain('database');
      const anonymous = await request(app).get('/api/v1/health/ready').set(relayed).expect(401);
      expect(JSON.stringify(anonymous.body)).not.toMatch(/database|cache|routing/);
    });
  });

  it('limits repeated requests, isolates authenticated users, and spares health checks', async () => {
    const { app } = createTestApp({ rateLimitOptions: { limit: 2 } });
    await get(app, '/city').expect(200);
    await get(app, '/city').expect(200);
    const { body } = await get(app, '/city').expect(429);
    expect(body.error.code).toBe('TOO_MANY_REQUESTS');
    // Another authenticated user on the same IP keeps their own bucket.
    await request(app).get('/api/v1/city').set('Authorization', 'Bearer user-2').expect(200);
    // Unauthenticated requests on the same IP stay capped strictly at the IP limit.
    await request(app).get('/api/v1/city').expect(401);
    await request(app).get('/api/v1/city').expect(401);
    await request(app).get('/api/v1/city').expect(429);
    await request(app).get('/api/v1/health').expect(200);
  });

  it('replaces unsafe request IDs', async () => {
    const { app } = createTestApp();
    const id = async (value) => (await request(app).get('/api/v1/health').set('X-Request-Id', value)).headers['x-request-id'];
    expect(await id('valid-id-123')).toBe('valid-id-123');
    expect(await id('bad id; drop')).not.toContain('bad');
  });

  it('does not fill the log with successful health checks', async () => {
    const { app, lines } = createTestApp();
    await request(app).get('/api/v1/health');
    await get(app, '/city');
    expect(lines.map((line) => line.path)).toEqual(['/api/v1/city']);
  });

  it('keeps query strings out of the logs', async () => {
    const { app, lines } = createTestApp();
    await get(app, '/city?student=Priya');
    expect(JSON.stringify(lines)).not.toContain('Priya');
  });
});

describe('API description', () => {
  it('lists every address with its access rule', async () => {
    const { app } = createTestApp();
    const { body } = await request(app).get('/api/v1/openapi.json').expect(200);
    expect(Object.keys(body.paths)).toEqual(expect.arrayContaining(['/health', '/auth/login', '/users/{id}/role', '/city']));
    expect(body.paths['/users'].post.description).toContain('users.manage');
    expect(body.paths['/users'].post.security).toEqual([{ accessToken: [] }]);
    const docs = await request(app).get('/api/v1/docs/').expect(200);
    // The documentation page needs its scripts, so it keeps helmet's default policy (outside production only).
    expect(docs.headers['content-security-policy']).toContain("script-src 'self'");
  });

  it('is not available in production', async () => {
    const { app } = createTestApp({
      env: {
        NODE_ENV: 'production',
        BCRYPT_COST: '12',
        TRUST_PROXY: '1',
        MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      },
    });
    for (const path of ['/openapi.json', '/docs/']) await get(app, path).expect(404);
  });
});

describe('identification for the browser tests (F-26)', () => {
  it('names the process and the database outside production', async () => {
    const { app } = createTestApp();
    const first = await get(app, '/health').expect(200);
    expect(first.headers['x-bell-instance']).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.headers['x-bell-database']).toBe('local');
    expect((await get(app, '/health')).headers['x-bell-instance']).toBe(first.headers['x-bell-instance']);
  });

  it('says nothing about itself in production', async () => {
    const { app } = createTestApp({
      env: {
        NODE_ENV: 'production',
        BCRYPT_COST: '12',
        TRUST_PROXY: '1',
        MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      },
    });
    const answer = await get(app, '/health');
    expect(answer.headers['x-bell-instance']).toBeUndefined();
    expect(answer.headers['x-bell-database']).toBeUndefined();
  });
});
