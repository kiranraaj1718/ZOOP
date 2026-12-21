import Baby from '@lucide/svelte/icons/baby';
import FlaskConical from '@lucide/svelte/icons/flask-conical';
import Activity from '@lucide/svelte/icons/activity';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
import FileLock from '@lucide/svelte/icons/file-lock';
import MessageCircleWarning from '@lucide/svelte/icons/message-circle-warning';
import UserX from '@lucide/svelte/icons/user-x';
import BrainCircuit from '@lucide/svelte/icons/brain-circuit';
import Armchair from '@lucide/svelte/icons/armchair';
import BusFront from '@lucide/svelte/icons/bus-front';
import CalendarClock from '@lucide/svelte/icons/calendar-clock';
import GraduationCap from '@lucide/svelte/icons/graduation-cap';
import History from '@lucide/svelte/icons/history';
import House from '@lucide/svelte/icons/house';
import IdCard from '@lucide/svelte/icons/id-card';
import ClipboardList from '@lucide/svelte/icons/clipboard-list';
import ListOrdered from '@lucide/svelte/icons/list-ordered';
import MapPin from '@lucide/svelte/icons/map-pin';
import MapPinned from '@lucide/svelte/icons/map-pinned';
import PencilRuler from '@lucide/svelte/icons/pencil-ruler';
import RouteIcon from '@lucide/svelte/icons/route';
import School from '@lucide/svelte/icons/school';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import Settings from '@lucide/svelte/icons/settings';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import UserCog from '@lucide/svelte/icons/user-cog';
import UserRound from '@lucide/svelte/icons/user-round';
import Users from '@lucide/svelte/icons/users';
import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
import Wrench from '@lucide/svelte/icons/wrench';
import { wrap } from 'svelte-spa-router/wrap';

const accessDenied = () => import('./pages/AccessDeniedPage.svelte');
const RECORDS = 'Transport';
const PLANNING = 'Seats and routes';
const TRIPS = 'Trips and tracking';
const ADMINISTRATION = 'Administration';
const MY_TRANSPORT = 'My transport';
const OFFICE_TRIPS = ['trips.manage', 'tracking.view_all'];

