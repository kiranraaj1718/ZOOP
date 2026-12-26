import { apiOf, expect, expectGoodLayout, expectHeading, login, passwordFor, PEOPLE, test, unique } from './helpers.js';
import { prepareFamily } from './trip.js';

/**
 * Student safety alerts (add-student-safety-alerts) in the browser: the driver's SOS, the end-of-trip check and
 * the office's exception. Every urgent alert a test raises is acknowledged at its end, so the office banner does
 * not stay on the pages of other tests. Automated and simulated: real phones belong to the pilot.
 */
async function acknowledgeAll(request, tripId) {
  const admin = await apiOf(request, PEOPLE.admin);
  const { items } = await admin('GET', '/incidents?urgent=active');
  for (const item of items.filter((incident) => incident.trip?.id === tripId)) {
    if (!item.acknowledgedAt) await admin('POST', `/incidents/${item.id}/acknowledge`);
    const current = (await admin('GET', `/trips/${tripId}`)).incidents.find((incident) => incident.id === item.id);
    await admin('POST', `/incidents/${item.id}/resolve`, {
      ...{ version: current.version, resolution: 'Browser test finished; nothing happened.' },
    });
  }
}

test('the driver holds SOS, and the office sees it on every page until someone acknowledges', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  try {
    await login(page, family.email, { path: `/drive/${family.trip.id}` });
    await expectHeading(page, family.name);
    const sos = page.getByRole('button', { name: 'SOS' });
    await expect(sos).toBeVisible();
    // A short press sends nothing.
    await sos.focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(500);
    await page.keyboard.up('Space');
    await expect(page.getByText(/Received by ZOOP/)).toBeHidden();
    // Held for two seconds: sent.
    await page.keyboard.down('Space');
    await page.waitForTimeout(2300);
    await page.keyboard.up('Space');
    const progress = page.getByRole('list', { name: 'SOS progress' });
    await expect(progress).toContainText('Received by ZOOP at', { timeout: 15_000 });
    await expect(progress).toContainText('Nobody has answered yet.');
    await expectGoodLayout(page);

    const office = await browser.newPage();
    await login(office, PEOPLE.admin, { path: '/trips' });
    const banner = office.getByRole('region', { name: 'Urgent alerts' });
    const card = banner.locator('div.border-bad-700').filter({ hasText: family.name });
    await expect(card).toContainText('SOS');
    await card.getByRole('button', { name: 'I am handling this' }).click();
    await expect(card).toBeHidden();
    // Acknowledged is not resolved: it stays listed until someone says how it ended.
    await expect(banner.getByRole('list', { name: 'Safety incidents not resolved yet' })).toContainText(family.name);
    await office.close();
    // The driver learns that the office has seen it (the trip is read again every 15 seconds).
    await expect(progress).toContainText('is handling it', { timeout: 30_000 });
  } finally {
    await acknowledgeAll(request, family.trip.id);
  }
});

