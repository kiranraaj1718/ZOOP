import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const expectNoAccessibilityProblems = async (page) => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // Leaflet's own attribution and zoom controls are not part of this code.
    .exclude('.leaflet-control-container')
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(' | ')}`)).toEqual([]);
};
const expectNoSidewaysScroll = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

let problems;
test.beforeEach(({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
});

test('every service is running', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Everything is running')).toBeVisible();
  await expect(page.getByText('Running', { exact: true })).toHaveCount(4);
  await expectNoSidewaysScroll(page);
  await expectNoAccessibilityProblems(page);
  expect(problems).toEqual([]);
});

test('the map shows the city, the stops and a route along real roads', async ({ page }) => {
  await page.goto('/#/map');
  const map = page.getByRole('region', { name: /^Map of/ });
  await expect(map).toBeVisible();
  await expect(page.getByText('Simulated data')).toBeVisible();
  await expect(page.getByText(/1\d\d pickup stops/)).toBeVisible();
  await expect(page.getByText(/Sample route: \d+ stops, [\d.]+ km, about\s+\d+ (min|h)/)).toBeVisible();
  // Only stops can be clicked; the route and the border cannot.
  await expect(map.locator('path.leaflet-interactive')).toHaveCount(160);
  await expect(map.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await expectNoAccessibilityProblems(page);
  expect(problems).toEqual([]);
});

test('the menu works with the keyboard at every screen size', async ({ page }) => {
  await page.goto('/');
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
  await page.goto('/#/nowhere');
  await page.getByRole('button', { name: 'Go to system status' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
});

test('a server that cannot be reached is explained', async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.abort());
  await page.goto('/');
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
