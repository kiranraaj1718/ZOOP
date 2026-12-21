import { randomUUID } from 'node:crypto';
import { apiOf, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { prepareTrip, shifted } from './trip.js';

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
test('a delayed trip separates a GPS-inferred contributor from the driver report', async ({ page, request }, info) => {
  const { email, trip, stops } = await prepareTrip(request, info);
  const driver = await apiOf(request, email);
  await driver('POST', `/trips/${trip.id}/ready`);
  await driver('POST', `/trips/${trip.id}/start`);
  try {
    await driver('POST', `/trips/${trip.id}/positions`, {
      points: [
        {
          eventId: randomUUID(),
          location: shifted(stops[0].location, 3000),
          recordedAt: new Date().toISOString(),
          accuracy: 5,
        },
      ],
    });
    const detail = await driver('POST', `/trips/${trip.id}/delay`, { minutes: 15, reason: 'Bus waiting for a mechanic' });
    expect(detail.inferredDelayCauses).toContain('GPS recorded a departure from the planned route.');
    await login(page, PEOPLE.admin, { path: `/trips/${trip.id}` });
    const possible = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Possible contributors to delay' }) });
    await expect(possible).toContainText('GPS recorded a departure');
    const reported = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Driver reports' }) });
    await expect(reported).toContainText('Bus waiting for a mechanic');
    await expect(reported).not.toContainText('GPS recorded');
  } finally {
    await driver('POST', `/trips/${trip.id}/complete`);
  }
});
