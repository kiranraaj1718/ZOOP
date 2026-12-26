import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/**
 * A live ETA model is used only as far ahead as its own test shows it better than the baseline (etaHorizon.js).
 * The fake model here beat the baseline only in the band 0-5 min, and it answers 2 min, then 400 s more per point.
 * Kept apart from eta-models.test.js, which the field benchmark work changes at the same time.
 */
const roads = fakeRoads();
const ai = { calls: [] };
const band = (remaining, baseline, model) => ({ remaining, baseline: { maeSeconds: baseline }, model: { maeSeconds: model } });
ai.client = {
  training: async () => ({ state: 'idle', version: null }),
  startTraining: async () => ({ state: 'running', version: 'candidate' }),
  models: async () => [
    {
      ...{ version: 'eta-near 1.0.0', simulated: true, trainedAt: '2026-12-20T00:00:00+00:00', modelSha256: 'sha-near' },
      dataset: { hash: 'abc' },
      test: {
        ...{ met: true, baseline: { maeSeconds: 80 }, model: { maeSeconds: 70 } },
        byRemaining: [band('0-5 min', 20, 15), band('5-15 min', 50, 60), band('over 15 min', 120, 130)],
      },
    },
  ],
  async eta(body) {
    ai.calls.push(body);
    const { situation } = body;
    return {
      modelVersion: body.modelVersion,
      baseline: situation.points.map(() => null),
      arrivals: situation.points.map((point, index) =>
        index >= situation.next && point.state === 'pending'
          ? situation.positionTime + 120 + (index - situation.next) * 400
          : null,
      ),
    };
  },
};

let system;
let world;
let admin;
let superAdmin;
let school;
let stops;
let stopPlaces;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client, aiClient: ai.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  ai.calls.length = 0;
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  system.accounts.etaModels.forget();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  stopPlaces = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
  superAdmin = await system.loginAs(await system.addUser('super_admin'));
});

