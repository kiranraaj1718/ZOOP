import { test, expect } from '@playwright/test';
import { expectGoodLayout } from './helpers.js';

// Synthetic accounts and Socket.IO messages. No request reaches an API, transport office or family.
async function fixture(page, portal) {
  const state = { name: 'Child A', count: 143, socket: null, down: false, errors: [] };
  const user = {
    id: 'test-user',
    name: 'Test User',
    portal,
    environment: 'simulation',
    role: { key: portal === 'parent' ? 'parent' : 'transport_admin', name: 'Test' },
    permissions: portal === 'parent' ? ['own.children'] : ['users.read', 'system.read'],
  };
  const directions = (position) => {
    const at = new Date().toISOString();
    return [
      {
        direction: 'morning',
        transport: 'seat',
        stop: { name: 'Stop', location: [76.95, 11.01] },
        leg: {
          key: 'trip:1',
          status: 'on_time',
          tracking: true,
          remainingStops: 2,
          estimated: new Date(Date.now() + 300000).toISOString(),
          delaySeconds: 0,
          freshness: { state: 'live', recordedAt: at, lastContactAt: at },
          position: position ? { location: [76.96, 11.02], heading: 90 } : null,
        },
      },
      { direction: 'evening', transport: 'not_used' },
    ];
  };
  page.on('pageerror', (error) => state.errors.push(error.name));
  await page.addInitScript(() => localStorage.setItem('bell.logged-in', 'yes'));
  await page.routeWebSocket(/\/socket\.io\//, (socket) => {
    state.socket = socket;
    socket.send(
      '0' + JSON.stringify({ sid: 'fixture', upgrades: [], pingInterval: 60000, pingTimeout: 60000, maxPayload: 1000000 }),
    );
    socket.onMessage((data) => {
      if (data.startsWith('40')) {
        socket.send('40' + JSON.stringify({ sid: 'fixture' }));
        socket.send('42' + JSON.stringify(['ready', {}]));
      }
      const ack = /^42(\d+)\["child:subscribe"/.exec(data);
      if (ack) socket.send('43' + ack[1] + JSON.stringify([{ ok: true, childId: 'child', directions: directions(true) }]));
    });
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (state.down) return route.abort();
    const answers = {
      '/auth/refresh': { user, accessToken: 'test-token' },
      '/cities': { cities: [{ key: 'coimbatore', name: 'Coimbatore' }], defaultCity: 'coimbatore' },
      '/schools': {
        items: [
          { id: 'a', name: 'School A' },
          { id: 'b', name: 'School B' },
        ],
      },
      '/parent/children': { items: [{ id: 'child', name: state.name, class: '1', section: 'A', directions: directions(false) }] },
      '/dashboard': { parents: { registered: state.count, active: 2, linked: 1 }, activity: { everyone: false, items: [] } },
    };
    return route.fulfill({ json: answers[url.pathname.slice(7)] ?? { items: [], unread: 0, daysAhead: 14 } });
  });
  state.update = () => state.socket.send('42' + JSON.stringify(['child:position', directions(true)[0].leg]));
  return state;
}

