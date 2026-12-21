import { describe, expect, it } from 'vitest';
import { menuFor } from '../../src/routes.js';

const user = (permissions, portal = 'admin') => ({ permissions, portal });

describe('menu', () => {
  it('keeps the pages of one group together, so each group appears once', () => {
    // Super Admin sees every office page.
    const all = [
      ...['students.read', 'students.manage', 'drivers.read', 'fleet.manage', 'allocations.manage', 'trips.manage'],
      ...['users.read', 'users.manage', 'roles.read', 'roles.manage', 'audit.read', 'system.read', 'routes.approve'],
      ...['tracking.view_all', 'simulator.manage', 'reports.read', 'privacy.decide', 'settings.manage'],
    ];
    for (const who of [user(all), user(['own.children'], 'parent'), user(['own.trips'], 'driver')]) {
      const groups = menuFor(who).map((link) => link.group);
      const runs = groups.filter((group, index) => index === 0 || group !== groups[index - 1]);
      expect(runs).toEqual([...new Set(groups)]);
    }
  });

  it('shows the pages of Phases 10 to 13 only to those who may use them', () => {
    const paths = (permissions, portal) => menuFor(user(permissions, portal)).map((link) => link.path);
    expect(paths(['reports.read'])).toContain('/analytics');
    expect(paths(['students.read'])).toContain('/attendance');
    expect(paths(['privacy.decide'])).toContain('/privacy-requests');
    expect(paths(['system.read'])).not.toContain('/privacy-requests');
    expect(paths(['own.children'], 'parent')).toContain('/records');
    expect(paths(['own.trips'], 'driver')).not.toContain('/records');
  });
});
