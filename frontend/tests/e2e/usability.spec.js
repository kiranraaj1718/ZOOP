import { expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';

test('the dashboard puts what needs attention first and loads closed sections only when opened', async ({ page }) => {
  const asked = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (['/api/v1/weather', '/api/v1/traffic', '/api/v1/stops/map'].includes(pathname)) asked.push(pathname);
  });
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  // Every line links to the page that fixes it.
  const lines = page.getByTestId('attention').getByRole('link');
  await expect(lines.first()).toBeVisible();
  for (const href of await lines.evaluateAll((links) => links.map((link) => link.getAttribute('href'))))
    expect(href).toMatch(/^#\/(buses|maintenance|students|seats|concerns)/);

  const conditions = page.locator('details[data-section="conditions"]');
  await expect(conditions).not.toHaveAttribute('open');
  await expect(page.getByRole('heading', { name: 'Weather, road traffic and system services' })).toBeVisible();
  expect(asked).toEqual([]);
  await conditions.locator(':scope > summary').click();
  await expect(page.getByText(/^Weather in /)).toBeVisible();
  expect(asked).toContain('/api/v1/weather');

  // Remembered on this device for this person.
  await page.reload();
  await expect(page.locator('details[data-section="conditions"]')).toHaveAttribute('open');
  await page.locator('details[data-section="conditions"] > summary').click();
  await expect(page.locator('details[data-section="conditions"]')).not.toHaveAttribute('open');
  await expectGoodLayout(page);
});

test('seat allocation shows two filters and keeps the others under "More filters"', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/seats' });
  await expectHeading(page, 'Seat allocation');
  await expect(page.getByLabel('Direction')).toBeVisible();
  await expect(page.getByLabel('Search')).toBeVisible();
  await expect(page.getByLabel('Class')).toBeHidden();
  const more = page.getByText(/^More filters/);
  await expect(more).toHaveText('More filters');
  await more.click();
  await expect(page.getByLabel('Route', { exact: true }).locator('option')).not.toHaveCount(1);
  await page.getByLabel('Seat', { exact: true }).selectOption({ label: 'No seat and no request' });
  await page.getByLabel('Class').selectOption({ index: 1 });
  await expect(more).toHaveText('More filters (2 active)');
  await more.click(); // Closed: the filters keep working and the count stays.
  await expect(more).toHaveText('More filters (2 active)');
  await more.click();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(more).toHaveText('More filters');
  await expectGoodLayout(page);
});

test('the optimisation page explains itself in plain words, with the method one click away', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/optimisation' });
  await expectHeading(page, 'AI Route Optimisation');
  const intro = page.getByText(/^Suggests better routes for the buses you choose/);
  await expect(intro).toBeVisible();
  await expect(intro).not.toContainText(/OR-Tools|OSRM/);
  const how = page.getByTestId('how-it-works');
  await expect(how.getByText(/OR-Tools/)).toBeHidden();
  await how.getByText('How this works').click();
  await expect(how.getByText(/OR-Tools/)).toBeVisible();
  await expectGoodLayout(page);
});

test('notifications can be filtered by kind and marked read one kind at a time', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'Changes read state: one browser at a time');
  await login(page, PEOPLE.admin, { path: '/notifications' });
  await expectHeading(page, 'Notifications');
  const kind = page.getByLabel('Kind');
  const unreadKind = kind.locator('option', { hasText: /not read\)$/ }).first();
  test.skip((await unreadKind.count()) === 0, 'No unread notifications in this copy of the data');
  const label = (await unreadKind.textContent()).trim();
  await kind.selectOption({ label });
  const mark = page.getByRole('button', { name: /^Mark these \d+ as read$/ });
  await expect(mark).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible(); // Grouped by day.
  await mark.click();
  await expect(mark).toHaveCount(0);
  await expect(kind.locator('option', { hasText: label.replace(/ \(\d+ not read\)$/, '') }).first()).not.toContainText(
    'not read',
  );
  await expectGoodLayout(page);
});

test('on a phone the top bar is one row and the city is chosen in the menu', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile', 'Phone layout');
  await login(page, PEOPLE.admin, { path: '/routes' });
  await expectHeading(page, 'Routes');
  const banner = page.getByRole('banner');
  expect((await banner.boundingBox()).height).toBeLessThan(64);
  await expect(banner.getByRole('combobox', { name: 'City' })).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('combobox', { name: 'City' })).toBeVisible();
  await page.getByRole('button', { name: 'Close menu' }).click();

  // The tab strip shows that more tabs follow, and the open tab is always in view.
  await expect(page.getByTestId('more-tabs')).toBeVisible();
  await page.goto('/#/optimisation');
  await expectHeading(page, 'AI Route Optimisation');
  await expect(page.getByRole('link', { name: 'AI Optimisation' })).toBeInViewport();
  await expectGoodLayout(page);
});
