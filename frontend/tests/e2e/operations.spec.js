import { expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { prepareTrip } from './trip.js';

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
