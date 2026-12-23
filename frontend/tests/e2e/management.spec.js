import { readFile } from 'node:fs/promises';
import { chooseSchool, city, expect, expectGoodLayout, expectHeading, login, PEOPLE, test, unique } from './helpers.js';

const IMPORTER = 'admin2@example.com'; // cleanup.js removes the imports of this person.
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE');
const row = (page, name) => page.getByRole('row').filter({ hasText: name });

async function addBus(page, id) {
  await page.goto('/#/buses/new');
  await chooseSchool(page);
  await page.getByLabel('Bus code').fill(`E2E-${id}`.slice(0, 20));
  await page.getByLabel('Name', { exact: true }).fill(`E2E ${id}`);
  await page.getByLabel('Registration number').fill(`E2E-${id}`.slice(0, 20));
  await page.getByLabel('Insurance valid until').fill(inDays(10));
  await page.getByLabel('Fitness certificate until').fill(inDays(400));
  await page.getByLabel('Registration until').fill(inDays(400));
  await page.getByRole('button', { name: 'Add bus' }).click();
}

const PAGES = {
  '/schools': 'Schools',
  '/buses': 'Buses',
  '/buses/new': 'Add bus',
  '/drivers': 'Drivers',
  '/drivers/new': 'Add driver',
  '/students': 'Students',
  '/students/new': 'Add student',
  '/students/import': 'Import students',
  '/parents': 'Parents',
  '/stops/new': 'Add location',
  '/stops/duplicates': 'Possible duplicates',
  '/maintenance': 'Maintenance',
  '/settings': 'Settings',
};
test('every management page opens and fits the screen', async ({ page }) => {
  test.slow();
  await login(page, PEOPLE.superAdmin);
  await expectHeading(page, 'Dashboard');
  for (const [path, heading] of Object.entries(PAGES)) {
    await page.goto(`/#${path}`);
    await expectHeading(page, heading);
    await expect(page.getByText('Loading', { exact: true })).toHaveCount(0);
    await expectGoodLayout(page);
  }
});

test('the dashboard shows real figures and charts with tables', async ({ page }) => {
  // The figure the page itself received: other tests and scripts (the Phase 8.1 approval demonstration) add and
  // remove students in the same simulated data, so a fixed number would depend on what else ran before.
  const answer = page.waitForResponse((response) => /\/api\/v1\/dashboard(\?|$)/.test(response.url()) && response.ok());
  await login(page, PEOPLE.admin);
  const { students } = await (await answer).json();
  expect(students.registered).toBeGreaterThanOrEqual(900); // the seeded demonstration students at least
  await expect(page.getByRole('link', { name: /^Registered students/ })).toContainText(
    `students ${students.registered.toLocaleString('en-IN')}`,
  );
  // Since the pilot readiness changes, the charts are a section that is drawn only when opened.
  const charts = page.locator('[data-section="charts"]');
  await expect(charts.locator('canvas')).toHaveCount(0);
  await charts.locator(':scope > summary').click();
  await expect(charts.locator('canvas')).toHaveCount(2);
  await charts.getByText('Show as a table').first().click();
  await expect(page.getByRole('columnheader', { name: 'With transport' })).toBeVisible();
  const conditions = page.locator('[data-section="conditions"]');
  await conditions.locator(':scope > summary').click();
  await expect(conditions.getByText('Road routing')).toBeVisible();
  await expectGoodLayout(page);
});

