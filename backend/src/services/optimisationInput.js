import { busProblems } from './eligibility.js';
import * as r from './records.js';
import { refuse } from './seatBoard.js';
import { seatRange } from './seatRules.js';
import { readSettings } from './settingsService.js';

/**
 * The question that Phase 8 will send to the route optimiser, built from the records of today. Described in
 * docs/04, section 2.1. It contains IDs only: no names, phone numbers or addresses leave the backend.
 * Nothing calls it in normal use yet. The test keeps it in step with the data model and the contract.
 */
export async function buildOptimisationRequest({ models, routes, osrmClient, city }, { schoolId, direction, requestId }) {
  const school = await r.resolveSchool(models, schoolId);
  const settings = await readSettings(models);
  const today = r.today(city.timeZone);
  const of = { schoolId: school._id };
  const wants = { ...of, status: 'active', [`${direction}.enabled`]: true, [`${direction}.stopId`]: r.trustedNotNull };
  const students = await models.Student.find(wants, { [direction]: 1 })
    .sort({ _id: 1 })
    .lean();
  const byStop = Map.groupBy(students, (student) => String(student[direction].stopId));
  const stops = await models.Stop.find({ _id: r.ids([...byStop.keys()]), status: 'active', [direction]: true })
    .sort({ code: 1 })
    .lean();
  if (stops.length === 0) throw refuse('NO_DEMAND', 'No student of this school needs transport in this direction.');

  const { items, world } = await routes.published(models, { ...of, direction });
  const usable = items.filter((item) => item.problems.length === 0);
  const points = [school, ...stops].map((place) => place.location.coordinates);
  const { distanceMeters, durationSeconds } = await osrmClient.table(points, { timeout: 30_000 });
  const schoolTime = Math.max(...items.map((item) => item.version.schoolTime), 0);
  const seatsOf = (item) =>
    (world.seatsOf.get(item.id) ?? []).filter((seat) => seatRange(seat).from <= today && seatRange(seat).to >= today);

  return {
    ...{ schemaVersion: '1.0', requestId, direction },
    school: { nodeIndex: 0, location: points[0] },
    vehicles: [...usable.map((item) => [item.id, item.seats]), ...(await spareBuses(models, school, items, today))].map(
      ([vehicleId, capacity]) => ({ vehicleId, capacity, available: true, garageNodeIndex: null }),
    ),
    stops: stops.map((stop, index) => ({
      ...{ stopId: String(stop._id), nodeIndex: index + 1, location: points[index + 1] },
      studentIds: byStop.get(String(stop._id)).map((student) => String(student._id)),
      ...{ serviceSeconds: settings.defaultDwellSeconds, timeWindow: null },
    })),
    matrix: { source: 'osrm', distanceMeters, durationSeconds, trafficFactor: 1 + settings.defaultBufferPercent / 100 },
    constraints: {
      ...{ schoolTime, maxRouteDurationSeconds: settings.maxRouteMinutes * 60 },
      ...{ keepStopTogether: 'prefer', allowUnallocated: true },
    },
    currentRoutes: usable.map((item) => ({
      vehicleId: item.id,
      stops: item.version.stops.map(({ stopId }) => ({
        stopId: String(stopId),
        studentIds: seatsOf(item)
          .filter((seat) => String(seat.stopId) === String(stopId))
          .map((seat) => String(seat.studentId)),
      })),
    })),
    solver: { timeLimitSeconds: 30, alternatives: 2, seed: 42 },
  };
}

/** Buses that could be used, with a driver, but have no route in this direction yet. */
async function spareBuses(models, school, items, today) {
  const planned = items.map((item) => item.bus?.id).filter(Boolean);
  const buses = await models.Bus.find({ schoolId: school._id, driverId: r.trustedNotNull, _id: r.notIn(planned) }).lean();
  const drivers = await models.Driver.find({ _id: r.ids(buses.map((bus) => bus.driverId)) }).lean();
  const users = await models.User.find({ _id: r.ids(drivers.map((driver) => driver.userId)) }).lean();
  const find = (list, id) => list.find((item) => String(item._id) === String(id));
  return buses
    .filter((bus) => {
      const driver = find(drivers, bus.driverId);
      return busProblems(bus, driver, find(users, driver?.userId), today).length === 0;
    })
    .map((bus) => [String(bus._id), bus.capacity]);
}

/**
 * Turns one proposed route of the optimiser into the fields of a draft. From there it goes the same way as a
 * route that a person has drawn: it is calculated again, checked, compared and approved.
 */
export const draftFromProposal = (proposal, base) => ({
  ...{ version: base.draft?.version ?? null, busId: base.current.bus.id, driverId: base.current.driver.id },
  stops: proposal.stops.map(({ stopId }) => ({ stopId, dwellSeconds: base.defaultDwellSeconds })),
  ...{ schoolTime: base.current.schoolTime, bufferPercent: base.current.bufferPercent },
  ...{ operatingDays: base.current.operatingDays, effectiveFrom: base.effectiveFrom, effectiveTo: null },
  reason: 'Proposal of the route optimiser',
});
