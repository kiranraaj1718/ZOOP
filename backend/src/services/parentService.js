import mongoose from 'mongoose';
import { toCsv } from '../utils/csv.js';
import { AppError, notFound } from '../utils/errors.js';
import * as r from './records.js';

const { trusted } = mongoose;

/** Parent accounts as the transport office sees them. Accounts themselves are managed by the user service. */
export function createParentService({ auth, city = null }) {
  const toParent = (user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    status: user.status,
    children: (user.children ?? []).map((child) => ({
      id: String(child._id),
      name: child.name,
      class: child.class,
      section: child.section,
    })),
  });

  async function list(actor, { search, status, children, ...paging }) {
    const { Role, User, Student, Parent } = actor.models;
    const roles = await Role.distinct('key', { portal: 'parent' });
    // Searching for a child finds the parents too.
    let byChild = [];
    if (search) {
      const students = await Student.distinct('_id', r.searchIn(search, ['name', 'studentCode', 'admissionNumber']));
      byChild = await Parent.distinct('userId', { 'children.studentId': r.ids(students) });
    }
    const activeCity = r.activeCityOf(actor, city);
    const cityConds = [];
    if (activeCity?.key) {
      const [citySchools, otherSchools, otherCities] = await Promise.all([
        r.schoolIdsOfCity(actor.models, activeCity.key, actor),
        // For an office user assigned to schools, every other school counts as elsewhere (DR-09).
        r.officeSchools(actor)
          ? actor.models.School.distinct('_id', { _id: r.notIn(r.officeSchools(actor).map(r.toId)) })
          : actor.models.School.distinct('_id', { city: r.not(activeCity.key) }),
        actor.models.School.distinct('city', { city: r.not(activeCity.key) }),
      ]);
      const [inCityStudents, otherStudents] = await Promise.all([
        Student.distinct('_id', { schoolId: r.ids(citySchools) }),
        Student.distinct('_id', { schoolId: r.ids(otherSchools) }),
      ]);
      const [inCityUsers, otherUsers] = await Promise.all([
        Parent.distinct('userId', { 'children.studentId': r.ids(inCityStudents) }),
        Parent.distinct('userId', { 'children.studentId': r.ids(otherStudents) }),
      ]);
      const inCitySet = new Set(inCityUsers.map(String));
      const excludeIds = otherUsers.filter((id) => !inCitySet.has(String(id)));
      if (excludeIds.length) cityConds.push({ _id: r.notIn(excludeIds) });
      const cleanOthers = otherCities.filter(Boolean);
      if (cleanOthers.length) {
        const pattern = new RegExp(`@(${cleanOthers.map((c) => RegExp.escape(c)).join('|')})\\.example\\.com$`, 'i');
        cityConds.push({ $or: [{ _id: r.ids(inCityUsers) }, { email: trusted({ $not: pattern }) }] });
      }
    }
    const baseMatch = {
      role: { $in: roles },
      ...(status && { status }),
      ...(search && { $or: [...r.searchIn(search, ['name', 'email', 'phone']).$or, { _id: { $in: byChild } }] }),
      ...(children === false && { _id: { $nin: await Parent.distinct('userId', { 'children.0': r.exists }) } }),
    };
    const match = cityConds.length ? { $and: [baseMatch, ...cityConds] } : baseMatch;
    const result = await r.listPage(User, { match, ...paging });
    const profiles = await Parent.find({ userId: r.ids(result.items.map((user) => user._id)) }).lean();
    const studentIds = profiles.flatMap((profile) => profile.children.map((child) => child.studentId));
    const students = new Map(
      (await Student.find({ _id: r.ids(studentIds) }).lean()).map((student) => [String(student._id), student]),
    );
    const childrenOf = new Map(
      profiles.map((profile) => [
        String(profile.userId),
        profile.children
          .map((child) => students.get(String(child.studentId)))
          .filter((student) => student && r.mayHandle(actor, student.schoolId)),
      ]),
    );
    return { ...result, items: result.items.map((user) => toParent({ ...user, children: childrenOf.get(String(user._id)) })) };
  }

  /**
   * The parent's own contact details. Legacy notification choices (notifyBy, mutedKinds, quietHours) remain accepted
   * by the request schema for older apps, and are ignored here so stored choices are neither changed nor deleted.
   */
  async function updateOwn(actor, fields, request) {
    await r.transact(actor, request, async (session, models) => {
      const parent = await models.Parent.findOne({ userId: actor.id }).session(session);
      if (!parent) throw notFound('This account has no parent details.');
      const allowed = fields.secondaryContact !== undefined ? { secondaryContact: fields.secondaryContact } : {};
      const changed = r.apply(parent, allowed);
      await parent.save({ session });
      return {
        audit: {
          action: 'profile.updated',
          target: { type: 'user', id: actor.id, name: actor.name },
          changes: { fields: changed },
        },
      };
    });
  }

  /** Chooses all guardians of a student at once. Every account is checked to be an active parent account. */
  async function setGuardians(actor, studentId, { guardians }, request) {
    const affected = new Set();
    await r.transact(actor, request, async (session, models) => {
      affected.clear();
      const student = await r.load(models.Student, studentId, 'student', session);
      r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
      const wanted = new Map(guardians.map((guardian) => [guardian.userId, guardian.relationship]));
      if (wanted.size !== guardians.length) throw new AppError(400, 'DUPLICATE_GUARDIAN', 'A guardian can be linked only once.');
      const linked = await models.Parent.find({ 'children.studentId': student._id }).session(session);
      const from = linked.map((parent) => String(parent.userId));
      const added = [...wanted.keys()].filter((userId) => !from.includes(userId));
      const roles = await models.Role.distinct('key', { portal: 'parent' }).session(session);
      const valid = await models.User.countDocuments(
        { _id: r.ids(added), role: r.ids(roles), status: r.not('inactive') },
        { session },
      );
      if (valid !== added.length) throw new AppError(400, 'NOT_A_PARENT', 'One of the accounts is not an active parent account.');

      const isThisChild = (child) => String(child.studentId) === String(student._id);
      for (const parent of linked) {
        const userId = String(parent.userId);
        const relationship = wanted.get(userId);
        const child = parent.children.find(isThisChild);
        if (relationship === child.relationship) continue;
        if (relationship) child.relationship = relationship;
        else parent.children = parent.children.filter((item) => !isThisChild(item));
        await parent.save({ session });
        affected.add(userId);
      }
      for (const userId of added) {
        const child = { studentId: student._id, relationship: wanted.get(userId) };
        await models.Parent.updateOne({ userId }, { $push: { children: child }, $inc: { __v: 1 } }, { session, upsert: true });
        affected.add(userId);
      }
      const target = { type: 'student', id: student._id, name: student.name };
      return { audit: { action: 'student.guardians_changed', target, changes: { guardians: { from, to: [...wanted.keys()] } } } };
    });
    // Open real-time connections are checked again with the new rights.
    for (const userId of affected) auth.announce({ userId });
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'parents.csv',
    text: toCsv(
      [
        ['Name', (parent) => parent.name],
        ['Email', (parent) => parent.email],
        ['Phone', (parent) => parent.phone],
        ['Account', (parent) => parent.status],
        ['Children', (parent) => parent.children.map((child) => `${child.name} (${child.class} ${child.section})`).join('; ')],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, updateOwn, setGuardians, exportCsv };
}
