import { expect, expectGoodLayout, passwordFor, test } from './helpers.js';
import { prepareFamily, prepareTrip } from './trip.js';

/**
 * English and Tamil (add-tamil-and-driver-mode 4.1): the choice on the login page goes to the account, the account's
 * language follows the person to another device, the draft notice shows, and the pages keep their layout in Tamil.
 * A new parent of its own is used, so the shared demo accounts stay in English for the other tests.
 */
test('a parent chooses Tamil on the login page, keeps it on another device, and goes back to English', async ({
  page,
  browser,
  request,
}, info) => {
  const { parentEmail } = await prepareFamily(request, info);
  const password = passwordFor(parentEmail);
  await page.goto('/');
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'உள்நுழை' })).toBeVisible();
  await expect(page.getByText('தமிழ் உரைகள் வரைவு நிலையில் உள்ளன; சரிபார்க்கப்பட்டு வருகின்றன.')).toBeVisible();
  await expectGoodLayout(page);
  await page.getByLabel('மாதிரித் தரவைப் பயன்படுத்து (செயல்விளக்கத்துக்கு)').check();
  await page.getByLabel('மின்னஞ்சல் அல்லது பயனர்பெயர்').fill(parentEmail);
  await page.getByLabel('கடவுச்சொல்', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'உள்நுழை' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'முகப்பு' })).toBeVisible();
  await expectGoodLayout(page);

  // Another browser with no choice of its own follows the account.
  const other = await browser.newContext({ baseURL: info.project.use.baseURL });
  const second = await other.newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
  await second.getByLabel(/Use simulated data/).check();
  await second.getByLabel(/^Email/).fill(parentEmail);
  await second.getByLabel('Password', { exact: true }).fill(password);
  await second.getByRole('button', { name: 'Log in' }).click();
  await expect(second.getByRole('heading', { level: 1, name: 'முகப்பு' })).toBeVisible();
  await other.close();

  // Back to English from the top bar (in the menu on a phone), saved to the account again.
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  await page.goto('/#/account');
  await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
});

test('a driver uses the home and trip pages in Tamil, with large buttons, and the texts fit a phone', async ({
  page,
  request,
}, info) => {
  const { email, trip } = await prepareTrip(request, info);
  await page.goto('/');
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await page.getByLabel('மாதிரித் தரவைப் பயன்படுத்து (செயல்விளக்கத்துக்கு)').check();
  await page.getByLabel('மின்னஞ்சல் அல்லது பயனர்பெயர்').fill(email);
  await page.getByLabel('கடவுச்சொல்', { exact: true }).fill(passwordFor(email));
  await page.getByRole('button', { name: 'உள்நுழை' }).click();
  await expect(page.getByRole('heading', { name: 'இன்றைய பயணங்கள்' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ஓட்டுநர் உரிமம்' })).toBeVisible();
  await expectGoodLayout(page);
  await page.goto(`/#/drive/${trip.id}`);
  const ready = page.getByRole('button', { name: 'பேருந்து தயார்' });
  await expect(ready).toBeVisible();
  // Driver mode: at least 56 px high, so it can be hit without looking twice.
  expect((await ready.boundingBox()).height).toBeGreaterThanOrEqual(56);
  await expect(page.getByRole('link', { name: 'என் பயணங்களுக்குத் திரும்பு' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^SOS/ })).toHaveCount(0);
  await expectGoodLayout(page);
});
