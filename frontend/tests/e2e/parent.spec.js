import { apiOf, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { prepareFamily } from './trip.js';

/**
 * The first map of a page loads the map code on demand. Measured on 24 Dec 2026: 1.5 to 2.6 s (28 runs, 4 parallel
 * workers), but once over 5 s early in a cold full run. The product is not at fault; the first marker gets 15 s.
 */
const MAP_READY_MS = 15_000;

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
  await expect(map.getByTitle('Your bus, current position')).toBeVisible({ timeout: MAP_READY_MS });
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
  await expect(map.getByTitle('Your bus, current position')).toBeVisible({ timeout: MAP_READY_MS });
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
  await expect(map.getByTitle('Your bus, current position')).toBeVisible({ timeout: MAP_READY_MS });
  await page.getByRole('radio', { name: own[1].name }).check({ force: true });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible({ timeout: MAP_READY_MS });
  await expectGoodLayout(page);
});

test('a deactivated parent is logged out, and nothing stays in the browser', async ({ page, request }, info) => {
  const { parentEmail, parentId, send, start } = await prepareFamily(request, info);
  await start();
  await send();
  await login(page, parentEmail, { path: '/track' });
  await expect(page.getByRole('region', { name: 'Map of your bus' }).getByTitle('Your bus, current position')).toBeVisible({
    timeout: MAP_READY_MS,
  });
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  await superAdmin('POST', `/users/${parentId}/deactivate`, { reason: 'E2E' });
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible({ timeout: 15_000 });
  const kept = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls = [];
    for (const name of names) for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    return { storage: JSON.stringify({ ...localStorage, ...sessionStorage }), names, urls };
  });
  expect(kept.storage).not.toMatch(/location|E2E|\d{2}\.\d{4}/);
  // The production build keeps the application files for offline start (docs/17), never answers of the server or
  // map tiles. The development server has no service worker, so there are no caches at all.
  expect(kept.names.filter((name) => !['bell-shell-v1', 'bell-assets-v1'].includes(name))).toEqual([]);
  expect(kept.urls.filter((url) => /\/api\/|socket\.io|tile\.openstreetmap/.test(url))).toEqual([]);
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
  await expect(page.getByText('You are told about your own children only:')).toBeVisible();
  await expectGoodLayout(page);
});

test('a new privacy notice is read once before the app opens, and the office sees who accepted it', async ({
  page,
  browser,
  request,
}, info) => {
  const family = await prepareFamily(request, info);
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  await superAdmin('POST', `/schools/${family.school.id}/privacy-notices`, {
    title: `E2E ${family.id} transport data notice`,
    text: 'The school records where the bus is and when your child boards and leaves it, to keep children safe.',
  });
  await login(page, family.parentEmail);
  await expectHeading(page, 'Please read the privacy notice');
  await expect(page.getByRole('heading', { level: 2, name: `E2E ${family.id} transport data notice` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Ask to delete the data of ${family.own[0].name}` })).toBeVisible();
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'I have read this notice' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Please read the privacy notice' })).toBeHidden();
  await expect(page.getByRole('navigation').first()).toBeVisible();

  // The next login does not ask again.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Please read the privacy notice' })).toBeHidden();

  const other = await browser.newContext();
  const office = await other.newPage();
  await login(office, PEOPLE.superAdmin, { path: `/schools/${family.school.id}` });
  const card = office.locator('section').filter({ has: office.getByRole('heading', { name: 'Privacy notice for parents' }) });
  await expect(card.getByText(/Version 1: E2E .* transport data notice/)).toBeVisible();
  await expect(card.getByText(/accepted by\s+1\s+parent\b/)).toBeVisible();
  await other.close();
});

test('parent settings show a simple status card and keep second contact save', async ({ page, request }, info) => {
  const { parentEmail } = await prepareFamily(request, info);
  await login(page, parentEmail, { path: '/preferences' });
  await expect(page.getByText('In-app notifications: always on')).toBeVisible();
  await expect(page.getByText('Phone notifications on this device')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Phone messages' })).toHaveCount(0);
  await expect(page.getByText(/Quiet hours/)).toHaveCount(0);
  await expect(page.getByText(/coming soon/i)).toHaveCount(0);
  await page.getByLabel('Second contact (optional)', { exact: true }).fill('Aunt Meena');
  await page.getByLabel('Phone of second contact (optional)').fill('+91 98000 12345');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your second contact is saved.')).toBeVisible();
  await expectGoodLayout(page);
  await page.reload();
  await expect(page.getByLabel('Second contact (optional)', { exact: true })).toHaveValue('Aunt Meena');
  await expect(page.getByLabel('Phone of second contact (optional)')).toHaveValue('+91 98000 12345');
});
