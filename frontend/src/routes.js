import Activity from '@lucide/svelte/icons/activity';
import House from '@lucide/svelte/icons/house';
import MapIcon from '@lucide/svelte/icons/map';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import UserRound from '@lucide/svelte/icons/user-round';
import Users from '@lucide/svelte/icons/users';
import AccessDeniedPage from './pages/AccessDeniedPage.svelte';
import AccountPage from './pages/AccountPage.svelte';
import AuditPage from './pages/AuditPage.svelte';
import HomePage from './pages/HomePage.svelte';
import MapPage from './pages/MapPage.svelte';
import NotFoundPage from './pages/NotFoundPage.svelte';
import RolesPage from './pages/RolesPage.svelte';
import StatusPage from './pages/StatusPage.svelte';
import UserPage from './pages/UserPage.svelte';
import UsersPage from './pages/UsersPage.svelte';
import NewUserPage from './pages/NewUserPage.svelte';

/** Every page with the permission it needs. Pages with a label appear in the menu. */
const PAGES = [
  { path: '/', page: HomePage, label: 'Home', icon: House },
  { path: '/users', page: UsersPage, label: 'Users', icon: Users, permission: 'users.read' },
  { path: '/users/new', page: NewUserPage, permission: 'users.manage' },
  { path: '/users/:id', page: UserPage, permission: 'users.read' },
  { path: '/roles', page: RolesPage, label: 'Roles', icon: ShieldCheck, permission: 'roles.read' },
  { path: '/audit', page: AuditPage, label: 'Audit log', icon: ScrollText, permission: 'audit.read' },
  { path: '/map', page: MapPage, label: 'City map', icon: MapIcon, permission: 'system.read' },
  { path: '/status', page: StatusPage, label: 'System status', icon: Activity, permission: 'system.read' },
  { path: '/account', page: AccountPage, label: 'My account', icon: UserRound },
];

const allowed = (user, { permission }) => !permission || user.permissions.includes(permission);

/**
 * The menu and pages follow the user's permissions. This is for convenience only: the server checks
 * every request again, so a changed page in the browser gives no access to data.
 */
export const menuFor = (user) => PAGES.filter((entry) => entry.label && allowed(user, entry));
export const routesFor = (user) => ({
  ...Object.fromEntries(PAGES.map((entry) => [entry.path, allowed(user, entry) ? entry.page : AccessDeniedPage])),
  '*': NotFoundPage,
});
