import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestSystem } from '../helpers/accounts.js';
import { fakeRoads } from '../helpers/roads.js';
import { eventually } from '../helpers/trips.js';

let system;
let roads;
let admin;
let parentClient;

const northCoord = (metersNorth) => [system.city.center[0], system.city.center[1] + metersNorth / 111_195];

async function setupSimulatedCorridor() {
  const { models } = system.simulation;
  const adminUser = await system.addUser('transport_admin', {}, { models });
  admin = await system.loginAs(adminUser, 'simulation');

  const school = await models.School.create({
    code: 'SIM-SCH-1',
    name: 'Coimbatore Sim School',
    address: 'Avinashi Road',
    city: system.city.key,
    timeZone: 'Asia/Kolkata',
    location: { coordinates: northCoord(12000) },
    openingTime: '08:30',
    closingTime: '15:30',
    morningArrival: '23:59',
    eveningDeparture: '00:00',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    classes: ['1', '5', '10'],
    sections: ['A', 'B'],
  });
  const stop1 = await models.Stop.create({
    code: 'SIM-S1',
    name: 'Peelamedu Stop',
    city: system.city.key,
    schoolId: school._id,
    location: { coordinates: northCoord(0) },
    morning: true,
    evening: true,
    geofenceRadius: 100,
  });
  const stop2 = await models.Stop.create({
    code: 'SIM-S2',
    name: 'Hopes College Stop',
    city: system.city.key,
    schoolId: school._id,
    location: { coordinates: northCoord(3000) },
    morning: true,
    evening: true,
    geofenceRadius: 100,
  });
  const stop3 = await models.Stop.create({
    code: 'SIM-S3',
    name: 'SITRA Airport Stop',
    city: system.city.key,
    schoolId: school._id,
    location: { coordinates: northCoord(9000) },
    morning: true,
    evening: true,
    geofenceRadius: 100,
  });
  const bus = await models.Bus.create({
    code: 'SIM-BUS-1',
    name: 'Sim Bus 1',
    registrationNumber: 'TN-38-SIM-101',
    schoolId: school._id,
    capacity: 40,
    vehicleType: 'bus',
    fuelType: 'diesel',
    insuranceExpiry: '2040-01-01',
    fitnessExpiry: '2040-01-01',
    registrationExpiry: '2040-01-01',
  });
  const driverUser = await system.addUser('driver', {}, { models });
  const driver = await models.Driver.findOne({ userId: driverUser.id }).lean();

  const student = await system.addStudent('Sim Student', models, {
    schoolId: school._id,
    morning: { enabled: true, stopId: stop2._id },
    evening: { enabled: true, stopId: stop2._id },
  });
  const studentLate = await system.addStudent('Sim Late Student', models, {
    schoolId: school._id,
    morning: { enabled: true, stopId: stop3._id },
    evening: { enabled: true, stopId: stop3._id },
  });
  const parentUser = await system.addUser('parent', {}, { models, children: [student, studentLate] });
  parentClient = await system.loginAs(parentUser, 'simulation');

  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
  const created = await admin.send('post', '/routes', {
    schoolId: String(school._id),
    name: 'Coimbatore North',
    direction: 'morning',
  });
  const [hours, minutes, seconds] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  const schoolTime = Math.min(hours * 3600 + minutes * 60 + seconds + 40 * 60, 86_200);
  await admin.send('put', `/routes/${created.body.id}/draft`, {
    version: created.body.draft.version,
    busId: String(bus._id),
    driverId: String(driver._id),
    schoolTime: Math.round(schoolTime / 60) * 60,
    bufferPercent: 25,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    effectiveFrom: today,
    stops: [
      { stopId: String(stop1._id), dwellSeconds: 30 },
      { stopId: String(stop2._id), dwellSeconds: 30 },
      { stopId: String(stop3._id), dwellSeconds: 30 },
    ],
  });
  const check = await admin.send('get', `/routes/${created.body.id}/draft/check`);
  const published = await admin.send('post', `/routes/${created.body.id}/draft/publish`, {
    version: check.body.version,
    fingerprint: check.body.fingerprint,
  });
  await admin.send('post', '/allocations', {
    items: [
      { studentId: student, direction: 'morning', routeId: published.body.id, stopId: String(stop2._id) },
      { studentId: studentLate, direction: 'morning', routeId: published.body.id, stopId: String(stop3._id) },
    ],
    from: today,
  });

  return { schoolId: String(school._id) };
}

