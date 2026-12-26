import { apiOf, DEMO_PASSWORD, expect, expectGoodLayout, expectHeading, inDays, login, PEOPLE, test } from './helpers.js';
import { prepareFamily, prepareTrip } from './trip.js';

/**
 * Phases 10, 11 and 13 in the browser: attendance by the driver, the parent told in the bell, records and the
 * end of live tracking after the drop-off; the office's pages; a deletion request that is rejected (approving
 * would delete simulated records other tests use, which the API tests cover on their own database).
 */
test('the driver records boarding and drop-off; the parent is told and stops seeing the bus', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const world = await prepareFamily(request, info);
  const { email, trip, own, parentEmail, start, send } = world;
  const child = own[0];
  await start();
  await send();

  await login(page, email, { path: `/drive/${trip.id}` });
  const students = page.getByRole('list', { name: 'Students of this trip' });
  const row = students.getByRole('listitem').filter({ hasText: child.name });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: `Boarded: ${child.name}` }).click();
  await expect(row.getByText('On the bus')).toBeVisible();
  await expectGoodLayout(page);

  const parentContext = await browser.newContext();
  const parent = await parentContext.newPage();
  await login(parent, parentEmail, { path: '/records' });
  await expectHeading(parent, 'Records and privacy');
  await expect(parent.getByRole('list', { name: 'Attendance' }).getByText('Boarded, not yet off')).toBeVisible();
  const bell = parent.getByRole('button', { name: /^Notifications, \d+ not read/ });
  await bell.click();
  await expect(parent.getByRole('list', { name: 'Newest notifications' }).getByText(`${child.name} boarded`)).toBeVisible();
  await parent.getByRole('button', { name: 'Mark all read' }).click();
  await expect(parent.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
  await expectGoodLayout(parent);

  await page.getByRole('button', { name: `Got off: ${child.name}` }).click();
  await expect(row.getByText('Got off', { exact: true })).toBeVisible();
  // In the morning the child gets off at the school: the record says so (F-53).
  await expect(row.getByText(/handed over at the school/)).toBeVisible();
  await parent.goto('/#/track');
  await expect(parent.getByText('Got off the bus').first()).toBeVisible();
  await parent.goto('/#/notifications');
  await expectHeading(parent, 'Notifications');
  await expect(parent.getByText(`${child.name} got off`, { exact: true })).toBeVisible();
  await expectGoodLayout(parent);
  await parentContext.close();
});

test('the office prints a transport card; the driver records boarding and getting off from its code', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const { email, trip, own, start, send } = await prepareFamily(request, info);
  const child = own[0];
  await start();
  await send();

  await login(page, PEOPLE.admin, { path: `/students/${child.id}/card` });
  await expectHeading(page, 'Transport card');
  const card = page.getByRole('article', { name: 'Transport card' });
  await expect(card.getByRole('heading', { name: child.name })).toBeVisible();
  await expect(card.getByRole('img', { name: 'QR code of the card' }).locator('svg')).toBeVisible();
  const code = (await page.getByTestId('card-code').innerText()).trim();
  expect(code).toMatch(/^BELL1\./);
  await expectGoodLayout(page);

  const driverContext = await browser.newContext();
  const driver = await driverContext.newPage();
  await login(driver, email, { path: `/drive/${trip.id}` });
  await driver.getByRole('button', { name: 'Scan a transport card' }).click();
  await driver.getByLabel('Card code').fill(`${code.slice(0, -1)}${code.endsWith('A') ? 'B' : 'A'}`);
  await driver.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(driver.getByText('This is not a valid transport card.')).toBeVisible();
  const row = driver.getByRole('list', { name: 'Students of this trip' }).getByRole('listitem').filter({ hasText: child.name });
  await driver.getByLabel('Card code').fill(code);
  await driver.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(driver.getByText(`${child.name} boarded.`)).toBeVisible();
  await expect(row.getByText('On the bus')).toBeVisible();
  await driver.getByLabel('Card code').fill(code);
  await driver.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(driver.getByText(`${child.name} got off.`)).toBeVisible();
  await expect(row.getByText('Got off', { exact: true })).toBeVisible();
  await expectGoodLayout(driver);
  await driverContext.close();
});

