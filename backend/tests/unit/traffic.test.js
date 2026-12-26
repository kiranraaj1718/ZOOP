import { describe, expect, it } from 'vitest';
import { createTrafficService, readFlow, readIncidents } from '../../src/services/trafficService.js';

const city = {
  key: 'coimbatore',
  name: 'Coimbatore',
  trafficPoints: [
    { name: 'Avinashi Road', location: [76.98, 11.0] },
    { name: 'Trichy Road', location: [77.06, 11.0] },
  ],
};
const flow = (
  currentSpeed,
  freeFlowSpeed = 50,
  { roadClosure = false, currentTravelTime = 90, freeFlowTravelTime = 60 } = {},
) => ({
  flowSegmentData: {
    frc: 'FRC2',
    currentSpeed,
    freeFlowSpeed,
    currentTravelTime,
    freeFlowTravelTime,
    confidence: 0.95,
    roadClosure,
  },
});

function memoryCache() {
  const store = new Map();
  return {
    store,
    async getJson(key) {
      return store.has(key) ? JSON.parse(store.get(key)) : null;
    },
    async setJson(key, value) {
      store.set(key, JSON.stringify(value));
      return true;
    },
  };
}

function world({ cache = null, quotaStore = null, dailyLimit = 2500, serviceArea = null } = {}) {
  const state = { now: Date.UTC(2026, 11, 22, 3, 0, 0), calls: [], fail: false, logged: [] };
  const service = createTrafficService({
    city: { ...city, ...(serviceArea && { serviceArea }) },
    apiKey: 'secret-key-0123456789abcdef',
    cache,
    quotaStore,
    dailyLimit,
    now: () => state.now,
    logger: { warn: (fields) => state.logged.push(fields) },
    fetchJson: async (_service, url) => {
      state.calls.push(url);
      if (state.fail) throw Object.assign(new Error(`failed ${url}`), { upstreamStatus: 403 });
      if (url.includes('incidentDetails')) {
        return {
          incidents: [
            {
              properties: {
                id: 'inc-1',
                iconCategory: 8,
                magnitudeOfDelay: 4,
                events: [{ description: 'Flyover work: road closed' }],
                from: 'Avinashi Rd',
                to: 'Peelamedu',
                delay: 420,
                roadNumbers: ['NH544'],
              },
            },
          ],
        };
      }
      return flow(url.includes('77.06') ? 20 : 45);
    },
  });
  return { state, service };
}

