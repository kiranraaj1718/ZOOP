import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { routesOf } from '../../src/simulation/dataset.js';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { createTripWorld, eventually, secondsNow } from '../helpers/trips.js';

const roads = fakeRoads();
const datasetsDir = mkdtempSync(path.join(tmpdir(), 'bell-datasets-'));
let system;
let world;
let admin;
let school;
let stops;
beforeAll(async () => {
  system = await startTestSystem({ osrmClient: roads.client, simulatorOptions: { datasetsDir } });
  world = createTripWorld(system);
});
afterAll(async () => {
  await system?.stop();
  rmSync(datasetsDir, { recursive: true, force: true });
});

/*
 * The simulator works on simulated data only. These tests build a school, buses and routes in the simulation
 * database through the API, as the office would there.
 */
beforeEach(async () => {
  await system.accounts.simulator.close();
  await system.clear();
  system.accounts.trips.forgetPlans();
  const office = await system.addUser('transport_admin', {}, { models: system.simulation.models });
  admin = await system.loginAs(office, 'simulation');
  // Only a Super Admin registers a school.
  const owner = await system.addUser('super_admin', {}, { models: system.simulation.models });
  school = (
    await (
      await system.loginAs(owner, 'simulation')
    ).send('post', '/schools', {
      ...{
        code: 'SIM',
        name: 'Sim School',
        address: 'Road',
        location: system.city.center,
        openingTime: '00:00',
        closingTime: '23:59',
      },
      ...{
        morningArrival: '23:58',
        eveningDeparture: '23:59',
        operatingDays: [0, 1, 2, 3, 4, 5, 6],
        classes: ['5'],
        sections: ['A'],
      },
    })
  ).body.id;
  stops = [];
  for (const [index, meters] of [400, 800, 1200].entries())
    stops.push(
      (
        await admin.send('post', '/stops', {
          ...{ name: `Stop ${index}`, schoolId: school, allowDuplicate: true },
          location: [system.city.center[0], system.city.center[1] + meters / 111_195],
        })
      ).body.id,
    );
});

const code = (response) => response.body.error?.code;
async function simulatedRoute(name, inMinutes) {
  const user = await system.addUser('driver', {}, { models: system.simulation.models });
  const driverId = String((await system.simulation.models.Driver.findOne({ userId: user.id }))._id);
  const busId = (
    await admin.send('post', '/buses', {
      ...{ code: `B-${name}`, name: `Bus ${name}`, registrationNumber: `TN-01-${name}`, capacity: 30, schoolId: school },
      ...{ insuranceExpiry: '2040-01-01', fitnessExpiry: '2040-01-01', registrationExpiry: '2040-01-01' },
    })
  ).body.id;
  return world.route(admin, { schoolId: school, stops, name, inMinutes, driver: { driverId, user }, busId });
}
/** The same service as the API, but faster than the API allows, so that a test does not wait for minutes. */
const actorOf = (browser) => system.accounts.auth.authenticate(browser.state.token);
const run = async (id) => (await admin.send('get', `/simulations/${id}`)).body;