test('a parent asks to delete a child’s data; the office rejects it with a reason and the parent sees it', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const { own, parentEmail } = await prepareFamily(request, info);
  const parentContext = await browser.newContext();
  const parent = await parentContext.newPage();
  await login(parent, parentEmail, { path: '/records' });
  await parent.getByRole('button', { name: `Ask to delete the data of ${own[0].name}` }).click();
  await parent.getByLabel('Reason (optional)').fill('Moving to another city');
  await parent.getByRole('button', { name: 'Send the request' }).click();
  await expect(parent.getByRole('list', { name: 'Deletion requests' }).getByText('Waiting for the office')).toBeVisible();

  await login(page, PEOPLE.admin, { path: '/privacy-requests' });
  await expectHeading(page, 'Deletion requests');
  const card = page.locator('section').filter({ hasText: own[0].name }).filter({ hasText: 'Moving to another city' });
  await card.getByRole('button', { name: 'Reject' }).click();
  await page.getByLabel('Reason, shown to the parent').fill('Please ask the school office first');
  await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
  await expect(card.getByText('Rejected', { exact: true })).toBeVisible();
  await expectGoodLayout(page);

  await parent.reload();
  await expect(parent.getByRole('list', { name: 'Deletion requests' }).getByText('Rejected')).toBeVisible();
  await parentContext.close();
});

test('a parent raises a concern; the office replies and resolves it; the parent sees the reply', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const { own, parentEmail } = await prepareFamily(request, info);
  const subject = `E2E bus late ${info.workerIndex}-${Date.now()}`;
  const parentContext = await browser.newContext();
  const parent = await parentContext.newPage();
  await login(parent, parentEmail, { path: '/my-concerns' });
  await expectHeading(parent, 'Concerns');
  await parent.getByLabel('About').selectOption('delay');
  await parent.getByLabel('Subject').fill(subject);
  await parent.getByLabel('What happened').fill('The bus came twenty minutes late this morning.');
  await parent.getByRole('button', { name: 'Send to the office' }).click();
  const mine = parent.getByRole('list', { name: 'Your concerns' }).locator('li').filter({ hasText: subject }).first();
  await expect(mine.getByText('Waiting for the office')).toBeVisible();
  await expectGoodLayout(parent);

  await login(page, PEOPLE.admin, { path: '/concerns' });
  await expectHeading(page, 'Parent concerns');
  const card = page.locator('section').filter({ hasText: subject });
  await expect(card.getByText(own[0].name, { exact: false })).toBeVisible();
  await card.getByLabel('Reply to the parent').fill('Pickup time is now ten minutes earlier.');
  await card.getByRole('button', { name: 'Reply and resolve' }).click();
  await expect(card.getByText('Resolved', { exact: true })).toBeVisible();
  await expectGoodLayout(page);

  await parent.reload();
  await expect(mine.getByText('Resolved', { exact: true })).toBeVisible();
  await expect(mine.getByText('Pickup time is now ten minutes earlier.')).toBeVisible();
  await parentContext.close();
});

test('the office pages for attendance, analytics and notifications open with real figures', async ({ page }) => {
  const answer = page.waitForResponse((response) => /\/api\/v1\/analytics\?/.test(response.url()) && response.ok());
  await login(page, PEOPLE.admin, { path: '/analytics' });
  const figures = await (await answer).json();
  await expectHeading(page, 'Analytics');
  await expect(page.getByText(`${figures.trips.completed} of ${figures.trips.planned}`).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(16);
  if (figures.choices.busId.length) {
    const bus = figures.choices.busId[0];
    const filtered = page.waitForResponse(
      (response) => new URL(response.url()).searchParams.get('busId') === bus.value && response.ok(),
    );
    await page.getByRole('combobox', { name: 'Bus', exact: true }).selectOption(bus.value);
    const result = await (await filtered).json();
    expect(result.filters.busId).toBe(bus.value);
    await expect(page.getByText(`${result.trips.completed} of ${result.trips.planned}`, { exact: true }).first()).toBeVisible();
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).first().click();
  expect((await download).suggestedFilename()).toContain('Fleet utilisation');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print reports' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'GPS connectivity' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  // The charts were drawn at the width of the printed page. Chart.js redraws them at the screen width once it sees
  // the change (a real browser also fires "afterprint", which emulation does not), so the layout is checked after that.
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
      timeout: 5_000,
    })
    .toBe(0);
  await expectGoodLayout(page);
  await page.goto('/#/attendance');
  await expectHeading(page, 'Attendance');
  await expect(page.getByText('Loading', { exact: true })).toHaveCount(0);
  await expectGoodLayout(page);
  await page.goto('/#/notifications');
  await expectHeading(page, 'Notifications');
  await expectGoodLayout(page);
});

