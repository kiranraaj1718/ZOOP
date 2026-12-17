import Activity from '@lucide/svelte/icons/activity';
import BusFront from '@lucide/svelte/icons/bus-front';
import GraduationCap from '@lucide/svelte/icons/graduation-cap';
import House from '@lucide/svelte/icons/house';
import IdCard from '@lucide/svelte/icons/id-card';
import MapPin from '@lucide/svelte/icons/map-pin';
import School from '@lucide/svelte/icons/school';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import Settings from '@lucide/svelte/icons/settings';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import UserCog from '@lucide/svelte/icons/user-cog';
import UserRound from '@lucide/svelte/icons/user-round';
import Users from '@lucide/svelte/icons/users';
import Wrench from '@lucide/svelte/icons/wrench';
import { wrap } from 'svelte-spa-router/wrap';

const accessDenied = () => import('./pages/AccessDeniedPage.svelte');
const RECORDS = 'Transport';
const ADMINISTRATION = 'Administration';

/**
 * Every page with the permissions it needs. Pages with a label appear in the menu, under their group.
 * A page is downloaded when it is opened, so parents do not wait for the maps and charts of the office.
 * Fixed addresses such as /students/new must come before /students/:id.
 */
const PAGES = [
  {
    path: '/',
    page: () => import('./pages/HomePage.svelte'),
    label: (user) => (user.portal === 'admin' ? 'Dashboard' : 'Home'),
    icon: House,
  },
  {
    path: '/schools',
    page: () => import('./pages/SchoolsPage.svelte'),
    label: 'School Management',
    icon: School,
    group: RECORDS,
    needs: ['system.read'],
  },
  { path: '/schools/new', page: () => import('./pages/SchoolPage.svelte'), needs: ['settings.manage'] },
  { path: '/schools/:id', page: () => import('./pages/SchoolPage.svelte'), needs: ['settings.manage'] },
  {
    path: '/buses',
    page: () => import('./pages/BusesPage.svelte'),
    label: 'Fleet Management',
    icon: BusFront,
    group: RECORDS,
    needs: ['drivers.read'],
  },
  { path: '/buses/new', page: () => import('./pages/NewBusPage.svelte'), needs: ['fleet.manage'] },
  { path: '/buses/:id', page: () => import('./pages/BusPage.svelte'), needs: ['drivers.read'] },
  {
    path: '/drivers',
    page: () => import('./pages/DriversPage.svelte'),
    label: 'Driver Management',
    icon: IdCard,
    group: RECORDS,
    needs: ['drivers.read'],
  },
  { path: '/drivers/new', page: () => import('./pages/NewDriverPage.svelte'), needs: ['fleet.manage'] },
  { path: '/drivers/:id', page: () => import('./pages/DriverPage.svelte'), needs: ['drivers.read'] },
  {
    path: '/students',
    page: () => import('./pages/StudentsPage.svelte'),
    label: 'Student Management',
    icon: GraduationCap,
    group: RECORDS,
    needs: ['students.read'],
  },
  { path: '/students/new', page: () => import('./pages/NewStudentPage.svelte'), needs: ['students.read', 'students.manage'] },
  { path: '/students/import', page: () => import('./pages/ImportPage.svelte'), needs: ['students.manage'] },
  { path: '/students/:id', page: () => import('./pages/StudentPage.svelte'), needs: ['students.read'] },
  {
    path: '/parents',
    page: () => import('./pages/ParentsPage.svelte'),
    label: 'Parent Management',
    icon: Users,
    group: RECORDS,
    needs: ['users.read', 'students.read'],
  },
  {
    path: '/stops',
    page: () => import('./pages/StopsPage.svelte'),
    label: 'Pickup & Drop-off Locations',
    icon: MapPin,
    group: RECORDS,
    needs: ['students.read'],
  },
  { path: '/stops/new', page: () => import('./pages/NewStopPage.svelte'), needs: ['students.manage'] },
  { path: '/stops/duplicates', page: () => import('./pages/StopsDuplicatesPage.svelte'), needs: ['students.read'] },
  { path: '/stops/:id', page: () => import('./pages/StopPage.svelte'), needs: ['students.read'] },
  {
    path: '/maintenance',
    page: () => import('./pages/MaintenancePage.svelte'),
    label: 'Maintenance',
    icon: Wrench,
    group: RECORDS,
    needs: ['drivers.read'],
  },
  {
    path: '/users',
    page: () => import('./pages/UsersPage.svelte'),
    label: 'User Management',
    icon: UserCog,
    group: ADMINISTRATION,
    needs: ['users.read'],
  },
  { path: '/users/new', page: () => import('./pages/NewUserPage.svelte'), needs: ['users.manage'] },
  { path: '/users/:id', page: () => import('./pages/UserPage.svelte'), needs: ['users.read'] },
  {
    path: '/roles',
    page: () => import('./pages/RolesPage.svelte'),
    label: 'Roles & Permissions',
    icon: ShieldCheck,
    group: ADMINISTRATION,
    needs: ['roles.read'],
  },
  {
    path: '/audit',
    page: () => import('./pages/AuditPage.svelte'),
    label: 'Audit Logs',
    icon: ScrollText,
    group: ADMINISTRATION,
    needs: ['audit.read'],
  },
  {
    path: '/settings',
    page: () => import('./pages/SettingsPage.svelte'),
    label: 'Settings',
    icon: Settings,
    group: ADMINISTRATION,
    needs: ['system.read'],
  },
  {
    path: '/status',
    page: () => import('./pages/StatusPage.svelte'),
    label: 'System Status',
    icon: Activity,
    group: ADMINISTRATION,
    needs: ['system.read'],
  },
  { path: '/account', page: () => import('./pages/AccountPage.svelte'), label: 'My Account', icon: UserRound, group: 'Account' },
];

const allowed = (user, { needs = [] }) => needs.every((permission) => user.permissions.includes(permission));

/**
 * The menu and pages follow the user's permissions. This is for convenience only: the server checks
 * every request again, so a changed page in the browser gives no access to data.
 */
export const menuFor = (user) =>
  PAGES.filter((entry) => entry.label && allowed(user, entry)).map((entry) => ({
    ...entry,
    label: typeof entry.label === 'function' ? entry.label(user) : entry.label,
  }));
export const routesFor = (user) => ({
  ...Object.fromEntries(
    PAGES.map((entry) => [entry.path, wrap({ asyncComponent: allowed(user, entry) ? entry.page : accessDenied })]),
  ),
  '*': wrap({ asyncComponent: () => import('./pages/NotFoundPage.svelte') }),
});
