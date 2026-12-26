import { expect, test } from '@playwright/test';
import { expectGoodLayout } from './helpers.js';
import ta from '../../src/i18n/ta.js';

// Exercise the actual route and driver sheet without ever submitting a message or calling a provider.
for (const language of ['en', 'ta']) {
  for (const portal of ['driver', 'admin']) {
    test(`notice controls follow the server switch for ${portal} in ${language}`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.name));
      const title = language === 'ta' ? ta['Send notification'] : 'Send notification';
      const user = {
        id: 'synthetic',
        name: 'Test',
        environment: 'simulation',
        language,
        portal,
        role: { key: portal, name: 'Test' },
        permissions: portal === 'admin' ? ['notifications.send'] : ['own.trips'],
        features: { notices: true, pickupWaiting: false },
      };
      const trip = {
        id: 'synthetic',
        status: 'in_progress',
        route: { name: 'Test Route' },
        bus: { name: 'Bus 3' },
        points: [],
        tracking: { state: 'waiting' },
        date: '2026-12-26',
        direction: 'morning',
        incidents: [],
      };
      const attempts = [];
      await page.addInitScript(() => localStorage.setItem('bell.logged-in', 'yes'));
      await page.routeWebSocket(/\/socket\.io\//, () => {});
      await page.route('**/*', (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const path = url.pathname.slice(7);
        if (req.method() !== 'GET' && path !== '/auth/refresh') attempts.push(path);
        const answers = {
          '/auth/refresh': { user, accessToken: 'fixture' },
          '/cities': { cities: [] },
          '/dashboard': { activity: { everyone: false, items: [] } },
          '/trips/synthetic': trip,
        };
        return route.fulfill({
          json: answers[path] ?? {
            items: [],
            numbers: [],
            schools: [],
            unread: 0,
            totals: { students: 0, absent: 0, boarded: 0, droppedOff: 0 },
          },
        });
      });
      const driver = portal === 'driver';
      await page.goto(driver ? '/#/drive/synthetic' : '/#/send-notification');
      const button = page.getByRole('button', { name: title, exact: true });
      if (driver) {
        await expect(page.getByRole('button', { name: /SOS/ }).first()).toBeVisible();
        await button.click();
        await expect(page.getByRole('dialog', { name: title }).locator('p.bg-warn-50.text-warn-700')).toBeVisible();
      } else {
        await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
        await page.locator('#notice-scope').selectOption('all');
        await expect(page.locator('form .bg-warn-50')).toBeVisible();
      }
      await expectGoodLayout(page);
      user.features.notices = false;
      await page.goto(driver ? '/#/drive/synthetic' : '/');
      await page.reload();
      if (driver) {
        await expect(page.getByRole('button', { name: /SOS/ }).first()).toBeVisible();
        await expect(button).toHaveCount(0);
      } else {
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('a[href="#/send-notification"]')).toHaveCount(0);
        await expect(page.locator('#notice-scope')).toHaveCount(0);
      }
      expect(attempts).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}