test('driver attendance marks made offline are queued and synced on reconnection without duplicates', async ({
  page,
  context,
  request,
}, info) => {
  test.setTimeout(120_000);
  const { email, trip, own, start } = await prepareFamily(request, info);
  const child = own[0];
  await start();
  await login(page, email, { path: `/drive/${trip.id}` });
  const row = page.getByRole('list', { name: 'Students of this trip' }).getByRole('listitem').filter({ hasText: child.name });
  await expect(row).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('button', { name: `Boarded: ${child.name}` }).click();
  await expect(row.getByText('Pending sync: On the bus')).toBeVisible();
  await expect(page.getByText('1 offline attendance update waiting to sync.')).toBeVisible();

  await context.setOffline(false);
  await expect(row.getByText('On the bus', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/offline attendance update/)).toBeHidden({ timeout: 20_000 });
});

test('a parent says a child is not travelling; the driver confirms it as absent; the office sees the notice', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(150_000);
  const world = await prepareFamily(request, info);
  const { email, trip, own, neighbour, parentEmail, school, start } = world;
  const child = own[0];
  const officePhone = '+91 422 000 2222';
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  await superAdmin('PATCH', `/schools/${school.id}`, { version: school.version, transportPhone: officePhone });

  // The parent tells the office ahead, with a reason only the office sees, and takes the evening back.
  const parentContext = await browser.newContext();
  const parent = await parentContext.newPage();
  await login(parent, parentEmail);
  const notices = parent.getByRole('region', { name: `Not travelling: ${child.name}` });
  await notices.getByRole('button', { name: 'Tell the office' }).click();
  await notices.getByLabel(/^Reason/).fill('Dentist');
  await notices.getByRole('button', { name: 'Send' }).click();
  await expect(notices.getByRole('status')).toContainText(`${child.name} is not travelling`);
  const given = notices.getByRole('list', { name: `Notices given for ${child.name}` });
  await expect(given.getByText(/morning pickup and evening drop-off/)).toBeVisible();
  await given.getByRole('button', { name: /^Take back evening notice/ }).click();
  await expect(given.getByText(/: morning pickup$/)).toBeVisible();
  const contact = parent.getByRole('region', { name: 'Transport office' });
  await expect(contact.getByRole('link', { name: `Transport office: ${officePhone}` })).toHaveAttribute(
    'href',
    'tel:+914220002222',
  );
  await expectGoodLayout(parent);

  // Once the trip runs, the notice can no longer be taken back: the parent is given the office's number.
  await start();
  await given.getByRole('button', { name: /^Take back morning notice/ }).click();
  await expect(notices.getByRole('alert')).toContainText(officePhone);
  await parentContext.close();

  // The driver sees the tag, not the reason, and confirms the notice in one tap; the neighbour is untouched.
  await login(page, email, { path: `/drive/${trip.id}` });
  const students = page.getByRole('list', { name: 'Students of this trip' });
  const row = students.getByRole('listitem').filter({ hasText: child.name });
  const other = students.getByRole('listitem').filter({ hasText: neighbour.name });
  await expect(row.getByText('Parent: not travelling')).toBeVisible();
  await expect(other.getByText('Parent: not travelling')).toHaveCount(0);
  await expect(page.getByText('Dentist')).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm as absent (1)' }).click();
  await expect(row.getByText('Absent', { exact: true })).toBeVisible();
  await expect(row.getByText(/absent \(parent notice\)/)).toBeVisible();
  await expect(other.getByText('Not recorded', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Confirm as absent/ })).toHaveCount(0);
  await expectGoodLayout(page);

  // The office sees the notice with its reason, and can show only the children with a notice.
  const officeContext = await browser.newContext();
  const office = await officeContext.newPage();
  await login(office, PEOPLE.admin, { path: '/attendance' });
  await expectHeading(office, 'Attendance');
  await expect(office.getByTestId('parent-notices').getByText(child.name)).toBeVisible();
  await expect(office.getByTestId('parent-notices')).toContainText('Dentist');
  await office.getByLabel('Show').selectOption('notice');
  const table = office.getByRole('table');
  await expect(table.getByRole('row').filter({ hasText: child.name })).toContainText('Parent notice');
  await expect(table.getByRole('row').filter({ hasText: neighbour.name })).toHaveCount(0);
  await expectGoodLayout(office);
  await officeContext.close();
});

/**
 * Cancelling a whole day (add-fleet-compliance-operations 5.2): tomorrow of a school made for this test, so no
 * other test loses its trips, and taken back again.
 */
