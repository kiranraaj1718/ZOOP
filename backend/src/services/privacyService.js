import { AppError, notFound } from '../utils/errors.js';
import * as r from './records.js';

const REMOVED = 'Removed student';

/**
 * Where data of one student lives, and how to find it. Used twice: to delete, and afterwards to check that
 * nothing is left. Bus positions (gpsHistory, latestBusPositions, etaPredictions) belong to the bus and to every
 * child on it, hold no student, and are kept.
 */
export function referencesOf(studentId, student) {
  const id = r.toId(studentId);
  const text = String(studentId);
  const importKeys = [
    student?.admissionNumber && { 'rows.admissionNumber': student.admissionNumber },
    student?.studentCode && { 'rows.studentCode': student.studentCode },
  ].filter(Boolean);
  return {
    students: ['Student', { _id: id }],
    parentLinks: ['Parent', { 'children.studentId': id }],
    seats: ['SeatAllocation', { studentId: id }],
    waitingList: ['Waiting', { studentId: id }],
    attendance: ['Attendance', { studentId: id }],
    concerns: ['Concern', { studentId: id }],
    notifications: ['Notification', { studentIds: id }],
    tripLists: ['Trip', { $or: [{ studentIds: id }, { trackingEndedFor: id }] }],
    locationAccess: ['LocationAccess', { studentId: id }],
    auditNames: ['AuditLog', { $or: [{ targetId: text, targetName: r.not(REMOVED) }, { 'changes.studentId': text }] }],
    importRows: ['Import', importKeys.length ? { $or: importKeys } : { _id: null }],
  };
}

/**
 * Deletion requests (Phase 13). A parent asks for one of their own children; somebody with "privacy.decide"
 * approves or rejects. Approval removes the child's data in one transaction, keeps what is shared with other
 * children, and checks afterwards that no reference is left. The request stays as the record of completion.
 */
export function createPrivacyService({ family, notifications = null }) {
  const toResponse = (request) => ({
    id: String(request._id),
    studentId: String(request.studentId),
    student: request.studentLabel || REMOVED,
    status: request.status,
    reason: request.reason,
    requestedAt: request.createdAt.toISOString(),
    decidedAt: request.decidedAt?.toISOString() ?? null,
    decidedBy: request.decidedByName || null,
    decisionNote: request.decisionNote,
    removed: request.removed,
    kept: request.kept,
    verification: request.verification
      ? {
          at: request.verification.at.toISOString(),
          passed: request.verification.passed,
          remaining: request.verification.remaining,
        }
      : null,
  });

  async function request(actor, childId, { reason = '' }, req) {
    await family.ownChild(actor, childId);
    const student = await actor.models.Student.findById(r.toId(childId)).lean();
    if (!student) throw notFound('This child was not found.');
    let created;
    try {
      created = await r.transact(actor, req, async (session, models) => {
        const [doc] = await models.DeletionRequest.create(
          [
            {
              ...{ studentId: student._id, schoolId: student.schoolId, requestedBy: r.toId(actor.id), reason },
              studentLabel: [student.name, [student.class, student.section].filter(Boolean).join(' ')].filter(Boolean).join(', '),
            },
          ],
          { session },
        );
        const target = { type: 'student', id: String(student._id), name: student.name };
        return { result: doc.toObject(), audit: { action: 'privacy.deletion_requested', target, reason } };
      });
    } catch (error) {
      if (error.code === 11000)
        throw new AppError(409, 'ALREADY_REQUESTED', 'A deletion request for this child is already waiting.');
      throw error;
    }
    return toResponse(created);
  }

  async function own(actor) {
    const rows = await actor.models.DeletionRequest.find({ requestedBy: r.toId(actor.id) })
      .sort({ createdAt: -1 })
      .lean();
    return { items: rows.map(toResponse) };
  }

  async function list(actor, { status } = {}) {
    const rows = await actor.models.DeletionRequest.find(status ? { status } : {})
      .sort({ status: 1, createdAt: -1 })
      .limit(200)
      .lean();
    return { items: rows.map(toResponse) };
  }

  /** What is left of a student: counts per place, all expected to be zero. */
  async function remaining(models, studentId, student, session = null) {
    const counts = {};
    for (const [name, [model, filter]] of Object.entries(referencesOf(studentId, student)))
      counts[name] = await models[model].countDocuments(filter).session(session);
    return counts;
  }

  async function decide(actor, id, { approve, note = '' }, req) {
    const { models } = actor;
    const pending = await models.DeletionRequest.findById(r.toId(id)).lean();
    if (!pending) throw notFound('This request was not found.');
    if (pending.status !== 'pending') throw new AppError(409, 'NOT_PENDING', 'This request was already decided.');
    if (!approve && !note.trim()) throw new AppError(400, 'REASON_REQUIRED', 'Give a reason for the rejection.');
    const decided = { decidedBy: r.toId(actor.id), decidedByName: actor.name, decidedAt: new Date(), decisionNote: note };
    const target = { type: 'student', id: String(pending.studentId), name: pending.studentLabel };

    if (!approve) {
      await r.transact(actor, req, async (session, m) => {
        const { modifiedCount } = await m.DeletionRequest.updateOne(
          { _id: pending._id, status: 'pending' },
          { $set: { status: 'rejected', ...decided } },
          { session },
        );
        if (!modifiedCount) throw new AppError(409, 'NOT_PENDING', 'This request was already decided.');
        return { audit: { action: 'privacy.deletion_rejected', target, reason: note } };
      });
    } else {
      const student = await models.Student.findById(pending.studentId).lean();
      await r.transact(actor, req, async (session, m) => {
        const { modifiedCount } = await m.DeletionRequest.updateOne(
          { _id: pending._id, status: 'pending' },
          { $set: { status: 'completed', ...decided } },
          { session },
        );
        if (!modifiedCount) throw new AppError(409, 'NOT_PENDING', 'This request was already decided.');
        // The child's trips, read before the trips lose the child.
        const tripIds = await m.Trip.distinct('_id', {
          $or: [{ studentIds: pending.studentId }, { trackingEndedFor: pending.studentId }],
        }).session(session);
        const removed = await purge(m, pending.studentId, student, session);
        const kept = await sharedOf(m, tripIds, session);
        await m.DeletionRequest.updateOne({ _id: pending._id }, { $set: { removed, kept, studentLabel: '' } }, { session });
        // The audit entry names no child: its name is part of what was deleted.
        return { audit: { action: 'privacy.deletion_completed', target: { ...target, name: REMOVED }, changes: removed } };
      });
      // Checked after the commit, from what is really stored.
      const left = await remaining(models, pending.studentId, student);
      const passed = Object.values(left).every((count) => count === 0);
      await models.DeletionRequest.updateOne(
        { _id: pending._id },
        { $set: { verification: { at: new Date(), passed, remaining: left }, ...(!passed && { status: 'failed' }) } },
      );
    }
    const result = await models.DeletionRequest.findById(pending._id).lean();
    await notifications
      ?.toUsers(models, [pending.requestedBy], {
        eventId: `deletion:${pending._id}:${result.status}`,
        kind: 'deletion_decided',
        occurredAt: new Date(),
        title: result.status === 'rejected' ? 'Deletion request rejected' : 'Deletion request completed',
        text:
          result.status === 'rejected'
            ? `Your request to delete the data of ${pending.studentLabel} was rejected: ${note}`
            : result.status === 'completed'
              ? `The data of ${pending.studentLabel} was deleted and the deletion was checked.`
              : 'The deletion did not complete. The office has been told.',
      })
      .catch(() => {});
    return toResponse(result);
  }

  return { request, own, list, decide, remaining };
}

