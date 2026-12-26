import { readFile } from 'node:fs/promises';
import { expect, expectGoodLayout, expectHeading, login, passwordFor, PEOPLE, test, unique, withoutSecrets } from './helpers.js';

const OFFICE_MENU = [
  ...['Dashboard', 'Schools', 'Fleet', 'People', 'Routes & Stops', 'Seat Management'],
  ...['Trips & Schedules', 'Live Tracking', 'Parent Concerns', 'Reports & Analytics', 'Administration', 'Settings'],
];
const openMenu = async (page) => {
  const button = page.getByRole('button', { name: 'Open menu' });
  if (await button.isVisible()) await button.click();
};
const menuItems = async (page) => {
  await openMenu(page);
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  // allInnerTexts does not wait: on a phone the menu's links appear just after the tap.
  await expect(links.first()).toBeVisible();
  return links.allInnerTexts();
};

test('the login page explains a wrong password without saying what was wrong', async ({ page }) => {
  await login(page, PEOPLE.inactive); // The right password of an inactive account.
  await expect(page.getByRole('alert')).toHaveText('The email or password is wrong, or the account is not active.');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  await expectGoodLayout(page);
});

test('without email on the server, the login page sends people to the transport office for a new password', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText("Forgot your password, or no account yet? Ask your school's transport office.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Forgot your password?' })).toHaveCount(0);
});

test('simulated accounts cannot log in to real data', async ({ page }) => {
  await login(
    page,
    PEOPLE.inactive.replace(/\d+/, (number) => Number(number) + 1),
    { simulated: false },
  );
  await expect(page.getByRole('alert')).toContainText('The email or password is wrong');
});

for (const [role, menu, heading, text] of [
  ['superAdmin', OFFICE_MENU, 'Dashboard', 'Recent activity'],
  ['admin', OFFICE_MENU, 'Dashboard', 'Recent activity'],
  ['driver', ['My trips'], 'Home', 'Driving licence'],
  ['parent', ['Home', 'Live Tracking', 'My Children', 'Concerns', 'Settings'], 'Home', /^Your child(ren)?$/],
])
  test(`${role} sees the home page and menu of that role`, async ({ page }) => {
    await login(page, PEOPLE[role]);
    await expectHeading(page, heading);
    await expect(page.getByRole('heading', { name: text })).toBeVisible();
    await expect(page.getByText('Simulated data', { exact: true })).toBeVisible();
    await expectGoodLayout(page);
    expect((await menuItems(page)).map((item) => item.trim())).toEqual(menu);
  });

