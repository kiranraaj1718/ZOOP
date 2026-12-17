import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base } from '@playwright/test';
import { loadEnv } from '../../../scripts/lib/env.mjs';

const file = new URL('../../../.env.demo', import.meta.url);
if (!existsSync(file)) throw new Error('There are no simulated accounts yet. Run: npm run seed');
export const { DEMO_PASSWORD } = parseEnv(readFileSync(file, 'utf8'));
const { CITY } = loadEnv();

export const PEOPLE = {
  superAdmin: 'superadmin1@example.com',
  admin: 'admin1@example.com',
  staff: 'staff3@example.com',
  driver: `driver1@${CITY}.example.com`,
  parent: `parent1@${CITY}.example.com`,
  // A different one each time, because failed logins are limited per account. Every 40th parent is inactive.
  inactive: `parent${40 * (1 + Math.floor(Math.random() * 33))}@${CITY}.example.com`,
};

/** Every test fails if the page reports an error. Refused requests are expected in some tests. */
export const test = base.extend({
  problems: [
    async ({ page }, use) => {
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && !/status of 4\d\d|ERR_FAILED/.test(message.text())) problems.push(message.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function login(page, email, { path = '/', password = DEMO_PASSWORD, simulated = true } = {}) {
  await page.goto(`/#${path}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  if (simulated) await page.getByLabel(/Use simulated data/).check();
  await page.getByRole('button', { name: 'Log in' }).click();
}
export const expectHeading = (page, name) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

export async function expectGoodLayout(page) {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // Leaflet's own attribution and zoom controls are not part of this code.
    .exclude('.leaflet-control-container')
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(' | ')}`)).toEqual([]);
}