describe('Traffic from TomTom', () => {
  it('without a key it asks nothing and says how to get one', async () => {
    const service = createTrafficService({ city, apiKey: null, fetchJson: async () => flow(10) });
    const answer = await service.current();
    expect(answer).toMatchObject({
      available: false,
      dataKind: 'real_traffic',
      reason: expect.stringMatching(/not configured/i),
      quota: { dailyLimit: 2500, usedToday: 0, remainingToday: 2500 },
    });
    expect(answer.setup.join(' ')).toMatch(/developer\.tomtom\.com/);
  });

  it('compares the speed with an empty road on each sample road', async () => {
    const { service, state } = world();
    const answer = await service.current();
    expect(answer.roads).toEqual([
      expect.objectContaining({
        name: 'Avinashi Road',
        currentSpeedKmh: 45,
        speedRatio: 0.9,
        level: 'free',
        delaySeconds: 30,
        roadClosure: false,
      }),
      expect.objectContaining({ name: 'Trichy Road', currentSpeedKmh: 20, speedRatio: 0.4, level: 'heavy', roadClosure: false }),
    ]);
    expect(answer.summary).toMatchObject({
      level: 'heavy',
      closures: 0,
      slowRoads: ['Trichy Road'],
      delaySeconds: 30,
      delayMinutes: 1,
    });
    expect(answer.quota).toMatchObject({ usedToday: 2, remainingToday: 2498 });
    expect(state.calls[0]).toContain('flowSegmentData/absolute/10/json?point=11,76.98');
  });

  it('reads city incidents and road closures alongside flow data without failing on incident errors', async () => {
    const { service, state } = world({ serviceArea: [76.845, 10.905, 77.075, 11.13] });
    const answer = await service.current();
    expect(answer.summary).toMatchObject({
      level: 'heavy',
      hasClosures: true,
      closures: 1,
      delaySeconds: 420,
      delayMinutes: 7,
      incidentCount: 1,
    });
    expect(answer.incidents[0]).toMatchObject({ id: 'inc-1', roadClosure: true, delaySeconds: 420 });
    expect(answer.quota.usedToday).toBe(3);
    const incidentCall = state.calls.find((url) => url.includes('incidentDetails'));
    expect(incidentCall).toBeDefined();
    expect(new URL(incidentCall).searchParams.has('t')).toBe(false);
  });

  it('persists cached readings and daily quota across service instances when Redis cache is provided', async () => {
    const cache = memoryCache();
    const first = world({ cache });
    await first.service.current();
    expect(first.state.calls).toHaveLength(2);

    const restarted = world({ cache });
    const cached = await restarted.service.current();
    expect(restarted.state.calls).toHaveLength(0);
    expect(cached.available).toBe(true);
    expect(cached.quota.usedToday).toBe(2);
  });

  it('persists daily quota across full service restarts even when Redis starts empty', async () => {
    const stored = new Map();
    const quotaStore = {
      read: async (day) => stored.get(day) ?? null,
      write: async (day, used) => stored.set(day, Math.max(stored.get(day) ?? 0, used)),
    };
    const first = world({ cache: memoryCache(), quotaStore });
    await first.service.current();
    expect(first.state.calls).toHaveLength(2);

    // Full restart: Redis cache is empty, only MongoDB quotaStore retains today's count.
    const fullRestart = world({ cache: memoryCache(), quotaStore });
    const after = await fullRestart.service.current();
    expect(fullRestart.state.calls).toHaveLength(2);
    expect(after.quota.usedToday).toBe(4);
    expect(after.quota.remainingToday).toBe(2496);
  });

  it('asks at most every 10 minutes, falls back gracefully when failing, and enforces daily free-tier quota', async () => {
    const { service, state } = world({ dailyLimit: 5 });
    await service.current();
    state.now += 9 * 60_000;
    await service.current();
    expect(state.calls).toHaveLength(2);

    // After fresh window expires, upstream failure falls back to stale cached data without logging the key.
    state.now += 2 * 60_000;
    state.fail = true;
    const old = await service.current();
    expect(old).toMatchObject({ available: true, stale: true, problem: expect.stringMatching(/unavailable/i) });
    expect(JSON.stringify(state.logged)).not.toContain('secret-key');
    expect(state.calls).toHaveLength(3); // Failed on 1st point (used = 3); did not call 2nd point.

    // Next retry hits successful upstream (used becomes 5 = dailyLimit).
    state.fail = false;
    state.now += 6 * 60_000;
    const recovered = await service.current();
    expect(recovered).toMatchObject({ available: true, stale: false, quota: { usedToday: 5, remainingToday: 0 } });
    expect(state.calls).toHaveLength(5);

    // Once used + points.length > dailyLimit, subsequent refreshes do not hit upstream.
    state.now += 11 * 60_000;
    const afterQuota = await service.current();
    expect(afterQuota).toMatchObject({ available: true, stale: true, problem: expect.stringMatching(/quota|budget/i) });
    expect(state.calls).toHaveLength(5);
  });

  it('marks closed roads and filters major incidents', () => {
    expect(readFlow('X', { flowSegmentData: { currentSpeed: 0, freeFlowSpeed: 40, roadClosure: true } })).toMatchObject({
      level: 'closed',
      roadClosure: true,
    });
    expect(
      readIncidents({
        incidents: [
          { properties: { id: 'a', iconCategory: 8, magnitudeOfDelay: 4, events: [{ description: 'Closed' }], delay: 300 } },
          { properties: { id: 'b', iconCategory: 6, magnitudeOfDelay: 1, events: [{ description: 'Minor' }], delay: 0 } },
        ],
      }).map((i) => i.id),
    ).toEqual(['a']);
  });

  it('keeps city traffic states separate and reports unavailable for cities without trafficPoints', async () => {
    const cache = memoryCache();
    const { service, state } = world({ cache });
    const coimbatore = await service.current(city);
    expect(coimbatore.available).toBe(true);
    const chennai = await service.current({ key: 'chennai', name: 'Chennai', trafficPoints: [] });
    expect(chennai.available).toBe(false);
    expect(chennai.city).toBe('Chennai');
    expect(state.calls).toHaveLength(2);
  });
});
