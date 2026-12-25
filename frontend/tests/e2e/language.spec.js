import { apiOf, expect, expectGoodLayout, passwordFor, PEOPLE, test, unique } from './helpers.js';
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
  const menu = page.getByRole('button', { name: 'மெனுவைத் திற' });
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

/** Signs in with Tamil chosen on the login page, which also saves Tamil to that (new) account. */
async function loginInTamil(page, email, heading = 'முகப்பு') {
  await page.goto('/');
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await page.getByLabel('மாதிரித் தரவைப் பயன்படுத்து (செயல்விளக்கத்துக்கு)').check();
  await page.getByLabel('மின்னஞ்சல் அல்லது பயனர்பெயர்').fill(email);
  await page.getByLabel('கடவுச்சொல்', { exact: true }).fill(passwordFor(email));
  await page.getByRole('button', { name: 'உள்நுழை' }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

test('a parent follows the bus and uses the family pages in Tamil, and a student their own pages', async ({
  page,
  browser,
  request,
}, info) => {
  const { parentEmail, own, start, send, trip } = await prepareFamily(request, info);
  await loginInTamil(page, parentEmail);
  await expect(page.getByText(/^வகுப்பு .+, பிரிவு .+$/).first()).toBeVisible();
  await expectGoodLayout(page);

  await page.goto('/#/track');
  await expect(page.getByRole('heading', { level: 1, name: 'நேரடிக் கண்காணிப்பு' })).toBeVisible();
  await start();
  await send();
  const morning = page.getByRole('region', { name: 'காலை போக்குவரத்து' }).first();
  await expect(morning.getByText(/^ஏற்றுதல் சுமார்$/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('region', { name: 'உங்கள் பேருந்தின் வரைபடம்' })).toBeVisible();
  await expectGoodLayout(page);

  for (const [path, heading] of [
    ['/children', 'என் குழந்தைகள்'],
    ['/schedule', 'போக்குவரத்து அட்டவணை'],
    ['/history', 'போக்குவரத்து வரலாறு'],
    ['/records', 'பதிவுகள் மற்றும் தனியுரிமை'],
    ['/my-concerns', 'கவலைகள்'],
    ['/notifications', 'அறிவிப்புகள்'],
  ]) {
    await page.goto(`/#${path}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectGoodLayout(page);
  }

  // A student account of the first child, made for this test.
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const studentEmail = `e2e-s-${trip.id}@example.com`.toLowerCase();
  const created = await superAdmin('POST', '/users', {
    ...{ email: studentEmail, name: own[0].name, phone: null, role: 'student' },
    profile: { type: 'student', studentId: own[0].id },
  });
  await request.post('/api/v1/auth/set-password', {
    headers: { 'X-Requested-With': 'bell' },
    data: { token: created.link.token, password: passwordFor(studentEmail) },
  });
  const other = await browser.newContext({ baseURL: info.project.use.baseURL, ...info.project.use });
  const student = await other.newPage();
  await loginInTamil(student, studentEmail, 'கட்டுப்பாட்டுப் பலகை');
  await expect(student.getByText(/நீங்கள் மாணவர் ஆக உள்நுழைந்துள்ளீர்கள்/)).toBeVisible();
  await expect(student.getByText(/^நிறுத்தம்: /).first()).toBeVisible();
  await expectGoodLayout(student);
  for (const [path, heading] of [
    ['/my-bus', 'என் பேருந்து & நேரடிக் கண்காணிப்பு'],
    ['/my-schedule', 'என் ஏற்றும் & இறக்கும் அட்டவணை'],
    ['/my-attendance', 'என் வருகை'],
  ]) {
    await student.goto(`/#${path}`);
    await expect(student.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectGoodLayout(student);
  }
  await other.close();
});

/**
 * The visible texts and labels of a page that are still English texts of the dictionary: every text that has
 * Tamil must show in Tamil. Names, numbers and other data are not dictionary texts, so they do not count.
 */
async function untranslated(page) {
  const { default: ta } = await import('../../src/i18n/ta.js');
  const shown = await page.evaluate(() => {
    const texts = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      if (text && node.parentElement?.checkVisibility()) texts.add(text);
    }
    for (const element of document.querySelectorAll('[aria-label], [placeholder], [title]'))
      for (const name of ['aria-label', 'placeholder', 'title'])
        if (element.hasAttribute(name) && element.checkVisibility()) texts.add(element.getAttribute(name).trim());
    return [...texts];
  });
  return shown.filter((text) => text in ta && ta[text] !== text);
}

/**
 * Office accounts and the attendant (25 Dec 2026, office screens in Tamil): each new account logs in in Tamil, every
 * page of its menu shows no English text that has a Tamil translation, and the language goes back to English.
 */
test('the Super Admin, office and attendant pages show in Tamil, and go back to English', async ({ browser, request }, info) => {
  test.setTimeout(240_000);
  const superAdmin = await apiOf(request, PEOPLE.superAdmin);
  const tag = unique(info).toLowerCase();
  const accounts = [
    { role: 'super_admin', profile: { type: 'staff', employeeCode: `E2E-SA-${tag}`, jobTitle: 'Test' } },
    { role: 'transport_admin', profile: { type: 'staff', employeeCode: `E2E-TA-${tag}`, jobTitle: 'Test' } },
    { role: 'transport_staff', profile: { type: 'staff', employeeCode: `E2E-ST-${tag}`, jobTitle: 'Test' } },
    { role: 'attendant', profile: { type: 'attendant', gender: 'female', idNumber: '' } },
  ];
  const found = {};
  for (const { role, profile } of accounts) {
    const email = `e2e-lang-${role.replace('_', '-')}-${tag}@example.com`;
    const created = await superAdmin('POST', '/users', { email, name: `Tamil test ${role}`, phone: null, role, profile });
    await request.post('/api/v1/auth/set-password', {
      headers: { 'X-Requested-With': 'bell' },
      data: { token: created.link.token, password: passwordFor(email) },
    });
    const context = await browser.newContext({ ...info.project.use });
    const own = await context.newPage();
    // Any home heading, but not the login page's own, which is there before the login has finished.
    await loginInTamil(own, email, /^(?!உள்நுழை$).+/);
    const menu = own.getByRole('button', { name: 'மெனுவைத் திற' });
    if (await menu.isVisible()) await menu.click();
    await expect(own.getByRole('navigation', { name: 'முதன்மை' })).toBeVisible();
    const paths = await own
      .getByRole('navigation', { name: 'முதன்மை' })
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      await own.goto(`/${path}`);
      await own.getByRole('heading', { level: 1 }).first().waitFor();
      await own.waitForLoadState('networkidle');
      const english = await untranslated(own);
      if (english.length) found[`${role} ${path}`] = english;
    }
    if (await menu.isVisible()) await menu.click();
    await own.getByRole('button', { name: 'English' }).click();
    await expect(own.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    await expect(own.getByRole('navigation', { name: 'Main' })).toBeAttached();
    await context.close();
  }
  expect(found).toEqual({});
});