test('Transport Staff see only the modules their duties allow', async ({ page }) => {
  await login(page, PEOPLE.staff);
  await expectHeading(page, 'Dashboard');
  expect((await menuItems(page)).map((item) => item.trim())).toEqual([
    ...['Dashboard', 'Schools', 'People', 'Routes & Stops', 'Seat Management'],
    ...['Trips & Schedules', 'Parent Concerns', 'Administration', 'Settings'],
  ]);
  await expect(page.getByRole('link', { name: 'Add student', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Parent concerns', exact: true })).toBeVisible();
  await page.goto('/#/students');
  const tabs = page.getByRole('navigation', { name: 'People tabs', exact: true });
  await expect(tabs.getByRole('link', { name: 'Students' })).toHaveAttribute('aria-current', 'page');
  await expect(tabs.getByRole('link', { name: 'Parents' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Drivers' })).toHaveCount(0);
  await expectGoodLayout(page);
});

test('module tabs keep related pages together and My Account stays in the account menu', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/trips' });
  await expectHeading(page, 'Trips');
  const tabs = page.getByRole('navigation', { name: 'Trips & Schedules tabs', exact: true });
  await expect(tabs.getByRole('link', { name: 'Trips' })).toHaveAttribute('aria-current', 'page');
  await expect(tabs.getByRole('link', { name: 'Simulator' })).toBeVisible();
  await tabs.getByRole('link', { name: 'Schedules' }).click();
  await expectHeading(page, 'Transport schedules');
  await page.goBack();
  await expectHeading(page, 'Trips');
  expect((await menuItems(page)).map((item) => item.trim())).not.toContain('My Account');
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await expect(page.getByRole('link', { name: 'My account' })).toBeVisible();
});

test('nested links keep their module active and quick actions follow the role', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/students/new' });
  await expectHeading(page, 'Add student');
  const tabs = page.getByRole('navigation', { name: 'People tabs', exact: true });
  await expect(tabs.getByRole('link', { name: 'Students' })).toHaveAttribute('aria-current', 'page');
  await openMenu(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'People' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto('/#/');
  await expectHeading(page, 'Dashboard');
  for (const name of ['Add student', 'Add bus', 'New route', 'Trips', 'Live map', 'Parent concerns'])
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  await expectGoodLayout(page);
});

test('parent mobile quick menu highlights only the active tab', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Quick menu is shown on mobile');
  await login(page, PEOPLE.parent, { path: '/schedule' });
  await expectHeading(page, 'Transport schedule');
  const quick = page.getByRole('navigation', { name: 'Quick menu' });
  await expect(quick.getByRole('link', { name: 'Schedule' })).toHaveAttribute('aria-current', 'page');
  await expect(quick.getByRole('link', { name: 'Children' })).not.toHaveAttribute('aria-current', 'page');
  await page.goto('/#/records');
  await expectHeading(page, 'Records and privacy');
  await expect(quick.getByRole('link', { name: 'Children' })).toHaveAttribute('aria-current', 'page');
});

test('a typed address does not open a page that the role may not see', async ({ page }) => {
  await login(page, PEOPLE.parent, { path: '/users' });
  await expectHeading(page, 'No access');
  await expectGoodLayout(page);
});

test('a login survives a reload, and a logout does not', async ({ page }) => {
  await login(page, PEOPLE.driver);
  await expectHeading(page, 'Home');
  await page.reload();
  await expectHeading(page, 'Home');
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByText('You have logged out.')).toBeVisible();
  await page.reload();
  await expectHeading(page, 'Log in');
});

test('a logout in one tab logs out the other tab', async ({ page, context }) => {
  await login(page, PEOPLE.driver);
  await expectHeading(page, 'Home');
  const second = await context.newPage();
  await second.goto('/');
  await expectHeading(second, 'Home');
  await second.getByRole('button', { name: /^Account menu/ }).click();
  await second.getByRole('button', { name: 'Log out' }).click();
  await expectHeading(page, 'Log in');
});

// Found while investigating F-22: a login in another tab rebuilt every tab, and a half-filled form was lost.
test('a login in another tab keeps this tab as it is, unless another person logged in', async ({ page, context }) => {
  await login(page, PEOPLE.admin, { path: '/users/new' });
  await page.getByLabel('Role').selectOption({ label: 'Transport Staff' });
  await page.getByLabel('Name', { exact: true }).fill('Half-filled form');
  const second = await context.newPage();
  await second.goto('/');
  await expectHeading(second, 'Dashboard');
  // What a login in the second tab tells the others; the login cookie still belongs to the same person.
  const tell = () => second.evaluate(() => new BroadcastChannel('bell-session').postMessage('changed'));
  const renewed = page.waitForResponse((answer) => answer.url().endsWith('/api/v1/auth/refresh'));
  await tell();
  expect((await renewed).status()).toBe(200);
  await expect(page.getByLabel('Role')).toHaveValue('transport_staff');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Half-filled form');

  // Now another person logs in in this browser: this tab follows.
  const answer = await withoutSecrets(
    context.request.post('/api/v1/auth/login', {
      headers: { 'X-Requested-With': 'bell' },
      data: { email: PEOPLE.driver, password: passwordFor(PEOPLE.driver), environment: 'simulation' },
    }),
  );
  expect(answer.status()).toBe(200);
  await tell();
  // The tab is now the driver's, on the same address, which a driver may not open.
  await expectHeading(page, 'No access');
  await expect(page.getByLabel('Role')).toHaveCount(0);
});

test('an ended session leads to the login page and back to the same place', async ({ page, request }) => {
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  const [cookie] = await page.context().cookies('http://127.0.0.1/api/v1/auth');
  const headers = { 'X-Requested-With': 'bell', Cookie: `${cookie.name}=${cookie.value}` };
  expect((await withoutSecrets(request.post('/api/v1/auth/logout', { headers }))).status()).toBe(204);
  await page.goto('/#/users');
  await expect(page.getByText('Your session has ended. Please log in again.')).toBeVisible();
  await login(page, PEOPLE.admin, { path: '/users' });
  await expectHeading(page, 'Users');
});

test('an administrator registers a driver, who activates the account and is later deactivated', async ({
  page,
  browser,
}, info) => {
  test.slow();
  const id = unique(info);
  const email = `e2e-${id}@example.com`.toLowerCase();
  await login(page, PEOPLE.admin, { path: '/users' });
  await page.getByRole('link', { name: 'Add user' }).click();
  await page.getByLabel('Role').selectOption({ label: 'Driver' });
  await expect(page.getByLabel('Role').getByRole('option', { name: 'Super Admin' })).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('Browser Test');
  await page.getByLabel('Email').fill(PEOPLE.driver);
  await page.getByLabel('Licence number').fill(`E2E-${id}`);
  await page.getByLabel('Licence valid until').fill('2031-01-31');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Email is already in use')).toBeVisible();
  await expectGoodLayout(page);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Create account' }).click();
  const link = await page.getByLabel('One-time link').inputValue();
  await expectGoodLayout(page);

  const other = await browser.newContext();
  const driver = await other.newPage();
  await driver.goto(link);
  await expectHeading(driver, 'Choose your password');
  await expect.poll(() => driver.url()).not.toContain('token');
  await expectGoodLayout(driver);
  await driver.getByLabel('New password', { exact: true }).fill('four-unrelated-words');
  await driver.getByLabel('Repeat new password', { exact: true }).fill('four-unrelated-words');
  await driver.getByRole('button', { name: 'Save password' }).click();
  await driver.getByRole('button', { name: 'Go to login' }).click();
  await login(driver, email, { password: 'four-unrelated-words' });
  await expect(driver.getByText(`E2E-${id}`)).toBeVisible();

  await page.getByRole('link', { name: 'Open account' }).click();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'Deactivate' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('End of the browser test');
  await expectGoodLayout(page);
  await dialog.getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('The account is inactive and all its sessions have ended.')).toBeVisible();
  // The open app keeps a real-time connection for notifications (Phase 10). The server closes it when the
  // account is deactivated, so the driver is sent to the login page at once, without doing anything.
  await expect(driver.getByText('Your session has ended. Please log in again.')).toBeVisible();
  await other.close();
});

test('search and filters find people', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/users' });
  await page.getByLabel('Search').fill('admin1@example');
  await page.getByLabel('Role').selectOption({ label: 'Super Admin' });
  await expect(page.getByText('1 to 1 of 1')).toBeVisible();
  await expect(page.getByRole('link', { name: /superadmin1@example\.com/ })).toBeVisible();
  await expectGoodLayout(page);
  await page.getByRole('link', { name: /superadmin1@example\.com/ }).click();
  await expect(page.getByRole('heading', { name: 'Details' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deactivate' })).toHaveCount(0); // Above this administrator.
  // The activity history belongs to the audit log, which only Super Admin reads by default.
  await expect(page.getByRole('heading', { name: 'Activity' })).toHaveCount(0);
});

test('the account page shows sessions, activity and a checked password form', async ({ page }) => {
  await login(page, PEOPLE.parent, { path: '/account' });
  await expect(page.getByText(/\(this device\)/)).toBeVisible();
  await page.getByLabel('Current password').fill('not-my-password');
  await page.getByLabel('New password', { exact: true }).fill('another-long-password');
  await page.getByLabel('Repeat new password', { exact: true }).fill('something-different');
  await page.getByLabel('Current password').focus();
  await expect(page.getByText('does not match the new password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change password' })).toBeDisabled();
  await expectGoodLayout(page);
});

test('a Super Admin adds and deletes a role', async ({ page }, info) => {
  const name = `E2E ${unique(info)}`;
  await login(page, PEOPLE.superAdmin, { path: '/roles' });
  await expectHeading(page, 'Roles');
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'Add role' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('View students and stops').first().check();
  await expectGoodLayout(page);
  await dialog.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByText(`The role ${name} is saved.`)).toBeVisible();
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete role' }).click();
  await expect(page.getByText(`The role ${name} is deleted.`)).toBeVisible();
});

test('the audit log can be filtered', async ({ page }) => {
  await login(page, PEOPLE.superAdmin, { path: '/audit' });
  await page.getByLabel('Event').selectOption({ label: 'Login' });
  await page.getByLabel('Result').selectOption({ label: 'Done' });
  await expect(page.getByText(/^1 to /)).toBeVisible();
  await expectGoodLayout(page);
});

test('the audit log finds one person and downloads the filtered log', async ({ page }) => {
  await login(page, PEOPLE.superAdmin, { path: '/audit' });
  await page.getByLabel('Search a person').fill('admin1@');
  await page.getByLabel('Person', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Event').selectOption({ label: 'Login' });
  await expect(page.getByText(/^1 to /)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const text = await readFile(await (await download).path(), 'utf8');
  const [header, ...rows] = text
    .replace(/^\ufeff/, '')
    .trim()
    .split('\r\n');
  expect(header).toContain('"Time (UTC)","Event","Result","Person"');
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => row.includes('"auth.login"'))).toBe(true);
  await expectGoodLayout(page);
});

test('a Super Admin sees open sessions and ends one session of a driver', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'desktop', 'One session change at a time');
  // A driver account no other browser test uses, so no other test loses its session.
  const driver = `driver9@${PEOPLE.driver.split('@')[1]}`;
  const headers = { 'X-Requested-With': 'bell' };
  const answer = await request.post('/api/v1/auth/login', {
    headers,
    data: { email: driver, password: passwordFor(driver), environment: 'simulation' },
  });
  expect(answer.ok()).toBe(true);
  const { accessToken, user } = await answer.json();
  const asDriver = () =>
    withoutSecrets(request.get('/api/v1/me', { headers: { ...headers, Authorization: `Bearer ${accessToken}` } }));
  expect((await asDriver()).status()).toBe(200);

  await login(page, PEOPLE.superAdmin, { path: '/sessions' });
  await expectHeading(page, 'User sessions');
  await expect(page.getByText('Open sessions', { exact: true })).toBeVisible();
  await expect(page.getByText('Logins in the last 24 hours')).toBeVisible();
  await expectGoodLayout(page);
  // The newest session of this driver is the one just opened: the list is ordered by last activity.
  await page
    .getByRole('button', { name: new RegExp(`^End session of ${user.name} `) })
    .first()
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();
  await expect(page.getByText(new RegExp(`^The session of ${user.name} on .+ has ended\\.$`))).toBeVisible();
  expect((await asDriver()).status()).toBe(401);

  // The ended session stays listed, with who ended it.
  await page.getByRole('button', { name: 'Ended', exact: true }).click();
  await page.getByLabel('Search a person').fill(driver);
  await expect(page.getByText(/^Ended sessions/)).toBeVisible();
  await expect(page.getByText(/ended by an administrator \(.+\)\./).first()).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(`^End session of ${user.name} `) })).toHaveCount(0);
  await expectGoodLayout(page);
});

