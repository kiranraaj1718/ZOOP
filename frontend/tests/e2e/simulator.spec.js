import { expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';
import { LATE_START_MINUTES, RUN_LEAD_MINUTES } from '../../../backend/src/simulation/engine.js';
import { prepareTrip } from './trip.js';

/** The latest the first position of a run at 10 times speed can come, in real milliseconds, plus 40 seconds. */
const FIRST_POSITION_MS = (((RUN_LEAD_MINUTES + LATE_START_MINUTES.most) * 60) / 10) * 1000 + 40_000;

test('the office starts, pauses and stops a simulation that drives a bus through the real checks', async ({
  page,
  request,
}, info) => {
  // Only one live run can run at a time, so this runs at one screen size; the page itself is checked at all three below.
  test.skip(info.project.name !== 'desktop', 'One live run at a time');
  test.setTimeout(240_000);
  const { school, trip, name } = await prepareTrip(request, info);
  await login(page, PEOPLE.admin, { path: '/simulator' });
  await expectHeading(page, 'Simulator');
  await expectGoodLayout(page);
  await page.getByLabel('Buses').fill('1');
  const choice = page.getByLabel('School', { exact: true });
  await choice.selectOption({ label: school.name });
  await page.getByRole('button', { name: 'Start run' }).click();
  await expect(page.getByRole('link', { name: /^E2E/ })).toBeVisible();
  // Positions arrive and pass the same checks as those of a phone. The run starts before the trip, and a late start
  // can add more: the wait covers the latest case, which a backend unit test forces.
  const accepted = page.getByRole('list', { name: 'Counters' }).getByRole('listitem').filter({ hasText: 'Accepted' });
  await expect(accepted).toContainText(/Accepted\s*[1-9]/, { timeout: FIRST_POSITION_MS });
  await expect(page.getByRole('list', { name: 'Events, newest first' })).toContainText('Trip started');
  // The state and time of the current run only: the list of runs below may show a new state before the card does.
  const current = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Current run' }) });
  const clock = current.getByText(/^\d\d:\d\d$/).first();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(current.getByText('Paused', { exact: true })).toBeVisible();
  const time = await clock.innerText();
  await page.waitForTimeout(2500);
  await expect(clock).toHaveText(time);
  await page.getByRole('button', { name: 'Resume' }).click();
  // Trigger demonstration scenarios right from the Simulator controls and confirm live events record them.
  const scenariosGroup = page.getByRole('group', { name: 'Demonstration scenarios' });
  await expect(scenariosGroup).toBeVisible();
  await expect(scenariosGroup.getByRole('button')).toHaveCount(7);
  await scenariosGroup.getByRole('button', { name: 'Route deviation / detour' }).click();
  await expect(page.getByRole('list', { name: 'Events, newest first' })).toContainText('Route deviation / detour');
  await scenariosGroup.getByRole('button', { name: 'GPS signal interruption' }).click();
  await expect(page.getByRole('list', { name: 'Events, newest first' })).toContainText('GPS lost');
  await scenariosGroup.getByRole('button', { name: 'Normal trip' }).click();
  await expect(page.getByRole('list', { name: 'Events, newest first' })).toContainText('Normal trip');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(current.getByText('Stopped', { exact: true })).toBeVisible();
  // A stopped run stands still at the moment it stopped. At 10 times speed a running clock would pass a minute.
  const end = await clock.innerText();
  await page.waitForTimeout(6500);
  await expect(clock).toHaveText(end);
  await expectGoodLayout(page);
  // The trip was completed in the simulated time, in the driver's name, and the office sees it as such.
  await page.goto(`/#/trips/${trip.id}`);
  await expectHeading(page, name);
  await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();
});

test('the simulator page fits every screen', async ({ page }) => {
  await login(page, PEOPLE.admin, { path: '/simulator' });
  await expectHeading(page, 'Simulator');
  await expect(page.getByRole('button', { name: 'Write dataset' })).toBeVisible();
  await expectGoodLayout(page);
});

test('staff without the right do not get the simulator', async ({ page }) => {
  await login(page, PEOPLE.staff, { path: '/simulator' });
  await expectHeading(page, 'No access');
});
