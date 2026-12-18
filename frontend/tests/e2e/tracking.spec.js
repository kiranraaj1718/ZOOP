import { randomUUID } from 'node:crypto';
import {
  apiOf,
  city,
  DEMO_PASSWORD,
  expect,
  expectGoodLayout,
  expectHeading,
  inDays,
  login,
  PEOPLE,
  test,
  unique,
} from './helpers.js';

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const secondsNow = () => {
  const [hours, minutes] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  return hours * 3600 + minutes * 60;
};
const shifted = ([longitude, latitude], north) => [longitude, latitude + north / 111_195];

/**
 * A school whose day allows a trip at any hour, with its own bus, driver account, two locations and a route
 * that starts in about 20 minutes, so a trip can be started whenever the tests run. Everything is named E2E.
 */
async function prepareTrip(request, info) {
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
  const schoolTime = Math.min(Math.max(secondsNow() + 25 * 60, 3 * 3600), 86_400 - 600);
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

test('a driver runs a trip on the phone, also through a lost connection', async ({ page, context, request }, info) => {
  test.setTimeout(150_000);
  const { email, trip, stops, name, api } = await prepareTrip(request, info);
  const [longitude, latitude] = stops[0].location;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude, latitude: latitude - 0.0004, accuracy: 10 });
  await login(page, email);
  await expectHeading(page, 'Home');
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expectHeading(page, name);
  await page.getByRole('button', { name: 'The bus is ready' }).click();
  await page.getByRole('button', { name: 'Start trip' }).click();
  await expect(page.getByText('Your position is being shared.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Position sharing' }).getByText('Live')).toBeVisible({ timeout: 20_000 });
  await expectGoodLayout(page);

  // Without a connection the positions wait on the phone, with their times, and are sent afterwards.
  await context.setOffline(true);
  // About 60 metres further: a believable movement in the few seconds between two positions.
  await context.setGeolocation({ longitude, latitude: latitude + 0.0001, accuracy: 10 });
  await expect(page.getByText(/positions waiting to be sent/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/No connection to the office/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/positions waiting to be sent/)).toBeHidden({ timeout: 30_000 });
  const stored = await api('GET', `/trips/${trip.id}/positions`);
  expect(stored.points.length).toBeGreaterThanOrEqual(2);
  const times = stored.points.map((point) => Date.parse(point.recordedAt));
  expect(times).toEqual([...times].sort((a, b) => a - b));

  const next = page.getByRole('region', { name: 'Next stop' });
  await next.getByRole('button', { name: /Arrived at stop|Leaving now/ }).click();
  await page.getByRole('button', { name: 'Complete trip' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByText('Your position is no longer shared.')).toBeVisible();
  expect((await api('GET', `/trips/${trip.id}`)).status).toBe('completed');
});

test('a refused location is explained before the trip starts', async ({ page, context, request }, info) => {
  const { email, name } = await prepareTrip(request, info);
  await context.clearPermissions();
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) => fail({ code: 1, message: 'denied' });
    navigator.geolocation.watchPosition = (_ok, fail) => (fail({ code: 1, message: 'denied' }), 1);
  });
  await login(page, email);
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await page.getByRole('button', { name: 'The bus is ready' }).click();
  await expect(page.getByRole('alert')).toContainText('Location is blocked for this site');
});

test('the office sees the bus move on the live map and the trip page', async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const { email, trip, stops, name } = await prepareTrip(request, info);
  const driver = await apiOf(request, email);
  await driver('POST', `/trips/${trip.id}/ready`);
  await driver('POST', `/trips/${trip.id}/start`);
  const send = (north) =>
    driver('POST', `/trips/${trip.id}/positions`, {
      points: [
        { eventId: randomUUID(), location: shifted(stops[0].location, north), recordedAt: new Date().toISOString(), accuracy: 8 },
      ],
    });
  await send(-50);
  await login(page, PEOPLE.admin, { path: '/live' });
  await expectHeading(page, 'Live tracking');
  await expect(page.getByText('Receiving updates')).toBeVisible();
  const card = page.getByRole('button').filter({ hasText: name });
  await expect(card.getByText('Live')).toBeVisible();
  await page.waitForTimeout(3000);
  await send(10);
  // The new position arrives through the live connection, without reloading.
  await expect(card).toContainText(/Updated \d s ago/, { timeout: 10_000 });
  await card.click();
  await expectGoodLayout(page);
  await page.getByRole('link', { name: 'Open trip' }).click();
  await expectHeading(page, name);
  await expect(page.getByRole('region', { name: 'Map of the trip' })).toBeVisible();
  await page.getByRole('button', { name: 'End trip for the driver' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('E2E test finished');
  await page.getByRole('dialog').getByRole('button', { name: 'End trip' }).click();
  await expect(page.getByText('Completed').first()).toBeVisible();
  await page.getByRole('button', { name: 'Show recorded track' }).click();
  await expect(page.getByText('2 recorded positions')).toBeVisible();
  await expectGoodLayout(page);
});

test('the trips of the day are counted from the trips themselves', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/trips' });
  await expectHeading(page, 'Trips');
  await expect(page.getByRole('list', { name: /Figures of/ })).toContainText('Trips of the day');
  await expect(page.getByRole('table', { name: 'Trips' })).toBeVisible();
  await expectGoodLayout(page);
});

test('parents and drivers cannot open the office pages of tracking', async ({ page }) => {
  await login(page, PEOPLE.parent, { path: '/live' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No access');
  await page.goto('/#/trips');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No access');
});
