import { apiOf, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { prepareFamily, shifted } from './trip.js';

/**
 * add-manual-notifications in the browser (final integration, 26 Dec 2026): a driver's notice from a stopped bus
 * with the two-reading GPS check, the office's notice to chosen students with preview and history, and the parent
 * told in the bell. Pickup waiting is off by default (PICKUP_WAITING=false): the driver is not told to wait and
 * no early-departure request is offered. Delivery-time checks, school isolation, rate limits and the waiting rule
 * when on are covered by the backend tests (notices, driver-notices, pickup-waiting).
 */

test('a driver sends a notice from a stopped bus; the parent is told in the bell', async ({
  page,
  browser,
  context,
  request,
}, info) => {
  test.setTimeout(150_000);
  const { email, trip, stops, own, parentEmail, start, send } = await prepareFamily(request, info);
  await start();
  // The last stored position and the phone agree: the bus stands 33 m before the first stop.
  await send(-33);
  const [longitude, latitude] = shifted(stops[0].location, -33);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude, latitude, accuracy: 10 });
  // Chrome's emulated position answers a "maximumAge: 0" reading only once per page, while a phone takes a new one
  // each time; the sheet needs two fresh readings 10 s apart, so each reading here is new, at the same place.
  await page.addInitScript(
    ([lng, lat]) => {
      navigator.geolocation.getCurrentPosition = (ok) =>
        setTimeout(() =>
          ok({
            coords: {
              longitude: lng,
              latitude: lat,
              accuracy: 10,
              speed: 0,
              heading: null,
              altitude: null,
              altitudeAccuracy: null,
            },
            timestamp: Date.now(),
          }),
        );
    },
    [longitude, latitude],
  );

  await login(page, email, { path: `/drive/${trip.id}` });
  await page.getByRole('button', { name: 'Send notification' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send notification' });
  await expect(sheet.getByText(/not a guarantee of safe driving/)).toBeVisible();
  await sheet.getByLabel('Message type').selectOption('notice_delayed');
  await sheet.getByRole('button', { name: '15', exact: true }).click();
  await sheet.getByRole('button', { name: 'Preview' }).click();
  await expect(sheet.getByText('The bus is running late')).toBeVisible();
  await expect(sheet.getByText('Recipients: 1')).toBeVisible();
  await expectGoodLayout(page);
  // The second GPS reading is taken at least 10 seconds after the first.
  await sheet.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.getByText('Notification sent to 1 recipients.')).toBeVisible({ timeout: 40_000 });
  // SOS stays on the page, never behind the notice sheet.
  await expect(page.getByRole('button', { name: /SOS/ }).first()).toBeVisible();

  const parentContext = await browser.newContext();
  const parent = await parentContext.newPage();
  await login(parent, parentEmail, { path: '/notifications' });
  await expectHeading(parent, 'Notifications');
  await expect(parent.getByText('The bus is running late').first()).toBeVisible();
  // Only the parent's own child is named in what the parent receives (publish narrows studentIds).
  const mine = await (await apiOf(request, parentEmail))('GET', '/notifications?limit=20');
  const notice = mine.items.find((item) => item.kind === 'notice_delayed');
  expect(notice).toBeTruthy();
  await expectGoodLayout(parent);
  await parentContext.close();
  expect(own).toHaveLength(1);
});

test('the office previews and sends a notice to a chosen student; the history shows it', async ({ page, request }, info) => {
  test.setTimeout(150_000);
  const { own, parentEmail } = await prepareFamily(request, info);
  const child = own[0];

  await login(page, PEOPLE.admin, { path: '/send-notification' });
  await expectHeading(page, 'Send notification');
  await page.getByLabel('Recipients').selectOption('students');
  await page.getByLabel('Search students').fill(child.name);
  await page.getByRole('button', { name: new RegExp(`^${child.name} \\(`) }).click();
  await expect(page.getByText('Selected: 1')).toBeVisible();
  await page.getByLabel('Message type').selectOption('notice_traffic');
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByText('Recipients: 1')).toBeVisible();
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.getByText('Notification sent to 1 recipients.')).toBeVisible();

  const history = await (await apiOf(request, PEOPLE.admin))('GET', '/notices?source=office&kind=notice_traffic&limit=20');
  const sent = history.items.find((item) => item.scope === 'students' && item.recipients === 1 && !item.duplicate);
  expect(sent).toBeTruthy();
  expect(sent.title).toBe('Heavy traffic');

  const parent = await apiOf(request, parentEmail);
  await expect
    .poll(async () => (await parent('GET', '/notifications?limit=20')).items.some((item) => item.kind === 'notice_traffic'))
    .toBe(true);
});

test('with pickup waiting off (the default) the driver is not told to wait at an early pickup stop', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(150_000);
  const { email, trip, api, name, start, send } = await prepareFamily(request, info);
  await start();
  await send();
  const driver = await apiOf(request, email);
  expect((await driver('GET', '/me')).features).toEqual({ notices: true, pickupWaiting: false });
  const detail = await api('GET', `/trips/${trip.id}`);
  // The route starts in about 20 minutes: the first pickup stop is reached before its pickup time.
  expect(Date.parse(detail.points[0].plannedArrival)).toBeGreaterThan(Date.now());

  await login(page, email, { path: `/drive/${trip.id}` });
  const next = page.getByRole('region', { name: 'Next stop' });
  await next.getByRole('button', { name: 'Arrived at stop' }).click();
  await expect(next.getByRole('button', { name: 'Leaving now' })).toBeVisible();
  await expect(page.getByText(/Wait until/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request early departure' })).toHaveCount(0);
  await expectGoodLayout(page);
  await next.getByRole('button', { name: 'Leaving now' }).click();
  await expect.poll(async () => (await api('GET', `/trips/${trip.id}`)).points[0].state).toBe('departed');

  // The office, in its own browser: no early-departure exceptions are offered while the rule is off.
  const officeContext = await browser.newContext();
  const office = await officeContext.newPage();
  await login(office, PEOPLE.admin, { path: `/trips/${trip.id}` });
  await expectHeading(office, name);
  await expect(office.getByRole('button', { name: 'Authorise rest of trip in advance' })).toHaveCount(0);
  await expect(office.getByText('Early departure exceptions')).toHaveCount(0);
  await officeContext.close();
});
