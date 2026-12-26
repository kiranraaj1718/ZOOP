import { readFileSync } from 'node:fs';
import { DEMO_PASSWORD, expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';

function loadRepresentativeCredentials() {
  const doc = readFileSync(new URL('../../../docs/demo-credentials.md', import.meta.url), 'utf8');
  const rows = new Map();
  for (const line of doc.split('\n')) {
    if (!line.startsWith('| ') || line.startsWith('| Role |') || line.startsWith('| ---')) continue;
    const cols = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim().replace(/^`|`$/g, ''));
    if (cols.length >= 5) rows.set(cols[0], { name: cols[1], username: cols[2], email: cols[3], password: cols[4] });
  }
  return rows;
}

test.describe('simplified demo credentials and student portal', () => {
  test('logs in all six roles cleanly and rejects username login in live mode', async ({ page, request }) => {
    const creds = loadRepresentativeCredentials();
    const studentCred = creds.get('Student');
    const parentCred = creds.get('Parent');
    const driverCred = creds.get('Driver');
    expect(studentCred?.username).not.toBe('—');
    expect(parentCred?.username).not.toBe('—');
    expect(driverCred?.username).not.toBe('—');

    // Non-email usernames are blocked in live mode both in browser input validation and at the API.
    await page.goto('/#/');
    const emailField = page.getByLabel('Email');
    await emailField.fill(studentCred.username);
    await page.getByLabel('Password', { exact: true }).fill('student');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    expect(await emailField.evaluate((el) => el.validity.typeMismatch)).toBe(true);
    const liveRes = await request.post('/api/v1/auth/login', {
      headers: { 'X-Requested-With': 'bell' },
      data: { email: studentCred.username, password: 'student', environment: 'live' },
    });
    expect(liveRes.status()).toBe(400);

    // Super Admin, Transport Admin, Transport Staff (email login)
    for (const [email, heading] of [
      [PEOPLE.superAdmin, 'Dashboard'],
      [PEOPLE.admin, 'Dashboard'],
      [PEOPLE.staff, 'Dashboard'],
    ]) {
      await login(page, email, { password: DEMO_PASSWORD });
      await expectHeading(page, heading);
      await page.getByRole('button', { name: /Account menu/ }).click();
      await page.getByRole('button', { name: 'Log out' }).click();
    }

    // Driver (username login + "driver")
    await login(page, driverCred.username.toUpperCase(), { password: 'driver' });
    await expectHeading(page, 'Home');
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out' }).click();

    // Parent (username login + "parent")
    await login(page, parentCred.username, { password: 'parent' });
    await expectHeading(page, 'Home');
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('button', { name: 'Log out' }).click();
  });

  test('student portal shows own dashboard, bus/route, live tracking, schedule, attendance, account and blocks other portals', async ({
    page,
  }, info) => {
    const creds = loadRepresentativeCredentials();
    const studentCred = creds.get('Student');
    const isMobile = info.project.name === 'mobile';
    const nav = () => page.getByRole('navigation', { name: isMobile ? 'Quick menu' : 'Main' });

    await login(page, studentCred.username, { password: 'student' });
    await expectHeading(page, 'Dashboard');
    await expect(page.getByText(`Welcome, ${studentCred.name}`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Assigned bus and route' })).toBeVisible();
    if (isMobile) await expect(nav().getByRole('link')).toHaveCount(4);
    await expectGoodLayout(page);

    await nav()
      .getByRole('link', { name: isMobile ? 'Bus' : 'My Bus & Live' })
      .click();
    await expectHeading(page, 'My bus & live tracking');
    await expect(page.getByText(/Your assigned bus, route and stop/)).toBeVisible();
    await expectGoodLayout(page);

    await nav().getByRole('link', { name: 'Schedule' }).click();
    await expectHeading(page, 'My pickup & drop-off schedule');
    await expect(page.getByRole('list').first()).toBeVisible();
    await expectGoodLayout(page);

    await nav().getByRole('link', { name: 'Attendance' }).click();
    await expectHeading(page, 'My attendance');
    await expectGoodLayout(page);

    await page.getByRole('button', { name: /Account menu/i }).click();
    await page.getByRole('link', { name: 'My account' }).click();
    await expectHeading(page, 'My account');
    await expect(page.getByText(studentCred.email)).toBeVisible();
    await expectGoodLayout(page);

    // Restricted portals must stay inaccessible.
    for (const blocked of ['/#/users', '/#/students', '/#/track', '/#/my-concerns', '/#/drive/1']) {
      await page.goto(blocked);
      await expect(page.getByRole('heading', { name: /cannot open this page|access denied/i })).toBeVisible();
      await expectGoodLayout(page);
    }
  });
});
