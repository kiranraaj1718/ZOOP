/**
 * Production checks of the database connection (harden-security-and-recovery 3.3). The address must use TLS, unless
 * the database runs on the same server (loopback: nothing leaves the machine). The database user must not hold a
 * role that can administer the whole cluster: a leaked app password would then give away every database and user.
 */

/** Roles that administer the cluster or every database. */
export const ADMIN_ROLES = [
  'root',
  '__system',
  'atlasAdmin',
  'clusterAdmin',
  'clusterManager',
  'userAdminAnyDatabase',
  'dbAdminAnyDatabase',
  'restore',
];
/** Allowed, but more than Bell needs: readWrite on its two databases is enough. */
export const BROAD_ROLES = ['readWriteAnyDatabase', 'readAnyDatabase'];

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i;

/** "tls", "loopback" (no TLS, but on this server) or "none". The address is never returned or logged. */
export function transportOf(uri) {
  const query = new URLSearchParams(uri.split('?')[1] ?? '');
  const flag = (value) => ['tls', 'ssl'].some((name) => query.get(name)?.toLowerCase() === value);
  if (!flag('false') && (uri.startsWith('mongodb+srv://') || flag('true'))) return 'tls';
  return hostsOf(uri).every((host) => LOOPBACK.test(host)) ? 'loopback' : 'none';
}

/** The host names of a MongoDB address, without user, password and ports. */
function hostsOf(uri) {
  const authority = uri.replace(/^mongodb(\+srv)?:\/\//, '').split(/[/?]/)[0];
  const hosts = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
  return hosts.split(',').map((host) => host.replace(/:\d+$/, ''));
}

/** The roles of the connected user, and which of them are too wide. */
export async function rolesOf(db) {
  const status = await db.admin().command({ connectionStatus: 1 });
  const roles = (status.authInfo?.authenticatedUserRoles ?? []).map(({ role }) => role);
  return {
    roles,
    admin: roles.filter((role) => ADMIN_ROLES.includes(role)),
    broad: roles.filter((role) => BROAD_ROLES.includes(role)),
  };
}
