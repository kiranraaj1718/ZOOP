import { ALL_PERMISSIONS, isAdministrative, isOwnPermission, REASON_NEEDED, SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';

export const forbidden = (message = 'You do not have permission to do this.', code = 'FORBIDDEN') =>
  new AppError(403, code, message);

/** What a user may do: the role's permissions plus extras the role allows for this one user. */
export function effectivePermissions(role, grants = []) {
  if (role.key === SUPER_ADMIN) return new Set(ALL_PERMISSIONS.filter((permission) => !isOwnPermission(permission)));
  return new Set([...role.permissions, ...grants.filter((permission) => role.grantable.includes(permission))]);
}

/** Nobody can hand out, or control, more than they have themselves. */
export const covers = (actor, permissions) =>
  [...permissions].every((permission) => isOwnPermission(permission) || actor.permissions.has(permission));

export function canManage(actor, { id, role, grants = [] }) {
  if (id && String(id) === actor.id) return false;
  if (!actor.permissions.has('users.manage')) return false;
  if (isAdministrative(role) && !actor.permissions.has('users.manage_admins')) return false;
  return covers(actor, effectivePermissions(role, grants));
}

export function assertCanManage(actor, target) {
  if (target.id && String(target.id) === actor.id)
    throw forbidden('You cannot change your own role, permissions or account status.', 'OWN_ACCOUNT');
  if (!canManage(actor, target)) throw forbidden('You do not have permission to manage this account.');
}

export function assertGrants(actor, role, grants) {
  const notAllowed = grants.filter((permission) => !role.grantable.includes(permission));
  if (notAllowed.length > 0)
    throw new AppError(400, 'GRANT_NOT_ALLOWED', `The role ${role.name} cannot receive: ${notAllowed.join(', ')}.`);
  if (!covers(actor, grants)) throw forbidden('You cannot grant a permission that you do not have.');
}

/** A safety exception (REASON_NEEDED) that is newly given needs a written reason of at least 10 characters. */
export function assertReasonFor(added, reason, who) {
  const sensitive = added.filter((permission) => REASON_NEEDED.includes(permission));
  if (sensitive.length > 0 && (reason ?? '').trim().length < 10)
    throw new AppError(400, 'REASON_REQUIRED', `Say why ${who} gets ${sensitive.join(', ')} (at least 10 characters).`, {
      details: [{ field: 'reason', message: 'must say why (at least 10 characters)' }],
    });
}

/*
 * Access to single records. Every route and socket subscription that shows one child must
 * go through these. A refusal looks the same as a missing record, so nobody can test which ones exist.
 */
export async function studentForActor(actor, studentId) {
  const { Student, Parent } = actor.models;
  const allowed =
    actor.permissions.has('students.read') ||
    (actor.permissions.has('own.children') && (await Parent.exists({ userId: actor.id, 'children.studentId': studentId })));
  const student = allowed ? await Student.findById(studentId).lean() : null;
  if (!student) throw notFound('This student was not found.');
  return student;
}
