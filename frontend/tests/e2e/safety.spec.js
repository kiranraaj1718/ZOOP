import { apiOf, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { prepareFamily } from './trip.js';

/**
 * Student safety alerts (add-student-safety-alerts) in the browser: the driver's SOS, the end-of-trip check and
 * the office's exception. Every urgent alert a test raises is acknowledged at its end, so the office banner does
 * not stay on the pages of other tests. Automated and simulated: real phones belong to the pilot.
 */
async function acknowledgeAll(request, tripId) {
  const admin = await apiOf(request, PEOPLE.admin);
  const { items } = await admin('GET', '/incidents?urgent=open');
  for (const item of items.filter((incident) => incident.trip?.id === tripId))
    await admin('POST', `/incidents/${item.id}/acknowledge`);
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
    await expect(page.getByText(/SOS sent/)).toBeHidden();
    // Held for two seconds: sent.
    await page.keyboard.down('Space');
    await page.waitForTimeout(2300);
    await page.keyboard.up('Space');
    await expect(page.getByText(/SOS sent\. Waiting for the office/)).toBeVisible({ timeout: 15_000 });
    await expectGoodLayout(page);

    const office = await browser.newPage();
    await login(office, PEOPLE.admin, { path: '/trips' });
    const banner = office.getByRole('region', { name: 'Urgent alerts' });
    const card = banner.locator('div.border-bad-700').filter({ hasText: family.name });
    await expect(card).toContainText('SOS');
    await card.getByRole('button', { name: 'I am handling this' }).click();
    await expect(card).toBeHidden();
    await office.close();
    // The driver learns that the office has seen it (the trip is read again every 15 seconds).
    await expect(page.getByText(/The office has seen your SOS/)).toBeVisible({ timeout: 30_000 });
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

test('only an authorised office user closes a trip by exception, with a reason for each child', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180_000);
  const family = await prepareFamily(request, info);
  await family.start();
  const [child] = family.own;
  await family.driver('POST', `/trips/${family.trip.id}/attendance`, { studentId: child.id, event: 'boarded' });
  try {
    await login(page, PEOPLE.admin, { path: `/trips/${family.trip.id}` });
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