test('the office cancels a whole day of a school and takes it back', async ({ page, request }, info) => {
  const { school } = await prepareTrip(request, info);
  await login(page, PEOPLE.admin, { path: '/trips' });
  await expectHeading(page, 'Trips');
  await page.getByRole('button', { name: 'Next day' }).click();
  await page.getByLabel('School').selectOption(school.id);
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Cancel a whole day' }) });
  await card.getByRole('button', { name: /^Cancel all trips of / }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel all trips of this day?' });
  await dialog.getByLabel('Reason, shown to the families').fill('Rain holiday');
  await expectGoodLayout(page);
  await dialog.getByRole('button', { name: 'Cancel the trips' }).click();
  await expect(card.getByText(/^1 trip of .+ cancelled\./)).toBeVisible();
  const row = card.getByRole('listitem').filter({ hasText: 'Rain holiday' }).first();
  await row.getByRole('button', { name: 'Take back' }).click();
  await expect(card.getByText(/was taken back/)).toBeVisible();
  await expect(row.getByText('Taken back')).toBeVisible();
});

test('the office records fuel and an implausible odometer is refused with the last reading', async ({ page, request }, info) => {
  const { trip } = await prepareTrip(request, info);
  await login(page, PEOPLE.admin, { path: `/buses/${trip.bus.id}` });
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Fuel and odometer' }) });
  await expect(card.getByText('Nothing recorded yet.')).toBeVisible();
  await card.getByLabel('Odometer (km)').fill('12000');
  await card.getByLabel(/^Quantity/).fill('55');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('list', { name: 'Fuel and odometer records' }).getByText(/12000 km/)).toBeVisible();
  await card.getByLabel('Record', { exact: true }).selectOption('reading');
  await card.getByLabel('Odometer (km)').fill('11000');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText(/The odometer cannot go back: the last reading is 12000 km/)).toBeVisible();
  await expectGoodLayout(page);
});

/** Attendants (add-fleet-compliance-operations 1.1, 1.2): the office gives a bus one, who then sees only that trip. */
test('the office gives a bus an attendant, who sees the trip on a phone and the office sees who goes', async ({
  browser,
  page,
  request,
}, info) => {
  const { id, trip, name } = await prepareTrip(request, info);
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const email = `e2e-att-${id}@example.com`.toLowerCase();
  const created = await superAdmin('POST', '/users', {
    ...{ email, name: `E2E ${id} attendant`, role: 'attendant' },
    profile: { type: 'attendant', gender: 'female' },
  });
  const activated = await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: DEMO_PASSWORD },
  });
  expect(activated.ok()).toBe(true);

  await login(page, PEOPLE.admin, { path: `/buses/${trip.bus.id}` });
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Attendant', exact: true }) });
  await card.getByLabel('Attendant').selectOption({ label: `E2E ${id} attendant` });
  await card.getByRole('button', { name: 'Save attendant' }).click();
  await expect(card.getByText('The attendant is saved.')).toBeVisible();
  await page.goto(`/#/trips/${trip.id}`);
  await expect(page.getByText(`E2E ${id} attendant`)).toBeVisible();

  // The attendant, in a browser of their own with the same screen size.
  const own = await browser.newContext({ ...info.project.use });
  const phone = await own.newPage();
  await login(phone, email, { password: DEMO_PASSWORD });
  await phone.getByRole('link', { name: new RegExp(name) }).click();
  await expectHeading(phone, name);
  await expect(phone.getByText('Attendance opens when the driver starts the trip.')).toBeVisible();
  await expect(phone.getByRole('button', { name: /Start/ })).toHaveCount(0);
  await expectGoodLayout(phone);
  await own.close();
});

/**
 * Evening handover by the attendant (F-41, F-44): an evening trip leaves the school in about 25 minutes, so it can
 * run at any time of day. One child goes to a parent, one to an adult the family allowed (remembered by name), and
 * one stays on the bus because no adult is at the stop: the office is alerted and the trip cannot simply end.
 */
