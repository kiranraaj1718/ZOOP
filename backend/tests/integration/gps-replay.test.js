import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkReplay, generateTrace, planSends, pointsOf, SCENARIOS } from '../../../scripts/lib/gps-trace.mjs';
import { forgetTracks } from '../../src/services/routeTrack.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld } from '../helpers/trips.js';

/*
 * The eleven synthetic GPS and network-failure scenarios (infrastructure verification D10), replayed through the
 * real positions API with the phone's queue rules: each event ID stored once, a repeated ID answered as a duplicate,
 * what a restart lost never stored, and the latest position never moving back in time. Synthetic data only.
 */
const roads = fakeRoads();
let system;
let world;
let admin;
let school;
let stops;
let stopPlaces;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client });
  world = createTripWorld(system);
});
afterAll(() => system?.stop());
beforeEach(async () => {
  forgetTracks();
  await system.clear();
  system.accounts.trips.forgetPlans();
  school = await world.school();
  stops = await world.plan.stops(school, 3);
  stopPlaces = await Promise.all(stops.map(async (id) => (await system.models.Stop.findById(id).lean()).location.coordinates));
  admin = await system.loginAs(await system.addUser('transport_admin'));
});

async function replay(scenario) {
  const { trip, driver } = await world.running(admin, await world.route(admin, { schoolId: school, stops }));
  const coordinates = [...stopPlaces, ...stopPlaces.slice(0, -1).reverse()];
  const trace = generateTrace(scenario, {
    coordinates,
    stops: coordinates,
    seed: 1,
    createdAt: '2026-12-26T00:00:00.000Z',
    city: system.city.key,
  });
  const plan = planSends(trace);
  const last = Math.max(...trace.events.filter((event) => event.type === 'fix').map((event) => event.t));
  // The trip started before the trace, so every point lies between its start and now.
  const startMs = Date.now() - (last + 120) * 1000;
  await system.models.Trip.updateOne({ _id: trip.id }, { $set: { actualStart: new Date(startMs - 30_000) } });
  const runId = 'replay1';
  const answers = [];
  const latestTimes = [];
  for (const send of plan.sends) {
    const response = await driver.send('post', `/trips/${trip.id}/positions`, { points: pointsOf(send, { startMs, runId }) });
    expect(response.status).toBe(200);
    for (const { eventId, result, reason } of response.body.results)
      answers.push({ id: eventId.slice(runId.length + 1), result, reason });
    latestTimes.push((await system.models.LatestPosition.findById(trip.id).lean())?.recordedAt?.getTime() ?? null);
  }
  const stored = (await system.models.GpsPoint.find({ tripId: trip.id }, { eventId: 1 }).lean())
    .map((point) => point.eventId)
    .filter((eventId) => !eventId.includes('~'))
    .map((eventId) => eventId.slice(runId.length + 1));
  return { trace, plan, report: checkReplay(trace, plan, { answers, stored, latestTimes }) };
}

describe('GPS and network-failure replay (synthetic scenarios)', () => {
  it.each(Object.keys(SCENARIOS))('%s', { timeout: 180_000 }, async (scenario) => {
    const { plan, report } = await replay(scenario);
    expect(report.problems).toEqual([]);
    expect(report.stored).toBeGreaterThan(0);
    const counts = report.answers;
    if (scenario === 'duplicates') {
      expect(report.sentTwice).toBeGreaterThan(5);
      expect(counts.duplicate).toBe(report.sentTwice);
    } else expect(counts.duplicate ?? 0).toBe(0);
    if (scenario === 'phone_restart') {
      expect(report.lostWithQueue).toBeGreaterThan(0);
      expect(report.stored).toBe(report.fixes - report.lostWithQueue - (counts.IMPOSSIBLE_MOVEMENT ?? 0));
    }
    if (['long_offline', 'reconnection_burst'].includes(scenario)) {
      // The test route is short: tens of points wait (the demo route's batches of 100 are in scripts/tests).
      expect(Math.max(...plan.sends.map((send) => send.points.length))).toBeGreaterThan(40);
      // Points queued offline arrive together: the newest moves the bus, all are kept.
      expect(report.gapBeyondTraceSeconds).toBe(0);
    }
    if (scenario === 'out_of_order') expect(counts.late).toBeGreaterThan(0);
    if (scenario === 'weak_gps') expect(counts.inaccurate).toBeGreaterThan(0);
    if (scenario === 'normal_urban') expect(counts).toEqual({ accepted: report.fixes });
  });
});