test('the sessions page filters each view and says how many match', async ({ page }) => {
  await login(page, PEOPLE.superAdmin, { path: '/sessions' });
  await expect(page.getByTestId('session-count')).toHaveText(/^\d+ sessions? found$/);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Super Admin' });
  await page.getByLabel('Device', { exact: true }).selectOption({ label: 'Windows' });
  // This very session was opened with role and device recorded, so the filters find it.
  await expect(page.getByText(/\(this session\)/)).toBeVisible();
  await page.getByLabel('Last activity from').fill('2020-01-01');
  await page.getByLabel('Last activity to').fill('2020-01-02');
  await expect(page.getByTestId('session-count')).toHaveText('0 sessions found');
  await expect(page.getByText('No open sessions match.')).toBeVisible();
  for (const name of ['Expired', 'Open']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await expectGoodLayout(page);
});

test('the audit log states the retention of new entries and the device of logins', async ({ page }) => {
  await login(page, PEOPLE.superAdmin, { path: '/audit' });
  await expect(page.getByTestId('retention')).toHaveText(/^New entries are kept for \d+ days\./);
  await page.getByLabel('Event').selectOption({ label: 'Login' });
  await expect(page.getByText(/, on Chrome on Windows$/).first()).toBeVisible();
});

test('a Transport Admin gets neither the audit log nor the sessions overview by default', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/users' });
  const tabs = page.getByRole('navigation', { name: 'Administration tabs', exact: true });
  await expect(tabs.getByRole('link', { name: 'Users' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Audit Logs' })).toHaveCount(0);
  await expect(tabs.getByRole('link', { name: 'User Sessions' })).toHaveCount(0);
  for (const path of ['/audit', '/sessions']) {
    await page.goto(`/#${path}`);
    await expectHeading(page, 'No access');
  }
});

for (const who of ['driver', 'parent', 'student']) {
  test(`a ${who} gets neither the audit log nor the sessions page`, async ({ page }) => {
    await login(page, PEOPLE[who]);
    for (const path of ['/audit', '/sessions']) {
      await page.goto(`/#${path}`);
      await expectHeading(page, 'No access');
    }
  });
}

test('staff without account management do not get the sessions page', async ({ page }) => {
  await login(page, PEOPLE.staff, { path: '/sessions' });
  await expect(page.getByRole('heading', { name: 'User sessions' })).toBeHidden();
});

test('the notification panel and account menu work with the keyboard', async ({ page }) => {
  await login(page, PEOPLE.parent);
  const button = page.getByRole('button', { name: /^Notifications/ });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'All notifications' })).toBeVisible();
  await expectGoodLayout(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'All notifications' })).toBeHidden();
  await expect(button).toBeFocused();
});

