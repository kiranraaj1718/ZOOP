import { createHash, randomUUID } from 'node:crypto';
import { addDays, ids, toDate } from '../../backend/src/services/records.js';
import mongoose from 'mongoose';
import { dayAt } from '../../backend/src/services/schoolClock.js';
import { readSettings } from '../../backend/src/services/settingsService.js';
import { planDay } from '../../backend/src/services/tripPlanner.js';
import { createRandom } from './random.mjs';

/*
 * Trips for trying out Phase 5, all marked as simulated by living in the simulation database:
 *
 *   the last two school days: completed trips, a few late, one cancelled, one interrupted by a breakdown and
 *   resumed, one with a skipped stop. The day before yesterday has GPS for some trips, yesterday for all.
 *   today: one trip that the driver never completed, whose position is 10 minutes old. It shows how an old
 *   position looks, and the office has to end it.
 *
 * Added once per school: when the school has trips of earlier days, nothing is added or changed.
 */

const EARTH = 6_371_008.8;
const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const seedOf = (text) => createHash('sha256').update(text).digest().readUInt32LE(0);
const SYSTEM = { byName: 'Simulation' };
const before = (date) => mongoose.trusted({ $lt: date });

/** Positions along a road shape, by metres from its start. */
function shapeOf(coordinates) {
  const along = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
    const dx = (x1 - x0) * RAD * EARTH * Math.cos(y0 * RAD);
    const dy = (y1 - y0) * RAD * EARTH;
    along.push(along[index - 1] + Math.hypot(dx, dy));
  }
  const at = (meters) => {
    const target = Math.min(Math.max(meters, 0), along.at(-1));
    const index = along.findIndex((value) => value >= target);
    if (index <= 0) return coordinates[0];
    const share = (target - along[index - 1]) / (along[index] - along[index - 1] || 1);
    const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
    return [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];
  };
  /** Metres along the shape of the closest vertex to a point, searched from "from" on. */
  const near = (point, from) => {
    let best = from;
    let distance = Infinity;
    for (let index = 0; index < coordinates.length; index += 1) {
      if (along[index] < from) continue;
      const dx = (coordinates[index][0] - point[0]) * Math.cos(point[1] * RAD);
      const dy = coordinates[index][1] - point[1];
      const value = dx * dx + dy * dy;
      if (value < distance) [distance, best] = [value, along[index]];
    }
    return best;
  };
  return { at, near, length: along.at(-1) };
}

const headingOf = ([x0, y0], [x1, y1]) => {
  const angle = Math.atan2((x1 - x0) * Math.cos(y0 * RAD), y1 - y0) / RAD;
  return Math.round((angle + 360) % 360);
};

/**
 * Drives a trip: times at each point and, if wanted, a position every 10 seconds. "slower" stretches the
 * driving times, "stopAt" adds a standstill on the way, for a breakdown.
 */
function drive(trip, shape, random, { slower = 1, startLate = 0, stopAt = null, skip = null, gps = true, until = Infinity }) {
  const marks = [];
  const pointMeters = [];
  let from = 0;
  for (const point of trip.points) pointMeters.push((from = shape.near(point.location, from)));
  let clock = trip.plannedStart.getTime() + startLate;
  const start = clock;
  const points = trip.points.map((point) => ({ ...point }));
  points.forEach((point, index) => {
    if (index > 0) {
      const driving = point.segmentSeconds * (1 + trip.bufferPercent / 100) * slower * random.between(0.92, 1.08) * 1000;
      const leave = clock;
      clock += driving;
      if (stopAt === index) clock += 12 * 60_000;
      marks.push({ from: leave, to: clock, start: pointMeters[index - 1], end: pointMeters[index], stop: stopAt === index });
    }
    if (skip === index) {
      Object.assign(point, { state: 'skipped', source: 'driver', note: 'Road blocked by construction work' });
      return;
    }
    const last = index === points.length - 1;
    const dwell = last ? 0 : point.dwellSeconds * random.between(0.8, 1.5) * 1000;
    Object.assign(point, {
      state: last ? 'arrived' : 'departed',
      arrivedAt: new Date(clock),
      source: random.chance(0.7) ? 'gps' : 'driver',
    });
    if (!last) point.departedAt = new Date(clock + dwell);
    marks.push({ from: clock, to: clock + dwell, start: pointMeters[index], end: pointMeters[index] });
    clock += dwell;
  });
  const positions = [];
  if (gps) {
    let previous = null;
    for (let moment = start; moment <= Math.min(clock, until); moment += 10_000) {
      const mark = marks.find((item) => moment >= item.from && moment <= item.to) ?? marks.at(-1);
      // A breakdown in the middle of a segment: the bus stands still for 12 minutes half way.
      let share = mark.to > mark.from ? (moment - mark.from) / (mark.to - mark.from) : 1;
      if (mark.stop) share = Math.min(share * 2, 0.5) + Math.max(0, share - 0.9) * 5;
      const meters = mark.start + (mark.end - mark.start) * Math.min(1, share);
      const [x, y] = shape.at(meters);
      const location = [x + random.between(-4, 4) / (111_195 * Math.cos(y * RAD)), y + random.between(-4, 4) / 111_195];
      const speed = previous ? Math.max(0, (meters - previous.meters) / 10) : 0;
      positions.push({
        location,
        recordedAt: new Date(moment),
        accuracy: Math.round(random.between(4, 16)),
        speed: Math.round(speed * 10) / 10,
        heading: previous && speed > 0.5 ? headingOf(previous.location, location) : null,
      });
      previous = { meters, location };
    }
  }
  return { points, start: new Date(start), end: new Date(clock), positions };
}

