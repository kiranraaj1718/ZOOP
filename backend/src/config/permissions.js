/**
 * Every permission the platform knows. Roles are lists of these, stored in the database, so a new role
 * needs no code. A new permission is one line here plus the route that asks for it.
 *
 * Permissions that start with "own." apply only to the user's own records. Holding or granting them
 * gives no power over anyone else, so they are ignored when comparing who outranks whom.
 */
export const PERMISSIONS = Object.freeze({
  'users.read': { label: 'View user accounts', group: 'Users', phase: 2 },
  'users.manage': { label: 'Create and change user accounts', group: 'Users', phase: 2 },
  'users.manage_admins': { label: 'Create and change administrators', group: 'Users', phase: 2 },
  'roles.read': { label: 'View roles and permissions', group: 'Users', phase: 2 },
  'roles.manage': { label: 'Create and change roles', group: 'Users', phase: 2 },
  'audit.read': { label: 'View the audit log', group: 'System', phase: 2 },
  'system.read': { label: 'View dashboard, schools and system status', group: 'System', phase: 2 },
  // harden-security-and-recovery: database size and backup checks; Super Admin by default.
  'system.recovery': { label: 'View storage use and backup checks', group: 'System', phase: 16 },
  // verify-infrastructure-and-field-readiness: load, errors, sessions and the system alerts; Super Admin by default.
  'system.monitor': { label: 'View system monitoring and receive system alerts', group: 'System', phase: 17 },
  'settings.manage': { label: 'Change schools and settings', group: 'System', phase: 3 },
  'students.read': { label: 'View students and stops', group: 'Students', phase: 2 },
  'students.manage': { label: 'Create, change and import students and stops', group: 'Students', phase: 3 },
  'drivers.read': { label: 'View buses and drivers', group: 'Fleet', phase: 2 },
  'fleet.manage': { label: 'Create and change buses, drivers and maintenance', group: 'Fleet', phase: 3 },
  'allocations.manage': { label: 'Allocate seats and prepare routes', group: 'Transport', phase: 4 },
  'routes.approve': { label: 'Approve routes and changes of the waiting order', group: 'Transport', phase: 4 },
  'trips.manage': { label: 'Create and cancel trips', group: 'Transport', phase: 5 },
  'notifications.send': { label: 'Send notifications to families', group: 'Transport', phase: 18 },
  'trips.close_exception': {
    label: 'Close a trip although a child has no drop-off (with reasons, escalated)',
    group: 'Transport',
    phase: 16,
  },
  'trips.close_admin': {
    label: 'Close abandoned or interrupted trips administratively (reason required, audited)',
    group: 'Transport',
    phase: 16,
  },
  'tracking.view_all': { label: 'Track all buses', group: 'Transport', phase: 5 },
  'simulator.manage': { label: 'Run the simulator', group: 'Transport', phase: 7 },
  'reports.read': { label: 'Export lists and view reports', group: 'Reports', phase: 3 },
  'privacy.decide': { label: 'Decide deletion requests', group: 'System', phase: 13 },
  'own.children': { label: "View own children's transport", group: 'Own records', phase: 2 },
  'own.transport': { label: 'View own student transport', group: 'Own records', phase: 2 },
  'own.trips': { label: 'Run own assigned trips', group: 'Own records', phase: 5 },
  // add-fleet-compliance-operations: the bus attendant records attendance and handover on own trips only.
  'own.attendance': { label: 'Record attendance and handover on own assigned trips', group: 'Own records', phase: 17 },
});

export const ALL_PERMISSIONS = Object.freeze(Object.keys(PERMISSIONS));
/** Safety exceptions: granting one, to a role or to one person, needs a written reason that the audit keeps. */
export const REASON_NEEDED = Object.freeze(['trips.close_exception', 'trips.close_admin']);
export const isOwnPermission = (permission) => permission.startsWith('own.');

/** Areas of the web application. Each role opens one of them. */
export const PORTALS = Object.freeze(['admin', 'driver', 'attendant', 'parent', 'student']);
/** Extra record a user has, decided by the area their role opens. */
export const PROFILE_OF = Object.freeze({
  ...{ admin: 'staff', driver: 'driver', attendant: 'attendant', parent: 'parent', student: 'student' },
});

const ADMINISTRATIVE = ['users.manage', 'users.manage_admins', 'roles.manage', 'settings.manage'];
/** Accounts with such a role can be changed only with "users.manage_admins". */
export const isAdministrative = (role) =>
  [...role.permissions, ...role.grantable].some((permission) => ADMINISTRATIVE.includes(permission));

export const SUPER_ADMIN = 'super_admin';

const TRANSPORT = ['students.read', 'students.manage', 'drivers.read', 'fleet.manage', 'allocations.manage', 'trips.manage'];
const STAFF_GRANTABLE = [...TRANSPORT, 'users.read', 'tracking.view_all', 'reports.read', 'notifications.send'];

/**
 * Roles created on first start. "grantable" lists permissions that may be added to one user of the role,
 * which is how Transport Staff receive only the duties assigned to them.
 */
export const SYSTEM_ROLES = Object.freeze([
  {
    key: SUPER_ADMIN,
    name: 'Super Admin',
    description: 'Complete system administration',
    portal: 'admin',
    permissions: ALL_PERMISSIONS.filter((permission) => !isOwnPermission(permission)),
    grantable: [],
  },
  {
    key: 'transport_admin',
    name: 'Transport Admin',
    description: 'School transport operations and management',
    portal: 'admin',
    permissions: [
      ...TRANSPORT,
      'users.read',
      'users.manage',
      'roles.read',
      // The audit log and the open-sessions overview cover everybody, so only Super Admin has them by default.
      'system.read',
      'routes.approve',
      'tracking.view_all',
      'notifications.send',
      'simulator.manage',
      'reports.read',
      'privacy.decide',
    ],
    // Owner decision of 25 Dec 2026: closing a trip although a child has no drop-off is not for every Transport
    // Admin. Super Admin grants it to one authorised person at a time, with a written reason that the audit keeps.
    grantable: ['trips.close_exception'],
  },
  {
    key: 'transport_staff',
    name: 'Transport Staff',
    description: 'Assigned operational duties',
    portal: 'admin',
    permissions: ['system.read'],
    grantable: STAFF_GRANTABLE,
  },
  {
    key: 'driver',
    name: 'Driver',
    description: 'Own profile and assigned trips',
    portal: 'driver',
    permissions: ['own.trips'],
    grantable: [],
  },
  {
    key: 'attendant',
    name: 'Attendant',
    description: 'Attendance and handover on own assigned trips',
    portal: 'attendant',
    permissions: ['own.attendance'],
    grantable: [],
  },
  {
    key: 'parent',
    name: 'Parent',
    description: "Own profile and own children's transport",
    portal: 'parent',
    permissions: ['own.children'],
    grantable: [],
  },
  {
    key: 'student',
    name: 'Student',
    description: 'Own profile and own bus transport',
    portal: 'student',
    permissions: ['own.transport'],
    grantable: [],
  },
]);