// Second factor (harden-security-and-recovery): an office account turns it on from its account page, then logs in
// with the code from the app, and with a recovery code when the phone is lost. A fresh account, so the codes of
// other tests are not touched.
test('an office account turns on the second factor and logs in with a code', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const { codeAt, fromBase32, stepOf } = await import('../../../backend/src/utils/totp.js');
  const email = `e2e-mfa-${unique(info)}@example.com`.toLowerCase();
  await login(page, PEOPLE.superAdmin, { path: '/users' });
  await page.getByRole('link', { name: 'Add user' }).click();
  await page.getByLabel('Role').selectOption({ label: 'Transport Admin' });
  await expect(page.getByLabel('Role')).toHaveValue('transport_admin');
  await page.getByLabel('Name', { exact: true }).fill('Second Factor Test');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Employee code').fill(`E2E-${unique(info)}`);
  await page.getByLabel('Job title').fill('Transport officer');
  await page.getByRole('button', { name: 'Create account' }).click();
  const link = await page.getByLabel('One-time link').inputValue();

  const other = await browser.newContext();
  const person = await other.newPage();
  await person.goto(link);
  await person.getByLabel('New password', { exact: true }).fill('four-unrelated-words');
  await person.getByLabel('Repeat new password', { exact: true }).fill('four-unrelated-words');
  await person.getByRole('button', { name: 'Save password' }).click();
  await person.getByRole('button', { name: 'Go to login' }).click();
  await login(person, email, { password: 'four-unrelated-words', path: '/account' });

  const card = person.locator('section').filter({ has: person.getByRole('heading', { name: /Second factor/ }) });
  await card.getByLabel('Password').fill('four-unrelated-words');
  await card.getByRole('button', { name: 'Set up' }).click();
  await expect(card.getByRole('img', { name: 'QR code for the authenticator app' })).toBeVisible();
  const secret = fromBase32((await card.locator('.font-mono').first().innerText()).trim());
  await card.getByLabel('Code shown in the app').fill(codeAt(secret, stepOf(Date.now()) + 5));
  await card.getByRole('button', { name: 'Turn on' }).click();
  await expect(card.getByRole('alert')).toBeVisible(); // A code from the future is refused.
  await card.getByLabel('Code shown in the app').fill(codeAt(secret, stepOf(Date.now())));
  await card.getByRole('button', { name: 'Turn on' }).click();
  const codeItems = card.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(codeItems).toHaveCount(10);
  const codes = await codeItems.allInnerTexts();
  await expectGoodLayout(person);
  await card.getByRole('button', { name: 'I have kept them' }).click();
  await expect(card.getByText('10 recovery codes left.')).toBeVisible();

  // A new login asks for the code. The code just used is refused (a code works once), so the test waits for the next.
  await person.getByRole('button', { name: /Account menu for/ }).click();
  await person.getByRole('button', { name: 'Log out' }).click();
  await login(person, email, { password: 'four-unrelated-words' });
  await expectHeading(person, 'Enter your code');
  await expect(person.getByLabel('Code from the app')).toHaveAttribute('autocomplete', 'one-time-code');
  await expectGoodLayout(person);
  await person.getByLabel('Code from the app').fill(codeAt(secret, stepOf(Date.now()) - 20));
  await person.getByRole('button', { name: 'Continue' }).click();
  await expect(person.getByRole('alert')).toBeVisible();
  await expectHeading(person, 'Enter your code');
  await person.getByRole('button', { name: /Use a recovery code/ }).click();
  await person.getByLabel('Recovery code').fill(codes[0]);
  await person.getByRole('button', { name: 'Continue' }).click();
  await expect(person.getByRole('heading', { level: 1 })).not.toHaveText('Enter your code');
  await other.close();

  // The Super Admin sees that it is on, and can reset it with a reason.
  await page.getByRole('link', { name: 'Open account' }).click();
  await expect(page.getByText('On (authenticator app)')).toBeVisible();
  await page.getByRole('button', { name: 'Reset second factor' }).click();
  await page
    .getByRole('dialog')
    .getByLabel(/Reason/)
    .fill('Lost phone, checked by a call');
  await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByText(/The second factor is removed/)).toBeVisible();
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('End of the browser test');
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
});
