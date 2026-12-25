import { AppError, notFound } from '../utils/errors.js';
import mongoose from 'mongoose';
import * as r from './records.js';
import { PLAN_AHEAD_DAYS } from './tripPlanner.js';

/**
 * Cancelling a whole day (add-fleet-compliance-operations 4.1), such as a rain holiday. Every trip of a school
 * on a date that has not started, or only the trips of chosen routes, is cancelled with one reason. Each family
 * gets one notice per child for the day, not one per trip. It can be undone until the planned start of the
 * first cancelled trip; the trips are then planned again as usual. Both steps are audited.
 */
const NOT_STARTED = ['scheduled', 'ready'];
const { trusted } = mongoose;

export function createDayCancellation({ trips, notifications, city }) {
  const timeZone = city.timeZone;

  const asResponse = (record) => ({
    id: String(record._id),
    schoolId: String(record.schoolId),
    date: record.date,
    routeIds: record.routeIds.map(String),
    reason: record.reason,
    trips: record.trips.length,
    children: record.children,
    by: record.byName,
    at: record.at,
    undoUntil: record.undoUntil,
    undoneAt: record.undoneAt ?? null,
  });

  async function tellFamilies(models, record, studentIds, restored) {
    if (!studentIds.length) return;
    const students = await models.Student.find({ _id: r.ids(studentIds) }, { name: 1 }).lean();
    for (const student of students) {
      const words = restored
        ? {
            title: `The bus runs on ${record.date}`,
            text: `The cancellation of ${record.date} was taken back: ${student.name} travels as planned.`,
            ta: {
              title: `${record.date} அன்று பேருந்து இயங்கும்`,
              text: `${record.date} இன் ரத்து திரும்பப் பெறப்பட்டது: ${student.name} திட்டமிட்டபடி பயணம் செய்வார்.`,
            },
          }
        : {
            title: `No school bus on ${record.date}`,
            text: `The bus trips of ${student.name} on ${record.date} are cancelled. ${record.reason}`,
            ta: {
              title: `${record.date} அன்று பள்ளிப் பேருந்து இல்லை`,
              text: `${record.date} அன்று ${student.name} இன் பேருந்துப் பயணங்கள் ரத்து செய்யப்பட்டன. ${record.reason}`,
            },
          };
      await notifications.publish(models, {
        eventId: `${restored ? 'day_restored' : 'day_cancelled'}:${record._id}:${student._id}`,
        kind: restored ? 'day_restored' : 'day_cancelled',
        studentIds: [student._id],
        occurredAt: new Date(),
        ...words,
      });
    }
  }

  async function cancelDay(actor, { date, schoolId, routeIds = [], reason }, request) {
    const now = r.today(timeZone);
    if (date < now || date > r.addDays(now, PLAN_AHEAD_DAYS))
      throw new AppError(422, 'DAY_OUT_OF_RANGE', `A day from today to ${PLAN_AHEAD_DAYS} days ahead can be cancelled.`);
    if (!(await actor.models.School.exists({ _id: r.toId(schoolId) }))) throw notFound('This school was not found.');
    await r.assertSchoolInCity(actor.models, schoolId, r.activeCityOf(actor, city)?.key, null, actor);
    // The trips of the day exist only once planned; planning first means none is missed.
    await trips.ensureDay(actor, date);
    let record;
    let studentIds = [];
    await r.transact(actor, request, async (session, models) => {
      const found = await models.Trip.find({
        serviceDate: r.toDate(date),
        schoolId: r.toId(schoolId),
        status: r.ids(NOT_STARTED),
        simulationRunId: null,
        ...(routeIds.length && { routeId: r.ids(routeIds.map(r.toId)) }),
      })
        .session(session)
        .lean();
      if (found.length === 0)
        throw new AppError(
          409,
          'NOTHING_TO_CANCEL',
          'No trip of this day can be cancelled: none is planned, or all have started.',
        );
      const first = found.reduce(
        (earliest, trip) => (trip.plannedStart < earliest ? trip.plannedStart : earliest),
        found[0].plannedStart,
      );
      studentIds = [...new Set(found.flatMap((trip) => (trip.studentIds ?? []).map(String)))];
      [record] = await models.DayCancellation.create(
        [
          {
            ...{ schoolId: r.toId(schoolId), date, routeIds: routeIds.map(r.toId), reason },
            trips: found.map((trip) => ({ tripId: trip._id, from: trip.status })),
            ...{ children: studentIds.length, undoUntil: first, at: new Date(), byId: actor.id, byName: actor.name },
          },
        ],
        { session },
      );
      for (const trip of found) {
        const done = await models.Trip.updateOne(
          { _id: trip._id, status: trip.status, __v: trip.__v },
          {
            $set: { status: 'cancelled', reason, dayCancellationId: record._id },
            $inc: { __v: 1 },
            $push: {
              history: {
                at: new Date(),
                action: 'cancelled',
                from: trip.status,
                to: 'cancelled',
                byId: actor.id,
                byName: actor.name,
                note: reason,
              },
            },
          },
          { session },
        );
        if (done.modifiedCount !== 1) throw new AppError(409, 'BUSY', 'A trip of this day changed meanwhile. Please try again.');
      }
      return {
        audit: {
          action: 'trip.day_cancelled',
          target: { type: 'school', id: r.toId(schoolId), name: `Day ${date}` },
          changes: { date, trips: found.length, children: studentIds.length, routes: routeIds.length || 'all' },
          reason,
        },
      };
    });
    await tellFamilies(actor.models, record, studentIds, false);
    return asResponse(record.toObject());
  }

  async function undoDay(actor, id, request) {
    let record;
    let studentIds = [];
    await r.transact(actor, request, async (session, models) => {
      record = await models.DayCancellation.findById(id).session(session);
      if (!record) throw notFound('This cancellation was not found.');
      await r.assertSchoolInCity(models, record.schoolId, r.activeCityOf(actor, city)?.key, session, actor).catch(() => {
        throw notFound('This cancellation was not found.');
      });
      if (record.undoneAt) throw new AppError(409, 'ALREADY_UNDONE', 'This cancellation was already taken back.');
      if (new Date() >= record.undoUntil)
        throw new AppError(409, 'TOO_LATE', 'The first trip of this day was planned to start already; it cannot be taken back.');
      const restored = [];
      for (const { tripId } of record.trips) {
        const trip = await models.Trip.findOneAndUpdate(
          { _id: tripId, status: 'cancelled', dayCancellationId: record._id },
          {
            $set: { status: 'scheduled', reason: '', dayCancellationId: null },
            $inc: { __v: 1 },
            $push: {
              history: {
                at: new Date(),
                action: 'restored',
                from: 'cancelled',
                to: 'scheduled',
                byId: actor.id,
                byName: actor.name,
                note: 'Day cancellation taken back',
              },
            },
          },
          { session, returnDocument: 'after', projection: { studentIds: 1 } },
        ).lean();
        if (trip) restored.push(trip);
      }
      studentIds = [...new Set(restored.flatMap((trip) => (trip.studentIds ?? []).map(String)))];
      record.set({ undoneAt: new Date(), undoneById: actor.id, undoneByName: actor.name });
      await record.save({ session });
      return {
        audit: {
          action: 'trip.day_cancellation_undone',
          target: { type: 'school', id: record.schoolId, name: `Day ${record.date}` },
          changes: { date: record.date, trips: restored.length },
        },
      };
    });
    // Planned again, so later route changes reach the restored trips.
    trips.forgetPlans();
    await tellFamilies(actor.models, record, studentIds, true);
    return asResponse(record.toObject());
  }

  async function listDays(actor, { schoolId } = {}) {
    const ofCity = await r.cityIdsFilter(actor.models, r.activeCityOf(actor, city)?.key, schoolId, 'schoolId', actor);
    const items = await actor.models.DayCancellation.find({
      date: trusted({ $gte: r.addDays(r.today(timeZone), -30) }),
      ...ofCity,
    })
      .sort({ date: -1, at: -1 })
      .limit(100)
      .lean();
    return { items: items.map(asResponse) };
  }

  return { cancelDay, undoDay, listDays };
}
