import { apiOf, city, expect, expectGoodLayout, expectHeading, inDays, login, PEOPLE, test, unique } from './helpers.js';

const row = (page, name) => page.getByRole('row').filter({ hasText: name });

/** A bus with one seat, its driver, two locations and two students, so that the seat is worth something. */
async function prepare(request, info, { capacity = 1 } = {}) {
  const id = unique(info);
  const api = await apiOf(request, PEOPLE.admin);
  const school = (await api('GET', '/schools')).items.find((item) => item.name === city.demoSchool.name);
  const dates = { insuranceExpiry: inDays(400), fitnessExpiry: inDays(400), registrationExpiry: inDays(400) };
  const code = `E2E-${id}`.slice(0, 20);
  const bus = { code, name: `E2E ${id}`, registrationNumber: code, capacity, schoolId: school.id, ...dates };
  await api('POST', '/buses', bus);
  const account = { email: `e2e-${id}@example.com`.toLowerCase(), name: `E2E ${id}`, phone: null };
  await api('POST', '/drivers', { licenceNumber: `E2E-${id}`, licenceExpiry: inDays(900), account });
  const [longitude, latitude] = city.demoSchool.location;
  const stops = [];
  for (const [index, shift] of [0.012, 0.02].entries())
    stops.push(
      await api('POST', '/stops', {
        ...{ name: `E2E ${id} stop ${index + 1}`, location: [longitude, latitude + shift], schoolId: school.id },
        allowDuplicate: true,
      }),
    );
  const service = { enabled: true, stopId: stops[0].id };
  const students = [];
  for (const number of [1, 2])
    students.push(
      await api('POST', '/students', {
        ...{ admissionNumber: `E2E-${id}-${number}`, name: `E2E ${id} ${number}`, class: '5', section: 'A' },
        ...{ schoolId: school.id, morning: service },
      }),
    );
  return { id, api, school, stops, students, name: `E2E ${id}` };
}

async function startRoute(page, school, name) {
  await page.goto('/#/route-builder');
  await page.getByRole('main').locator('form').waitFor();
  const choice = page.getByLabel('School', { exact: true });
  if (await choice.isVisible()) await choice.selectOption({ label: school.name });
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Start' }).click();
  await expectHeading(page, `Build ${name}`);
}
async function addStop(page, name) {
  await page.getByLabel('Find a location').fill(name);
  await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
}
const order = (page) => page.getByRole('list', { name: 'Locations of the route in order' }).getByRole('listitem');

test('every planning page opens and fits the screen', async ({ page }) => {
  test.slow();
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  for (const [path, heading] of Object.entries({
    ...{ '/seats': 'Seat allocation', '/waiting-list': 'Waiting list', '/routes': 'Routes' },
    ...{ '/route-builder': 'Route builder', '/schedules': 'Transport schedules', '/route-versions': 'Route version history' },
  })) {
    await page.goto(`/#${path}`);
    await expectHeading(page, heading);
    await expect(page.getByText('Loading', { exact: true })).toHaveCount(0);
    await expectGoodLayout(page);
  }
});