describe('ETA model look-ahead', () => {
  it('uses the model for the near stop only, keeps the baseline further on, in order, and shows the limit', async () => {
    const listed = await admin.send('get', '/ai/models');
    expect(listed.body.models.find((model) => model.version === 'eta-near 1.0.0').horizonSeconds).toBe(300);
    expect((await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-near 1.0.0')}/activate`)).status).toBe(200);

    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const point = gps(stopPlaces[0], { north: 300, secondsAgo: 30 });
    expect((await driver.send('post', `/trips/${trip.id}/positions`, { points: [point] })).body.results[0].result).toBe(
      'accepted',
    );
    const latest = await system.models.LatestPosition.findById(trip.id).lean();
    expect(latest.eta.method).toBe('model');
    const positionTime = new Date(point.recordedAt).getTime() / 1000;
    const [near, ...further] = latest.eta.points;
    const at = (item) => item.estimated.getTime() / 1000;
    // 2 minutes ahead: inside the 5 minutes the model is trusted for, so its own answer.
    expect(at(near)).toBe(positionTime + 120);
    // Further points: not the model's (it said 520 s, 920 s, ...), and never before the point before.
    expect(further.length).toBeGreaterThan(0);
    further.forEach((item, k) => expect(at(item)).not.toBe(positionTime + 120 + (k + 1) * 400));
    const times = latest.eta.points.map(at);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
  it("stores each stop's origin, so the live comparison counts baseline stops as the baseline's (finding 6)", async () => {
    expect((await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-near 1.0.0')}/activate`)).status).toBe(200);
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const point = gps(stopPlaces[0], { north: 300, secondsAgo: 30 });
    await driver.send('post', `/trips/${trip.id}/positions`, { points: [point] });
    const latest = await system.models.LatestPosition.findById(trip.id).lean();
    const methods = latest.eta.points.map((item) => item.method);
    expect(latest.eta.method).toBe('model');
    expect(methods[0]).toBe('model');
    expect(methods.slice(1).length).toBeGreaterThan(0);
    expect(new Set(methods.slice(1))).toEqual(new Set(['baseline']));
    const [stored] = await system.models.EtaPrediction.find({ tripId: trip.id }).lean();
    expect(stored.method).toBe('model');
    expect(stored.points.map((item) => item.method)).toEqual(methods);

    // The trip completes and every point is reached after the estimate: each stop is judged under its own origin.
    const record = await system.models.Trip.findById(trip.id).lean();
    const reached = new Date(new Date(point.recordedAt).getTime() + 600_000);
    await system.models.Trip.updateOne(
      { _id: trip.id },
      { $set: { status: 'completed', points: record.points.map((item) => ({ ...item, arrivedAt: reached })) } },
    );
    const { body } = await superAdmin.send('get', '/ai/performance');
    const counted = Object.fromEntries(body.live.byMethod.map((row) => [row.method, row.estimates]));
    expect(counted).toEqual({ model: 1, baseline: methods.length - 1 });
  });
  it('scores only forecasts made before the arrival: before counts, exactly at and after do not, each stop by its own method', async () => {
    const { trip } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const arrival = Date.now() - 120_000;
    const record = await system.models.Trip.findById(trip.id).lean();
    await system.models.Trip.updateOne(
      { _id: trip.id },
      {
        $set: {
          status: 'completed',
          points: record.points.map((item, index) => ({ ...item, arrivedAt: index < 2 ? new Date(arrival) : null })),
        },
      },
    );
    // release-review-20261226/acceptance/positions.mjs: made 60 s before, exactly at and 30 s after the arrival, each
    // from a position before it. Stop 0 by the model, stop 1 by the baseline past the horizon.
    const forecast = (offset) => ({
      ...{ tripId: trip.id, method: 'model', modelVersion: 'eta-near 1.0.0', quality: 'on_route' },
      ...{
        madeAt: new Date(arrival + offset),
        basedOn: new Date(arrival - 90_000 + offset),
        expireAt: new Date(Date.now() + 3_600_000),
      },
      points: [
        { index: 0, estimated: new Date(arrival + 10_000), method: 'model' },
        { index: 1, estimated: new Date(arrival + 40_000), method: 'baseline' },
      ],
    });
    for (const offset of [-60_000, 0, 30_000]) await system.models.EtaPrediction.create(forecast(offset));
    // A comparison copy as Window 2 stores it after the merge (role shadow): never shown, so never scored.
    await system.models.EtaPrediction.collection.insertOne({
      ...forecast(-60_000),
      method: 'baseline',
      role: 'shadow',
      points: [{ index: 0, estimated: new Date(arrival + 5_000), method: 'baseline' }],
    });
    const { body } = await superAdmin.send('get', '/ai/performance');
    const rows = Object.fromEntries(body.live.byMethod.map((row) => [row.method, row]));
    expect(Object.fromEntries(Object.entries(rows).map(([method, row]) => [method, row.estimates]))).toEqual({
      model: 1,
      baseline: 1,
    });
    // Only the forecast made 60 s before counts: the model was 10 s off at stop 0, the baseline 40 s at stop 1.
    expect(rows.model.maeSeconds).toBe(10);
    expect(rows.baseline.maeSeconds).toBe(40);

    // Codex's exact case: three one-stop baseline forecasts around one arrival give one estimate.
    await system.models.EtaPrediction.deleteMany({ tripId: trip.id });
    for (const offset of [-60_000, 0, 30_000])
      await system.models.EtaPrediction.create({
        ...forecast(offset),
        points: [{ index: 0, estimated: new Date(arrival + 10_000), method: 'baseline' }],
      });
    const result = await system.accounts.etaModels.performance({ models: system.models }, { _id: trip.id });
    expect(result.live.byMethod.map((row) => [row.method, row.estimates])).toEqual([['baseline', 1]]);
  });

  it('attributes each stop as the field benchmark does: per-stop methods, legacy records whole, partial ones unknown', async () => {
    const { trip } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const arrival = Date.now() - 120_000;
    const record = await system.models.Trip.findById(trip.id).lean();
    await system.models.Trip.updateOne(
      { _id: trip.id },
      {
        $set: {
          status: 'completed',
          points: record.points.map((item, index) => ({ ...item, arrivedAt: index < 2 ? new Date(arrival) : null })),
        },
      },
    );
    // All made 60 s before the arrival from an earlier position, so only the attribution decides.
    const made = (method, points) => ({
      ...{ tripId: trip.id, method, modelVersion: 'eta-near 1.0.0', quality: 'on_route' },
      ...{ madeAt: new Date(arrival - 60_000), basedOn: new Date(arrival - 90_000) },
      ...{ expireAt: new Date(Date.now() + 3_600_000), points },
    });
    const at = (index, seconds, method) => ({ index, estimated: new Date(arrival + seconds * 1000), method });
    await system.models.EtaPrediction.create([
      // Fully annotated: each stop by its own method.
      made('model', [at(0, 10, 'model'), at(1, 40, 'baseline')]),
      // Legacy (no per-stop method): both stops by the record's method.
      made('model', [at(0, 20), at(1, 20)]),
      // Annotated in part: stop 0 by its method, stop 1 unknown, never the record's "model".
      made('model', [at(0, 60, 'baseline'), at(1, 999)]),
      // A method that is neither: unknown.
      made('model', [at(0, 999, 'guess')]),
    ]);
    const { live } = await system.accounts.etaModels.performance({ models: system.models }, { _id: trip.id });
    const rows = Object.fromEntries(live.byMethod.map((row) => [row.method, [row.estimates, row.maeSeconds]]));
    expect(rows).toEqual({ model: [3, 16.7], baseline: [2, 50] });
    expect(live.unknownMethod).toBe(2);

    // The same through the API that the AI performance page reads.
    const { body } = await superAdmin.send('get', '/ai/performance');
    expect(body.live.unknownMethod).toBeGreaterThanOrEqual(2);
  });
});