test('a trip with a child still on board cannot be completed; the driver accounts for the child', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  const [child] = family.own;
  await family.driver('POST', `/trips/${family.trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
  try {
    await login(page, family.email, { path: `/drive/${family.trip.id}` });
    await expectHeading(page, family.name);
    await page.getByRole('button', { name: 'Complete trip' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Complete' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Every child must be accounted for' })).toBeVisible();
    await expect(dialog).toContainText(child.name);
    await dialog.getByRole('button', { name: 'Got off' }).click();
    await expect(dialog.getByText('Marked as got off.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Try to complete again' }).click();
    await expect(page.getByText('Your position is no longer shared.')).toBeVisible();
  } finally {
    await acknowledgeAll(request, family.trip.id);
  }
});

/**
 * Owner decision of 25 Dec 2026 (48aa896): the Transport Admin role no longer closes trips by exception; Super Admin
 * grants it to one person, with a written reason. The test makes its own Transport Admin and grants it there, so the
 * demo accounts keep their rights and the three screen sizes do not share one grant.
 */
async function authorisedCloser(request, info) {
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const tag = unique(info).toLowerCase();
  const email = `e2e-closer-${tag}@example.com`;
  const created = await superAdmin('POST', '/users', {
    ...{ email, name: `E2E closer ${tag}`, phone: null, role: 'transport_admin' },
    profile: { type: 'staff', employeeCode: `E2E-CL-${tag}`.slice(0, 20), jobTitle: 'Test' },
  });
  await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: passwordFor(email) },
  });
  await superAdmin('PUT', `/users/${created.user.id}/role`, {
    ...{ role: 'transport_admin', grants: ['trips.close_exception'] },
    reason: 'Browser test: the authorised person of the closure exception.',
  });
  return email;
}

test('only an authorised office user closes a trip by exception, with a reason for each child', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  const [child] = family.own;
  await family.driver('POST', `/trips/${family.trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
  const closer = await authorisedCloser(request, info);
  try {
    await login(page, closer, { path: `/trips/${family.trip.id}` });
    await expectHeading(page, family.name);
    await page.getByRole('button', { name: 'End trip for the driver' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('The bus reached the school');
    await dialog.getByRole('button', { name: 'End trip' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Close the trip by exception' })).toBeVisible();
    await expect(dialog.getByRole('group', { name: child.name })).toBeVisible();
    await dialog.getByLabel('Reason (at least 10 characters)').fill('The child walked to the school office with the attendant.');
    await dialog.getByRole('button', { name: 'Close and alert the officials' }).click();
    await expect(page.getByText(/Closed by exception by/)).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('listitem').filter({ hasText: `${child.name}: Handed over at the school` })).toBeVisible();
    const trip = await family.api('GET', `/trips/${family.trip.id}`);
    expect(trip.status).toBe('completed');
    expect(trip.closure.children).toEqual([expect.objectContaining({ studentId: child.id, outcome: 'handed_to_school' })]);
    await expectGoodLayout(page);
  } finally {
    await acknowledgeAll(request, family.trip.id);
  }
});

test('an SOS without a connection says that nobody has been contacted, and is sent once when it returns', async ({
  page,
  context,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  try {
    await login(page, family.email, { path: `/drive/${family.trip.id}` });
    await expectHeading(page, family.name);
    await context.setOffline(true);
    const sos = page.getByRole('button', { name: 'SOS' });
    await sos.focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(2300);
    await page.keyboard.up('Space');
    await expect(page.getByText('SOS NOT SENT. Nobody has been contacted yet.', { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Call 112' })).toBeVisible();
    await expect(page.getByText(/Received by ZOOP/)).toBeHidden();
    await context.setOffline(false);
    await expect(page.getByRole('list', { name: 'SOS progress' })).toContainText('Received by ZOOP at', { timeout: 20_000 });
    const admin = await apiOf(request, PEOPLE.admin);
    const sent = (await admin('GET', '/incidents?urgent=active')).items.filter(
      (item) => item.trip?.id === family.trip.id && item.type === 'sos',
    );
    expect(sent).toHaveLength(1);
  } finally {
    await acknowledgeAll(request, family.trip.id);
  }
});

test('an SOS held with the pointer is sent, and one slid off before two seconds is not', async ({ page, request }, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  try {
    await login(page, family.email, { path: `/drive/${family.trip.id}` });
    await expectHeading(page, family.name);
    const sos = page.getByRole('button', { name: 'SOS' });
    const box = await sos.boundingBox();
    const centre = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(...centre);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.move(centre[0], box.y + box.height + 120);
    await page.waitForTimeout(1700);
    await page.mouse.up();
    await expect(page.getByRole('list', { name: 'SOS progress' })).toBeHidden();
    await page.mouse.move(...centre);
    await page.mouse.down();
    await page.waitForTimeout(2300);
    await page.mouse.up();
    await expect(page.getByRole('list', { name: 'SOS progress' })).toContainText('Received by ZOOP at');
    const admin = await apiOf(request, PEOPLE.admin);
    const sent = (await admin('GET', '/incidents?urgent=active')).items.filter(
      (item) => item.trip?.id === family.trip.id && item.type === 'sos',
    );
    expect(sent).toHaveLength(1);
  } finally {
    await acknowledgeAll(request, family.trip.id);
  }
});

test('only a person allowed to close abandoned trips sees the closure, and a trip still in use is refused', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  try {
    // Transport Admin does not have trips.close_admin by default.
    const office = await browser.newPage();
    await login(office, PEOPLE.admin, { path: `/trips/${family.trip.id}` });
    await expectHeading(office, family.trip.route.name);
    await expect(office.getByRole('button', { name: 'End trip for the driver' })).toBeVisible();
    await expect(office.getByRole('button', { name: 'Close abandoned trip' })).toHaveCount(0);
    await office.close();

    await login(page, PEOPLE.superAdmin, { path: `/trips/${family.trip.id}` });
    await expectHeading(page, family.trip.route.name);
    await page.getByRole('button', { name: 'Close abandoned trip' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('It is marked "Closed by the office", not completed.');
    // The browser tests use the simulation data: only there may notifications be held back.
    await expect(dialog.getByText('Simulation data only')).toBeVisible();
    await dialog.getByLabel('Reason (at least 10 characters)').fill('Left running by the browser test.');
    await dialog.getByRole('button', { name: 'Close trip' }).click();
    await expect(dialog).toContainText('This trip was in use during the last hour.');
    await expectGoodLayout(page);
    expect((await family.api('GET', `/trips/${family.trip.id}`)).status).toBe('in_progress');
  } finally {
    await family.driver('POST', `/trips/${family.trip.id}/complete`, {});
  }
});