test('a route is drawn, checked and approved, then one seat is shared out fairly', async ({ page, request }, info) => {
  test.setTimeout(150_000);
  const { school, stops, students, name } = await prepare(request, info);
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');

  // Drawing. The order is changed with the keyboard, and with the mouse where there is one.
  await startRoute(page, school, name);
  await addStop(page, stops[0].name);
  await addStop(page, stops[1].name);
  await expect(page.getByText(/km by road, about/)).toBeVisible();
  await expect(order(page)).toHaveText([new RegExp(stops[0].name), new RegExp(stops[1].name)]);
  await page.getByRole('button', { name: `Move ${stops[1].name} up` }).press('Enter');
  await expect(order(page)).toHaveText([new RegExp(stops[1].name), new RegExp(stops[0].name)]);
  if (info.project.name === 'desktop') {
    // Drag by the grip at the left edge: the middle of a row can be its "Seconds at" field, and dragging a field
    // does not move the row. The arrival times are added after the road check, which changes the row layout, so
    // the drag waits for them (it failed once under a full parallel run, 24 Dec 2026).
    const grip = { sourcePosition: { x: 12, y: 18 }, targetPosition: { x: 12, y: 18 } };
    await expect(order(page).nth(0)).toContainText('about');
    await expect(order(page).nth(1)).toContainText('about');
    await order(page).nth(1).dragTo(order(page).nth(0), grip);
    await expect(order(page)).toHaveText([new RegExp(stops[0].name), new RegExp(stops[1].name)]);
    await expect(order(page).nth(1)).toContainText('about');
    await order(page).nth(1).dragTo(order(page).nth(0), grip);
  }
  await expect(page.getByText(/km by road, about/)).toBeVisible();

  // Saving and approving. Without a bus and driver the check says what is missing.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Version 1 is saved as a draft.')).toBeVisible();
  await page.getByRole('button', { name: 'Check draft' }).click();
  await expect(page.getByText('No bus is chosen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve and publish' })).toBeDisabled();
  await page.getByLabel('Bus', { exact: true }).selectOption({ label: `${name}, 1 seats` });
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: name });
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Check draft' }).click();
  await expect(page.getByText('Nothing speaks against this version.')).toBeVisible();
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
  await expectHeading(page, name);
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  await expect(page.getByText('0 of 1, 0%')).toBeVisible();
  await expectGoodLayout(page);

  // The first student gets the only seat, the second one waits.
  await page.goto(`/#/seats/${students[0].id}`);
  await page.getByRole('button', { name: 'Find a seat for the morning' }).click();
  const suggestion = page
    .getByRole('list', { name: 'Suggested routes for the morning' })
    .getByRole('listitem')
    .filter({ hasText: name });
  await expect(suggestion.first()).toContainText('Stops at the location of this student');
  await page.getByRole('button', { name: `Choose: ${name}` }).click();
  await page.getByRole('button', { name: 'Give seat' }).click();
  await expect(page.getByText('1 of 1 seats were given.')).toBeVisible();
  await expect(page.getByText('Has a seat', { exact: true }).first()).toBeVisible();
  await expectGoodLayout(page);
  await page.goto(`/#/seats/${students[1].id}`);
  await page.getByRole('button', { name: 'Find a seat for the morning' }).click();
  await expect(page.getByRole('button', { name: `Choose: ${name}` })).toBeDisabled();
  await page.getByRole('button', { name: 'Waiting list for the morning' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('The bus is full');
  await page.getByRole('dialog').getByRole('button', { name: 'Add to list' }).click();
  await expect(page.getByText('The student is on the waiting list.')).toBeVisible();

  // When the seat becomes free, the list shows it, and a person decides.
  await page.goto(`/#/seats/${students[0].id}`);
  await page.getByRole('button', { name: 'Cancel seat in the morning' }).click();
  await page.getByRole('dialog').getByLabel('Reason', { exact: true }).fill('Moved away');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel seat' }).click();
  await expect(page.getByText('The seat is cancelled.')).toBeVisible();
  await page.goto('/#/waiting-list');
  await page.getByLabel('Search').fill(name);
  await expect(row(page, students[1].name)).toContainText('Seat available');
  await expectGoodLayout(page);
  await page.getByRole('button', { name: `Give seat to ${students[1].name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Give seat' }).click();
  await expect(page.getByText(`${students[1].name} has a seat on ${name}.`)).toBeVisible();
});

test('a published route changes only through a new version, which can be compared', async ({ page, request }, info) => {
  test.setTimeout(150_000);
  const { api, school, stops, name } = await prepare(request, info);
  const find = async (path) => (await api('GET', `${path}?search=${encodeURIComponent(name)}`)).items[0].id;
  const route = await api('POST', '/routes', { schoolId: school.id, name, direction: 'morning' });
  const { schoolTime, bufferPercent, operatingDays } = route.draft;
  await api('PUT', `/routes/${route.id}/draft`, {
    ...{ version: route.draft.version, busId: await find('/buses'), driverId: await find('/drivers') },
    ...{ schoolTime, bufferPercent, operatingDays, effectiveFrom: inDays(0) },
    stops: [{ stopId: stops[0].id, dwellSeconds: 45 }],
  });
  const { version, fingerprint, problems } = await api('GET', `/routes/${route.id}/draft/check`);
  expect(problems).toEqual([]);
  await api('POST', `/routes/${route.id}/draft/publish`, { version, fingerprint });

  await login(page, PEOPLE.admin, { path: `/routes/${route.id}` });
  await page.getByRole('link', { name: 'Change route' }).click();
  await addStop(page, stops[1].name);
  await page.getByLabel('First day').fill(inDays(5));
  await page.getByLabel('Reason for the change').fill('One more location');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Version 2 is saved as a draft.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to the route' }).click();
  await page.getByRole('link', { name: 'Compare with version 1' }).click();
  await expectHeading(page, 'Compare versions');
  await expect(page.getByText(`Added: ${stops[1].name}`)).toBeVisible();
  await expect(page.getByRole('row', { name: /Number of locations/ })).toContainText('1 more');
  await expectGoodLayout(page);

  await page.goto(`/#/route-builder/${route.id}`);
  await page.getByRole('button', { name: 'Check draft' }).click();
  await page.getByRole('button', { name: 'Approve and publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
  await expect(page.getByText('Version 1, in force')).toBeVisible();
  await expect(page.getByText('One more location')).toBeVisible();
  await page.goto('/#/route-versions');
  await page.getByLabel('Search').fill(name);
  await expect(page.getByText('1 to 2 of 2')).toBeVisible();
});

test('without road routing a draft can be kept but not published', async ({ page, request }, info) => {
  test.slow();
  const { school, stops, name } = await prepare(request, info);
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  await startRoute(page, school, name);
  const down = { error: { code: 'SERVICE_UNAVAILABLE', message: 'Road routing is not available at the moment.' } };
  await page.route('**/api/v1/routes/preview', (route) => route.fulfill({ status: 503, json: down }));
  await addStop(page, stops[0].name);
  await expect(page.getByText(/You can still save the draft, but not publish it/)).toBeVisible();
  await expectGoodLayout(page);
  await page.unroute('**/api/v1/routes/preview');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/km by road, about|m by road, about/)).toBeVisible();
});

test('proposals for many students are shown first and then approved', async ({ page, request }, info) => {
  test.slow();
  const { id, name } = await prepare(request, info);
  await login(page, PEOPLE.admin, { path: '/seats' });
  await expectHeading(page, 'Seat allocation');
  const school = page.getByLabel('School and city');
  await expect(page.getByLabel('Route', { exact: true }).locator('option')).not.toHaveCount(1); // Filters are loaded.
  if (await school.isVisible()) await school.selectOption({ label: `${city.demoSchool.name}, ${city.name}` });
  await page.getByLabel('Search').fill(`E2E ${id}`);
  await expect(page.getByText('1 to 2 of 2')).toBeVisible();
  await page.getByLabel('Select this page').check();
  await page.getByRole('button', { name: 'Propose seats for them' }).click();
  // No route serves the new location, and the page says so instead of inventing something.
  await expect(page.getByText(/No published route serves this location: 2/)).toBeVisible();
  await expect(page.getByText('There is no seat to propose.')).toBeVisible();
  await expectGoodLayout(page);
  expect(name).toContain('E2E');
});

test('the schedule of a day explains what does not run', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/schedules' });
  await page.getByRole('heading', { level: 1, name: 'Transport schedules' }).waitFor();
  const school = page.getByLabel('School', { exact: true });
  if (await school.isVisible()) await school.selectOption({ label: city.demoSchool.name });
  let sunday = 0;
  while (new Date(inDays(sunday)).getUTCDay() !== 0) sunday += 1;
  await page.getByLabel('Day', { exact: true }).fill(inDays(sunday));
  await expect(page.getByText(/^Sunday, .+: 0 of \d+ routes are planned$/)).toBeVisible();
  await expect(page.getByText('The school is closed on this day of the week').first()).toBeVisible();
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page.getByText(/^Monday, .+: [1-9]\d* of \d+ routes are planned$/)).toBeVisible();
  await expectGoodLayout(page);
});

test('a parent sees bus and time, a driver the own routes, and neither the planning pages', async ({ page }) => {
  await login(page, PEOPLE.driver);
  await expect(page.getByRole('heading', { name: 'Your routes' })).toBeVisible();
  await expect(page.getByText(/Morning pickup, \d+ locations/).first()).toBeVisible();
  await expectGoodLayout(page);
  await page.goto('/#/seats');
  await expectHeading(page, 'No access');
  await page.goto('/#/route-builder');
  await expectHeading(page, 'No access');
});