/** Removes one student's data. Other children on the same trips, notifications and imports are not touched. */
async function purge(models, studentId, student, session) {
  const id = r.toId(studentId);
  const text = String(studentId);
  const count = (result) => result.deletedCount ?? result.modifiedCount ?? 0;
  const removed = {};
  removed.students = count(await models.Student.deleteOne({ _id: id }, { session }));
  removed.parentLinks = count(
    await models.Parent.updateMany({ 'children.studentId': id }, { $pull: { children: { studentId: id } } }, { session }),
  );
  removed.seats = count(await models.SeatAllocation.deleteMany({ studentId: id }, { session }));
  removed.waitingList = count(await models.Waiting.deleteMany({ studentId: id }, { session }));
  removed.attendance = count(await models.Attendance.deleteMany({ studentId: id }, { session }));
  removed.concerns = count(await models.Concern.deleteMany({ studentId: id }, { session }));
  // A notification about this child only goes; one about several children loses this child.
  removed.notifications = count(await models.Notification.deleteMany({ studentIds: [id] }, { session }));
  removed.notificationLinks = count(
    await models.Notification.updateMany({ studentIds: id }, { $pull: { studentIds: id } }, { session }),
  );
  removed.tripLists = count(
    await models.Trip.collection.updateMany(
      { $or: [{ studentIds: id }, { trackingEndedFor: id }] },
      { $pull: { studentIds: id, trackingEndedFor: id } },
      { session },
    ),
  );
  // Who looked at which bus stays known; only the link to the child goes.
  removed.locationAccessLinks = count(
    await models.LocationAccess.updateMany({ studentId: id }, { $set: { studentId: null } }, { session }),
  );
  removed.auditNames = count(
    await models.AuditLog.updateMany(
      { targetId: text, targetName: r.not(REMOVED) },
      { $set: { targetName: REMOVED } },
      { session },
    ),
  );
  removed.auditDetails = count(
    await models.AuditLog.updateMany({ 'changes.studentId': text }, { $set: { changes: null } }, { session }),
  );
  const keys = [
    student?.admissionNumber && { admissionNumber: student.admissionNumber },
    student?.studentCode && { studentCode: student.studentCode },
  ].filter(Boolean);
  removed.importRows = keys.length
    ? count(
        await models.Import.updateMany(
          { $or: keys.map((key) => ({ [`rows.${Object.keys(key)[0]}`]: Object.values(key)[0] })) },
          { $pull: { rows: { $or: keys } } },
          { session },
        ),
      )
    : 0;
  return removed;
}

/** What stays because it is shared with others or belongs to the bus: told in the completion record. */
async function sharedOf(models, tripIds, session) {
  const trips = await models.Trip.find({ _id: r.ids(tripIds) })
    .select({ studentIds: 1 })
    .session(session)
    .lean();
  return {
    trips: trips.length,
    otherStudentsOnThoseTrips: new Set(trips.flatMap((trip) => trip.studentIds.map(String))).size,
    busPositionsOfThoseTrips: tripIds.length
      ? await models.GpsPoint.countDocuments({ tripId: r.ids(tripIds) }).session(session)
      : 0,
  };
}
