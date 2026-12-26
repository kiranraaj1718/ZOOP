import { CONCERN_CATEGORIES } from '../models/operations.js';
import { concernReplyTa } from './wordsTa.js';
import { AppError, notFound } from '../utils/errors.js';
import * as r from './records.js';

const MOST_OPEN = 5;

/**
 * Parents' concerns about their children's transport. A parent raises one about an own child and can add to it
 * until it is resolved; the office (students.read to read, students.manage to answer) replies and resolves. The
 * parent who raised it is told of every office reply in the app. Other guardians do not see it: it is that
 * parent's conversation with the school.
 */
export function createConcernService({ family, notifications = null, city = null }) {
  const toResponse = (concern, students = new Map()) => ({
    id: String(concern._id),
    studentId: String(concern.studentId),
    student: students.get(String(concern.studentId)) ?? null,
    parent: concern.parentName,
    category: concern.category,
    subject: concern.subject,
    status: concern.status,
    raisedAt: concern.createdAt.toISOString(),
    updatedAt: concern.updatedAt.toISOString(),
    resolvedAt: concern.resolvedAt?.toISOString() ?? null,
    resolvedBy: concern.resolvedByName || null,
    messages: concern.messages.map((message) => ({
      at: message.at.toISOString(),
      by: message.byName,
      side: message.side,
      text: message.text,
    })),
  });
  const namesOf = async (models, concerns) =>
    new Map(
      (await models.Student.find({ _id: r.ids(concerns.map((one) => one.studentId)) }, { name: 1 }).lean()).map((one) => [
        String(one._id),
        one.name,
      ]),
    );
  const say = (actor, side, text) => ({ at: new Date(), byId: r.toId(actor.id), byName: actor.name, side, text: text.trim() });

  async function ownConcern(actor, id) {
    const concern = await actor.models.Concern.findOne({ _id: r.toId(id), parentUserId: r.toId(actor.id) }).lean();
    if (!concern) throw notFound('This concern was not found.');
    return concern;
  }
  async function tell(actor, concern, text) {
    if (!notifications) return;
    await notifications
      .toUsers(actor.models, [concern.parentUserId], {
        eventId: `concern:${concern._id}:${concern.messages.length}`,
        kind: 'concern_answered',
        occurredAt: new Date(),
        title: `Reply about "${concern.subject}"`,
        text: text.slice(0, 380),
        ta: concernReplyTa(concern.subject, text.slice(0, 380)),
        studentIds: [concern.studentId],
      })
      .catch(() => {});
  }

  return {
    CATEGORIES: CONCERN_CATEGORIES,

    /** A parent raises a concern about an own child. */
    async raise(actor, childId, { category, subject, message }) {
      await family.ownChild(actor, childId, 'request');
      const { models } = actor;
      const open = await models.Concern.countDocuments({ parentUserId: r.toId(actor.id), status: r.not('resolved') });
      if (open >= MOST_OPEN)
        throw new AppError(409, 'TOO_MANY_OPEN', `You have ${open} open concerns. Please wait for an answer to one of them.`);
      const student = await models.Student.findById(r.toId(childId), { schoolId: 1, name: 1 }).lean();
      if (!student) throw notFound('This child was not found.');
      const created = await models.Concern.create({
        ...{ parentUserId: r.toId(actor.id), parentName: actor.name, studentId: student._id, schoolId: student.schoolId },
        ...{ category, subject: subject.trim(), messages: [say(actor, 'parent', message)] },
      });
      return toResponse(created.toObject(), new Map([[String(student._id), student.name]]));
    },

    async own(actor) {
      const concerns = await actor.models.Concern.find({ parentUserId: r.toId(actor.id) })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean();
      const names = await namesOf(actor.models, concerns);
      return { items: concerns.map((one) => toResponse(one, names)), categories: CONCERN_CATEGORIES };
    },

    /** The parent adds to an own concern that is not resolved. */
    async add(actor, id, { message }) {
      const concern = await ownConcern(actor, id);
      if (concern.status === 'resolved') throw new AppError(409, 'RESOLVED', 'This concern is resolved. Please raise a new one.');
      const updated = await actor.models.Concern.findOneAndUpdate(
        { _id: concern._id, status: r.not('resolved') },
        { $push: { messages: say(actor, 'parent', message) } },
        { returnDocument: 'after' },
      ).lean();
      if (!updated) throw new AppError(409, 'RESOLVED', 'This concern is resolved. Please raise a new one.');
      return toResponse(updated, await namesOf(actor.models, [updated]));
    },

    async list(actor, { status, schoolId }) {
      const activeCity = r.activeCityOf(actor, city);
      const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
      const filter = { ...schoolFilter, ...(status && { status }) };
      const concerns = await actor.models.Concern.find(filter).sort({ updatedAt: -1 }).limit(200).lean();
      const names = await namesOf(actor.models, concerns);
      return { items: concerns.map((one) => toResponse(one, names)) };
    },

    /** The office replies, and may resolve it at the same time. The parent is told. */
    async reply(actor, id, { message, resolve = false }, request) {
      const activeCity = r.activeCityOf(actor, city);
      let updated;
      await r.transact(actor, request, async (session, models) => {
        const concern = await models.Concern.findById(r.toId(id)).session(session).lean();
        if (!concern) throw notFound('This concern was not found.');
        if (activeCity?.key && concern.schoolId) {
          const school = await models.School.findById(concern.schoolId, { city: 1 }).session(session).lean();
          if (school && school.city !== activeCity.key) throw notFound('This concern was not found.');
        }
        r.assertMayHandle(actor, concern.schoolId, 'This concern was not found.');
        if (concern.status === 'resolved') throw new AppError(409, 'RESOLVED', 'This concern is already resolved.');
        updated = await models.Concern.findOneAndUpdate(
          { _id: concern._id, status: r.not('resolved') },
          {
            $push: { messages: say(actor, 'office', message) },
            $set: resolve
              ? { status: 'resolved', resolvedAt: new Date(), resolvedByName: actor.name }
              : { status: 'in_progress' },
          },
          { returnDocument: 'after', session },
        ).lean();
        const target = { type: 'concern', id: String(concern._id), name: concern.subject };
        return {
          audit: {
            action: resolve ? 'concern.resolved' : 'concern.replied',
            target,
            changes: { studentId: String(concern.studentId) },
          },
        };
      });
      await tell(actor, updated, message.trim());
      return toResponse(updated, await namesOf(actor.models, [updated]));
    },
  };
}
