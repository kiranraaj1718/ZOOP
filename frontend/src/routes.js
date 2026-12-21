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
