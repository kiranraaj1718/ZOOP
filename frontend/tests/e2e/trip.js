import { randomUUID } from 'node:crypto';
import { apiOf, city, DEMO_PASSWORD, expect, inDays, PEOPLE, unique } from './helpers.js';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const secondsNow = () => {
  const [hours, minutes] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  return hours * 3600 + minutes * 60;
};
export const shifted = ([longitude, latitude], north) => [longitude, latitude + north / 111_195];

/**
 * A school whose day allows a trip at any hour, with its own bus, driver account, two locations and a route
 * that starts in about 20 minutes, so a trip can be started whenever the tests run. Everything is named E2E.
 * An evening route leaves the school in about 25 minutes instead.
 */
export async function prepareTrip(request, info, { direction = 'morning' } = {}) {
  const id = unique(info);
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const api = await apiOf(request, PEOPLE.admin);
  const location = shifted(city.demoSchool.location, 300);
  const school = await superAdmin('POST', '/schools', {
    ...{ code: `E2E-${id}`.slice(0, 20), name: `E2E ${id} School`, address: 'Test road' },
    // An evening bus may not leave before the school's evening departure, which must follow the morning arrival: an
    // evening route's school has both just after midnight, so that its bus can leave at any time of the day.
    ...{ location, openingTime: '00:00', closingTime: '23:59', morningArrival: direction === 'evening' ? '00:00' : '23:58' },
    ...{
      eveningDeparture: direction === 'evening' ? '00:01' : '23:59',
      operatingDays: EVERY_DAY,
      classes: ['5'],
      sections: ['A'],
    },
  });
  const dates = { insuranceExpiry: inDays(400), fitnessExpiry: inDays(400), registrationExpiry: inDays(400) };
  const code = `E2E-${id}`.slice(0, 20);
  const bus = await api('POST', '/buses', {
    code,
    name: `E2E ${id}`,
    registrationNumber: code,
    capacity: 30,
    schoolId: school.id,
    ...dates,
  });
  const email = `e2e-${id}@example.com`.toLowerCase();
  const created = await api('POST', '/drivers', {
    ...{ licenceNumber: `E2E-${id}`, licenceExpiry: inDays(900) },
    account: { email, name: `E2E ${id}`, phone: null },
  });
  const activated = await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: DEMO_PASSWORD },
  });
  expect(activated.ok()).toBe(true);
  const stops = [];
  for (const [index, north] of [800, 1600].entries())
    stops.push(
      await api('POST', '/stops', {
        ...{ name: `E2E ${id} stop ${index + 1}`, location: shifted(location, north), schoolId: school.id },
        allowDuplicate: true,
      }),
    );
  const route = await api('POST', '/routes', { schoolId: school.id, name: `E2E ${id}`, direction });
  // No earliest time: the route starts in about 20 minutes, never before midnight. A floor of 03:00 (until Phase 8.1)
  // made the trip too early to get ready when the tests ran between midnight and about 02:00.
  const schoolTime = Math.min(secondsNow() + 25 * 60, 86_400 - 600);
  const draft = await api('PUT', `/routes/${route.id}/draft`, {
    ...{ version: route.draft.version, busId: bus.id, driverId: created.driver.id, schoolTime: Math.round(schoolTime / 60) * 60 },
    ...{ bufferPercent: 25, operatingDays: EVERY_DAY, effectiveFrom: inDays(0), effectiveTo: null, reason: '' },
    stops: stops.map((stop) => ({ stopId: stop.id, dwellSeconds: 30 })),
  });
  const check = await api('GET', `/routes/${draft.id}/draft/check`);
  await api('POST', `/routes/${draft.id}/draft/publish`, { version: check.version, fingerprint: check.fingerprint });
  const trip = (await api('GET', `/trips?schoolId=${school.id}`)).items[0];
  return { id, api, email, trip, stops, school, name: `E2E ${id}` };
}

/** A running trip with one or two children of one parent on it, and a stranger's child at another stop. */
export async function prepareFamily(request, info, { children = 1 } = {}) {
  const started = Date.now();
  const budget = info.timeout;
  // Preparation gets a ceiling of its own; the steps under test get their budget once it is done (below).
  info.setTimeout(budget + 120_000);
  const world = await prepareTrip(request, info);
  const { api, id, school, stops, trip } = world;
  const own = [];
  for (let number = 1; number <= children; number += 1)
    own.push(
      await api('POST', '/students', {
        ...{
          admissionNumber: `E2E-${id}-${number}`,
          name: `E2E ${id} Child ${number}`,
          class: '5',
          section: 'A',
          schoolId: school.id,
        },
        morning: { enabled: true, stopId: stops[1].id },
      }),
    );
  const neighbour = await api('POST', '/students', {
    ...{ admissionNumber: `E2E-${id}-9`, name: `E2E ${id} Neighbour`, class: '5', section: 'A', schoolId: school.id },
    morning: { enabled: true, stopId: stops[0].id },
  });
  await api('POST', '/allocations', {
    items: [...own, neighbour].map((child) => ({ studentId: child.id, direction: 'morning', routeId: trip.route.id })),
    from: inDays(0),
  });
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const parentEmail = `e2e-p-${id}@example.com`.toLowerCase();
  const created = await superAdmin('POST', '/users', {
    ...{ email: parentEmail, name: `E2E ${id} Parent`, phone: null, role: 'parent' },
    profile: { type: 'parent', children: own.map((child) => ({ studentId: child.id, relationship: 'mother' })) },
  });
  await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: DEMO_PASSWORD },
  });
  const driver = await apiOf(request, world.email);
  let north = -60;
  const send = (meters = (north += 27)) =>
    driver('POST', `/trips/${trip.id}/positions`, {
      points: [
        {
          eventId: randomUUID(),
          location: shifted(stops[0].location, meters),
          recordedAt: new Date().toISOString(),
          accuracy: 8,
        },
      ],
    });
  const start = async () => {
    await driver('POST', `/trips/${trip.id}/ready`);
    await driver('POST', `/trips/${trip.id}/start`);
  };
  // Preparing a family takes about 20 API calls in a row: well under a second locally, 23 to 30 seconds from this
  // computer to Atlas. That is preparation, not the behaviour under test: it may take up to 2 minutes, and the steps
  // under test then keep the budget they had. The time is written to the output so that it stays visible.
  const preparation = Date.now() - started;
  info.setTimeout(budget + preparation);
  console.log(`Family prepared in ${preparation} ms`);
  return { ...world, own, neighbour, parentEmail, parentId: created.user.id, driver, send, start };
}
