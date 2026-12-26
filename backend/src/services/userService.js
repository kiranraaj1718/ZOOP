import mongoose from 'mongoose';
import { PROFILE_OF, REASON_NEEDED, SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import { assertCanManage, assertGrants, assertReasonFor, canManage, effectivePermissions } from './accessService.js';
import { recordAudit } from './auditService.js';
import { DEVICE_SYSTEMS, deviceLabel } from '../utils/device.js';
import { driverFields } from './driverService.js';
import { contains, crewSchools, day, ids, mayHandle, notIn, officeSchools, today as todayIn } from './records.js';
import { driverTrips, seatsOfStudents } from './transportView.js';
import { studentsById, toStudent } from './studentService.js';

const { trusted } = mongoose;

const toUser = (user, role) => ({
  id: String(user._id),
  email: user.email,
  name: user.name,
  phone: user.phone ?? null,
  role: { key: user.role, name: role?.name ?? user.role },
  grants: user.grants ?? [],
  schoolIds: (user.schoolIds ?? []).map(String),
  status: user.status,
  mfaEnabled: Boolean(user.mfaEnabledAt),
  lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  createdAt: user.createdAt.toISOString(),
});

const targetOf = (user) => ({ type: 'user', id: user._id, name: user.name });
const modelOf = (models, portal) =>
  ({ staff: models.Staff, driver: models.Driver, attendant: models.Attendant, parent: models.Parent, student: models.Student })[
    PROFILE_OF[portal]
  ];

async function readRole(models, key, session = null) {
  const role = await models.Role.findOne({ key }).session(session).lean();
  if (!role) throw new AppError(400, 'UNKNOWN_ROLE', 'This role does not exist.');
  return role;
}

/**
 * The schools an office user answers for. Only office accounts have them; every school must exist. The change is
 * kept in the audit as IDs (no personal data), and the save happens with the rest of the update.
 */
async function schoolChange(models, user, role, schoolIds, session, actor = null) {
  if (role.portal !== 'admin')
    throw new AppError(400, 'NOT_OFFICE_USER', 'Only office users answer for schools.', {
      details: [{ field: 'schoolIds', message: 'is only for office users' }],
    });
  const found = await models.School.countDocuments({ _id: trusted({ $in: schoolIds }) }).session(session);
  if (found !== schoolIds.length)
    throw new AppError(400, 'UNKNOWN_SCHOOL', 'A chosen school does not exist.', {
      details: [{ field: 'schoolIds', message: 'contains an unknown school' }],
    });
  const from = (user.schoolIds ?? []).map(String);
  if (from.length === schoolIds.length && from.every((value) => schoolIds.includes(value))) return null;
  // An office user assigned to schools may add or remove only those schools, and may not leave an account with
  // none, which would open the whole city to it (DR-09).
  if (officeSchools(actor)) {
    const touched = [
      ...from.filter((value) => !schoolIds.includes(value)),
      ...schoolIds.filter((value) => !from.includes(value)),
    ];
    if (touched.some((value) => !mayHandle(actor, value)))
      throw new AppError(400, 'UNKNOWN_SCHOOL', 'A chosen school does not exist.', {
        details: [{ field: 'schoolIds', message: 'contains an unknown school' }],
      });
    if (schoolIds.length === 0)
      throw new AppError(400, 'SCHOOL_NEEDED', 'An office user you manage must answer for at least one of your schools.', {
        details: [{ field: 'schoolIds', message: 'must contain at least one of your schools' }],
      });
  }
  user.set({ schoolIds });
  return { from, to: schoolIds };
}

const toObjectId = (value) => new mongoose.Types.ObjectId(String(value));

/**
 * Accounts an office user assigned to schools may not see or change (DR-09): office users who share none of the
 * actor's schools (also those of the whole city), and parents, students, drivers and attendants linked only to
 * other schools. Accounts linked to no school yet stay visible, as the pool to choose from. Null: no limit.
 */
async function hiddenAccounts(actor, session = null) {
  const allowed = officeSchools(actor);
  if (!allowed) return null;
  const { models } = actor;
  const read = (query) => query.session(session).lean();
  const officeRoles = await models.Role.distinct('key', { portal: 'admin' }).session(session);
  const [office, students, parents, drivers, attendants, crew] = await Promise.all([
    read(models.User.find({ role: ids(officeRoles) }, { schoolIds: 1 })),
    read(models.Student.find({}, { schoolId: 1, userId: 1 })),
    read(models.Parent.find({}, { userId: 1, 'children.studentId': 1 })),
    read(models.Driver.find({}, { userId: 1 })),
    read(models.Attendant.find({}, { userId: 1 })),
    crewSchools(models, session),
  ]);
  const schoolsOf = new Map();
  const link = (userId, schoolId) => {
    if (!userId || !schoolId) return;
    const key = String(userId);
    if (!schoolsOf.has(key)) schoolsOf.set(key, new Set());
    schoolsOf.get(key).add(String(schoolId));
  };
  const schoolOfStudent = new Map(students.map((student) => [String(student._id), student.schoolId]));
  for (const student of students) link(student.userId, student.schoolId);
  for (const parent of parents)
    for (const child of parent.children ?? []) link(parent.userId, schoolOfStudent.get(String(child.studentId)));
  const userOfDriver = new Map(drivers.map((driver) => [String(driver._id), driver.userId]));
  const userOfAttendant = new Map(attendants.map((attendant) => [String(attendant._id), attendant.userId]));
  for (const [driverId, schools] of crew.drivers) for (const schoolId of schools) link(userOfDriver.get(driverId), schoolId);
  for (const [attendantId, schools] of crew.attendants)
    for (const schoolId of schools) link(userOfAttendant.get(attendantId), schoolId);
  const mine = (schools) => [...schools].some((schoolId) => allowed.includes(String(schoolId)));
  const hidden = [];
  for (const user of office) {
    if (String(user._id) !== String(actor.id) && !mine(user.schoolIds ?? [])) hidden.push(user._id);
  }
  const officeIds = new Set(office.map((user) => String(user._id)));
  for (const [userId, schools] of schoolsOf) if (!officeIds.has(userId) && !mine(schools)) hidden.push(toObjectId(userId));
  return hidden;
}

const assertVisible = (hidden, id) => {
  if (hidden?.some((value) => String(value) === String(id))) throw notFound('This user was not found.');
};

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

async function childrenOf(models, parent, today) {
  if (!parent?.children.length) return [];
  const students = await studentsById(
    models,
    parent.children.map((child) => child.studentId),
  );
  const relationships = new Map(parent.children.map((child) => [String(child.studentId), child.relationship]));
  const seats = await seatsOfStudents(
    models,
    students.map((student) => student._id),
    today,
  );
  return students.map((student) => ({
    ...toStudent(student),
    relationship: relationships.get(String(student._id)),
    ...{ morningSeat: seats.get(`${student._id} morning`) ?? null, eveningSeat: seats.get(`${student._id} evening`) ?? null },
  }));
}

async function profileOf(models, userId, portal, today) {
  const type = PROFILE_OF[portal];
  const profile = await modelOf(models, portal).findOne({ userId }).lean();
  if (type === 'parent') {
    const { name = '', phone = '' } = profile?.secondaryContact ?? {};
    return {
      type,
      children: await childrenOf(models, profile, today),
      secondaryContact: { name, phone },
      notifyBy: profile?.notifyBy ?? ['app'],
      mutedKinds: profile?.mutedKinds ?? [],
      quietHours: profile?.quietHours?.from ? { from: profile.quietHours.from, to: profile.quietHours.to } : null,
    };
  }
  if (!profile) return null;
  if (type === 'student') {
    const [[student], seats] = await Promise.all([
      studentsById(models, [profile._id]),
      seatsOfStudents(models, [profile._id], today),
    ]);
    if (!student) return null;
    return {
      type,
      ...toStudent(student),
      morningSeat: seats.get(`${student._id} morning`) ?? null,
      eveningSeat: seats.get(`${student._id} evening`) ?? null,
    };
  }
  if (type === 'driver') {
    const bus = await models.Bus.findOne({ driverId: profile._id }).lean();
    return {
      type,
      id: String(profile._id),
      licenceNumber: profile.licenceNumber,
      licenceExpiry: day(profile.licenceExpiry),
      availability: profile.availability ?? 'available',
      bus: bus && { name: bus.name, registrationNumber: bus.registrationNumber },
      trips: await driverTrips(models, profile._id, today),
    };
  }
  if (type === 'attendant') {
    const bus = await models.Bus.findOne({ attendantId: profile._id }).lean();
    return {
      ...{ type, id: String(profile._id), gender: profile.gender, idNumber: profile.idNumber ?? '' },
      bus: bus && { name: bus.name, registrationNumber: bus.registrationNumber },
    };
  }
  return { type, employeeCode: profile.employeeCode, jobTitle: profile.jobTitle };
}

/** Children who are linked already may have left the school. Only new links need an active student. */
async function assertStudents(models, children, session, linked = [], actor = null) {
  const ids = [...new Set(children.map((child) => child.studentId))];
  if (ids.length !== children.length) throw new AppError(400, 'DUPLICATE_CHILD', 'A child can be linked only once.');
  const added = ids.filter((id) => !linked.includes(id));
  const allowed = officeSchools(actor);
  const filter = {
    _id: trusted({ $in: added }),
    status: 'active',
    ...(allowed && { schoolId: trusted({ $in: allowed.map(toObjectId) }) }),
  };
  const found = await models.Student.countDocuments(filter, { session });
  if (found !== added.length) throw new AppError(400, 'UNKNOWN_STUDENT', 'One of the students does not exist or is not active.');
}

function checkProfile(portal, profile) {
  if (profile?.type !== PROFILE_OF[portal])
    throw new AppError(400, 'WRONG_PROFILE', `This role needs ${PROFILE_OF[portal]} details.`);
}

/** An inactive driver cannot keep a bus. Returns the ID of the bus that is free again. */
async function releaseBus(models, userId, session) {
  const driver = await models.Driver.findOneAndUpdate({ userId }, { $inc: { guard: 1 } }, { session }).lean();
  const bus = driver && (await models.Bus.findOne({ driverId: driver._id }).session(session));
  if (!bus) return null;
  bus.driverId = null;
  await bus.save({ session });
  return String(bus._id);
}

/**
 * features: server switches the screens follow (GET /me): manual notices (NOTICES_ENABLED) and pickup waiting
 * (PICKUP_WAITING, off by default). The server enforces both itself; these only keep the screens in step.
 */
export function createUserService({ auth, city, mfa = null, features = { notices: true, pickupWaiting: false } }) {
  const today = () => todayIn(city.timeZone);
  /** Runs a change to one account, with its audit entry, as a single transaction. */
  async function change(actor, id, request, work) {
    const { models, environment } = actor;
    let outcome;
    await environment.transaction(async (session) => {
      const user = await models.User.findById(id).select('+passwordHash').session(session);
      if (!user) throw notFound('This user was not found.');
      assertVisible(await hiddenAccounts(actor, session), user._id);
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
    const hidden = await hiddenAccounts(actor);
    if (hidden) filter._id = notIn(hidden);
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
    const hidden = await hiddenAccounts(actor);
    const [rows, roles] = await Promise.all([
      actor.models.User.aggregate([
        ...(hidden ? [{ $match: { _id: notIn(hidden) } }] : []),
        { $group: { _id: { role: '$role', status: '$status' }, count: { $sum: 1 } } },
      ]),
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
    assertVisible(await hiddenAccounts(actor), user._id);
    const role = await readRole(models, user.role);
    const [profile, activeSessions] = await Promise.all([
      profileOf(models, user._id, role.portal, today()),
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
      // A safety exception is given only on the person's page, with a reason; a new account cannot start with one.
      const sensitive = input.grants.filter((permission) => REASON_NEEDED.includes(permission));
      if (sensitive.length > 0)
        throw new AppError(
          400,
          'GRANT_AFTER_CREATION',
          'Create the account first, then give this permission on its page with a reason.',
          {
            details: [{ field: 'grants', message: 'can be given only after the account exists, with a reason' }],
          },
        );
      // A driver's or student's details can follow later, from their respective pages.
      if (input.profile || !['driver', 'student'].includes(role.portal)) checkProfile(role.portal, input.profile);
      const { email, name, phone, grants } = input;
      const account = { email, name, phone, role: role.key, grants, status: 'invited', link: link.stored };
      // Made by an office user assigned to schools, a new office account answers for the same schools, never the city.
      if (role.portal === 'admin' && officeSchools(actor)) account.schoolIds = officeSchools(actor).map(toObjectId);
      const [user] = await models.User.create([account], { session });
      if (input.profile) {
        const { type, ...profile } = input.profile;
        if (type === 'student') {
          const { modifiedCount } = await models.Student.updateOne(
            { _id: profile.studentId, userId: null, status: 'active' },
            { $set: { userId: user._id } },
            { session },
          );
          if (modifiedCount === 0)
            throw new AppError(400, 'UNKNOWN_STUDENT', 'This student does not exist, is inactive or already has an account.');
        } else {
          if (type === 'parent') await assertStudents(models, profile.children, session, [], actor);
          const fields = type === 'driver' ? driverFields(profile) : profile;
          await modelOf(models, role.portal).create([{ ...fields, userId: user._id }], { session });
        }
      }
      const changes = { role: role.key, grants, ...(account.schoolIds && { schools: account.schoolIds.map(String) }) };
      await recordAudit(models, request, { action: 'user.created', actor, target: targetOf(user), changes }, session);
      id = user._id;
    });
    return { user: await get(actor, id), link: link.given };
  }

  async function update(actor, id, { profile, schoolIds, ...fields }, request) {
    await change(actor, id, request, async ({ user, role, models, session }) => {
      const before = { email: user.email, name: user.name, phone: user.phone };
      user.set(fields);
      const changed = Object.keys(before).filter((field) => before[field] !== user[field]);
      const schools = schoolIds && (await schoolChange(models, user, role, schoolIds, session, actor));
      await user.save({ session });
      if (profile) {
        checkProfile(role.portal, profile);
        const { type, ...values } = profile;
        const options = { session, runValidators: true, upsert: true };
        await modelOf(models, role.portal).updateOne(
          { userId: user._id },
          { $set: type === 'driver' ? driverFields(values) : values },
          options,
        );
        changed.push(`${type} details`);
      }
      // Which fields changed is recorded, but not the personal values themselves.
      if (schools) changed.push('schools');
      return { audit: { action: 'user.updated', changes: { fields: changed, ...(schools && { schools }) } } };
    });
    return get(actor, id);
  }

  async function setRole(actor, id, { role: key, grants, reason = '' }, request) {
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
      // A grant that the person already had is not given again, so only a new one needs a reason.
      const had = role.key === oldRole.key ? user.grants : [];
      const added = grants.filter((permission) => !had.includes(permission));
      assertReasonFor(added, reason, 'this person');
      const changes = { role: { from: user.role, to: key }, grants: { from: [...user.grants], to: grants, added } };
      user.set({ role: key, grants });
      await user.save({ session });
      const audit = { action: 'user.role_changed', changes, ...(reason.trim() && { reason: reason.trim() }) };
      return { audit, endAccess: true };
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
      await auth.endSessions(models, { userId: user._id }, 'account deactivated', session, actor);
      const bus = await releaseBus(models, user._id, session);
      if (bus) changes.busReleased = bus;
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
      await auth.endSessions(models, { userId: user._id }, 'account reactivated', session, actor);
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
      await auth.endSessions(models, { userId: user._id }, 'password reset', session, actor);
      const action = invited ? 'user.invited_again' : 'user.password_reset_started';
      return { audit: { action }, endAccess: true, result: { link: link.given } };
    });

  const endUserSessions = (actor, id, request) =>
    change(actor, id, request, async ({ user, models, session }) => {
      await auth.endSessions(models, { userId: user._id }, 'ended by an administrator', session, actor);
      return { audit: { action: 'user.sessions_ended' }, endAccess: true };
    });

  async function setChildren(actor, id, { children }, request) {
    await change(actor, id, request, async ({ user, role, models, session }) => {
      if (role.portal !== 'parent') throw new AppError(400, 'NOT_A_PARENT', 'Only parent accounts can have children.');
      const ids = (list) => list.map((child) => String(child.studentId));
      const linked = await models.Parent.findOne({ userId: user._id }).session(session).lean();
      await assertStudents(models, children, session, ids(linked?.children ?? []), actor);
      const options = { session, upsert: true, runValidators: true };
      const before = await models.Parent.findOneAndUpdate({ userId: user._id }, { $set: { children } }, options).lean();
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
      username: user.username ?? null,
      name: user.name,
      phone: user.phone ?? null,
      role: { key: role.key, name: role.name },
      portal: role.portal,
      permissions: [...permissions],
      environment: environment.name,
      profile: await profileOf(models, id, role.portal, today()),
      mfa: mfa?.status(actor) ?? { enabled: Boolean(user.mfaEnabledAt), required: false, setupOnly: false },
      privacyNoticeDue: Boolean(actor.privacyNoticeDue),
      language: user.language ?? 'en',
      features: { notices: features.notices === true, pickupWaiting: features.pickupWaiting === true },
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
        device: deviceLabel(session.device),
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
      { $set: { revokedAt: new Date(), revokedReason: 'ended by the user', revokedByName: actor.name } },
    );
    if (modifiedCount === 0) throw notFound('This session was not found.');
    // Phones registered in that sign-in stop getting this person's alerts (release review finding 1).
    await actor.models.DeviceToken.deleteMany({ sessionId: id, userId: actor.id });
    await recordAudit(actor.models, request, { action: 'auth.session_ended', actor });
    auth.announce({ sessionId: id });
  }

  /**
   * Sessions of all users of this environment, most recently used first, with the login counts of the last day and
   * week. "open": neither ended nor past its idle end; "ended": ended by a logout, a person or a rule; "expired":
   * never ended but past its end. The status is worked out from the stored times, so nothing is written when a
   * session expires. An open session does not mean that the person is looking at the app now.
   * `used` is a date range on the last activity, already turned into a trusted query by the caller.
   */
  async function sessionsList(actor, { status = 'open', search, role, device, used, page, limit }) {
    const { Session, User, AuditLog } = actor.models;
    const now = new Date();
    const openFilter = { revokedAt: null, expiresAt: trusted({ $gt: now }) };
    const byStatus = {
      open: openFilter,
      ended: { revokedAt: trusted({ $ne: null }) },
      expired: { revokedAt: null, expiresAt: trusted({ $lte: now }) },
    }[status];
    let people = null;
    if (search) {
      const found = await User.find({ $or: [{ name: contains(search) }, { email: contains(search) }] })
        .select('_id')
        .limit(1000)
        .lean();
      people = found.map((user) => user._id);
    }
    const filter = {
      ...byStatus,
      ...(people && { userId: trusted({ $in: people }) }),
      // Role and device as recorded at login; sessions from before that was recorded do not match.
      ...(role && { role }),
      // The text browsers send for the chosen system, from a fixed list: never what the person typed.
      ...(device && { device: contains(DEVICE_SYSTEMS[device]) }),
      ...(used && { lastUsedAt: used }),
    };
    const since = (days) => trusted({ $gte: new Date(now.getTime() - days * 24 * 3600 * 1000) });
    const logins = (outcome, days) => AuditLog.countDocuments({ action: 'auth.login', at: since(days), outcome });
    const [sessions, total, open, ok24, failed24, ok7, failed7] = await Promise.all([
      Session.find(filter)
        .sort({ lastUsedAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Session.countDocuments(filter),
      // Without filters the open view's own total is the number of open sessions.
      status === 'open' && Object.keys(filter).length === 2 ? null : Session.countDocuments(openFilter),
      logins('success', 1),
      logins('failure', 1),
      logins('success', 7),
      logins('failure', 7),
    ]);
    const users = await User.find({ _id: trusted({ $in: sessions.map((session) => session.userId) }) })
      .select('name')
      .lean();
    const byId = new Map(users.map((user) => [String(user._id), user]));
    const stateOf = (session) => (session.revokedAt ? 'ended' : session.expiresAt > now ? 'open' : 'expired');
    return {
      items: sessions.map((session) => ({
        id: String(session._id),
        user: { id: String(session.userId), name: byId.get(String(session.userId))?.name ?? 'Removed account' },
        // Null means "not recorded": older sessions have no role, and a browser may send no description.
        role: session.role ?? null,
        device: deviceLabel(session.device),
        network: session.network ?? null,
        status: stateOf(session),
        startedAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        endedAt: session.revokedAt?.toISOString() ?? null,
        endedReason: session.revokedReason ?? null,
        endedBy: session.revokedByName ?? null,
        current: String(session._id) === actor.sessionId,
      })),
      total,
      page,
      limit,
      summary: {
        open: open ?? total,
        last24Hours: { succeeded: ok24, failed: failed24 },
        last7Days: { succeeded: ok7, failed: failed7 },
      },
    };
  }

  /** Ends one session of another user, with the same rule as ending all of them. Own sessions end on the account page. */
  async function endSession(actor, sessionId, request) {
    const found = await actor.models.Session.findOne({ _id: sessionId, revokedAt: null }).select('userId').lean();
    if (!found) throw notFound('This session was not found or has already ended.');
    await change(actor, found.userId, request, async ({ user, models, session }) => {
      const { modifiedCount } = await models.Session.updateOne(
        { _id: sessionId, userId: user._id, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'ended by an administrator', revokedByName: actor.name } },
        { session },
      );
      if (modifiedCount === 0) throw notFound('This session was not found or has already ended.');
      await models.DeviceToken.deleteMany({ sessionId, userId: user._id }, { session });
      return { audit: { action: 'user.session_ended', changes: { session: String(sessionId) } } };
    });
    // Closes the real-time connections of this one session; the person's other sessions keep working.
    auth.announce({ sessionId: String(sessionId) });
  }

  return {
    ...{ list, summary, get, create, update, setRole, deactivate, reactivate, issueLink, endUserSessions, setChildren },
    ...{ me, updateMe, mySessions, endMySession, sessionsList, endSession },
  };
}
