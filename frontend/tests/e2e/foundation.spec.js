import { expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';

test('every service is running', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/status' });
  await expect(page.getByText('Everything is running')).toBeVisible();
  // The cache is optional and may be switched off.
  await expect(page.getByText(/^\s*(Running|Off)\s*$/)).toHaveCount(4);
  await expectGoodLayout(page);
});

test('the map shows the city, the stops and a route along real roads', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/map' });
  const map = page.getByRole('region', { name: /^Map of/ });
  await expect(map).toBeVisible();
  await expect(page.getByRole('main').getByText('Simulated data')).toBeVisible();
  await expect(page.getByText(/1\d\d pickup stops/)).toBeVisible();
  await expect(page.getByText(/Sample route: \d+ stops, [\d.]+ km, about\s+\d+ (min|h)/)).toBeVisible();
  // Only stops can be clicked; the route and the border cannot.
  await expect(map.locator('path.leaflet-interactive')).toHaveCount(160);
  await expect(map.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
  await expectGoodLayout(page);
});

test('the menu works with the keyboard at every screen size', async ({ page }) => {
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Home');
  const open = page.getByRole('button', { name: 'Open menu' });
  if (await open.isVisible()) {
    await open.focus();
    await page.keyboard.press('Enter');
  }
  const link = page.getByRole('link', { name: 'City map' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'City map' })).toBeVisible();
  await expect(page).toHaveTitle(/City map/);
});

test('an unknown address offers a way back', async ({ page }) => {
  await login(page, PEOPLE.parent, { path: '/nowhere' });
  await page.getByRole('button', { name: 'Go to home' }).click();
  await expectHeading(page, 'Home');
});

test('a server that cannot be reached is explained', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/status' });
  await expect(page.getByText('Everything is running')).toBeVisible();
  await page.route('**/api/v1/**', (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('The server cannot be reached');
  await page.unroute('**/api/v1/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Everything is running')).toBeVisible();
});

test('real-time connections are refused before login', async ({ request }) => {
  const opened = await request.get('/socket.io/?EIO=4&transport=polling');
  const { sid } = JSON.parse((await opened.text()).slice(1));
  await request.post(`/socket.io/?EIO=4&transport=polling&sid=${sid}`, { data: '40', headers: { 'Content-Type': 'text/plain' } });
  const answer = await request.get(`/socket.io/?EIO=4&transport=polling&sid=${sid}`);
  expect(await answer.text()).toContain('UNAUTHENTICATED');
});
