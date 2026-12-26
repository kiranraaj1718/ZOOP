import { session } from '../stores/session.svelte.js';

/** Which extra details an account has. The server decides by the same rule. */
export const PROFILE_TYPE = { admin: 'staff', driver: 'driver', attendant: 'attendant', parent: 'parent', student: 'student' };
export const emptyProfile = () => ({
  employeeCode: '',
  jobTitle: '',
  licenceNumber: '',
  licenceExpiry: '',
  gender: 'female',
  idNumber: '',
});
export const toChildLinks = (children) => children.map(({ id, relationship }) => ({ studentId: id, relationship }));

/** Safety exceptions: given only to an existing account, with a written reason. The server checks the same list. */
export const REASON_NEEDED = ['trips.close_exception', 'trips.close_admin'];

const ADMINISTRATIVE = ['users.manage', 'users.manage_admins', 'roles.manage', 'settings.manage'];

/** Leaves out roles that the server would refuse, so nobody fills in a form in vain. */
export const assignableRoles = (roles) =>
  roles.filter(({ permissions, grantable }) => {
    const all = [...permissions, ...grantable];
    if (all.some((permission) => ADMINISTRATIVE.includes(permission)) && !session.can('users.manage_admins')) return false;
    return permissions.every((permission) => permission.startsWith('own.') || session.can(permission));
  });
