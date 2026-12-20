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
 */
export async function prepareTrip(request, info) {
  const id = unique(info);
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const api = await apiOf(request, PEOPLE.admin);
  const location = shifted(city.demoSchool.location, 300);
  const school = await superAdmin('POST', '/schools', {
    ...{ code: `E2E-${id}`.slice(0, 20), name: `E2E ${id} School`, address: 'Test road' },
    ...{ location, openingTime: '00:00', closingTime: '23:59', morningArrival: '23:58' },
    ...{ eveningDeparture: '23:59', operatingDays: EVERY_DAY, classes: ['5'], sections: ['A'] },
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
  const route = await api('POST', '/routes', { schoolId: school.id, name: `E2E ${id}`, direction: 'morning' });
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
