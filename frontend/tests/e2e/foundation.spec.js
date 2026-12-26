import { city, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';

test('every service is running', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/status' });
  await expect(page.getByText('Everything is running')).toBeVisible();
  // The cache is optional and may be switched off.
  await expect(page.getByText(/^\s*(Running|Off)\s*$/)).toHaveCount(4);
  await expectGoodLayout(page);
});

test('the Super Admin sees ZOOP monitoring and the twice-daily backup schedule', async ({ page }) => {
  await login(page, PEOPLE.superAdmin, { path: '/status' });
  await expect(page).toHaveTitle(/ZOOP/);
  await expect(page.getByRole('heading', { level: 2, name: 'Monitoring', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Active alerts' })).toBeVisible();
  // DR-47: two scheduled times a day (05:00 and 17:00 UTC by default), in the viewer's own clock.
  await expect(page.getByTestId('backup-schedule')).toHaveText(/Backups run at [^,]+, [^,]+ every day; next: .+\./);
  await expectGoodLayout(page);
});

test('the map shows the school and the locations as groups that open', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/stops' });
  const map = page.getByRole('region', { name: 'Map of schools, pickup and drop-off locations' });
  await expect(map).toBeVisible();
  // Tests that run at the same time may add a school of their own.
  const school = map.getByTitle(city.demoSchool.name, { exact: true });
  await expect(school.locator('.map-marker-school')).toHaveCount(1);
  const groups = map.locator('.map-cluster');
  expect(await groups.count()).toBeGreaterThan(3);
  await expect(map.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
  for (let step = 0; step < 4; step += 1) {
    await map.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(400);
  }
  expect(await map.locator('.leaflet-marker-pane .map-marker').count()).toBeGreaterThan(1);
  await expectGoodLayout(page);
});

test('the menu works with the keyboard at every screen size', async ({ page }) => {
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  const open = page.getByRole('button', { name: 'Open menu' });
  if (await open.isVisible()) {
    await open.focus();
    await page.keyboard.press('Enter');
  }
  const link = page.getByRole('link', { name: 'Schools' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Schools' })).toBeVisible();
  await expect(page).toHaveTitle(/Schools/);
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
