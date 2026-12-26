import { expect, login, PEOPLE, test } from './helpers.js';
import { APP_POLICY, toHeader } from '../../../shared/csp.js';

/**
 * The production build under the content security policy (harden-security-and-recovery 3.2, X-06). Runs only
 * against "vite preview" of the built app, which sends the policy (E2E_CSP=true): the development server does not.
 * Every page of every role is opened, including maps with tiles and live updates, and the browser must report no
 * policy violation.
 */
test.skip(process.env.E2E_CSP !== 'true', 'Runs against the production build only (E2E_CSP=true)');

const PAGES = {
  [PEOPLE.superAdmin]: ['/', '/live', '/trips', '/users', '/audit', '/sessions', '/status', '/settings', '/account'],
  [PEOPLE.admin]: ['/', '/live', '/routes', '/route-builder', '/stops', '/students', '/attendance', '/analytics'],
  [PEOPLE.parent]: ['/', '/track', '/children', '/history', '/notifications'],
  [PEOPLE.driver]: ['/'],
  [PEOPLE.student]: ['/my-bus', '/my-schedule'],
};

test.beforeEach(async ({ page }) => {
  // Collected in the page, from the start of every document.
  await page.addInitScript(() => {
    window.policyViolations = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      window.policyViolations.push(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`),
    );
  });
});

test('the app is served with the shared policy', async ({ page, problems }) => {
  const response = await page.goto('/');
  expect(response.headers()['content-security-policy']).toBe(toHeader(APP_POLICY));
  // The check below would see a violation: an inline script is blocked and reported.
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.inlineRan = true';
    document.body.append(script);
  });
  await expect.poll(() => page.evaluate(() => window.policyViolations.length)).toBe(1);
  expect(await page.evaluate(() => window.inlineRan)).toBeUndefined();
  // The browser also reports the blocked script on the console, which the shared check counts as a problem.
  expect(problems).toEqual([expect.stringContaining('violates the following Content Security Policy')]);
  problems.length = 0;
});

for (const [person, paths] of Object.entries(PAGES)) {
  test(`no policy violation on the pages of ${person.split('@')[0]}`, async ({ page }) => {
    test.setTimeout(120_000);
    const messages = [];
    page.on('console', (message) => {
      if (/Content Security Policy/i.test(message.text())) messages.push(message.text());
    });
    await login(page, person, { path: paths[0] });
    for (const path of paths) {
      await page.goto(`/#${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Maps, tiles and live updates have time to load.
      await page.waitForTimeout(1500);
    }
    expect(await page.evaluate(() => window.policyViolations)).toEqual([]);
    expect(messages).toEqual([]);
  });
}
