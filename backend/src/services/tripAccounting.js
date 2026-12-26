import { AppError } from '../utils/errors.js';
import * as r from './records.js';

/**
 * The rule that no trip completes normally while a child who boarded has no drop-off (owner decision of
 * 24 December 2026), and the records of its authorised exception: the children without a drop-off, the refusal
 * that names them, the outcome given for exactly each of them, and one urgent incident per child. Taken out of
 * tripService.js (26 December 2026) so the rule reads in one place; the behaviour is unchanged.
 */

/** Children marked boarded on this trip who have no drop-off, with their names. */
export async function unaccountedOf(models, trip, session = null) {
  const rows = await models.Attendance.find({ tripId: trip._id, boarded: r.trustedNotNull, droppedOff: null }, { studentId: 1 })
    .session(session)
    .lean();
  if (rows.length === 0) return [];
  const students = await models.Student.find({ _id: r.ids(rows.map((row) => row.studentId)) }, { name: 1 })
    .session(session)
    .lean();
  const name = new Map(students.map((student) => [String(student._id), student.name]));
  return rows
    .map((row) => ({ studentId: String(row.studentId), name: name.get(String(row.studentId)) ?? '(removed)' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const unaccountedError = (missing) =>
  new AppError(
    409,
    'UNACCOUNTED',
    `${missing.length === 1 ? '1 child has' : `${missing.length} children have`} no drop-off: ${missing
      .map((child) => child.name)
      .join(', ')}. Mark each one as got off, or as still on the bus.`,
    { details: missing.map((child) => ({ field: child.studentId, message: child.name })) },
  );

/** The outcome and reason given for exactly each child without a drop-off, or a refusal that names them. */
export function childOutcomes(missing, children) {
  const given = new Map(children.map((child) => [String(child.studentId), child]));
  const expected = new Set(missing.map((child) => child.studentId));
  if (given.size !== children.length || given.size !== expected.size || [...given.keys()].some((key) => !expected.has(key)))
    throw new AppError(400, 'CHILDREN_MISMATCH', 'Give an outcome and a reason for exactly each child without a drop-off.', {
      details: missing.map((child) => ({ field: child.studentId, message: child.name })),
    });
  return missing.map((child) => ({
    ...{ studentId: r.toId(child.studentId), name: child.name },
    ...{ outcome: given.get(child.studentId).outcome, reason: given.get(child.studentId).reason },
  }));
}

/** One unaccounted-student incident per listed child (once: a retry finds the earlier one). Inside the transaction. */
export async function unaccountedIncidents(models, trip, listed, actor, session, { prefix, suppressed = false }) {
  const created = [];
  for (const child of listed) {
    const requestKey = `unaccounted:${child.studentId}`;
    const existing = await models.TripIncident.findOne({ tripId: trip._id, requestKey }).session(session);
    if (existing) {
      created.push(existing.toObject());
      continue;
    }
    const [incident] = await models.TripIncident.create(
      [
        {
          ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId },
          ...{ type: 'unaccounted_student', urgent: true, studentId: child.studentId, requestKey },
          ...{ description: `${prefix}: ${child.outcome.replaceAll('_', ' ')}. ${child.reason}`.slice(0, 500) },
          ...{ reportedAt: new Date(), reportedById: actor.id, reportedByName: actor.name },
          notificationsSuppressed: suppressed,
        },
      ],
      { session },
    );
    created.push(incident.toObject());
  }
  return created;
}