test('the attendant hands children over in the evening: to a parent, to a named adult, or keeps one on the bus', async ({
  browser,
  page,
  request,
}, info) => {
  test.setTimeout(180_000);
  const world = await prepareTrip(request, info, { direction: 'evening' });
  const { id, api, trip, stops, school, name } = world;
  const children = [];
  for (const number of [1, 2, 3])
    children.push(
      await api('POST', '/students', {
        ...{ admissionNumber: `E2E-${id}-${number}`, name: `E2E ${id} Child ${number}`, class: '5', section: 'A' },
        ...{ schoolId: school.id, evening: { enabled: true, stopId: stops[number % 2].id } },
      }),
    );
  await api('POST', '/allocations', {
    items: children.map((child) => ({ studentId: child.id, direction: 'evening', routeId: trip.route.id })),
    from: inDays(0),
  });
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const email = `e2e-att-${id}@example.com`.toLowerCase();
  const created = await superAdmin('POST', '/users', {
    ...{ email, name: `E2E ${id} attendant`, role: 'attendant' },
    profile: { type: 'attendant', gender: 'male' },
  });
  await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: DEMO_PASSWORD },
  });
  const bus = await api('GET', `/buses/${trip.bus.id}`);
  // A bus names the attendant's profile, which the account's details give.
  const account = await superAdmin('GET', `/users/${created.user.id}`);
  await api('PUT', `/buses/${trip.bus.id}/attendant`, { version: bus.version, attendantId: account.profile.id });
  const driver = await apiOf(request, world.email);
  await driver('POST', `/trips/${trip.id}/ready`);
  await driver('POST', `/trips/${trip.id}/start`);

  // The attendant records attendance only: no positions. The attendant is fixed once the trip has started.
  const attendant = await apiOf(request, email);
  const point = { eventId: crypto.randomUUID(), location: stops[0].location, recordedAt: new Date().toISOString(), accuracy: 8 };
  await expect(attendant('POST', `/trips/${trip.id}/positions`, { points: [point] })).rejects.toThrow(/"code":"FORBIDDEN"/);
  await expect(
    api('PUT', `/trips/${trip.id}/attendant`, { attendantId: null, reason: 'Substitute test after the start' }),
  ).rejects.toThrow(/"code":"WRONG_STATUS"/);

  await login(page, email, { password: DEMO_PASSWORD, path: `/attend/${trip.id}` });
  await expectHeading(page, name);
  const list = page.getByRole('list', { name: 'Students of this trip' });
  const row = (child) => list.getByRole('listitem').filter({ hasText: child.name });
  for (const child of children) {
    await page.getByRole('button', { name: `Boarded: ${child.name}` }).click();
    await expect(row(child).getByText('On the bus')).toBeVisible();
  }

  const [first, second, third] = children;
  await page.getByRole('button', { name: `Got off: ${first.name}` }).click();
  const asked = (child) => page.getByRole('group', { name: `Who received ${child.name}?` });
  await expect(asked(first)).toBeVisible();
  await expectGoodLayout(page);
  await asked(first).getByRole('button', { name: 'A parent or guardian' }).click();
  await expect(row(first).getByText(/handed to a parent or guardian/)).toBeVisible();

  await page.getByRole('button', { name: `Got off: ${second.name}` }).click();
  const handTo = asked(second).getByRole('button', { name: 'Handed to this person' });
  await expect(handTo).toBeDisabled();
  await asked(second).getByLabel('Or another adult the family allowed: name').fill('Aunt Meena');
  await handTo.click();
  await expect(row(second).getByText(/received by Aunt Meena/)).toBeVisible();

  await page.getByRole('button', { name: `Got off: ${third.name}` }).click();
  await asked(third).getByRole('button', { name: 'No adult at the stop: keep on the bus' }).click();
  await expect(row(third).getByText(/kept on the bus: no adult at the stop/)).toBeVisible();
  await expect(row(third).getByText('On the bus', { exact: true })).toBeVisible();

  // The name is remembered for the next time, the office is told once, and the trip cannot end normally.
  // The attendance list offers the name again for this child.
  const offered = await attendant('GET', `/trips/${trip.id}/attendance`);
  expect(offered.items.find((item) => item.studentId === second.id).handoverNames).toEqual(['Aunt Meena']);
  const office = await apiOf(request, PEOPLE.admin);
  const alerts = (await office('GET', '/notifications?limit=50')).items.filter(
    (item) => item.kind === 'no_adult' && item.title.includes(third.name),
  );
  expect(alerts).toHaveLength(1);
  await expect(driver('POST', `/trips/${trip.id}/complete`)).rejects.toThrow(/UNACCOUNTED/);
  await expectGoodLayout(page);

  // The office sees the handover on the trip page.
  const own = await browser.newContext({ ...info.project.use });
  const officePage = await own.newPage();
  await login(officePage, PEOPLE.admin, { path: `/trips/${trip.id}` });
  await expect(officePage.getByText(/received by Aunt Meena/)).toBeVisible();
  await expect(officePage.getByText(/kept on the bus: no adult at the stop/)).toBeVisible();
  await own.close();
});