describe('a live run', () => {
  it(
    'drives the trips through the checks of the API, on its own clock, until they are completed',
    { timeout: 120_000 },
    async () => {
      await simulatedRoute('One', 30);
      await simulatedRoute('Two', 35);
      // The first sending fails, like a phone without network. The same positions must come again.
      const tracking = system.accounts.tracking;
      const receive = tracking.receive;
      const sendings = [];
      tracking.receive = async (...args) => {
        sendings.push(args[2].points.map((point) => point.eventId));
        if (sendings.length === 1) throw new Error('No network (test)');
        return receive.apply(tracking, args);
      };
      onTestFinished(() => (tracking.receive = receive));
      const started = {
        body: await system.accounts.simulator.start(await actorOf(admin), {
          direction: 'morning',
          buses: 2,
          speed: 60,
          seed: 3,
          scenario: 'faults',
        }),
      };
      expect([started.body.buses.length, started.body.status]).toEqual([2, 'running']);
      const done = await eventually(async () => {
        const current = await run(started.body.id);
        return current.status === 'completed' && current;
      }, 110_000);
      const trips = await system.simulation.models.Trip.find({ simulationRunId: done.id }).lean();
      expect(trips.map((trip) => trip.status)).toEqual(['completed', 'completed']);
      expect(done.counters.failedRequests).toBe(1);
      expect(sendings[1]).toEqual(sendings[0]);
      // Positions are counted when the server answered, so the failed sending is not counted.
      const delivered = sendings.slice(1).reduce((sum, ids) => sum + ids.length, 0);
      expect(done.counters.positionsSent).toBe(delivered);
      // The trips ran in the simulated morning, not at the real time of the test.
      for (const trip of trips) expect(Math.abs(trip.actualStart - trip.plannedStart)).toBeLessThan(15 * 60_000);
      const kinds = new Set(done.events.map((event) => event.kind));
      for (const kind of ['started', 'trip_started', 'trip_completed', 'run_completed']) expect(kinds).toContain(kind);
      expect(done.counters.positionsSent).toBeGreaterThan(20);
      expect(done.counters.accepted).toBeGreaterThan(10);
      // Faults were sent on purpose, and the checks of the API answered them.
      expect(Object.keys(done.counters).some((key) => ['duplicate', 'late', 'IMPOSSIBLE_MOVEMENT'].includes(key))).toBe(true);
      const stored = await system.simulation.models.GpsPoint.countDocuments();
      expect(stored).toBeGreaterThan(10);
      const audit = await system.simulation.models.AuditLog.findOne({ action: 'trip.started' }).lean();
      expect(audit.requestId).toBe(`simulation-${done.id}`);
      expect(await system.models.Trip.countDocuments()).toBe(0);
    },
  );

  it('pauses, goes faster, and stops: running trips end, waiting ones go back to the plan', { timeout: 60_000 }, async () => {
    // The run starts 5 minutes before the early trip, so about 25 minutes ahead of the real time. The late trip
    // may be made ready from 60 minutes before its start: on the clock of the run that is now, in reality not yet.
    // Routes end at 23:58 in Kolkata (helpers/trips.js). With less than 80 minutes of the day left, both routes would
    // start at 23:58 and the late trip would not be late (CI on 26 Dec 2026 at 23:29). Then this test's clock is put
    // 3 hours back: Date only, still advancing in real time, so the timers and the database work as before.
    if (secondsNow() + 80 * 60 > 86_400 - 120) {
      vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
      vi.setSystemTime(Date.now() - 3 * 3600 * 1000);
      onTestFinished(() => vi.useRealTimers());
    }
    await simulatedRoute('Early', 30);
    await simulatedRoute('Late', 78);
    const { body } = await admin.send('post', '/simulations', {
      direction: 'morning',
      buses: 2,
      speed: 1,
      seed: 1,
      scenario: 'normal',
    });
    expect(code(await admin.send('post', '/simulations', { direction: 'evening', buses: 1, speed: 1 }))).toBe('RUN_ACTIVE');
    const paused = (await admin.send('post', `/simulations/${body.id}/pause`)).body;
    expect([paused.status, paused.clock.paused]).toEqual(['paused', true]);
    const pausedTrips = await system.simulation.models.Trip.find({ simulationRunId: body.id }).lean();
    expect(pausedTrips.map((trip) => [trip.status, trip.clock.paused])).toEqual([
      ['ready', true],
      ['ready', true],
    ]);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect((await run(body.id)).simulatedNow).toBe(paused.simulatedNow);
    const faster = (await admin.send('post', `/simulations/${body.id}/resume`)).body;
    expect((await admin.send('put', `/simulations/${body.id}/speed`, { speed: 10 })).body.clock.speed).toBe(10);
    await system.accounts.simulator.setSpeed(await actorOf(admin), body.id, { speed: 60 });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(Date.parse((await run(body.id)).simulatedNow) - Date.parse(faster.simulatedNow)).toBeGreaterThan(7000);
    await eventually(async () => (await system.simulation.models.Trip.countDocuments({ status: 'in_progress' })) === 1, 20_000);
    const stopped = (await admin.send('post', `/simulations/${body.id}/stop`)).body;
    expect(stopped.status).toBe('stopped');
    // A run that has ended stands still at the moment it ended.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect((await run(body.id)).simulatedNow).toBe(stopped.simulatedNow);
    const trips = await system.simulation.models.Trip.find({}).sort({ plannedStart: 1 }).lean();
    // The early trip starts before the late one: with equal times the order below would be chance.
    expect(trips[0].plannedStart.getTime()).toBeLessThan(trips[1].plannedStart.getTime());
    expect(trips.map((trip) => [trip.status, trip.clock, trip.simulationRunId && 'run'])).toEqual([
      ['completed', expect.any(Object), 'run'],
      ['scheduled', null, null],
    ]);
    expect(code(await admin.send('post', `/simulations/${body.id}/resume`))).toBe('RUN_OVER');
  });

  it('works only with simulated data, and only for those allowed to run it', async () => {
    const real = await system.loginAs(await system.addUser('transport_admin'));
    expect(code(await real.send('post', '/simulations', { direction: 'morning', buses: 1, speed: 1 }))).toBe('SIMULATION_ONLY');
    const staff = await system.addUser('transport_staff', { grants: ['trips.manage'] }, { models: system.simulation.models });
    const clerk = await system.loginAs(staff, 'simulation');
    expect((await clerk.send('get', '/simulations')).status).toBe(403);
    expect(code(await admin.send('post', '/simulations', { direction: 'morning', buses: 1, speed: 11 }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(code(await admin.send('post', '/simulations', { direction: 'morning', buses: 1, speed: 1 }))).toBe('NO_TRIPS');
  });

  it('ends what a run left behind after a restart', async () => {
    await simulatedRoute('Left', 10);
    const { body } = await admin.send('post', '/simulations', { direction: 'morning', buses: 1, speed: 1, seed: 1 });
    // As if the server had stopped: the run is dropped without being ended, as a crash would leave it.
    system.accounts.simulator.forget(body.id);
    expect((await admin.send('get', '/simulations')).body.items[0]).toMatchObject({ id: body.id, status: 'interrupted' });
    const trip = await system.simulation.models.Trip.findOne({}).lean();
    expect(['completed', 'scheduled']).toContain(trip.status);
  });
});

describe('datasets', () => {
  it.skipIf(!routesOf('coimbatore'))('are written to files, once for the same settings', { timeout: 60_000 }, async () => {
    const settings = { seed: 5, days: 1, firstDate: '2026-10-05', scenario: 'normal', cities: ['coimbatore'] };
    const { body, status } = await admin.send('post', '/simulations/datasets', settings);
    expect([status, body.type, body.dataset.name]).toEqual([202, 'dataset', 'sim-coimbatore-s5-2026-10-05-1d-normal']);
    const done = await eventually(async () => {
      const current = await run(body.id);
      return current.status !== 'running' && current;
    }, 50_000);
    expect(done.status).toBe('completed');
    expect(done.dataset.counts.trips).toBe(32);
    expect(done.dataset.validation.passed).toBe(false);
    expect(code(await admin.send('post', '/simulations/datasets', settings))).toBe('DATASET_EXISTS');
  });
});
