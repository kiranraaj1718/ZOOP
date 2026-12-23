import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base } from '@playwright/test';
import { loadEnv } from '../../../scripts/lib/env.mjs';

const file = new URL('../../../.env.demo', import.meta.url);
if (!existsSync(file)) throw new Error('There are no simulated accounts yet. Run: npm run seed');
export const { DEMO_PASSWORD } = parseEnv(readFileSync(file, 'utf8'));
const { CITY } = loadEnv();
const { cities } = JSON.parse(readFileSync(new URL('../../../config/cities.json', import.meta.url), 'utf8'));
const schoolFile = new URL(`../../../data/demo/${CITY}/school.json`, import.meta.url);
const importedSchool = existsSync(schoolFile) ? JSON.parse(readFileSync(schoolFile, 'utf8')) : null;
export const city = importedSchool
  ? { ...cities[CITY], demoSchool: { name: importedSchool.name, location: importedSchool.location.coordinates } }
  : cities[CITY];
export const cityKey = CITY;
// Short enough for codes of 20 characters with "E2E-" in front; two random characters part tests started in the same millisecond.
export const unique = (info) =>
  `${info.project.name.slice(0, 3)}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4).padEnd(2, '0')}`.toUpperCase();

export const PEOPLE = {
  superAdmin: 'superadmin1@example.com',
  admin: 'admin1@example.com',
  staff: 'staff3@example.com',
  driver: `driver1@${CITY}.example.com`,
  parent: `parent1@${CITY}.example.com`,
  student: `student1@${CITY}.example.com`,
  // A different one each time, because failed logins are limited per account. Every 40th parent is inactive.
  inactive: `parent${40 * (1 + Math.floor(Math.random() * 33))}@${CITY}.example.com`,
};

export function passwordFor(identifier) {
  const lower = String(identifier).trim().toLowerCase();
  if (/^(driver\d+|e2e-driver)/i.test(lower) && lower.includes(`@${CITY}.example.com`)) return 'driver';
  if (/^(parent\d+|family\d+)@/i.test(lower) && lower.includes(`@${CITY}.example.com`)) return 'parent';
  if (/^student\d+@/i.test(lower) && lower.includes(`@${CITY}.example.com`)) return 'student';
  return DEMO_PASSWORD;
}

/** Every test fails if the page reports an error. Refused requests and simulated outages are expected in some tests. */
/**
 * A plain light-grey tile, a 256 x 256 PNG made here. The maps take their background from
 * tile.openstreetmap.org; in the tests every such request is answered with this image, so that a slow or
 * missing internet connection cannot fail a test. Set E2E_MAP_TILES=online to load the real tiles.
 */
function blankTile(size = 256, grey = 0xee) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 0, 0, 0, 0], 8); // 8 bits, greyscale, no interlace
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, grey)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}
export const BLANK_TILE = blankTile();
export const TILE_REQUESTS = 'https://tile.openstreetmap.org/**';

export const test = base.extend({
  offlineTiles: [
    async ({ context }, use) => {
      const served = { count: 0 };
      if (process.env.E2E_MAP_TILES !== 'online')
        await context.route(TILE_REQUESTS, (route) => {
          served.count += 1;
          return route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_TILE });
        });
      await use(served);
    },
    { auto: true },
  ],
  problems: [
    async ({ page }, use) => {
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && !/status of (4\d\d|503)|ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(message.text()))
          problems.push(message.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function login(page, email, { path = '/', password = passwordFor(email), simulated = true } = {}) {
  await page.goto(`/#${path}`);
  if (simulated) await page.getByLabel(/Use simulated data/).check();
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}
export const expectHeading = (page, name) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

export async function expectGoodLayout(page) {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // Leaflet's own attribution and zoom controls are not part of this code. Markers lie where the places
    // are, so some are close together; every place is also in a list.
    .exclude('.leaflet-control-container')
    .exclude('.leaflet-marker-pane')
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(' | ')}`)).toEqual([]);
}

/** Forms ask for the school only when the simulated data holds more than one. */
export async function chooseSchool(page) {
  await page.getByRole('main').locator('form').first().waitFor();
  const school = page.getByLabel('School', { exact: true });
  if (await school.isVisible()) await school.selectOption({ label: city.demoSchool.name });
}

/**
 * When a request fails, Playwright prints its headers in the error. Tokens and cookies must not end up in the test
 * output, so they are replaced before the error is reported.
 */
export function hideSecrets(error) {
  for (const key of ['message', 'stack'])
    if (typeof error?.[key] === 'string')
      error[key] = error[key]
        .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1<hidden>')
        .replace(/((?:^|\s|-\s)(?:cookie|set-cookie):\s*)[^\n]+/gim, '$1<hidden>');
  return error;
}

/** Runs a request that carries a token or cookie, keeping them out of the error if it fails. */
export async function withoutSecrets(call) {
  try {
    return await call;
  } catch (error) {
    throw hideSecrets(error);
  }
}

/** Calls the API directly, to prepare records that a test needs but does not test. */
export async function apiOf(request, email) {
  const headers = { 'X-Requested-With': 'bell' };
  const login = await request.post('/api/v1/auth/login', {
    headers,
    data: { email, password: passwordFor(email), environment: 'simulation' },
  });
  const { accessToken } = await login.json();
  return async (method, path, data) => {
    const answer = await withoutSecrets(
      request.fetch(`/api/v1${path}`, {
        ...{ method, data },
        headers: { ...headers, Authorization: `Bearer ${accessToken}` },
      }),
    );
    if (!answer.ok()) throw new Error(`${method} ${path}: ${await answer.text()}`);
    return answer.status() === 204 ? null : answer.json();
  };
}
export const inDays = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE');
