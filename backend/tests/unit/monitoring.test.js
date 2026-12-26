import { describe, expect, it } from 'vitest';
import { conditionsOf, createAlertState, DEFAULT_THRESHOLDS } from '../../src/services/alertRules.js';
import { createMetrics, quantileOf, withGpsMetrics } from '../../src/services/metrics.js';
import { alertThresholdsOf, bucketSeries, restartsOf } from '../../src/services/monitoringService.js';
import { loadConfig } from '../../src/config/env.js';
import { unitEnv } from '../helpers/config.js';

/** Monitoring measurements and alert rules (infrastructure verification D9), without a database. */
describe('measurements', () => {
  it('counts requests by route template and status class, with latency quantiles', () => {
    const metrics = createMetrics();
    for (let index = 1; index <= 100; index += 1) metrics.recordRequest('GET', '/api/v1/trips/:id', 200, index);
    metrics.recordRequest('POST', '/api/v1/auth/login', 401, 5);
    metrics.recordRequest('GET', '/api/v1/trips/:id', 503, 900);
    const minute = metrics.rollUp({ sockets: 4 });
    expect(minute.requests).toMatchObject({ total: 102, byClass: { '2xx': 100, '3xx': 0, '4xx': 1, '5xx': 1 } });
    expect(minute.requests.p50Ms).toBe(50);
    expect(minute.requests.p99Ms).toBe(100);
    expect(minute.requests.failing).toEqual([{ route: 'GET /api/v1/trips/:id', count: 101, errors: 1, p95Ms: 96 }]);
    expect(minute.sockets).toBe(4);
    // The next minute starts empty; a value nobody measured is null, not 0.
    const next = metrics.rollUp();
    expect(next.requests).toMatchObject({ total: 0, p95Ms: null });
    expect(next.sockets).toBeNull();
    expect(metrics.recent()).toHaveLength(2);
  });

  it('never keeps raw paths: the route list holds templates only', () => {
    const metrics = createMetrics();
    metrics.recordRequest('GET', '(no route)', 404, 2);
    const minute = metrics.rollUp();
    expect(JSON.stringify(minute)).not.toMatch(/[0-9a-f]{24}/);
  });

  it('counts GPS answers per environment, the ingestion delay and positions sent from a phone queue', async () => {
    let at = Date.parse('2026-12-26T04:00:00Z');
    const metrics = createMetrics({ now: () => at });
    const points = [
      { eventId: 'a', recordedAt: '2026-12-26T03:59:55Z' },
      { eventId: 'b', recordedAt: '2026-12-26T03:57:00Z' },
      { eventId: 'c', recordedAt: '2026-12-26T03:59:58Z' },
    ];
    const results = [
      { eventId: 'a', result: 'accepted' },
      { eventId: 'b', result: 'late' },
      { eventId: 'c', result: 'duplicate' },
    ];
    const tracking = withGpsMetrics(
      {
        receive: async (_actor, _id, body) => {
          if (body.fail) throw new Error('TRIP_NOT_ACTIVE');
          return { results };
        },
      },
      metrics,
    );
    await tracking.receive({ environment: { name: 'live' } }, 't', { points });
    await expect(tracking.receive({ environment: { name: 'live' } }, 't', { points, fail: true })).rejects.toThrow();
    await tracking.receive({ environment: { name: 'simulation' } }, 't', { points: [], results: [] });
    at += 60_000;
    const minute = metrics.rollUp();
    expect(minute.gps.live).toMatchObject({ batches: 2, failedBatches: 1, points: 3, accepted: 1, late: 1, duplicate: 1 });
    expect(minute.gps.live.queued).toBe(1);
    expect(minute.gps.live.delayP95Seconds).toBe(180);
    expect(minute.gps.simulation.batches).toBe(1);
  });

  it('reports the process: start time, memory and CPU; no event-loop value until watched', () => {
    const metrics = createMetrics();
    const minute = metrics.rollUp();
    expect(minute.process.startedAt).toBe(metrics.startedAt.toISOString());
    expect(minute.process.rssMb).toBeGreaterThan(0);
    expect(minute.process.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(minute.process.eventLoopP99Ms).toBeNull();
  });

  it('quantiles by nearest rank', () => {
    expect(quantileOf([], 0.5)).toBeNull();
    expect(quantileOf([3, 1, 2], 0.5)).toBe(2);
    expect(quantileOf([1, 2, 3, 4], 0.95)).toBe(4);
  });
});

const sample = (minute, services = {}, metrics = {}) => ({
  at: new Date(Date.UTC(2026, 11, 26, 4, minute)),
  status: 'ready',
  services: Object.entries({ database: 'up', cache: 'up', routing: 'up', ai: 'up', dispatcher: 'up', ...services }).map(
    ([name, status]) => ({ name, status }),
  ),
  metrics: { requests: { total: 10, byClass: { '5xx': 0 } }, ...metrics },
});

describe('alert rules', () => {
  it('alerts a part down in each of the last five minutes, not after four', () => {
    const four = [0, 1, 2, 3].map((minute) => sample(minute, { routing: 'down' }));
    expect(conditionsOf([sample(-1), ...four])).toEqual([]);
    const five = [...four, sample(4, { routing: 'down' })];
    expect(conditionsOf(five).map((condition) => condition.key)).toEqual(['service_down:routing']);
    // A part switched off on purpose is not down.
    expect(conditionsOf([0, 1, 2, 3, 4].map((minute) => sample(minute, { cache: 'off' })))).toEqual([]);
  });

  it('alerts server errors above the share, only with enough requests', () => {
    const busy = [0, 1, 2, 3, 4].map((minute) => sample(minute, {}, { requests: { total: 10, byClass: { '5xx': 1 } } }));
    expect(conditionsOf(busy).map((condition) => condition.key)).toEqual(['api_errors']);
    const quiet = [0, 1].map((minute) => sample(minute, {}, { requests: { total: 5, byClass: { '5xx': 5 } } }));
    expect(conditionsOf(quiet)).toEqual([]);
  });

  it('alerts late live positions only while trips run, and never for simulated ones', () => {
    const late = (minute, trips) =>
      sample(minute, {}, { gps: { live: { points: 20, delayP95Seconds: 120 } }, operations: { activeTrips: trips } });
    expect(conditionsOf([0, 1, 2].map((minute) => late(minute, 2))).map((condition) => condition.key)).toEqual(['gps_delay']);
    expect(conditionsOf([0, 1, 2].map((minute) => late(minute, 0)))).toEqual([]);
    const simulated = [0, 1, 2].map((minute) =>
      sample(minute, {}, { gps: { simulation: { points: 20, delayP95Seconds: 900 } }, operations: { activeTrips: 2 } }),
    );
    expect(conditionsOf(simulated)).toEqual([]);
  });

  it('alerts failing phone alerts, refused credentials and high memory', () => {
    const latest = sample(
      0,
      {},
      {
        deliveries: { push: { failed: 3 } },
        notifications: { providerProblem: 'THIRD_PARTY_AUTH_ERROR' },
        process: { rssMb: 900 },
      },
    );
    expect(conditionsOf([latest], { memoryLimitMb: 1024 }).map((condition) => condition.key)).toEqual([
      'push_failures',
      'push_credentials',
      'memory',
    ]);
    // Without a configured limit there is no memory rule.
    expect(conditionsOf([latest]).map((condition) => condition.key)).not.toContain('memory');
  });

  it('sends one message when a condition starts, a reminder after the cooldown, and one when it ends', () => {
    const state = createAlertState({ cooldownMinutes: 30 });
    const at = (minute) => new Date(Date.UTC(2026, 11, 26, 4, minute));
    const condition = { key: 'service_down:ai', title: 'AI service not running', text: 'For 5 minutes.' };
    const first = state.update([condition], at(0));
    expect(first).toEqual([
      { eventId: 'system:service_down:ai:2026-12-26T04:00:00.000Z', title: condition.title, text: condition.text },
    ]);
    expect(state.update([condition], at(1))).toEqual([]);
    expect(state.update([condition], at(29))).toEqual([]);
    expect(state.update([condition], at(30)).map((message) => message.title)).toEqual(['Still: AI service not running']);
    expect(state.active().map((alert) => alert.key)).toEqual(['service_down:ai']);
    const resolved = state.update([], at(42));
    expect(resolved).toEqual([
      {
        eventId: 'system:service_down:ai:2026-12-26T04:00:00.000Z:resolved',
        title: 'Resolved: AI service not running',
        text: 'Back to normal after 42 minutes.',
      },
    ]);
    expect(state.update([], at(43))).toEqual([]);
    expect(state.active()).toEqual([]);
  });

  it('reads its thresholds from the settings, with defaults', () => {
    expect(alertThresholdsOf(loadConfig({ ...unitEnv }))).toEqual({ ...DEFAULT_THRESHOLDS });
    const changed = alertThresholdsOf(loadConfig({ ...unitEnv, ALERT_GPS_DELAY_SECONDS: '90', MEMORY_LIMIT_MB: '1024' }));
    expect(changed).toMatchObject({ gpsDelaySeconds: 90, memoryLimitMb: 1024 });
  });
});

describe('series and restarts', () => {
  it('groups minutes into buckets: counts added, levels at their highest, CPU averaged', () => {
    const rows = [0, 1, 2, 5].map((minute) => ({
      at: new Date(Date.UTC(2026, 11, 26, 4, minute)),
      status: minute === 1 ? 'degraded' : 'ready',
      metrics: {
        requests: { total: 10, byClass: { '5xx': 1 }, p95Ms: 100 + minute },
        process: { cpuPercent: minute, rssMb: 200 },
      },
    }));
    const buckets = bucketSeries(rows, 5);
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).toMatchObject({
      minutes: 3,
      status: 'degraded',
      requests: 30,
      errors5xx: 3,
      p95Ms: 102,
      cpuPercent: 1,
      rssMb: 200,
    });
    expect(buckets[0].gpsPoints).toBeNull();
  });

  it('lists each process start once: a change is a restart', () => {
    const at = (startedAt) => ({ metrics: { process: { startedAt } } });
    expect(restartsOf([at('a'), at('a'), {}, at('b'), at('b')])).toEqual(['a', 'b']);
  });
});
