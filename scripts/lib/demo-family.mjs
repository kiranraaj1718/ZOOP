import mongoose from 'mongoose';
import { day, not, toDate } from '../../backend/src/services/records.js';
import { currentOrLater } from '../../backend/src/services/seatRules.js';

const { trusted } = mongoose;

/**
 * One more parent account for each city that shows every situation of the parent portal: two children on
 * different buses, one on the waiting list, one whose transport is paused, and one without transport. The
 * children are existing simulated students, who keep their other guardians. Nothing that exists is changed.
 */
export async function addFamilyOnce(
  { models, transaction },
  { cityKey, schoolIds, passwordHash, parentPasswordHash = null, idFor, now = new Date() },
) {
  const email = `family1@${cityKey}.example.com`;
  if (await models.User.exists({ email })) return { Family: 0 };
  const date = day(now);
  const [schoolId] = schoolIds;
  const seats = await models.SeatAllocation.find({ schoolId, ...currentOrLater(date) }, { events: 0 })
    .sort({ _id: 1 })
    .lean();
  const running = (seat) => seat.startDate <= toDate(date) && !seat.endDate && !seat.suspension;
  const usable = [];
  // Both ways, and not on bus 5, whose certificate has expired on purpose.
  const broken = new Set((await models.Bus.distinct('_id', { schoolId, fitnessExpiry: trusted({ $lt: now }) })).map(String));
  const routes = await models.Route.find({ schoolId, status: 'published' }).lean();
  const good = new Set(
    routes.filter((route) => !route.periods.some((period) => broken.has(String(period.busId)))).map((route) => String(route._id)),
  );
  const evening = new Map(
    seats
      .filter((seat) => seat.direction === 'evening' && running(seat) && good.has(String(seat.routeId)))
      .map((seat) => [String(seat.studentId), String(seat.routeId)]),
  );
  for (const seat of seats) {
    const back = evening.get(String(seat.studentId));
    if (seat.direction !== 'morning' || !running(seat) || !good.has(String(seat.routeId)) || !back) continue;
    if (usable.every((item) => item.there !== String(seat.routeId) && item.back !== back))
      usable.push({ id: seat.studentId, there: String(seat.routeId), back });
    if (usable.length === 2) break;
  }
  const chosen = [
    ...usable.map((item) => item.id),
    (await models.Waiting.findOne({ schoolId, status: 'waiting' }).sort({ _id: 1 }).lean())?.studentId,
    seats.find((seat) => seat.suspension && seat.suspension.to >= toDate(date))?.studentId,
    (
      await models.Student.findOne({ schoolId, status: 'active', 'morning.enabled': not(true), 'evening.enabled': not(true) })
        .sort({ _id: 1 })
        .lean()
    )?._id,
  ].filter(Boolean);
  const children = [...new Map(chosen.map((id) => [String(id), id])).values()].map((studentId) => ({
    studentId,
    relationship: 'guardian',
  }));
  const userId = idFor(`user:${email}`);
  await transaction(async (session) => {
    const account = {
      _id: userId,
      email,
      username: cityKey === 'coimbatore' ? 'demo family' : `demo family (${cityKey})`,
      name: 'Demo Family',
      phone: '+91 00000 99001',
      role: 'parent',
      status: 'active',
    };
    await models.User.create([{ ...account, passwordHash: parentPasswordHash ?? passwordHash, passwordChangedAt: now }], {
      session,
    });
    await models.Parent.create([{ userId, children }], { session });
  });
  return { Family: 1 };
}