const event = (action, at, from, to, note = '') => ({ action, at, from, to, note, ...SYSTEM });

/** The last "count" school days before today on which the school's routes run, newest first. */
async function schoolDays(models, school, today, count, settings, osrmClient) {
  const days = [];
  for (let back = 1; back <= 10 && days.length < count; back += 1) {
    const date = addDays(today, -back);
    await planDay(models, date, { osrmClient, settings, schoolIds: [school._id] });
    if (await models.Trip.exists({ schoolId: school._id, serviceDate: toDate(date) })) days.push(date);
  }
  return days;
}

async function storePositions(models, trip, positions, settings) {
  if (positions.length === 0) return 0;
  const documents = positions.map((position) => ({
    ...{
      tripId: trip._id,
      eventId: randomUUID(),
      busId: trip.busId,
      location: { type: 'Point', coordinates: position.location },
    },
    ...{ accuracy: position.accuracy, speed: position.speed, heading: position.heading, recordedAt: position.recordedAt },
    ...{ receivedAt: new Date(position.recordedAt.getTime() + 1500), quality: 'live' },
    expireAt: new Date(position.recordedAt.getTime() + settings.gpsRetentionDays * DAY_MS),
  }));
  await models.GpsPoint.insertMany(documents, { ordered: false });
  return documents.length;
}

