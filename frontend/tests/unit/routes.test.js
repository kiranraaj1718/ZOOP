import { describe, expect, it, vi } from 'vitest';

vi.mock('svelte-spa-router/wrap', () => ({ wrap: (options) => options }));
import { menuFor, quickFor, routesFor, sectionFor } from '../../src/routes.js';

const ALL_ADMIN = [
  ...['students.read', 'students.manage', 'drivers.read', 'fleet.manage', 'allocations.manage', 'trips.manage'],
  ...['users.read', 'users.manage', 'roles.read', 'roles.manage', 'audit.read', 'system.read', 'routes.approve'],
  ...['tracking.view_all', 'simulator.manage', 'reports.read', 'privacy.decide', 'settings.manage'],
];
const user = (permissions, portal = 'admin', extra = {}) => ({
  permissions,
  portal,
  environment: 'simulation',
  ...extra,
});
const labels = (who) => menuFor(who).map((module) => module.label);
const tabsOf = (who, label) =>
  menuFor(who)
    .find((module) => module.label === label)
    ?.tabs.map((tab) => tab.path);

describe('navigation modules', () => {
  it('gives a Super Admin twelve consolidated modules with related pages as tabs', () => {
    const who = user(ALL_ADMIN);
    expect(labels(who)).toEqual([
      'Dashboard',
      'Schools',
      'Fleet',
      'People',
      'Routes & Stops',
      'Seat Management',
      'Trips & Schedules',
      'Live Tracking',
      'Parent Concerns',
      'Reports & Analytics',
      'Administration',
      'Settings',
    ]);
    expect(tabsOf(who, 'Fleet')).toEqual(['/buses', '/maintenance']);
    expect(tabsOf(who, 'People')).toEqual(['/students', '/drivers', '/parents']);
    expect(tabsOf(who, 'Routes & Stops')).toEqual(['/routes', '/stops', '/route-builder', '/optimisation', '/route-versions']);
    expect(tabsOf(who, 'Seat Management')).toEqual(['/seats', '/waiting-list']);
    expect(tabsOf(who, 'Trips & Schedules')).toEqual(['/trips', '/schedules', '/attendance', '/simulator']);
    expect(tabsOf(who, 'Administration')).toEqual(['/users', '/roles', '/audit', '/sessions', '/privacy-requests']);
    expect(tabsOf(who, 'Settings')).toEqual(['/settings', '/status', '/ai-performance']);
  });

  it('keeps every office page reachable, while My Account lives in the account menu', () => {
    const who = user(ALL_ADMIN);
    const paths = menuFor(who).flatMap((module) => module.tabs.map((tab) => tab.path));
    for (const path of [
      '/schools',
      '/buses',
      '/maintenance',
      '/students',
      '/drivers',
      '/parents',
      '/routes',
      '/stops',
      '/route-builder',
      '/optimisation',
      '/route-versions',
      '/seats',
      '/waiting-list',
      '/trips',
      '/schedules',
      '/attendance',
      '/simulator',
      '/live',
      '/concerns',
      '/analytics',
      '/users',
      '/roles',
      '/audit',
      '/privacy-requests',
      '/settings',
      '/status',
      '/ai-performance',
    ])
      expect(paths).toContain(path);
    expect(paths).not.toContain('/account');
  });

  it('shows Simulator only with its permission and in simulation mode', () => {
    expect(tabsOf(user(ALL_ADMIN), 'Trips & Schedules')).toContain('/simulator');
    expect(tabsOf(user(ALL_ADMIN.filter((permission) => permission !== 'simulator.manage')), 'Trips & Schedules')).not.toContain(
      '/simulator',
    );
    expect(tabsOf(user(ALL_ADMIN, 'admin', { environment: 'live' }), 'Trips & Schedules')).not.toContain('/simulator');
  });

  it('gives Transport Staff only the modules and tabs their duties allow', () => {
    const base = user(['system.read']);
    expect(labels(base)).toEqual(['Dashboard', 'Schools', 'Settings']);
    expect(tabsOf(base, 'Settings')).toEqual(['/settings', '/status', '/ai-performance']);

    const granted = user(['system.read', 'students.read', 'users.read']);
    expect(labels(granted)).toEqual([
      'Dashboard',
      'Schools',
      'People',
      'Routes & Stops',
      'Seat Management',
      'Trips & Schedules',
      'Parent Concerns',
      'Administration',
      'Settings',
    ]);
    expect(tabsOf(granted, 'People')).toEqual(['/students', '/parents']);
    expect(tabsOf(granted, 'Trips & Schedules')).toEqual(['/schedules', '/attendance']);
    expect(tabsOf(granted, 'Administration')).toEqual(['/users']);
  });

  it('gives drivers and parents a simplified mobile-first navigation', () => {
    const driver = user(['own.trips'], 'driver');
    expect(labels(driver)).toEqual(['My trips']);
    expect(quickFor(driver)).toEqual([]);

    const parent = user(['own.children'], 'parent');
    expect(labels(parent)).toEqual(['Home', 'Live Tracking', 'My Children', 'Concerns', 'Settings']);
    expect(tabsOf(parent, 'My Children')).toEqual(['/children', '/schedule', '/history', '/records']);
    expect(quickFor(parent).map((entry) => entry.path)).toEqual(['/', '/track', '/children', '/schedule', '/history']);

    const student = user(['own.transport'], 'student');
    expect(labels(student)).toEqual(['Dashboard', 'My Bus & Live', 'Schedule', 'Attendance']);
    expect(quickFor(student).map((entry) => entry.path)).toEqual(['/', '/my-bus', '/my-schedule', '/my-attendance']);
  });

  it('finds the active module and tab for nested pages and direct addresses', () => {
    const who = user(ALL_ADMIN);
    expect(sectionFor(who, '/buses/123')).toMatchObject({ module: { id: 'fleet' }, activeTab: '/buses' });
    expect(sectionFor(who, '/students/new')).toMatchObject({ module: { id: 'people' }, activeTab: '/students' });
    expect(sectionFor(who, '/routes/123/compare')).toMatchObject({ module: { id: 'routes' }, activeTab: '/routes' });
    expect(sectionFor(who, '/route-builder/123')).toMatchObject({ module: { id: 'routes' }, activeTab: '/route-builder' });
    expect(sectionFor(who, '/trips/123')).toMatchObject({ module: { id: 'trips' }, activeTab: '/trips' });
    expect(sectionFor(who, '/privacy-requests')).toMatchObject({
      module: { id: 'administration' },
      activeTab: '/privacy-requests',
    });
    expect(sectionFor(who, '/account')).toBeNull();
    expect(sectionFor(user(['own.children'], 'parent'), '/schedule')).toMatchObject({
      module: { id: 'children' },
      activeTab: '/schedule',
    });
    expect(sectionFor(user(['own.trips'], 'driver'), '/drive/123')).toMatchObject({
      module: { id: 'trips' },
      activeTab: '/',
    });
    expect(sectionFor(user(['own.children'], 'parent'), '/records')).toMatchObject({
      module: { id: 'children' },
      activeTab: '/records',
    });
    expect(sectionFor(who, '/notifications')).toBeNull();
  });

  it('guards routes by permission so restricted pages resolve to access denied', async () => {
    const parentRoutes = routesFor(user(['own.children'], 'parent'));
    expect(parentRoutes['/users'].asyncComponent).toBe(parentRoutes['/buses'].asyncComponent);
    expect(parentRoutes['/track'].asyncComponent).not.toBe(parentRoutes['/users'].asyncComponent);
    expect(parentRoutes['/simulator'].asyncComponent).toBe(parentRoutes['/users'].asyncComponent);
    expect(parentRoutes['/my-bus'].asyncComponent).toBe(parentRoutes['/users'].asyncComponent);

    const studentRoutes = routesFor(user(['own.transport'], 'student'));
    expect(studentRoutes['/my-bus'].asyncComponent).not.toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/my-schedule'].asyncComponent).not.toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/my-attendance'].asyncComponent).not.toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/account'].asyncComponent).not.toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/track'].asyncComponent).toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/children'].asyncComponent).toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/my-concerns'].asyncComponent).toBe(studentRoutes['/users'].asyncComponent);
    expect(studentRoutes['/drive/:id'].asyncComponent).toBe(studentRoutes['/users'].asyncComponent);

    const adminLive = routesFor(user(ALL_ADMIN, 'admin', { environment: 'live' }));
    expect(adminLive['/simulator'].asyncComponent).toBe(adminLive['/drive/:id'].asyncComponent);
    const adminSim = routesFor(user(ALL_ADMIN, 'admin', { environment: 'simulation' }));
    expect(adminSim['/simulator'].asyncComponent).not.toBe(adminSim['/drive/:id'].asyncComponent);
  });

  it('offers Send notification only when the server has manual notices on (NOTICES_ENABLED)', () => {
    const sender = (notices) =>
      user([...ALL_ADMIN, 'notifications.send'], 'admin', { features: { notices, pickupWaiting: false } });
    expect(tabsOf(sender(true), 'Trips & Schedules')).toContain('/send-notification');
    expect(tabsOf(sender(false), 'Trips & Schedules') ?? []).not.toContain('/send-notification');
    expect(tabsOf(user([...ALL_ADMIN, 'notifications.send']), 'Trips & Schedules') ?? []).not.toContain('/send-notification');
  });
});
