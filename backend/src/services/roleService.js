import { isOwnPermission, PERMISSIONS, SUPER_ADMIN, SYSTEM_ROLES } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import { covers, forbidden } from './accessService.js';
import { recordAudit } from './auditService.js';

/**
 * Permissions in this version's defaults of a standard role that the stored role lacks. Roles are created once, so
 * an existing database never gets new permissions by itself: Super Admin reviews and grants each one here.
 */
const newDefaultsOf = (role) => {
  if (!role.system || role.key === SUPER_ADMIN) return [];
  const defaults = SYSTEM_ROLES.find((item) => item.key === role.key)?.permissions ?? [];
  return defaults.filter((permission) => !role.permissions.includes(permission));
};
/** Permissions whose grant to a role needs a written reason in the audit (safety exceptions). */
export const REASON_NEEDED = ['trips.close_exception', 'trips.close_admin'];

const toRole = (role, users = 0) => ({
  key: role.key,
  name: role.name,
  description: role.description,
  portal: role.portal,
  system: role.system,
  permissions: [...role.permissions],
  grantable: [...role.grantable],
  newDefaults: newDefaultsOf(role),
  users,
});

const OWN = {
  ...{ admin: [], driver: ['own.trips'], attendant: ['own.attendance'] },
  ...{ parent: ['own.children'], student: ['own.transport'] },
};

function checkPermissions(actor, { portal, permissions, grantable }) {
  const all = [...permissions, ...grantable];
  if (!covers(actor, all)) throw forbidden('You cannot give a role a permission that you do not have.');
  // A parent or driver can never gain access to other people's records through a badly set up role.
  const wrong = all.filter((permission) =>
    portal === 'admin' ? isOwnPermission(permission) : !OWN[portal].includes(permission),
  );
  if (wrong.length > 0) throw new AppError(400, 'WRONG_AREA', `A role for the ${portal} area cannot have: ${wrong.join(', ')}.`);
}

const targetOf = (role) => ({ type: 'role', id: role.key, name: role.name });

async function editable(actor, key, session) {
  const role = await actor.models.Role.findOne({ key }).session(session);
  if (!role) throw notFound('This role was not found.');
  if (key === actor.role.key) throw forbidden('You cannot change your own role.', 'OWN_ACCOUNT');
  if (key === SUPER_ADMIN) throw forbidden('The Super Admin role always has every permission and cannot be changed.');
  if (!covers(actor, [...role.permissions, ...role.grantable])) throw forbidden();
  return role;
}

export function createRoleService({ auth }) {
  const permissions = () => ({ items: Object.entries(PERMISSIONS).map(([key, value]) => ({ key, ...value })) });

  async function list(actor) {
    const [roles, counts] = await Promise.all([
      actor.models.Role.find().sort({ createdAt: 1, _id: 1 }).lean(),
      actor.models.User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    ]);
    const byRole = new Map(counts.map((row) => [row._id, row.count]));
    return { items: roles.map((role) => toRole(role, byRole.get(role.key))) };
  }

  async function create(actor, input, request) {
    checkPermissions(actor, input);
    const { models, environment } = actor;
    const role = { ...input, system: false };
    await environment.transaction(async (session) => {
      await models.Role.create([role], { session });
      const changes = { permissions: role.permissions, grantable: role.grantable };
      await recordAudit(models, request, { action: 'role.created', actor, target: targetOf(role), changes }, session);
    });
    return toRole(role);
  }

  async function update(actor, key, { reason = '', ...input }, request) {
    const { models, environment } = actor;
    let users;
    let result;
    await environment.transaction(async (session) => {
      const role = await editable(actor, key, session);
      const current = () => ({ permissions: [...role.permissions], grantable: [...role.grantable] });
      const from = current();
      role.set(input);
      checkPermissions(actor, role);
      const added = role.permissions.filter((permission) => !from.permissions.includes(permission));
      const needsReason = added.filter((permission) => REASON_NEEDED.includes(permission));
      if (needsReason.length && reason.trim().length < 10)
        throw new AppError(400, 'REASON_REQUIRED', `Say why this role gets ${needsReason.join(', ')} (at least 10 characters).`, {
          details: [{ field: 'reason', message: 'must say why (at least 10 characters)' }],
        });
      await role.save({ session });
      await recordAudit(
        models,
        request,
        {
          ...{ action: 'role.updated', actor, target: targetOf(role), changes: { from, to: current(), added } },
          ...(reason.trim() && { reason: reason.trim() }),
        },
        session,
      );
      users = await models.User.find({ role: key }, { _id: 1 }, { session }).lean();
      result = toRole(role, users.length);
    });
    for (const user of users) auth.announce({ userId: String(user._id) });
    return result;
  }

  async function remove(actor, key, request) {
    const { models, environment } = actor;
    await environment.transaction(async (session) => {
      const role = await editable(actor, key, session);
      if (role.system) throw forbidden('A standard role cannot be deleted.');
      if (await models.User.exists({ role: key }).session(session))
        throw new AppError(409, 'ROLE_IN_USE', 'Give the users of this role another role first.');
      await role.deleteOne({ session });
      await recordAudit(models, request, { action: 'role.deleted', actor, target: targetOf(role) }, session);
    });
  }

  return { permissions, list, create, update, remove };
}