/**
 * Every page with the permissions it needs. The module menu below groups the main pages under tabs.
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
  { path: '/students/:id/card', page: () => import('./pages/StudentCardPage.svelte'), needs: ['students.read'] },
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
    path: '/seats',
    page: () => import('./pages/SeatsPage.svelte'),
    label: 'Seat Allocation',
    icon: Armchair,
    group: PLANNING,
    needs: ['students.read'],
  },
  { path: '/seats/:id', page: () => import('./pages/StudentSeatsPage.svelte'), needs: ['students.read'] },
  {
    path: '/waiting-list',
    page: () => import('./pages/WaitingListPage.svelte'),
    label: 'Waiting List',
    icon: ListOrdered,
    group: PLANNING,
    needs: ['students.read'],
  },
  {
    path: '/routes',
    page: () => import('./pages/RoutesPage.svelte'),
    label: 'Route Management',
    icon: RouteIcon,
    group: PLANNING,
    needs: ['students.read'],
  },
  {
    path: '/route-builder',
    page: () => import('./pages/RouteBuilderStartPage.svelte'),
    label: 'Route Builder',
    icon: PencilRuler,
    group: PLANNING,
    needs: ['students.read', 'allocations.manage'],
  },
  {
    path: '/route-builder/:id',
    page: () => import('./pages/RouteBuilderPage.svelte'),
    needs: ['students.read', 'allocations.manage'],
  },
  {
    path: '/optimisation',
    page: () => import('./pages/OptimisationPage.svelte'),
    label: 'AI Route Optimisation',
    icon: WandSparkles,
    group: PLANNING,
    needs: ['students.read', 'allocations.manage'],
  },
  {
    path: '/schedules',
    page: () => import('./pages/SchedulesPage.svelte'),
    label: 'Transport Schedules',
    icon: CalendarClock,
    group: PLANNING,
    needs: ['students.read'],
  },
  {
    path: '/route-versions',
    page: () => import('./pages/RouteVersionsPage.svelte'),
    label: 'Route Version History',
    icon: History,
    group: PLANNING,
    needs: ['students.read'],
  },
  { path: '/routes/:id', page: () => import('./pages/RoutePage.svelte'), needs: ['students.read'] },
  { path: '/routes/:id/compare', page: () => import('./pages/RouteComparePage.svelte'), needs: ['students.read'] },
  {
    path: '/live',
    page: () => import('./pages/LiveTrackingPage.svelte'),
    label: 'Live Tracking',
    icon: MapPinned,
    group: TRIPS,
    needs: ['tracking.view_all'],
  },
  {
    path: '/trips',
    page: () => import('./pages/TripsPage.svelte'),
    label: 'Trips',
    icon: ClipboardList,
    group: TRIPS,
    needsAny: OFFICE_TRIPS,
  },
  { path: '/trips/:id', page: () => import('./pages/TripPage.svelte'), needsAny: OFFICE_TRIPS },
  {
    path: '/simulator',
    page: () => import('./pages/SimulatorPage.svelte'),
    label: 'Simulator',
    icon: FlaskConical,
    group: TRIPS,
    needs: ['simulator.manage'],
    // The simulator works on simulated data only, so the menu shows it there only.
    only: (user) => user.environment === 'simulation',
  },
  { path: '/drive/:id', page: () => import('./pages/DriverTripPage.svelte'), needs: ['own.trips'] },
  {
    path: '/attendance',
    page: () => import('./pages/AttendancePage.svelte'),
    label: 'Attendance',
    icon: ClipboardCheck,
    group: TRIPS,
    needs: ['students.read'],
  },
  {
    path: '/concerns',
    page: () => import('./pages/ConcernsOfficePage.svelte'),
    label: 'Parent Concerns',
    icon: MessageCircleWarning,
    group: TRIPS,
    needs: ['students.read'],
  },
  {
    path: '/analytics',
    page: () => import('./pages/AnalyticsPage.svelte'),
    label: 'Analytics',
    icon: ChartColumn,
    group: TRIPS,
    needs: ['reports.read'],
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
    path: '/privacy-requests',
    page: () => import('./pages/PrivacyRequestsPage.svelte'),
    label: 'Deletion Requests',
    icon: UserX,
    group: ADMINISTRATION,
    needs: ['privacy.decide'],
  },
  {
    path: '/ai-performance',
    page: () => import('./pages/AiPerformancePage.svelte'),
    label: 'AI Performance',
    icon: BrainCircuit,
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
  ...[
    { path: '/track', page: () => import('./pages/TrackPage.svelte'), label: 'Live Tracking', short: 'Live', icon: MapPinned },
    { path: '/children', page: () => import('./pages/ChildrenPage.svelte'), label: 'My Children', short: 'Children', icon: Baby },
    {
      ...{ path: '/schedule', page: () => import('./pages/ChildSchedulePage.svelte') },
      ...{ label: 'Transport Schedule', short: 'Schedule', icon: CalendarClock },
    },
    {
      ...{ path: '/history', page: () => import('./pages/ChildHistoryPage.svelte') },
      ...{ label: 'Transport History', short: 'History', icon: History },
    },
    {
      ...{ path: '/records', page: () => import('./pages/ChildRecordsPage.svelte') },
      ...{ label: 'Records and Privacy', icon: FileLock },
    },
    {
      ...{ path: '/my-concerns', page: () => import('./pages/ConcernsPage.svelte') },
      ...{ label: 'Concerns', icon: MessageCircleWarning },
    },
  ].map((entry) => ({ ...entry, group: MY_TRANSPORT, needs: ['own.children'] })),
  // Everybody's own notifications (Phase 10). Reached from the bell, so not in the menu.
  { path: '/notifications', page: () => import('./pages/NotificationsPage.svelte') },
  {
    path: '/account',
    page: () => import('./pages/AccountPage.svelte'),
    label: (user) => (user.portal === 'parent' ? 'Profile' : 'My Account'),
    icon: UserRound,
    group: 'Account',
  },
  {
    path: '/preferences',
    page: () => import('./pages/ParentSettingsPage.svelte'),
    label: 'Settings',
    icon: Settings,
    group: 'Account',
    needs: ['own.children'],
  },
];

const allowed = (user, { needs = [], needsAny, only = () => true }) =>
  only(user) &&
  needs.every((permission) => user.permissions.includes(permission)) &&
  (!needsAny || needsAny.some((permission) => user.permissions.includes(permission)));

const pageAt = new Map(PAGES.map((entry) => [entry.path, entry]));

/**
 * The sidebar shows modules, not every page. A module is one clear job, and its tabs are the related pages
 * that already exist at their own addresses. Every tab is still checked against the permission of its page.
 */
