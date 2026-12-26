import { straightLineMeters } from '../../src/services/stopService.js';
import { AppError, serviceUnavailable } from '../../src/utils/errors.js';

const DETOUR = 1.3;
const SPEED = 10;

/** Stands in for OSRM with distances that can be checked by hand. Set "down" or "outside" to make it fail. */
export function fakeRoads() {
  // "turning" makes routes through several places longer than the table says, as when a bus cannot turn round.
  const roads = { down: false, outside: false, calls: 0, turning: 1 };
  const check = () => {
    roads.calls += 1;
    if (roads.down) throw serviceUnavailable('Road routing');
    if (roads.outside) throw new AppError(409, 'OUTSIDE_MAP', 'The loaded road map does not cover this place.');
  };
  const leg = (a, b) => {
    const distanceMeters = straightLineMeters(a, b) * DETOUR;
    return { distanceMeters, durationSeconds: distanceMeters / SPEED };
  };
  roads.client = {
    async route(points) {
      check();
      const legs = points.slice(1).map((point, index) => {
        const plain = leg(points[index], point);
        const factor = index > 0 ? roads.turning : 1;
        return { distanceMeters: plain.distanceMeters * factor, durationSeconds: plain.durationSeconds * factor };
      });
      return { geometry: { type: 'LineString', coordinates: points }, legs };
    },
    // Every road here is two-way and straight: a stop can be passed in both directions at the same point.
    async departure(from, to) {
      check();
      const bearing = (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI;
      return { bearing: (bearing + 360) % 360, location: from };
    },
    async table(points) {
      check();
      return {
        distanceMeters: points.map((a) => points.map((b) => leg(a, b).distanceMeters)),
        durationSeconds: points.map((a) => points.map((b) => leg(a, b).durationSeconds)),
        snapped: points,
      };
    },
  };
  return roads;
}

/** Makes schools, buses, drivers and published routes through the API, as an administrator would. */
export function createPlanner(system) {
  const planner = {
    async driver() {
      const user = await system.addUser('driver');
      return String((await system.models.Driver.findOne({ userId: user.id }))._id);
    },
    /** Stops in a line to the north of the school. */
    async stops(schoolId, count, fields) {
      const ids = [];
      for (let index = 1; index <= count; index += 1) ids.push(await system.addStop(schoolId, index * 400, fields));
      return ids;
    },
    async draft(admin, { schoolId, name = 'Route', direction = 'morning', stops, ...fields }) {
      const created = await admin.send('post', '/routes', { schoolId, name, direction });
      if (created.status !== 201) throw new Error(JSON.stringify(created.body));
      const { body, status } = await planner.save(admin, created.body, { stops, ...fields });
      if (status !== 200) throw new Error(JSON.stringify(body));
      return body;
    },
    save(admin, route, { stops, ...fields }) {
      const { draft, current, id } = route;
      const base = draft ?? current;
      return admin.send('put', `/routes/${id}/draft`, {
        version: draft ? draft.version : null,
        ...{ busId: base.bus?.id ?? null, driverId: base.driver?.id ?? null, schoolTime: base.schoolTime },
        ...{ bufferPercent: base.bufferPercent, operatingDays: base.operatingDays, effectiveFrom: base.effectiveFrom },
        stops: (stops ?? base.stops.map((stop) => stop.id)).map((stopId) => ({ stopId, dwellSeconds: 30 })),
        ...fields,
      });
    },
    async publish(admin, id) {
      const { body } = await admin.send('get', `/routes/${id}/draft/check`);
      return admin.send('post', `/routes/${id}/draft/publish`, { version: body.version, fingerprint: body.fingerprint });
    },
    async route(admin, fields) {
      const busId = fields.busId ?? (await system.addBus(fields.schoolId, { capacity: fields.capacity ?? 40 }));
      const driverId = fields.driverId ?? (await planner.driver());
      const { capacity, ...rest } = fields;
      const draft = await planner.draft(admin, { ...rest, busId, driverId });
      const { status, body } = await planner.publish(admin, draft.id);
      if (status !== 200) throw new Error(JSON.stringify(body));
      return { ...body, busId, driverId, capacity };
    },
    async student(schoolId, stopId, fields = {}) {
      const service = { enabled: true, stopId };
      return system.addStudent('Student', undefined, { schoolId, morning: service, evening: service, ...fields });
    },
    seat(admin, items, fields = {}) {
      return admin.send('post', '/allocations', { items: [items].flat(), from: planner.today(), ...fields });
    },
    today: () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
    inDays: (days) => {
      const date = new Date(`${planner.today()}T00:00:00Z`);
      return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    },
  };
  return planner;
}
