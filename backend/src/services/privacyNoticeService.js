import { AppError } from '../utils/errors.js';
import { networkOf, recordAudit } from './auditService.js';
import * as r from './records.js';

/**
 * Versioned privacy notices per school and parents' acknowledgements (harden-security-and-recovery 6.1).
 *
 * A school's office publishes a notice; each change is a new version. A parent of a child at that school sees the
 * newest version at the next login (and at once, if already logged in) and accepts it before using the app. That
 * "notice due" mark sits on the parent's account, so checking it costs no extra database request. Withdrawal is the
 * existing deletion request, which stays open while a notice is due.
 */
const notFound = () => new AppError(404, 'NOT_FOUND', 'This school was not found.');

export function createPrivacyNoticeService({ city = null } = {}) {
  /** The school, if the office user may manage it: same city, and one of their schools when they have a list. */
  async function schoolFor(actor, models, schoolId, session = null) {
    const school = await models.School.findById(schoolId, { name: 1, city: 1 }).session(session).lean();
    const activeCity = r.activeCityOf(actor, city);
    const own = actor.user?.schoolIds ?? [];
    if (!school || (activeCity?.key && school.city !== activeCity.key)) throw notFound();
    if (own.length && !own.some((id) => String(id) === String(school._id))) throw notFound();
    return school;
  }

  /** The schools of a parent's children: { schoolId: [children] }. */
  async function schoolsOfParent(models, userId) {
    const parent = await models.Parent.findOne({ userId }, { children: 1 }).lean();
    const ids = (parent?.children ?? []).map((child) => child.studentId);
    if (!ids.length) return new Map();
    const students = await models.Student.find({ _id: r.ids(ids) }, { schoolId: 1, name: 1 }).lean();
    const bySchool = new Map();
    for (const student of students) {
      const key = String(student.schoolId);
      bySchool.set(key, [...(bySchool.get(key) ?? []), { id: String(student._id), name: student.name }]);
    }
    return bySchool;
  }

  /** Newest notice versions the parent has not accepted, with the school and the children there. */
  async function pendingFor(models, userId) {
    const bySchool = await schoolsOfParent(models, userId);
    if (!bySchool.size) return [];
    const schoolIds = [...bySchool.keys()].map(r.toId);
    const latest = await models.PrivacyNotice.aggregate([
      { $match: { schoolId: r.ids(schoolIds) } },
      { $sort: { schoolId: 1, version: -1 } },
      { $group: { _id: '$schoolId', notice: { $first: '$$ROOT' } } },
    ]);
    if (!latest.length) return [];
    const accepted = await models.PrivacyAcknowledgement.find(
      { userId, schoolId: r.ids(schoolIds) },
      { schoolId: 1, version: 1 },
    ).lean();
    const done = new Set(accepted.map((item) => `${item.schoolId}:${item.version}`));
    const schools = new Map(
      (await models.School.find({ _id: r.ids(schoolIds) }, { name: 1 }).lean()).map((s) => [String(s._id), s.name]),
    );
    return latest
      .map(({ notice }) => notice)
      .filter((notice) => !done.has(`${notice.schoolId}:${notice.version}`))
      .map((notice) => ({
        school: { id: String(notice.schoolId), name: schools.get(String(notice.schoolId)) ?? '' },
        version: notice.version,
        title: notice.title,
        text: notice.text,
        publishedAt: notice.publishedAt.toISOString(),
        children: bySchool.get(String(notice.schoolId)) ?? [],
      }));
  }

  /** Sets or clears the parent's "notice due" mark from what is pending now. Returns the pending list. */
  async function refreshDue(models, userId) {
    const pending = await pendingFor(models, userId);
    await models.User.updateOne(
      { _id: userId },
      pending.length ? { $set: { privacyNoticeDue: new Date() } } : { $unset: { privacyNoticeDue: 1 } },
    );
    return pending;
  }

  return {
    refreshDue,

    /** Called at each login: only parents are asked to accept a notice. */
    async atLogin(models, user) {
      if (user.role !== 'parent') return;
      await refreshDue(models, user._id);
    },

    /** Every version of a school's notice, newest first, with how many parents accepted each. */
    async list(actor, schoolId) {
      const { models } = actor;
      await schoolFor(actor, models, schoolId);
      const notices = await models.PrivacyNotice.find({ schoolId }).sort({ version: -1 }).lean();
      const counts = await models.PrivacyAcknowledgement.aggregate([
        { $match: { schoolId: r.toId(schoolId) } },
        { $group: { _id: '$version', n: { $sum: 1 } } },
      ]);
      const accepted = new Map(counts.map((item) => [item._id, item.n]));
      return {
        items: notices.map((notice) => ({
          version: notice.version,
          title: notice.title,
          text: notice.text,
          publishedAt: notice.publishedAt.toISOString(),
          publishedBy: notice.publishedByName ?? null,
          acknowledgements: accepted.get(notice.version) ?? 0,
        })),
      };
    },

    /** Publishes the next version and marks every parent of a child at the school as having a notice to read. */
    async publish(actor, schoolId, { title, text }, request) {
      const version = await r.transact(actor, request, async (session, models) => {
        const school = await schoolFor(actor, models, schoolId, session);
        const [last] = await models.PrivacyNotice.find({ schoolId: school._id }, { version: 1 })
          .sort({ version: -1 })
          .limit(1)
          .session(session)
          .lean();
        const next = (last?.version ?? 0) + 1;
        await models.PrivacyNotice.create(
          [
            {
              schoolId: school._id,
              version: next,
              title,
              text,
              publishedAt: new Date(),
              publishedById: actor.id,
              publishedByName: actor.name,
            },
          ],
          { session },
        );
        const students = await models.Student.distinct('_id', { schoolId: school._id }).session(session);
        const parents = students.length
          ? await models.Parent.distinct('userId', { 'children.studentId': r.ids(students) }).session(session)
          : [];
        if (parents.length)
          await models.User.updateMany(
            { _id: r.ids(parents), role: 'parent' },
            { $set: { privacyNoticeDue: new Date() } },
            { session },
          );
        return {
          audit: {
            action: 'privacy.notice_published',
            target: { type: 'school', id: school._id, name: school.name },
            changes: { version: next, parents: parents.length },
          },
          result: next,
        };
      });
      return { version };
    },

    /** What the logged-in parent still has to read (empty for everyone else). */
    async mine(actor) {
      if (actor.user?.role !== 'parent') return { items: [] };
      return { items: await pendingFor(actor.models, actor.id) };
    },

    /** The parent accepts one version: only the newest version of a school of one of their children. */
    async acknowledge(actor, { schoolId, version }, request) {
      const { models } = actor;
      if (actor.user?.role !== 'parent') throw new AppError(403, 'FORBIDDEN', 'Only parents accept privacy notices.');
      const pending = await pendingFor(models, actor.id);
      const item = pending.find((notice) => notice.school.id === String(schoolId) && notice.version === version);
      if (!item)
        throw new AppError(409, 'NOT_CURRENT', 'This is not the current notice of a school of your children. Reload the page.');
      await models.PrivacyAcknowledgement.updateOne(
        { userId: r.toId(actor.id), schoolId: r.toId(schoolId), version },
        { $setOnInsert: { at: new Date(), network: networkOf(request?.ip) } },
        { upsert: true },
      );
      await recordAudit(models, request, {
        action: 'privacy.notice_acknowledged',
        actor,
        target: { type: 'school', id: schoolId, name: item.school.name },
        changes: { version },
      });
      const left = await refreshDue(models, actor.id);
      return { items: left };
    },
  };
}