export async function addTripsOnce({ models }, { schoolIds, osrmClient = null, now = new Date() }) {
  const added = { Trip: 0, GpsPoint: 0, TripIncident: 0 };
  const settings = await readSettings(models);
  const schools = await models.School.find({ _id: ids(schoolIds), status: 'active' }).lean();
  for (const school of schools) {
    const today = dayAt(now, school.timeZone);
    if (await models.Trip.exists({ schoolId: school._id, serviceDate: before(toDate(today)) })) continue;
    const days = await schoolDays(models, school, today, 2, settings, osrmClient);
    const shapes = new Map();
    const shapeFor = async (versionId) => {
      if (!shapes.has(String(versionId))) {
        const version = await models.RouteVersion.findById(versionId, { 'calculation.geometry': 1 }).lean();
        shapes.set(String(versionId), shapeOf(version.calculation.geometry.coordinates));
      }
      return shapes.get(String(versionId));
    };
    for (const [age, date] of days.entries()) {
      const trips = await models.Trip.find({ schoolId: school._id, serviceDate: toDate(date), status: 'scheduled' })
        .sort({ routeCode: 1 })
        .lean();
      const yesterday = age === 0;
      for (const [index, trip] of trips.entries()) {
        const random = createRandom(seedOf(`${trip.routeCode}:${date}`));
        const shape = await shapeFor(trip.versionId);
        const gps = yesterday || index < 6;
        const incident = (type, description, at, more = {}) => ({
          ...{ tripId: trip._id, schoolId: trip.schoolId, busId: trip.busId, driverId: trip.driverId, type, description },
          ...{ reportedAt: at, reportedByName: 'Simulated driver', status: 'resolved', resolution: 'Handled by the office' },
          ...{ resolvedAt: new Date(at.getTime() + 30 * 60_000), resolvedByName: 'Simulated office' },
          ...more,
        });
        if (yesterday && index === 2) {
          // The bus did not start: cancelled before it began.
          const at = new Date(trip.plannedStart.getTime() - 20 * 60_000);
          await models.Trip.updateOne(
            { _id: trip._id },
            {
              $set: { status: 'cancelled', reason: 'The bus did not start: flat battery' },
              $push: { history: event('cancelled', at, 'scheduled', 'cancelled', 'The bus did not start: flat battery') },
            },
          );
          await models.TripIncident.create(incident('breakdown', 'Flat battery at the depot', at));
          added.TripIncident += 1;
          continue;
        }
        const late = [0, 5].includes(index);
        const options = {
          slower: late ? 1.35 : random.between(0.97, 1.06),
          startLate: (late ? 6 : random.between(-2, 3)) * 60_000,
          stopAt: yesterday && index === 3 ? 2 : null,
          skip: yesterday && index === 4 && trip.points.length > 3 ? 1 : null,
          gps,
        };
        const run = drive(trip, shape, random, options);
        const history = [
          event('ready', new Date(run.start.getTime() - 4 * 60_000), 'scheduled', 'ready'),
          event('started', run.start, 'ready', 'in_progress'),
        ];
        const incidents = [];
        if (options.stopAt) {
          const at = run.points[options.stopAt - 1].departedAt ?? run.start;
          const stopped = new Date(at.getTime() + 2 * 60_000);
          history.push(event('interrupted', stopped, 'in_progress', 'interrupted', 'Engine warning light'));
          history.push(event('resumed', new Date(stopped.getTime() + 12 * 60_000), 'interrupted', 'in_progress'));
          incidents.push(incident('breakdown', 'Engine warning light, checked and continued', stopped));
        }
        if (late) incidents.push(incident('delay', 'Heavy traffic', run.start, { delayMinutes: 15 }));
        // One bus was replaced before the start.
        const spare =
          yesterday && index === 5
            ? await models.Bus.findOne({ schoolId: school._id, driverId: null, state: 'available' }).lean()
            : null;
        if (spare)
          history.unshift(
            event('reassigned', new Date(run.start.getTime() - 60 * 60_000), undefined, undefined, 'Other bus: service'),
          );
        history.push(event('completed', run.end, 'in_progress', 'completed'));
        await models.Trip.updateOne(
          { _id: trip._id },
          {
            $set: {
              ...{ status: 'completed', actualStart: run.start, actualEnd: run.end, points: run.points },
              ...(spare && { busId: spare._id, reassigned: true }),
              ...(late && { reportedDelay: { minutes: 15, reason: 'Heavy traffic', at: run.start } }),
            },
            $push: { history: { $each: history } },
          },
        );
        if (incidents.length > 0) await models.TripIncident.insertMany(incidents);
        added.TripIncident += incidents.length;
        added.GpsPoint += await storePositions(models, trip, run.positions, settings);
      }
      added.Trip += trips.length;
    }

    // Today: one trip that the driver left running. Its last position is 10 minutes old.
    await planDay(models, today, { osrmClient, settings, schoolIds: [school._id] });
    const candidates = await models.Trip.find({
      schoolId: school._id,
      serviceDate: toDate(today),
      status: 'scheduled',
      direction: 'morning',
    })
      .sort({ routeCode: -1 })
      .lean();
    const busy = new Set(
      (await models.Trip.find({ active: true }, { busId: 1, driverId: 1 }).lean()).flatMap((item) => [
        String(item.busId),
        String(item.driverId),
      ]),
    );
    const stale = candidates.find((trip) => !busy.has(String(trip.busId)) && !busy.has(String(trip.driverId)));
    if (stale) {
      const random = createRandom(seedOf(`${stale.routeCode}:${today}:stale`));
      // About halfway through the route when the phone went silent 10 minutes ago.
      const halfway = Math.min(15 * 60_000, (stale.plannedEnd - stale.plannedStart) * 0.6);
      const startedAt = now.getTime() - 10 * 60_000 - halfway;
      const shifted = { ...stale, plannedStart: new Date(startedAt) };
      const run = drive(shifted, await shapeFor(stale.versionId), random, { until: now.getTime() - 10 * 60_000 });
      const reached = run.points.map((point) =>
        point.arrivedAt && point.arrivedAt.getTime() < now.getTime() - 10 * 60_000
          ? { ...point, ...(point.departedAt > new Date(now.getTime() - 10 * 60_000) && { state: 'arrived', departedAt: null }) }
          : { ...point, state: 'pending', arrivedAt: null, departedAt: null, source: null },
      );
      await models.Trip.updateOne(
        { _id: stale._id },
        {
          $set: { status: 'in_progress', active: true, actualStart: run.start, points: reached },
          $push: {
            history: {
              $each: [
                event('ready', new Date(startedAt - 3 * 60_000), 'scheduled', 'ready'),
                event('started', run.start, 'ready', 'in_progress'),
              ],
            },
          },
        },
      );
      const last = run.positions.at(-1);
      await models.LatestPosition.updateOne(
        { _id: stale._id },
        {
          $setOnInsert: {
            ...{
              busId: stale.busId,
              driverId: stale.driverId,
              schoolId: stale.schoolId,
              location: { type: 'Point', coordinates: last.location },
            },
            ...{
              accuracy: last.accuracy,
              speed: last.speed,
              heading: last.heading,
              recordedAt: last.recordedAt,
              receivedAt: last.recordedAt,
            },
            ...{
              lastContactAt: last.recordedAt,
              gpsState: 'ok',
              counts: { accepted: run.positions.length, late: 0, duplicate: 0, rejected: 0 },
            },
          },
        },
        { upsert: true },
      );
      added.GpsPoint += await storePositions(models, stale, run.positions, settings);
    }
  }
  return added;
}