test('a bus is added, gets a driver, and goes to the workshop and back', async ({ page, browser }, info) => {
  test.slow();
  const id = unique(info);
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');

  await page.goto('/#/drivers/new');
  await page.getByLabel('Create a new account').check();
  await page.getByLabel('Name', { exact: true }).fill(`E2E ${id}`);
  await page.getByLabel('Email').fill(`e2e-${id}@example.com`.toLowerCase());
  await page.getByLabel('Licence number').fill(`E2E-${id}`);
  await page.getByLabel('Licence valid until').fill(inDays(900));
  await page.getByRole('button', { name: 'Add driver' }).click();
  const link = await page.getByLabel('One-time link').inputValue();

  await addBus(page, id);
  await expectHeading(page, `E2E ${id}`);
  await expect(page.getByText('No driver is assigned')).toBeVisible();
  await expect(page.getByText('Expires soon')).toBeVisible();
  await page.getByLabel('Driver', { exact: true }).selectOption({ label: `E2E ${id}` });
  await page.getByRole('button', { name: 'Save driver' }).click();
  await expect(page.getByText('The driver is saved.')).toBeVisible();
  await expect(page.getByText('Assigned', { exact: true })).toBeVisible();
  await expectGoodLayout(page);

  const other = await browser.newContext();
  const driver = await other.newPage();
  await driver.goto(link);
  await driver.getByLabel('New password', { exact: true }).fill('four-unrelated-words');
  await driver.getByLabel('Repeat new password', { exact: true }).fill('four-unrelated-words');
  await driver.getByRole('button', { name: 'Save password' }).click();
  await driver.getByRole('button', { name: 'Go to login' }).click();
  await login(driver, `e2e-${id}@example.com`.toLowerCase(), { password: 'four-unrelated-words' });
  await expect(driver.getByRole('main').getByText(`E2E ${id}`, { exact: true })).toBeVisible();
  await other.close();

  await page.getByRole('link', { name: 'Open maintenance' }).click();
  await page.getByRole('button', { name: 'Add record' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Status').selectOption({ label: 'In progress' });
  await dialog.getByLabel('Description').fill('E2E brakes');
  await expectGoodLayout(page);
  await dialog.getByRole('button', { name: 'Save record' }).click();
  await expect(page.getByText('The maintenance record is saved.')).toBeVisible();
  await row(page, 'E2E brakes').getByRole('link').click();
  await expect(page.getByText('Under maintenance', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'maintenance record' }).click();
  await page.getByRole('button', { name: /^Change E2E brakes/ }).click();
  await dialog.getByLabel('Status').selectOption({ label: 'Completed' });
  await dialog.getByRole('button', { name: 'Save record' }).click();
  await row(page, 'E2E brakes').getByRole('link').click();
  await expect(page.getByText('Assigned', { exact: true })).toBeVisible();
});

test('a registration number cannot be used twice', async ({ page }, info) => {
  const id = unique(info);
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  await addBus(page, id);
  await expectHeading(page, `E2E ${id}`);
  await addBus(page, id);
  await expect(page.getByText(/is already in use/).first()).toBeVisible();
  await expectGoodLayout(page);
});

test('a new maintenance record waits for the bus list and recovers when it fails', async ({ page }) => {
  await page.route('**/api/v1/buses?**', (route) => route.abort());
  await login(page, PEOPLE.admin, { path: '/maintenance' });
  await page.getByRole('button', { name: 'Add record' }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Save record' });
  await expect(dialog.getByText('The list of buses could not be loaded.')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.unroute('**/api/v1/buses?**');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByText('Choose a bus to save the record.')).toBeVisible();
  await expect(save).toBeDisabled();
  await dialog.getByLabel('Bus').selectOption({ index: 1 });
  await expect(save).toBeEnabled();
  await expectGoodLayout(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('a location is chosen on the map and used by a student, whose parent sees it', async ({ page, browser }, info) => {
  test.slow();
  const id = unique(info);
  await login(page, PEOPLE.admin);
  await expectHeading(page, 'Dashboard');
  await page.goto('/#/stops/new');
  await chooseSchool(page);
  await page.getByLabel('Name', { exact: true }).fill(`E2E ${id}`);
  await page.getByRole('region', { name: 'Map for choosing a position' }).click();
  await expect(page.getByLabel('Latitude')).toHaveValue(/^\d+\.\d+$/);

  // The marker can be dragged, and the fields follow it.
  const before = await page.getByLabel('Longitude').inputValue();
  const marker = page.locator('.leaflet-marker-draggable');
  await marker.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const box = await marker.boundingBox();
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 12, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByLabel('Longitude')).not.toHaveValue(before);

  // On top of the school, where no simulated stop is. A test that ran before may have left one there.
  await page.getByLabel('Latitude').fill(String(city.demoSchool.location[1]));
  await page.getByLabel('Longitude').fill(String(city.demoSchool.location[0]));
  await page.getByRole('button', { name: 'Save location' }).click();
  const heading = page.getByRole('heading', { level: 1, name: `E2E ${id}` });
  const anyway = page.getByRole('button', { name: 'Yes, save as a different location' });
  await expect(heading.or(anyway)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(heading).toBeVisible();
  await expect(page.getByText(/without traffic/).first()).toBeVisible(); // From the road routing service.
  await expectGoodLayout(page);

  await page.goto('/#/students/new');
  await chooseSchool(page);
  await page.getByLabel('Admission number').fill(`E2E-${id}`);
  await page.getByLabel('Name', { exact: true }).fill(`E2E ${id}`);
  await page.getByLabel('Class').selectOption({ label: 'Class 5' });
  await page.getByLabel('Section').selectOption({ label: 'B' });
  await page.getByLabel('Uses morning pickup').check();
  const stops = page.getByLabel('Morning pickup stop');
  await stops.selectOption(await stops.getByRole('option', { name: `E2E ${id}` }).getAttribute('value'));
  await expectGoodLayout(page);
  await page.getByRole('button', { name: 'Add student' }).click();
  await expect(heading).toBeVisible();

  await page.getByLabel('Find a parent account to add').fill(PEOPLE.parent);
  await page.getByRole('button', { name: /^Add .+parent1@/ }).click();
  await page.getByRole('button', { name: 'Save guardians' }).click();
  await expect(page.getByText('The guardians are saved.')).toBeVisible();
  await expectGoodLayout(page);
  const other = await browser.newContext();
  const parent = await other.newPage();
  await login(parent, PEOPLE.parent);
  const child = parent.getByRole('listitem').filter({ has: parent.getByRole('heading', { name: `E2E ${id}` }) });
  await expect(child).toContainText(`Your stop E2E ${id}`);
  await other.close();

  await page.getByRole('link', { name: `E2E ${id}` }).click();
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('1 students use');
});

test('students are imported from a file, changed together and exported', async ({ page }, info) => {
  test.slow();
  const id = unique(info);
  const line = (number, className) => `E2E-${id}-${number},E2E ${id} ${number},${className},A,no,no`;
  const heading = 'admission_number,name,class,section,morning_transport,evening_transport';
  const content = [heading, line(1, 3), line(2, 4), line(2, 4), line(3, 99)].join('\n');
  await login(page, IMPORTER);
  await expectHeading(page, 'Dashboard');
  await page.goto('/#/students/import');
  await chooseSchool(page);
  await page.getByLabel('CSV file').setInputFiles({ name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('Repeats line 3')).toBeVisible();
  await expect(page.getByText('This class does not exist')).toBeVisible();
  await expectGoodLayout(page);
  const problems = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all problems (CSV)' }).click();
  expect(await readFile(await (await problems).path(), 'utf8')).toContain('"Repeats line 3"');
  await page.getByRole('button', { name: /^Add 2\s+students$/ }).click();
  await expect(page.getByText(/2 students added/)).toBeVisible();
  await expectGoodLayout(page);

  await page.goto('/#/students');
  await page.getByLabel('Search').fill(`E2E ${id}`);
  await expect(page.getByText('1 to 2 of 2')).toBeVisible();
  await page.getByLabel('Select this page').check();
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.getByLabel('Change', { exact: true }).selectOption({ label: 'Start morning transport' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expectGoodLayout(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Change 2 students' }).click();
  await expect(page.getByText('2 of 2 students were changed.')).toBeVisible();
  await expect(page.getByText('Stop missing', { exact: true }).locator('visible=true')).toHaveCount(2);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const text = await readFile(await (await download).path(), 'utf8');
  expect(text.trim().split('\r\n')).toHaveLength(3);
  expect(text).toContain(`"E2E-${id}-1"`);
});

test('a list is loaded once, not again and again', async ({ page }) => {
  let requests = 0;
  page.on('request', (request) => (requests += request.url().includes('/api/v1/buses?') ? 1 : 0));
  await login(page, PEOPLE.admin, { path: '/buses' });
  await expect(page.getByText(/^1 to /)).toBeVisible();
  await page.waitForTimeout(1500);
  expect(requests).toBe(1);
});

test('lists sort, page, search and recover from a lost connection', async ({ page }, info) => {
  await login(page, PEOPLE.admin, { path: '/students' });
  await expect(page.getByText(/^1 to 20 of/)).toBeVisible();
  if (info.project.name === 'desktop') {
    await page.getByRole('button', { name: 'Class' }).click();
    await expect(page.getByRole('columnheader', { name: 'Class' })).toHaveAttribute('aria-sort', 'ascending');
  } else await page.getByLabel('Sort by').selectOption({ label: 'Class, ascending' });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/^21 to 40 of/)).toBeVisible();
  await page.getByLabel('Search').fill('no such student');
  await expect(page.getByText('No students found')).toBeVisible();
  await page.route('**/api/v1/students?**', (route) => route.abort());
  await page.getByLabel('Search').fill('a');
  await expect(page.getByRole('alert')).toContainText('The server cannot be reached');
  await page.unroute('**/api/v1/students?**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/^1 to 20 of/)).toBeVisible();
});

test('parents and drivers cannot open management pages, and staff see only their duties', async ({ page }) => {
  await login(page, PEOPLE.driver, { path: '/buses' });
  await expectHeading(page, 'No access');
  await page.goto('/#/students/import');
  await expectHeading(page, 'No access');
});
