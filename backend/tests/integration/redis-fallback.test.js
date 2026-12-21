import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCache } from '../../src/services/cache.js';
import { createLatestPositionCache } from '../../src/services/latestPositionCache.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { captureLogs } from '../helpers/app.js';
import { startTestSystem } from '../helpers/accounts.js';
import { integrationConfig } from '../helpers/config.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

const roads = fakeRoads();
const redisOn = integrationConfig().REDIS_ENABLED;
let system;
let world;
let real;
let cache;
let down = false;
let admin;
let school;
let stops;
let stopPlaces;

beforeAll(async () => {
  if (!redisOn) return;
  real = createCache({ ...integrationConfig(), REDIS_ENABLED: true }, captureLogs().logger);
  real.connect();
  await vi.waitFor(() => real.check(), { timeout: 5000 });
  cache = {
    enabled: true,
    connect() {},
    getJson: async (key) => (down ? null : real.getJson(key)),
    setJson: async (key, value, ttl) => (down ? false : real.setJson(key, value, ttl)),
    remove: async (key) => {
      if (!down) await real.remove(key);
    },
    check: async () => {
      if (down) throw new Error('not connected');
      return real.check();
    },
    close: () => real.close(),
  };
  system = await startTestSystem({ osrmClient: roads.client, cache });
  world = createTripWorld(system);
});
afterAll(async () => {
  await system?.stop();
  await cache?.close();
});
beforeEach(async () => {
  if (!redisOn) return;
  down = false;
  roads.down = false;
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  stopPlaces = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

describe.skipIf(!redisOn)('R15 tracking continues from MongoDB when Redis stops during a trip', () => {
  it('reads the running trip from Redis, then falls back to MongoDB when Redis stops mid-trip', async () => {
    const route = await world.route(admin, { schoolId: school, stops });
    const { trip, driver } = await world.running(admin, route);
    const key = `latest-position:live:${trip.id}`;
    const first = gps(stopPlaces[0], { north: 60, secondsAgo: 0 });
    expect((await driver.send('post', `/trips/${trip.id}/positions`, { points: [first] })).status).toBe(200);
    const cached = await real.getJson(key);
    expect(cached).toBeTruthy();
    expect(cached.recordedAt).toBe(first.recordedAt);

    // A projection only shapes the answer; the cached copy keeps every field for the next reader.
    const positions = createLatestPositionCache(real);
    await real.remove(key);
    const projected = await positions.find(system.models, 'live', [trip.id], { suspects: 0 });
    expect(projected).toHaveLength(1);
    expect(projected[0]).not.toHaveProperty('suspects');
    expect(await real.getJson(key)).toHaveProperty('suspects');
    expect((await positions.find(system.models, 'live', [trip.id]))[0]).toHaveProperty('suspects');

    // A read uses the cached copy: change only the cache and the response follows it.
    const marked = { ...cached, gpsState: 'from-cache' };
    expect(await real.setJson(key, marked, 15)).toBe(true);
    const fromCache = await driver.send('get', `/trips/${trip.id}`);
    expect(fromCache.status).toBe(200);
    expect(fromCache.body.tracking.gpsState).toBe('from-cache');

    // Redis is now unavailable while the trip is still running. The next position still arrives and is read from MongoDB.
    down = true;
    await real.remove(key);
    const second = gps(stopPlaces[0], { north: 120, secondsAgo: 0 });
    expect((await driver.send('post', `/trips/${trip.id}/positions`, { points: [second] })).status).toBe(200);
    const fallback = await driver.send('get', `/trips/${trip.id}`);
    expect(fallback.status).toBe(200);
    expect(fallback.body.tracking.state).toBe('live');
    expect(fallback.body.tracking.gpsState).toBe('ok');
    expect(fallback.body.tracking.position.location[1]).toBeGreaterThan(stopPlaces[0][1] + 0.0008);
    expect(await cache.getJson(key)).toBeNull();

    // When Redis comes back, the next read fills the cache from MongoDB again.
    down = false;
    const recovered = await driver.send('get', `/trips/${trip.id}`);
    expect(recovered.status).toBe(200);
    expect(recovered.body.tracking.position.location[1]).toBeGreaterThan(stopPlaces[0][1] + 0.0008);
    const refilled = await real.getJson(key);
    expect(refilled.recordedAt).toBe(second.recordedAt);
  });
});