beforeAll(async () => {
  roads = fakeRoads();
  system = await startTestSystem({ osrmClient: roads.client });
});

afterAll(async () => {
  await system?.stop();
});

beforeEach(async () => {
  await system.clear();
});

describe('live simulator demonstration scenarios', () => {
  it('produces real tracking, ETA and notifications for all 7 scenarios', { timeout: 60_000 }, async () => {
    const { schoolId } = await setupSimulatedCorridor();
    const { body: listBefore } = await admin.send('get', '/simulations');
    expect(listBefore.liveScenarios).toHaveLength(7);

    const start = await admin.send('post', '/simulations', {
      direction: 'morning',
      buses: 1,
      speed: 10,
      seed: 7,
      scenario: 'normal',
      schoolId,
    });
    expect(start.status).toBe(201);
    const runId = start.body.id;
    const tripId = start.body.tripIds[0];
    const actor = {
      id: '0'.repeat(24),
      name: 'Test Admin',
      environment: system.simulation,
      models: system.simulation.models,
      permissions: new Set(['simulator.manage']),
    };

    // 1. Route deviation -> offRoute tracking + route_deviation notification, then merges back.
    const dev = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'route_deviation', tripId });
    expect(dev.status).toBe(200);
    expect(dev.body.buses[0].scenario).toBe('route_deviation');
    await system.accounts.simulator.setSpeed(actor, runId, { speed: 60 });

    await eventually(async () => (await admin.send('get', `/trips/${tripId}`)).body.tracking?.offRoute === true, 10_000);
    await eventually(
      async () => (await admin.send('get', '/notifications')).body.items.some((item) => item.kind === 'route_deviation'),
      10_000,
    );
    await eventually(async () => (await admin.send('get', `/trips/${tripId}`)).body.tracking?.offRoute === false, 15_000);

    // 2. GPS signal interruption -> gps_lost state -> reconnects back to live.
    const gpsOff = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'gps_interruption', tripId });
    expect(gpsOff.status).toBe(200);
    expect(gpsOff.body.counters.contactWithoutGps).toBeGreaterThanOrEqual(1);
    await eventually(async () => (await admin.send('get', `/trips/${tripId}`)).body.tracking?.state === 'gps_lost', 10_000);
    await eventually(
      async () =>
        (await admin.send('get', `/simulations/${runId}`)).body.events.some((event) => event.kind === 'gps_reconnected'),
      15_000,
    );

    // 3. Breakdown -> interrupted -> 4. Normal trip resumes cleanly.
    const broken = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'breakdown', tripId });
    expect(broken.status).toBe(200);
    expect(broken.body.counters.breakdowns).toBeGreaterThanOrEqual(1);
    expect((await admin.send('get', `/trips/${tripId}`)).body.status).toBe('interrupted');

    const resumed = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'normal_trip', tripId });
    expect(resumed.status).toBe(200);
    expect((await admin.send('get', `/trips/${tripId}`)).body.status).toBe('in_progress');

    // 5. Missed student stop on Hopes College Stop -> stop marked passed + stop_missed notifications.
    const missed = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'missed_stop', tripId });
    expect(missed.status).toBe(200);
    await eventually(async () => (await admin.send('get', `/trips/${tripId}`)).body.points[1]?.state === 'passed', 15_000);
    await eventually(
      async () => (await parentClient.send('get', '/notifications')).body.items.some((item) => item.kind === 'stop_missed'),
      10_000,
    );

    // 6. Heavy traffic delay -> slow speed (<3 m/s) + delayed ETA/parent notification.
    const heavy = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'heavy_traffic', tripId });
    expect(heavy.status).toBe(200);
    await system.accounts.simulator.setSpeed(actor, runId, { speed: 120 });
    await eventually(
      async () => ((await admin.send('get', `/trips/${tripId}`)).body.tracking?.position?.speed ?? 99) < 3,
      10_000,
    );
    await eventually(
      async () => (await parentClient.send('get', '/notifications')).body.items.some((item) => item.kind === 'delayed'),
      20_000,
    );

    // 7. Early arrival -> accelerates on remaining segment and reaches stop3 / school >5 min early.
    const early = await admin.send('post', `/simulations/${runId}/scenario`, { scenario: 'early_arrival', tripId });
    expect(early.status).toBe(200);
    await eventually(
      async () => (await admin.send('get', '/notifications')).body.items.some((item) => item.kind === 'early_arrival'),
      20_000,
    );

    await admin.send('post', `/simulations/${runId}/stop`);
  });
});
