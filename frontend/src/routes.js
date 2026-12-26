import Armchair from '@lucide/svelte/icons/armchair';
import Baby from '@lucide/svelte/icons/baby';
import BusFront from '@lucide/svelte/icons/bus-front';
import CalendarClock from '@lucide/svelte/icons/calendar-clock';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import History from '@lucide/svelte/icons/history';
import House from '@lucide/svelte/icons/house';
import MapPinned from '@lucide/svelte/icons/map-pinned';
import MessageCircleWarning from '@lucide/svelte/icons/message-circle-warning';
import RouteIcon from '@lucide/svelte/icons/route';
import School from '@lucide/svelte/icons/school';
import Settings from '@lucide/svelte/icons/settings';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import Users from '@lucide/svelte/icons/users';
import { wrap } from 'svelte-spa-router/wrap';

const accessDenied = () => import('./pages/AccessDeniedPage.svelte');
const OFFICE_TRIPS = ['trips.manage', 'tracking.view_all'];

/**
 * Every page with the permissions it needs. The module menu below groups the main pages under tabs.
 * A page is downloaded when it is opened, so parents do not wait for the maps and charts of the office.
 * Fixed addresses such as /students/new must come before /students/:id.
 */
const PAGES = [
  { path: '/', page: () => import('./pages/HomePage.svelte') },
  { path: '/schools', page: () => import('./pages/SchoolsPage.svelte'), needs: ['system.read'] },
  { path: '/schools/new', page: () => import('./pages/SchoolPage.svelte'), needs: ['settings.manage'] },
  { path: '/schools/:id', page: () => import('./pages/SchoolPage.svelte'), needs: ['settings.manage'] },
  { path: '/buses', page: () => import('./pages/BusesPage.svelte'), needs: ['drivers.read'] },
  { path: '/buses/new', page: () => import('./pages/NewBusPage.svelte'), needs: ['fleet.manage'] },
  { path: '/buses/:id', page: () => import('./pages/BusPage.svelte'), needs: ['drivers.read'] },
  { path: '/drivers', page: () => import('./pages/DriversPage.svelte'), needs: ['drivers.read'] },
  { path: '/drivers/new', page: () => import('./pages/NewDriverPage.svelte'), needs: ['fleet.manage'] },
  { path: '/drivers/:id', page: () => import('./pages/DriverPage.svelte'), needs: ['drivers.read'] },
  { path: '/students', page: () => import('./pages/StudentsPage.svelte'), needs: ['students.read'] },
  { path: '/students/new', page: () => import('./pages/NewStudentPage.svelte'), needs: ['students.read', 'students.manage'] },
  { path: '/students/import', page: () => import('./pages/ImportPage.svelte'), needs: ['students.manage'] },
  { path: '/students/:id/card', page: () => import('./pages/StudentCardPage.svelte'), needs: ['students.read'] },
  { path: '/students/:id', page: () => import('./pages/StudentPage.svelte'), needs: ['students.read'] },
  { path: '/parents', page: () => import('./pages/ParentsPage.svelte'), needs: ['users.read', 'students.read'] },
  { path: '/stops', page: () => import('./pages/StopsPage.svelte'), needs: ['students.read'] },
  { path: '/stops/new', page: () => import('./pages/NewStopPage.svelte'), needs: ['students.manage'] },
  { path: '/stops/duplicates', page: () => import('./pages/StopsDuplicatesPage.svelte'), needs: ['students.read'] },
  { path: '/stops/:id', page: () => import('./pages/StopPage.svelte'), needs: ['students.read'] },
  { path: '/maintenance', page: () => import('./pages/MaintenancePage.svelte'), needs: ['drivers.read'] },
  { path: '/seats', page: () => import('./pages/SeatsPage.svelte'), needs: ['students.read'] },
  { path: '/seats/:id', page: () => import('./pages/StudentSeatsPage.svelte'), needs: ['students.read'] },
  { path: '/waiting-list', page: () => import('./pages/WaitingListPage.svelte'), needs: ['students.read'] },
  { path: '/routes', page: () => import('./pages/RoutesPage.svelte'), needs: ['students.read'] },
  {
    path: '/route-builder',
    page: () => import('./pages/RouteBuilderStartPage.svelte'),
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
    needs: ['students.read', 'allocations.manage'],
  },
  { path: '/schedules', page: () => import('./pages/SchedulesPage.svelte'), needs: ['students.read'] },
  { path: '/route-versions', page: () => import('./pages/RouteVersionsPage.svelte'), needs: ['students.read'] },
  { path: '/routes/:id', page: () => import('./pages/RoutePage.svelte'), needs: ['students.read'] },
  { path: '/routes/:id/compare', page: () => import('./pages/RouteComparePage.svelte'), needs: ['students.read'] },
  { path: '/live', page: () => import('./pages/LiveTrackingPage.svelte'), needs: ['tracking.view_all'] },
  { path: '/trips', page: () => import('./pages/TripsPage.svelte'), needsAny: OFFICE_TRIPS },
  {
    path: '/send-notification',
    page: () => import('./pages/SendNotificationPage.svelte'),
    needs: ['notifications.send'],
    // Hidden when the server has manual notices off (NOTICES_ENABLED=false); the endpoints then answer 404.
    only: (user) => user.features?.notices === true,
  },
  { path: '/trips/:id', page: () => import('./pages/TripPage.svelte'), needsAny: OFFICE_TRIPS },
  {
    path: '/simulator',
    page: () => import('./pages/SimulatorPage.svelte'),
    needs: ['simulator.manage'],
    // The simulator works on simulated data only, so the menu shows it there only.
    only: (user) => user.environment === 'simulation',
  },
  { path: '/drive/:id', page: () => import('./pages/DriverTripPage.svelte'), needs: ['own.trips'] },
  { path: '/attend/:id', page: () => import('./pages/AttendantTripPage.svelte'), needs: ['own.attendance'] },
  { path: '/attendance', page: () => import('./pages/AttendancePage.svelte'), needs: ['students.read'] },
  { path: '/concerns', page: () => import('./pages/ConcernsOfficePage.svelte'), needs: ['students.read'] },
  { path: '/analytics', page: () => import('./pages/AnalyticsPage.svelte'), needs: ['reports.read'] },
  { path: '/users', page: () => import('./pages/UsersPage.svelte'), needs: ['users.read'] },
  { path: '/users/new', page: () => import('./pages/NewUserPage.svelte'), needs: ['users.manage'] },
  { path: '/users/:id', page: () => import('./pages/UserPage.svelte'), needs: ['users.read'] },
  { path: '/roles', page: () => import('./pages/RolesPage.svelte'), needs: ['roles.read'] },
  { path: '/audit', page: () => import('./pages/AuditPage.svelte'), needs: ['audit.read'] },
  { path: '/sessions', page: () => import('./pages/SessionsPage.svelte'), needs: ['audit.read', 'users.manage'] },
  { path: '/settings', page: () => import('./pages/SettingsPage.svelte'), needs: ['system.read'] },
  { path: '/privacy-requests', page: () => import('./pages/PrivacyRequestsPage.svelte'), needs: ['privacy.decide'] },
  { path: '/ai-performance', page: () => import('./pages/AiPerformancePage.svelte'), needs: ['system.read'] },
  { path: '/status', page: () => import('./pages/StatusPage.svelte'), needs: ['system.read'] },
  { path: '/track', page: () => import('./pages/TrackPage.svelte'), needs: ['own.children'] },
  { path: '/children', page: () => import('./pages/ChildrenPage.svelte'), needs: ['own.children'] },
  { path: '/schedule', page: () => import('./pages/ChildSchedulePage.svelte'), needs: ['own.children'] },
  { path: '/history', page: () => import('./pages/ChildHistoryPage.svelte'), needs: ['own.children'] },
  { path: '/records', page: () => import('./pages/ChildRecordsPage.svelte'), needs: ['own.children'] },
  { path: '/my-concerns', page: () => import('./pages/ConcernsPage.svelte'), needs: ['own.children'] },
  { path: '/my-bus', page: () => import('./pages/StudentLivePage.svelte'), needs: ['own.transport'] },
  { path: '/my-schedule', page: () => import('./pages/StudentSchedulePage.svelte'), needs: ['own.transport'] },
  { path: '/my-attendance', page: () => import('./pages/StudentAttendancePage.svelte'), needs: ['own.transport'] },
  // Everybody's own notifications (Phase 10). Reached from the bell, so not in the menu.
  { path: '/notifications', page: () => import('./pages/NotificationsPage.svelte') },
  { path: '/account', page: () => import('./pages/AccountPage.svelte') },
  { path: '/preferences', page: () => import('./pages/ParentSettingsPage.svelte'), needs: ['own.children'] },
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
      { path: '/send-notification', label: 'Send notification' },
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
      { path: '/sessions', label: 'User Sessions' },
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

const STUDENT_MODULES = [
  { id: 'home', label: 'Dashboard', icon: House, tabs: [{ path: '/', label: 'Dashboard' }] },
  { id: 'bus', label: 'My Bus & Live', icon: BusFront, tabs: [{ path: '/my-bus', label: 'My Bus & Live Tracking' }] },
  { id: 'schedule', label: 'Schedule', icon: CalendarClock, tabs: [{ path: '/my-schedule', label: 'Schedule' }] },
  { id: 'attendance', label: 'Attendance', icon: History, tabs: [{ path: '/my-attendance', label: 'Attendance' }] },
];

const PARENT_QUICK = [
  { path: '/', label: 'Home', short: 'Home', icon: House },
  { path: '/track', label: 'Live Tracking', short: 'Live', icon: MapPinned },
  { path: '/children', label: 'My Children', short: 'Children', icon: Baby },
  { path: '/schedule', label: 'Schedule', short: 'Schedule', icon: CalendarClock },
  { path: '/history', label: 'History', short: 'History', icon: History },
];

const STUDENT_QUICK = [
  { path: '/', label: 'Dashboard', short: 'Home', icon: House },
  { path: '/my-bus', label: 'My Bus & Live', short: 'Bus', icon: BusFront },
  { path: '/my-schedule', label: 'Schedule', short: 'Schedule', icon: CalendarClock },
  { path: '/my-attendance', label: 'Attendance', short: 'Attendance', icon: History },
];

const ATTENDANT_MODULES = [
  { id: 'trips', label: 'My trips', icon: BusFront, tabs: [{ path: '/', label: 'My trips', match: ['/attend'] }] },
];

const PORTAL_MODULES = { parent: PARENT_MODULES, driver: DRIVER_MODULES, attendant: ATTENDANT_MODULES, student: STUDENT_MODULES };

/**
 * The menu follows the user's permissions. This is for convenience only: the server checks every request
 * again, so a changed page in the browser gives no access to data.
 */
export const menuFor = (user) => {
  const source = PORTAL_MODULES[user.portal] ?? OFFICE_MODULES;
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
export const quickFor = (user) => {
  if (user.portal === 'parent') return PARENT_QUICK.filter((entry) => allowed(user, pageAt.get(entry.path)));
  if (user.portal === 'student') return STUDENT_QUICK.filter((entry) => allowed(user, pageAt.get(entry.path)));
  return [];
};

export const routesFor = (user) => ({
  ...Object.fromEntries(
    PAGES.map((entry) => [entry.path, wrap({ asyncComponent: allowed(user, entry) ? entry.page : accessDenied })]),
  ),
  '*': wrap({ asyncComponent: () => import('./pages/NotFoundPage.svelte') }),
});
