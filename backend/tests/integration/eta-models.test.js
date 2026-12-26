import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { localClock, pointCode } from '../../src/services/etaModelService.js';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { serviceUnavailable } from '../../src/utils/errors.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, gps } from '../helpers/trips.js';

/** Stands in for the Python service: two model files, and arrival times 1000 s + index after the position. */
function fakeAi() {
  const ai = { mode: 'ok', calls: [] };
  const meta = (version, met) => ({
    version,
    simulated: true,
    trainedAt: '2026-12-20T00:00:00+00:00',
    modelSha256: `sha-${version}`,
    dataset: { hash: 'abc' },
    test: { met, baseline: { maeSeconds: 80 }, model: { maeSeconds: met ? 70 : 90 } },
  });
  ai.client = {
    training: async () => ({ state: 'idle', version: null }),
    startTraining: async () => ({ state: 'running', version: 'candidate' }),
    models: async () => [meta('eta-good 1.0.0', true), meta('eta-bad 1.0.0', false)],
    async eta(body) {
      ai.calls.push(body);
      if (ai.mode === 'down') throw serviceUnavailable('AI service');
      const { situation } = body;
      return {
        modelVersion: body.modelVersion,
        baseline: situation.points.map(() => null),
        arrivals: situation.points.map((point, index) =>
          index >= situation.next && point.state === 'pending' ? Math.round(situation.positionTime + 1000 + index) : null,
        ),
      };
    },
  };
  return ai;
}

const roads = fakeRoads();
const ai = fakeAi();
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
  ai.mode = 'ok';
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

const send = (driver, tripId, points) => driver.send('post', `/trips/${tripId}/positions`, { points: [points].flat() });