test('parent Home and tracking keep the last position still until a new fix', async ({ page, context }) => {
  const state = await fixture(page, 'parent');
  const banner = page.getByTestId('offline-as-of');
  await page.goto('/');
  await expect(page.getByText('Child A', { exact: true })).toBeVisible();
  await expect(page.getByText('Tell the office')).toBeVisible();
  await expect(page.getByText('No notice given.')).toBeVisible();
  await page.getByText('Show on the map').click();
  const map = page.getByRole('region', { name: 'Map of your bus' });
  await expect(map.getByTitle('Your bus, current position')).toBeVisible({ timeout: 15000 });
  state.down = true;
  await context.setOffline(true);
  await expect(banner).toContainText(/Offline – as of .*\d+:\d+/);
  await expect(map.locator('.bus-marker-stale')).toHaveCount(1);
  await expect(map.locator('.bus-heading')).toHaveCount(0);
  await expectGoodLayout(page);
  await expect(page.getByText(/Last seen \d/).first()).toBeVisible();
  await expect(page.getByText(/Pickup in about/)).toHaveCount(0);
  await page.evaluate(() => {
    location.hash = '#/';
  });
  await expect(page.getByText('Child A', { exact: true })).toBeVisible();
  await expect(banner).toBeVisible();
  await expect(page.getByText('Tell the office')).toHaveCount(0);
  await expect(page.getByText(/Last seen \d/).first()).toBeVisible();
  state.name = 'Child B';
  state.down = false;
  await context.setOffline(false);
  await expect(page.getByText('Child B', { exact: true })).toBeVisible();
  await expect(banner).toHaveCount(0);
  await page.getByText('Show on the map').click();
  await expect(map.locator('.bus-marker-stale')).toHaveCount(1);
  state.update();
  await expect(map.getByTitle('Your bus, current position')).toBeVisible();
  await expect(page.getByText(/Pickup in about/)).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('a first visit to tracking offline shows the saved fix, without a live marker', async ({ page, context }) => {
  const state = await fixture(page, 'parent');
  await page.goto('/');
  await expect(page.getByText('Tell the office')).toBeVisible();
  await expect(page.getByText('No notice given.')).toBeVisible();
  await page.waitForLoadState('networkidle');
  state.down = true;
  await context.setOffline(true);
  await expect(page.getByTestId('offline-as-of')).toBeVisible();
  await expect(page.getByText('No notice given.')).toBeVisible();
  await expectGoodLayout(page);
  await expect(page.getByText('Tell the office')).toHaveCount(0);
  await page.getByText('Show on the map').click();
  await expect(page.getByRole('region', { name: 'Map of your bus' }).locator('.bus-marker-stale')).toHaveCount(1);
  await expect(page.getByText(/Last seen /).first()).toBeVisible();
  expect(state.errors).toEqual([]);
});

for (const portal of ['parent', 'admin']) {
  test('Tamil offline ' + portal + ' stays readable', async ({ page, context }) => {
    const state = await fixture(page, portal);
    await page.addInitScript(() => localStorage.setItem('bell.language', 'ta'));
    await page.goto('/');
    await expect(page.getByText(portal === 'parent' ? 'Child A' : '143', { exact: true })).toBeVisible();
    state.down = true;
    await context.setOffline(true);
    await expect(page.getByTestId('offline-as-of')).toContainText('இணைப்பு இல்லை');
    await expectGoodLayout(page);
    if (portal === 'parent') {
      await page.evaluate(() => {
        location.hash = '#/track';
      });
      await expect(page.getByText(/கடைசியாகக் காணப்பட்டது/).first()).toBeVisible();
      await expect(page.locator('.leaflet-marker-pane .bus-marker-stale')).toHaveCount(1);
      await expectGoodLayout(page);
    }
    expect(state.errors).toEqual([]);
  });
}

test('office figures survive a disconnect and refresh without exposing the old school', async ({ page, context }) => {
  const state = await fixture(page, 'admin');
  const banner = page.getByTestId('offline-as-of');
  await page.goto('/');
  await expect(page.getByText('143', { exact: true })).toBeVisible();
  state.down = true;
  await context.setOffline(true);
  await expect(banner).toContainText(/Offline – as of .*\d+:\d+/);
  await expect(page.getByText('143', { exact: true })).toBeVisible();
  await expectGoodLayout(page);
  state.count = 167;
  state.down = false;
  await context.setOffline(false);
  await expect(page.getByText('167', { exact: true })).toBeVisible();
  await expect(banner).toHaveCount(0);
  state.down = true;
  await page.getByRole('combobox', { name: 'School', exact: true }).selectOption('a');
  await expect(page.getByText('This cannot be shown')).toBeVisible();
  await expect(page.getByText('167', { exact: true })).toHaveCount(0);
  expect(state.errors).toEqual([]);
});
