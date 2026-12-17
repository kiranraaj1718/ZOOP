import mongoose from 'mongoose';
import { PROFILE_OF, SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import { assertCanManage, assertGrants, canManage, effectivePermissions } from './accessService.js';
import { recordAudit } from './auditService.js';

const { trusted } = mongoose;

/** Text typed by a user, as a search pattern in which no character has a special meaning. */
export const contains = (text) => trusted({ $regex: RegExp.escape(text), $options: 'i' });

const day = (date) => date.toISOString().slice(0, 10);

export const toStudent = (student) => ({
  id: String(student._id),
  studentCode: student.studentCode,
  name: student.name,
  class: student.class,
  section: student.section,
  status: student.status,
});

const toUser = (user, role) => ({
  id: String(user._id),
  email: user.email,
  name: user.name,
  phone: user.phone ?? null,
  role: { key: user.role, name: role?.name ?? user.role },
  grants: user.grants ?? [],
  status: user.status,
  lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  createdAt: user.createdAt.toISOString(),
});

const targetOf = (user) => ({ type: 'user', id: user._id, name: user.name });
const modelOf = (models, portal) => ({ staff: models.Staff, driver: models.Driver, parent: models.Parent })[PROFILE_OF[portal]];

async function readRole(models, key, session = null) {
  const role = await models.Role.findOne({ key }).session(session).lean();
  if (!role) throw new AppError(400, 'UNKNOWN_ROLE', 'This role does not exist.');
  return role;
}

/** Makes changes that depend on this role wait for each other. */
const lockRole = (models, key, session) => models.Role.updateOne({ key }, { $inc: { guard: 1 } }, { session });

/** Two Super Admins could otherwise switch each other off at the same moment. */
async function keepOneSuperAdmin(models, user, session) {
  if (user.role !== SUPER_ADMIN || user.status !== 'active') return;
  await lockRole(models, SUPER_ADMIN, session);
  const others = await models.User.countDocuments(
    { role: SUPER_ADMIN, status: 'active', passwordHash: trusted({ $type: 'string' }), _id: trusted({ $ne: user._id }) },
    { session },
  );
  if (others === 0)
    throw new AppError(409, 'LAST_SUPER_ADMIN', 'This is the last active Super Admin, so this change is not possible.');
}

async function childrenOf(models, parent) {
  if (!parent?.children.length) return [];
  const ids = parent.children.map((child) => child.studentId);
  const students = await models.Student.find({ _id: trusted({ $in: ids }) }).lean();
  const byId = new Map(students.map((student) => [String(student._id), student]));
  return parent.children
    .filter((child) => byId.has(String(child.studentId)))
    .map((child) => ({ ...toStudent(byId.get(String(child.studentId))), relationship: child.relationship }));
}

async function profileOf(models, userId, portal) {
  const type = PROFILE_OF[portal];
  const profile = await modelOf(models, portal).findOne({ userId }).lean();
  if (type === 'parent') return { type, children: await childrenOf(models, profile) };
  if (!profile) return null;
  if (type === 'driver') return { type, licenceNumber: profile.licenceNumber, licenceExpiry: day(profile.licenceExpiry) };
  return { type, employeeCode: profile.employeeCode, jobTitle: profile.jobTitle };
}

async function assertStudents(models, children, session) {
  const ids = [...new Set(children.map((child) => child.studentId))];
  if (ids.length !== children.length) throw new AppError(400, 'DUPLICATE_CHILD', 'A child can be linked only once.');
  const found = await models.Student.countDocuments({ _id: trusted({ $in: ids }), status: 'active' }, { session });
  if (found !== ids.length) throw new AppError(400, 'UNKNOWN_STUDENT', 'One of the students does not exist or is not active.');
}

function checkProfile(portal, profile) {
  if (profile.type !== PROFILE_OF[portal])
    throw new AppError(400, 'WRONG_PROFILE', `This role needs ${PROFILE_OF[portal]} details.`);
}

export function createUserService({ auth }) {
  /** Runs a change to one account, with its audit entry, as a single transaction. */
  async function change(actor, id, request, work) {
    const { models, environment } = actor;
    let outcome;
    await environment.transaction(async (session) => {
      const user = await models.User.findById(id).select('+passwordHash').session(session);
      if (!user) throw notFound('This user was not found.');
      const role = await readRole(models, user.role, session);
      assertCanManage(actor, { id: user._id, role, grants: user.grants });
      outcome = await work({ user, role, models, session });
      await recordAudit(models, request, { ...outcome.audit, actor, target: targetOf(user) }, session);
    });
    if (outcome.endAccess) auth.announce({ userId: String(id) });
    return outcome.result;
  }

  async function list(actor, { search, role, status, page, limit }) {
    const { User, Role } = actor.models;
    const filter = {
      ...(role && { role }),
      ...(status && { status }),
      ...(search && { $or: [{ name: contains(search) }, { email: contains(search) }] }),
    };
    const [users, total, roles] = await Promise.all([
      User.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
      Role.find().lean(),
    ]);
    const byKey = new Map(roles.map((item) => [item.key, item]));
    return { items: users.map((user) => toUser(user, byKey.get(user.role))), total, page, limit };
  }

  async function summary(actor) {
    const [rows, roles] = await Promise.all([
      actor.models.User.aggregate([{ $group: { _id: { role: '$role', status: '$status' }, count: { $sum: 1 } } }]),
      actor.models.Role.find().sort({ createdAt: 1, _id: 1 }).lean(),
    ]);
    const count = (role, status) => rows.find((row) => row._id.role === role.key && row._id.status === status)?.count ?? 0;
    return {
      roles: roles.map((role) => ({
        key: role.key,
        name: role.name,
        active: count(role, 'active'),
        invited: count(role, 'invited'),
        inactive: count(role, 'inactive'),
      })),
    };
  }

  async function get(actor, id) {
    const { models } = actor;
    const user = await models.User.findById(id).lean();
    if (!user) throw notFound('This user was not found.');
    const role = await readRole(models, user.role);
    const [profile, activeSessions] = await Promise.all([
      profileOf(models, user._id, role.portal),
      models.Session.countDocuments({ userId: user._id, revokedAt: null, expiresAt: trusted({ $gt: new Date() }) }),
    ]);
    return {
      ...toUser(user, role),
      portal: role.portal,
      permissions: [...effectivePermissions(role, user.grants)],
      profile,
      activeSessions,
      canManage: canManage(actor, { id: user._id, role, grants: user.grants }),
    };
  }

  async function create(actor, input, request) {
    const { models, environment } = actor;
    const link = auth.createLink(environment, 'activate');
    let id;
    await environment.transaction(async (session) => {
      await lockRole(models, input.role, session); // The role cannot be deleted meanwhile.
      const role = await readRole(models, input.role, session);
      assertCanManage(actor, { role });
      assertGrants(actor, role, input.grants);
      checkProfile(role.portal, input.profile);
      const { email, name, phone, grants } = input;
      const account = { email, name, phone, role: role.key, grants, status: 'invited', link: link.stored };
      const [user] = await models.User.create([account], { session });
      const { type, ...profile } = input.profile;
      if (type === 'parent') await assertStudents(models, profile.children, session);
      await modelOf(models, role.portal).create([{ ...profile, userId: user._id }], { session });
      const changes = { role: role.key, grants };
      await recordAudit(models, request, { action: 'user.created', actor, target: targetOf(user), changes }, session);
      id = user._id;
    });
    return { user: await get(actor, id), link: link.given };
  }

  async function update(actor, id, { profile, ...fields }, request) {
    await change(actor, id, request, async ({ user, role, models, session }) => {
      const before = { email: user.email, name: user.name, phone: user.phone };
      user.set(fields);
      const changed = Object.keys(before).filter((field) => before[field] !== user[field]);
      await user.save({ session });
      if (profile) {
        checkProfile(role.portal, profile);
        const { type, ...values } = profile;
        const options = { session, runValidators: true, upsert: true };
        await modelOf(models, role.portal).updateOne({ userId: user._id }, { $set: values }, options);
        changed.push(`${type} details`);
      }
      // Which fields changed is recorded, but not the personal values themselves.
      return { audit: { action: 'user.updated', changes: { fields: changed } } };
    });
    return get(actor, id);
  }

  async function setRole(actor, id, { role: key, grants }, request) {
    await change(actor, id, request, async ({ user, role: oldRole, models, session }) => {
      await lockRole(models, key, session);
      const role = await readRole(models, key, session);
      assertCanManage(actor, { id: user._id, role });
      assertGrants(actor, role, grants);
      if (role.portal !== oldRole.portal) {
        const message = 'A parent, a driver and an office user need separate accounts. Create a new account instead.';
        throw new AppError(400, 'DIFFERENT_AREA', message);
      }
      if (role.key !== oldRole.key) await keepOneSuperAdmin(models, user, session);
      const changes = { role: { from: user.role, to: key }, grants: { from: [...user.grants], to: grants } };
      user.set({ role: key, grants });
      await user.save({ session });
      return { audit: { action: 'user.role_changed', changes }, endAccess: true };
    });
    return get(actor, id);
  }

  async function deactivate(actor, id, { reason }, request) {
    await change(actor, id, request, async ({ user, models, session }) => {
      if (user.status === 'inactive') throw new AppError(409, 'ALREADY_INACTIVE', 'This account is already inactive.');
      await keepOneSuperAdmin(models, user, session);
      const changes = { status: { from: user.status, to: 'inactive' } };
      user.set({ status: 'inactive', link: undefined });
      await user.save({ session });
      await auth.endSessions(models, { userId: user._id }, 'account deactivated', session);
      return { audit: { action: 'user.deactivated', changes, reason }, endAccess: true };
    });
    return get(actor, id);
  }

  async function reactivate(actor, id, request) {
    await change(actor, id, request, async ({ user, models, session }) => {
      if (user.status !== 'inactive') throw new AppError(409, 'NOT_INACTIVE', 'This account is not inactive.');
      // Somebody who never chose a password still has to activate the account.
      const status = user.passwordHash ? 'active' : 'invited';
      user.set({ status });
      await user.save({ session });
      await auth.endSessions(models, { userId: user._id }, 'account reactivated', session);
      return { audit: { action: 'user.reactivated', changes: { status: { from: 'inactive', to: status } } } };
    });
    return get(actor, id);
  }

  /** Removes the old password and returns a one-time link. The administrator never sees or chooses a password. */
  const issueLink = (actor, id, request) =>
    change(actor, id, request, async ({ user, models, session }) => {
      if (user.status === 'inactive') throw new AppError(409, 'INACTIVE', 'Reactivate this account first.');
      await keepOneSuperAdmin(models, user, session);
      const invited = user.status === 'invited';
      const link = auth.createLink(actor.environment, invited ? 'activate' : 'reset');
      user.set({ link: link.stored, passwordHash: undefined });
      await user.save({ session });
      await auth.endSessions(models, { userId: user._id }, 'password reset', session);
      const action = invited ? 'user.invited_again' : 'user.password_reset_started';
      return { audit: { action }, endAccess: true, result: { link: link.given } };
    });

  const endUserSessions = (actor, id, request) =>
    change(actor, id, request, async ({ user, models, session }) => {
      await auth.endSessions(models, { userId: user._id }, 'ended by an administrator', session);
      return { audit: { action: 'user.sessions_ended' }, endAccess: true };
    });

  async function setChildren(actor, id, { children }, request) {
    await change(actor, id, request, async ({ user, role, models, session }) => {
      if (role.portal !== 'parent') throw new AppError(400, 'NOT_A_PARENT', 'Only parent accounts can have children.');
      await assertStudents(models, children, session);
      const options = { session, upsert: true, runValidators: true };
      const before = await models.Parent.findOneAndUpdate({ userId: user._id }, { $set: { children } }, options).lean();
      const ids = (list) => list.map((child) => String(child.studentId));
      const changes = { children: { from: ids(before?.children ?? []), to: ids(children) } };
      // Sockets reconnect and are checked against the new list.
      return { audit: { action: 'user.children_changed', changes }, endAccess: true };
    });
    return get(actor, id);
  }

  async function me(actor) {
    const { id, user, role, permissions, environment, models } = actor;
    return {
      id,
      email: user.email,
      name: user.name,
      phone: user.phone ?? null,
      role: { key: role.key, name: role.name },
      portal: role.portal,
      permissions: [...permissions],
      environment: environment.name,
      profile: await profileOf(models, id, role.portal),
    };
  }

  async function updateMe(actor, fields, request) {
    const { models, environment } = actor;
    let updated;
    await environment.transaction(async (session) => {
      const user = await models.User.findById(actor.id).session(session);
      user.set(fields);
      const changes = { fields: Object.keys(fields).filter((field) => user.isModified(field)) };
      await user.save({ session });
      await recordAudit(models, request, { action: 'profile.updated', actor, target: targetOf(user), changes }, session);
      updated = user.toObject();
    });
    return me({ ...actor, user: updated });
  }

  async function mySessions(actor) {
    const filter = { userId: actor.id, revokedAt: null, expiresAt: trusted({ $gt: new Date() }) };
    const sessions = await actor.models.Session.find(filter).sort({ lastUsedAt: -1 }).lean();
    return {
      items: sessions.map((session) => ({
        id: String(session._id),
        device: session.device ?? null,
        startedAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        current: String(session._id) === actor.sessionId,
      })),
    };
  }

  async function endMySession(actor, id, request) {
    const { modifiedCount } = await actor.models.Session.updateOne(
      { _id: id, userId: actor.id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'ended by the user' } },
    );
    if (modifiedCount === 0) throw notFound('This session was not found.');
    await recordAudit(actor.models, request, { action: 'auth.session_ended', actor });
    auth.announce({ sessionId: id });
  }

  return {
    ...{ list, summary, get, create, update, setRole, deactivate, reactivate, issueLink, endUserSessions, setChildren },
    ...{ me, updateMe, mySessions, endMySession },
  };
}