describe('ETA models: recorded, activated by an administrator, and used live with the baseline as fallback', () => {
  it('restricts candidate training to settings managers and records the request', async () => {
    expect((await admin.send('post', '/ai/training')).status).toBe(403);
    expect((await superAdmin.send('get', '/ai/training')).body.state).toBe('idle');
    expect((await superAdmin.send('post', '/ai/training')).body.state).toBe('running');
    expect(await system.models.AuditLog.exists({ action: 'model.training_requested', targetId: 'candidate' })).toBeTruthy();
  });
  it('lists the models, refuses one that did not beat the baseline, and keeps one active at a time', async () => {
    const listed = await admin.send('get', '/ai/models');
    expect(listed.status).toBe(200);
    expect(listed.body.aiServiceReachable).toBe(true);
    expect(listed.body.models.map((m) => [m.version, m.status, m.criterionMet])).toEqual(
      expect.arrayContaining([
        ['eta-good 1.0.0', 'available', true],
        ['eta-bad 1.0.0', 'available', false],
      ]),
    );
    // Seeing is for everyone with the dashboard; using a model needs the settings permission.
    expect((await admin.send('post', `/ai/models/${encodeURIComponent('eta-good 1.0.0')}/activate`)).status).toBe(403);
    const bad = await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-bad 1.0.0')}/activate`);
    expect([bad.status, bad.body.error.code]).toEqual([409, 'CRITERION_NOT_MET']);
    const good = await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-good 1.0.0')}/activate`);
    expect(good.status).toBe(200);
    expect(good.body.models.filter((m) => m.status === 'active').map((m) => m.version)).toEqual(['eta-good 1.0.0']);
    const audit = await system.models.AuditLog.findOne({ action: 'model.activated' }).lean();
    expect(audit.targetId).toBe('eta-good 1.0.0');
    // Listing again does not change a recorded model.
    expect((await admin.send('get', '/ai/models')).body.models.find((m) => m.version === 'eta-good 1.0.0').status).toBe('active');
    const off = await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-good 1.0.0')}/deactivate`);
    expect(off.body.models.every((m) => m.status !== 'active')).toBe(true);
  });

  it('a recorded model that the AI service no longer offers is shown as such and cannot be activated', async () => {
    await admin.send('get', '/ai/models');
    const offeredBefore = ai.client.models;
    ai.client.models = async () => (await offeredBefore()).filter((m) => m.version === 'eta-bad 1.0.0');
    try {
      const listed = await admin.send('get', '/ai/models');
      expect(listed.body.models.find((m) => m.version === 'eta-good 1.0.0').offered).toBe(false);
      expect(listed.body.models.find((m) => m.version === 'eta-bad 1.0.0').offered).toBe(true);
      const refused = await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-good 1.0.0')}/activate`);
      expect(refused.body.error.code).toBe('NOT_OFFERED');
      expect(await system.models.ModelVersion.countDocuments({ status: 'active' })).toBe(0);
    } finally {
      ai.client.models = offeredBefore;
    }
  });

  it('without an active model the baseline answers and the model is not asked', async () => {
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    await send(driver, trip.id, gps(stopPlaces[0], { north: 200, secondsAgo: 2 }));
    const latest = await system.models.LatestPosition.findById(trip.id).lean();
    expect(latest.eta.method).toBe('baseline');
    expect(ai.calls).toHaveLength(0);
  });

  it('with an active model live estimates come from it, and from the baseline when it does not answer', async () => {
    await admin.send('get', '/ai/models');
    await superAdmin.send('post', `/ai/models/${encodeURIComponent('eta-good 1.0.0')}/activate`);
    const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
    const point = gps(stopPlaces[0], { north: 300, secondsAgo: 30 });
    expect((await send(driver, trip.id, point)).body.results[0].result).toBe('accepted');
    let latest = await system.models.LatestPosition.findById(trip.id).lean();
    expect(latest.eta.method).toBe('model');
    expect(latest.eta.modelVersion).toBe('eta-good 1.0.0');
    const positionTime = new Date(point.recordedAt).getTime() / 1000;
    const first = latest.eta.points[0];
    expect(first.estimated.getTime() / 1000).toBe(Math.round(positionTime + 1000 + first.index));
    // What the model was given: the situation, with the codes the training data uses.
    const { situation } = ai.calls.at(-1);
    expect(situation.points.at(-1).code).toBe('SCHOOL');
    expect(situation.points[0].code).toMatch(new RegExp(`^${system.city.key}:`));
    const stored = await system.models.EtaPrediction.find({ tripId: trip.id }).lean();
    expect(stored.map((item) => [item.role, item.method, item.modelVersion ?? null])).toEqual([
      ['in_force', 'model', 'eta-good 1.0.0'],
      ['shadow', 'baseline', null],
    ]);
    // DR-44: the baseline's estimate from the identical position, stored for a paired comparison and shown to nobody.
    const [shown, shadow] = stored;
    expect(shadow.basedOn).toEqual(shown.basedOn);
    expect(shadow.points.map((item) => item.index)).toEqual(shown.points.map((item) => item.index));
    expect(shadow.points.map((item) => item.estimated.getTime())).not.toEqual(
      shown.points.map((item) => item.estimated.getTime()),
    );
    expect(latest.eta).not.toHaveProperty('shadow');

    ai.mode = 'down';
    const later = await send(driver, trip.id, gps(stopPlaces[0], { north: 400, secondsAgo: 0 }));
    expect(later.body.results[0].result).toBe('accepted');
    latest = await system.models.LatestPosition.findById(trip.id).lean();
    expect(latest.eta.method).toBe('baseline');
    expect(latest.eta.points.length).toBeGreaterThan(0);
  });

  it('reports accuracy of the test days and of live estimates', async () => {
    const { status, body } = await admin.send('get', '/ai/performance');
    expect(status).toBe(200);
    expect(body.models.find((m) => m.version === 'eta-good 1.0.0').test.model.maeSeconds).toBe(70);
    expect(body.live).toMatchObject({ days: 14, completedTrips: 0, byMethod: [] });
  });
});

describe('helpers', () => {
  it('local clock in the time zone of the trip', () => {
    // 2026-12-21 02:30 UTC is 08:00 on Monday in India.
    expect(localClock(Date.UTC(2026, 11, 21, 2, 30), 'Asia/Kolkata')).toEqual({ localSeconds: 8 * 3600, dayOfWeek: 1 });
  });
  it('codes of points as the training data names them', () => {
    expect(pointCode({ kind: 'school', code: 'SCH-1' }, 'coimbatore')).toBe('SCHOOL');
    expect(pointCode({ kind: 'stop', code: 'STOP-007' }, 'coimbatore')).toBe('coimbatore:STOP-007');
  });
});