const OFFICE_MODULES = [
  { id: 'dashboard', label: 'Dashboard', icon: House, tabs: [{ path: '/', label: 'Dashboard' }] },
  { id: 'schools', label: 'Schools', icon: School, tabs: [{ path: '/schools', label: 'Schools' }] },
  {
    id: 'fleet',
    label: 'Fleet',
    icon: BusFront,
    tabs: [
      { path: '/buses', label: 'Buses' },
      { path: '/maintenance', label: 'Maintenance' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    icon: Users,
    tabs: [
      { path: '/students', label: 'Students' },
      { path: '/drivers', label: 'Drivers' },
      { path: '/parents', label: 'Parents' },
    ],
  },
  {
    id: 'routes',
    label: 'Routes & Stops',
    icon: RouteIcon,
    tabs: [
      { path: '/routes', label: 'Routes' },
      { path: '/stops', label: 'Stops' },
      { path: '/route-builder', label: 'Route Builder' },
      { path: '/optimisation', label: 'AI Optimisation' },
      { path: '/route-versions', label: 'Versions' },
    ],
  },
  {
    id: 'seats',
    label: 'Seat Management',
    icon: Armchair,
    tabs: [
      { path: '/seats', label: 'Seat Allocation' },
      { path: '/waiting-list', label: 'Waiting List' },
    ],
  },
  {
    id: 'trips',
    label: 'Trips & Schedules',
    icon: CalendarClock,
    tabs: [
      { path: '/trips', label: 'Trips' },
      { path: '/schedules', label: 'Schedules' },
      { path: '/attendance', label: 'Attendance' },
      { path: '/simulator', label: 'Simulator' },
    ],
  },
  { id: 'live', label: 'Live Tracking', icon: MapPinned, tabs: [{ path: '/live', label: 'Live Tracking' }] },
  {
    id: 'concerns',
    label: 'Parent Concerns',
    icon: MessageCircleWarning,
    tabs: [{ path: '/concerns', label: 'Parent Concerns' }],
  },
  {
    id: 'reports',
    label: 'Reports & Analytics',
    icon: ChartColumn,
    tabs: [{ path: '/analytics', label: 'Analytics' }],
  },
  {
    id: 'administration',
    label: 'Administration',
    icon: ShieldCheck,
    tabs: [
      { path: '/users', label: 'Users' },
      { path: '/roles', label: 'Roles & Permissions' },
      { path: '/audit', label: 'Audit Logs' },
      { path: '/privacy-requests', label: 'Deletion Requests' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    tabs: [
      { path: '/settings', label: 'Settings' },
      { path: '/status', label: 'System Status' },
      { path: '/ai-performance', label: 'AI Performance' },
    ],
  },
];

const PARENT_MODULES = [
  { id: 'home', label: 'Home', icon: House, tabs: [{ path: '/', label: 'Home' }] },
  { id: 'live', label: 'Live Tracking', icon: MapPinned, tabs: [{ path: '/track', label: 'Live Tracking' }] },
  {
    id: 'children',
    label: 'My Children',
    icon: Baby,
    tabs: [
      { path: '/children', label: 'Children' },
      { path: '/schedule', label: 'Schedule' },
      { path: '/history', label: 'History' },
      { path: '/records', label: 'Records & Privacy' },
    ],
  },
  {
    id: 'concerns',
    label: 'Concerns',
    icon: MessageCircleWarning,
    tabs: [{ path: '/my-concerns', label: 'Concerns' }],
  },
  { id: 'settings', label: 'Settings', icon: Settings, tabs: [{ path: '/preferences', label: 'Settings' }] },
];

const DRIVER_MODULES = [
  {
    id: 'trips',
    label: 'My trips',
    icon: BusFront,
    tabs: [{ path: '/', label: 'My trips', match: ['/drive'] }],
  },
];

const PARENT_QUICK = [
  { path: '/', label: 'Home', short: 'Home', icon: House },
  { path: '/track', label: 'Live Tracking', short: 'Live', icon: MapPinned },
  { path: '/children', label: 'My Children', short: 'Children', icon: Baby },
  { path: '/schedule', label: 'Schedule', short: 'Schedule', icon: CalendarClock },
  { path: '/history', label: 'History', short: 'History', icon: History },
];

/**
 * The menu follows the user's permissions. This is for convenience only: the server checks every request
 * again, so a changed page in the browser gives no access to data.
 */
export const menuFor = (user) => {
  const source = user.portal === 'parent' ? PARENT_MODULES : user.portal === 'driver' ? DRIVER_MODULES : OFFICE_MODULES;
  return source
    .map((module) => {
      const tabs = module.tabs.filter((tab) => allowed(user, pageAt.get(tab.path)));
      return tabs.length > 0 ? { ...module, tabs, path: tabs[0].path } : null;
    })
    .filter(Boolean);
};

/** The module and tab that belong to an address, so nested pages keep their section highlighted. */
export const sectionFor = (user, location = '/') => {
  const path = (location || '/').split('?')[0].replace(/\/+$/, '') || '/';
  let best = null;
  for (const module of menuFor(user)) {
    for (const tab of module.tabs) {
      for (const prefix of [tab.path, ...(tab.match ?? [])]) {
        const matches = prefix === '/' ? path === '/' : path === prefix || path.startsWith(`${prefix}/`);
        if (matches && (!best || prefix.length > best.prefixLength)) best = { module, tab, prefixLength: prefix.length };
      }
    }
  }
  return best ? { module: best.module, activeTab: best.tab.path, tabs: best.module.tabs } : null;
};

/** On a phone, parents reach their most used pages with the thumb. The full menu stays at the top. */
export const quickFor = (user) =>
  user.portal === 'parent' ? PARENT_QUICK.filter((entry) => allowed(user, pageAt.get(entry.path))) : [];

export const routesFor = (user) => ({
  ...Object.fromEntries(
    PAGES.map((entry) => [entry.path, wrap({ asyncComponent: allowed(user, entry) ? entry.page : accessDenied })]),
  ),
  '*': wrap({ asyncComponent: () => import('./pages/NotFoundPage.svelte') }),
});
