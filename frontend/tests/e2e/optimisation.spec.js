import { apiOf, city, expect, expectGoodLayout, expectHeading, inDays, login, PEOPLE, test } from './helpers.js';
import { prepareTrip } from './trip.js';

/**
 * AI route optimisation in the simulated data, on a school of its own: one route with two locations, two
 * students seated on it and one without a seat. Everything made here is named E2E and removed afterwards.
 */
test('the office optimises a route, compares it on two maps and approves it from tomorrow', async ({
  page,
  request,
  offlineTiles,
}, info) => {
  // Only one optimisation runs at a time, so the whole flow runs at one screen size; the page is checked at all three below.
  test.skip(info.project.name !== 'desktop', 'One optimisation at a time');
  test.setTimeout(180_000);
  const { id, api, stops, school, trip } = await prepareTrip(request, info);
  const students = [];
  for (const [number, stop] of [stops[0], stops[1], stops[1]].entries())
    students.push(
      await api('POST', '/students', {
        ...{ admissionNumber: `E2E-${id}-${number}`, name: `E2E ${id} Rider ${number}`, class: '5', section: 'A' },
        ...{ schoolId: school.id, morning: { enabled: true, stopId: stop.id } },
      }),
    );
  await api('POST', '/allocations', {
    items: students.slice(0, 2).map((student) => ({ studentId: student.id, direction: 'morning', routeId: trip.route.id })),
    from: inDays(0),
  });

  await login(page, PEOPLE.admin, { path: '/optimisation' });
  await expectHeading(page, 'AI Route Optimisation');
  await expect(page.getByTestId('configured-city')).toHaveText(city.name);
  await page.getByLabel('School', { exact: true }).selectOption({ label: school.name });
  await expect(page.getByRole('checkbox', { name: /^E2E .*: E2E-.*, 30 seats, 2 seated$/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: new RegExp(`^E2E ${id} Rider 2, 5A`) })).toBeChecked();
  await expect(page.getByText('3 students for 30 seats.')).toBeVisible();
  await page.getByLabel('Time limit of the solver (seconds)').fill('5');
  await page.getByRole('button', { name: 'Optimise' }).click();

  const result = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Result' }) });
  await expect(result.getByText('Valid plan', { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(result).toContainText('not proven to be the shortest possible');
  await expect(page.getByRole('table', { name: /Distance, time, buses and students/ })).toContainText('Routes in force');
  await expect(page.getByRole('region', { name: 'Map of the proposal' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Map of the routes in force' })).toBeVisible();
  // The map backgrounds came from the test itself, not from the internet.
  if (process.env.E2E_MAP_TILES !== 'online') expect(offlineTiles.count).toBeGreaterThan(0);
  await expect(page.getByTestId('publishing-check')).toContainText('within the limit of 90 minutes');
  await expect(page.getByTestId('explanations')).toContainText('students without a seat get one');
  await expect(page.getByText(/Fuel is an estimate/)).toBeVisible();
  // The route opens with its locations in order, with times and students.
  const routes = page.getByTestId('proposal-routes');
  await routes.getByText(/3 of 30 seats, 27 free/).click();
  await expect(routes.locator('ol > li').filter({ hasText: `E2E ${id} stop 2` })).toContainText(
    /2\s+students,\s+pickup\s+\d\d:\d\d/,
  );
  await expectGoodLayout(page);

  await page.getByRole('button', { name: 'Approve…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('First day')).toHaveValue(inDays(1));
  await dialog.getByLabel('Reason').fill('Shorter morning route');
  // Approving rebuilds the request to check that nothing changed, then writes every changed seat, route version
  // and trip in one transaction, one database round trip after another. Locally that takes well under a second;
  // from this computer to Atlas (about 100 ms a round trip) it took 5 to 6 seconds. Wait for the answer itself
  // rather than a fixed time, and keep a ceiling of 30 seconds so that a hung approval still fails. The time is
  // written to the test output so that a slow approval stays visible.
  const answer = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/optimisations\/[^/]+\/approve$/.test(response.url()),
    { timeout: 30_000 },
  );
  const started = Date.now();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  expect((await answer).status()).toBe(200);
  console.log(`Approval answered after ${Date.now() - started} ms`);
  await expect(result.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.getByTestId('history').getByText('Approved', { exact: true }).first()).toBeVisible();

  // The route has a new version from tomorrow; today's trip is unchanged; the third student has a seat.
  const version = await api('GET', `/routes/${trip.route.id}/versions/2`);
  expect(version.effectiveFrom).toBe(inDays(1));
  const today = await api('GET', `/trips/${trip.id}`);
  expect(today.routeVersion.id).toBe(trip.routeVersion.id);
  const seats = await api('GET', `/students/${students[2].id}/seats`);
  expect(JSON.stringify(seats)).toContain(inDays(1));
});

test('the optimisation page fits every screen and shows the configured city', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/optimisation' });
  await expectHeading(page, 'AI Route Optimisation');
  await expect(page.getByTestId('configured-city')).toHaveText(city.name);
  await expect(page.getByRole('button', { name: 'Optimise' })).toBeVisible();
  // The form itself has no city picker; the header banner holds the authorised admin city selector, which moves
  // into the menu on a phone so the top bar stays one row.
  await expect(page.getByRole('main').getByRole('combobox', { name: 'City' })).toHaveCount(0);
  const phone = test.info().project.name === 'mobile';
  await expect(page.getByRole('banner').getByRole('combobox', { name: 'City' })).toHaveCount(phone ? 0 : 1);
  await expectGoodLayout(page);
});

test('staff without the right to plan routes do not get the optimisation', async ({ page, request }) => {
  const staff = await apiOf(request, PEOPLE.staff);
  await expect(staff('GET', '/optimisations')).rejects.toThrow(/FORBIDDEN/);
  await login(page, PEOPLE.staff, { path: '/optimisation' });
  await expectHeading(page, 'No access');
});
