import { randomUUID } from 'node:crypto';
import { apiOf, DEMO_PASSWORD, expect, expectGoodLayout, expectHeading, inDays, login, PEOPLE, test } from './helpers.js';
import { prepareTrip, shifted } from './trip.js';

/** A running trip with one or two children of one parent on it, and a stranger's child at another stop. */
async function prepareFamily(request, info, { children = 1 } = {}) {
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
  return { ...world, own, neighbour, parentEmail, parentId: created.user.id, driver, send, start };
}
const head = (page) => page.getByRole('region', { name: 'Morning transport' }).first();

test('a parent follows the bus from before the start until the trip ends', async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const { parentEmail, driver, send, start, trip, stops, neighbour, name } = await prepareFamily(request, info);
  const heard = [];
  page.on('response', async (response) => {
    if (/\/api\/v1\/(parent|me)/.test(response.url())) heard.push(await response.text().catch(() => ''));
  });
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => heard.push(String(payload))));
  await login(page, parentEmail, { path: '/track' });
  await expectHeading(page, 'Live tracking');
  await expect(head(page).getByText('Scheduled', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/The bus is shown only while the trip runs/)).toBeVisible();

  // Everything from here on arrives by itself.
  await start();
  await send();
  await expect(head(page).getByText(/Pickup in about/)).toBeVisible({ timeout: 10_000 });
  await expect(head(page).getByText(/On time|Approaching/)).toBeVisible();
  const map = page.getByRole('region', { name: 'Map of your bus' });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible();
  const details = page.getByRole('region', { name: 'Morning details' });
  await expect(details).toContainText('Stops before yours');
  await expect(details).toContainText(/Last GPS update\s*\d+ s ago/);
  await expectGoodLayout(page);
  const before = await map.getAttribute('data-position-at');
  await page.waitForTimeout(1500);
  await send();
  await expect.poll(() => map.getAttribute('data-position-at')).not.toBe(before);

  await driver('POST', `/trips/${trip.id}/points/1/arrive`);
  await expect(head(page).getByText('Arrived at stop')).toBeVisible();
  await driver('POST', `/trips/${trip.id}/points/1/depart`);
  await expect(head(page).getByText(/Arrival at school in about/)).toBeVisible();
  await driver('POST', `/trips/${trip.id}/complete`, {});
  await expect(head(page).getByText('Trip completed')).toBeVisible();
  await expect(map.getByTitle(/^Your bus/)).toHaveCount(0);

  // Nothing of other children or stops ever reached this browser.
  const all = heard.join('\n');
  expect(all).toContain(stops[1].name);
  for (const secret of [stops[0].name, stops[0].id, neighbour.name, neighbour.id, String(stops[0].location[1])])
    expect(all).not.toContain(secret);

  await page.goto('/#/history');
  await expect(page.getByRole('listitem').filter({ hasText: 'Completed' })).toContainText('bus arrived');
  await expectGoodLayout(page);
  expect(name).toContain('E2E');
});

test('an old position is shown as old, and a lost connection is explained', async ({ page, context, request }, info) => {
  test.setTimeout(120_000);
  const { parentEmail, send, start } = await prepareFamily(request, info);
  await start();
  await send();
  await login(page, parentEmail, { path: '/track' });
  const map = page.getByRole('region', { name: 'Map of your bus' });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible();
  // The bus sends nothing more: the screen notices by itself.
  await expect(map.getByTitle('Your bus, old position, not live')).toBeVisible({ timeout: 75_000 });
  await expect(head(page).getByText('Offline')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/No live connection/)).toBeVisible({ timeout: 40_000 });
  await context.setOffline(false);
  await expect(page.getByText(/No live connection/)).toBeHidden({ timeout: 30_000 });
});

test('two children share one bus, and switching between them is easy', async ({ page, request }, info) => {
  const { parentEmail, own, send, start } = await prepareFamily(request, info, { children: 2 });
  await start();
  await login(page, parentEmail);
  for (const child of own) await expect(page.getByRole('heading', { name: child.name })).toBeVisible();
  await page
    .getByRole('navigation', { name: info.project.name === 'mobile' ? 'Quick menu' : 'Main' })
    .getByRole('link', { name: /Live/ })
    .click();
  await send();
  const map = page.getByRole('region', { name: 'Map of your bus' });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible();
  await page.getByRole('radio', { name: own[1].name }).check({ force: true });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible();
  await expectGoodLayout(page);
});

test('a deactivated parent is logged out, and nothing stays in the browser', async ({ page, request }, info) => {
  const { parentEmail, parentId, send, start } = await prepareFamily(request, info);
  await start();
  await send();
  await login(page, parentEmail, { path: '/track' });
  await expect(page.getByRole('region', { name: 'Map of your bus' }).getByTitle('Your bus, current position')).toBeVisible();
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  await superAdmin('POST', `/users/${parentId}/deactivate`, { reason: 'E2E' });
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible({ timeout: 15_000 });
  const kept = await page.evaluate(async () => ({
    storage: JSON.stringify({ ...localStorage, ...sessionStorage }),
    caches: (await caches.keys()).length,
  }));
  expect(kept.storage).not.toMatch(/location|E2E|\d{2}\.\d{4}/);
  expect(kept.caches).toBe(0);
});

test('the other pages of a parent explain the planned transport', async ({ page }) => {
  await login(page, PEOPLE.parent, { path: '/children' });
  await expectHeading(page, 'My children');
  await expect(page.getByRole('region', { name: 'Morning pickup' }).first()).toBeVisible();
  await expectGoodLayout(page);
  await page.goto('/#/schedule');
  await expectHeading(page, 'Transport schedule');
  await expect(page.getByRole('heading', { level: 2, name: /Sunday/ })).toBeVisible();
  await expectGoodLayout(page);
  await page.goto('/#/preferences');
  await expect(page.getByText('Messages are not sent yet. Until then')).toBeVisible();
  await expectGoodLayout(page);
});
