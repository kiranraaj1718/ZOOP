import { toCsv } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';
import * as r from './records.js';
import { periodsFrom } from './seatRules.js';
import { readSettings } from './settingsService.js';

const MAP_LIMIT = 2000;
const EARTH_METERS = 6_371_008.8;
const target = (stop) => ({ type: 'stop', id: stop._id, name: `${stop.name} (${stop.code})` });
const typeOf = (stop) => (stop.morning && stop.evening ? 'both' : stop.morning ? 'pickup' : 'drop_off');
const TYPE_FILTER = {
  pickup: { morning: true },
  drop_off: { evening: true },
  both: { morning: true, evening: true },
};

/** Straight line on the globe. Only for finding stops that are close together, never shown as a road distance. */
export function straightLineMeters([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * EARTH_METERS * Math.asin(Math.sqrt(a));
}

/** Counts the active students of each stop without loading them. */
const COUNT_STUDENTS = [
  {
    $lookup: {
      from: 'students',
      let: { stop: '$_id' },
      pipeline: [
        {
          $match: {
            status: 'active',
            $expr: { $or: [{ $eq: ['$morning.stopId', '$$stop'] }, { $eq: ['$evening.stopId', '$$stop'] }] },
          },
        },
        { $count: 'count' },
      ],
      as: 'used',
    },
  },
  { $set: { students: { $ifNull: [{ $first: '$used.count' }, 0] } } },
];

export function createStopService({ city, osrmClient }) {
  const toStop = (stop) => ({
    id: String(stop._id),
    version: stop.__v,
    code: stop.code,
    name: stop.name,
    address: stop.address,
    city: stop.city,
    schoolId: String(stop.schoolId),
    location: stop.location.coordinates,
    type: typeOf(stop),
    morning: stop.morning,
    evening: stop.evening,
    geofenceRadius: stop.geofenceRadius,
    status: stop.status,
    notes: stop.notes,
    students: stop.students ?? 0,
  });

  async function list(actor, { search, schoolId, status, type, ...paging }) {
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const match = {
      ...r.searchIn(search, ['code', 'name', 'address']),
      ...schoolFilter,
      ...(status && { status }),
      ...TYPE_FILTER[type],
    };
    // The student count is needed for the whole list only when sorting by it.
    const sortsByCount = paging.sort.endsWith('students');
    const result = await r.listPage(actor.models.Stop, { match, join: sortsByCount ? COUNT_STUDENTS : [], ...paging });
    if (!sortsByCount) {
      const counted = await actor.models.Stop.aggregate([
        { $match: { _id: { $in: result.items.map((stop) => stop._id) } } },
        ...COUNT_STUDENTS,
      ]);
      const counts = new Map(counted.map((stop) => [String(stop._id), stop.students]));
      for (const stop of result.items) stop.students = counts.get(String(stop._id));
    }
    return { ...result, items: result.items.map(toStop) };
  }

  /** Only what a map needs, for all stops of the active city at once. */
  async function forMap(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const [stops, schools] = await Promise.all([
      actor.models.Stop.find(
        { city: activeCity.key, ...r.schoolScope(actor) },
        { code: 1, name: 1, location: 1, morning: 1, evening: 1, status: 1 },
      )
        .sort({ code: 1 })
        .limit(MAP_LIMIT)
        .lean(),
      actor.models.School.find(
        { status: 'active', city: activeCity.key, ...r.schoolScope(actor, '_id') },
        { name: 1, location: 1 },
      ).lean(),
    ]);
    return {
      serviceArea: activeCity.serviceArea,
      schools: schools.map((school) => ({ id: String(school._id), name: school.name, location: school.location.coordinates })),
      stops: stops.map((stop) => ({
        ...{ id: String(stop._id), code: stop.code, name: stop.name },
        ...{ location: stop.location.coordinates, type: typeOf(stop), status: stop.status },
      })),
    };
  }

  async function get(actor, id) {
    const activeCity = r.activeCityOf(actor, city);
    const found = await r.load(actor.models.Stop, id, 'stop');
    if (activeCity?.key && found.city && found.city !== activeCity.key)
      throw new AppError(404, 'NOT_FOUND', 'This stop was not found.');
    r.assertMayHandle(actor, found.schoolId, 'This stop was not found.');
    const [stop] = await actor.models.Stop.aggregate([{ $match: { _id: r.toId(id) } }, ...COUNT_STUDENTS]);
    return toStop(stop);
  }

  /** Active stops near a point, closest first, with the distance in a straight line. */
  async function nearby(actor, { longitude, latitude, radius, exclude }) {
    const activeCity = r.activeCityOf(actor, city);
    const meters = radius ?? (await readSettings(actor.models)).duplicateStopMeters;
    const found = await actor.models.Stop.aggregate([
      {
        $geoNear: {
          near: r.toPoint([longitude, latitude]),
          distanceField: 'distance',
          maxDistance: meters,
          query: {
            status: 'active',
            city: activeCity.key,
            ...r.schoolScope(actor),
            ...(exclude && { _id: { $ne: r.toId(exclude) } }),
          },
          key: 'location',
        },
      },
      { $limit: 10 },
    ]);
    return {
      radius: meters,
      items: found.map((stop) => ({
        ...{ id: String(stop._id), code: stop.code, name: stop.name },
        straightLineMeters: Math.round(stop.distance),
      })),
    };
  }

  /** Pairs of active stops that are very close to each other. */
  async function duplicates(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const { duplicateStopMeters } = await readSettings(actor.models);
    const stops = await actor.models.Stop.find(
      { status: 'active', city: activeCity.key, ...r.schoolScope(actor) },
      { code: 1, name: 1, location: 1 },
    )
      .limit(10_000)
      .lean();
    stops.sort((a, b) => a.location.coordinates[1] - b.location.coordinates[1]);
    const maxLatitude = (duplicateStopMeters / EARTH_METERS) * (180 / Math.PI);
    const pairs = [];
    const brief = (stop) => ({ id: String(stop._id), code: stop.code, name: stop.name });
    for (let i = 0; i < stops.length; i += 1) {
      const here = stops[i].location.coordinates;
      // Sorted from south to north, so the search can end as soon as the next stop is too far north.
      for (let j = i + 1; j < stops.length && stops[j].location.coordinates[1] - here[1] <= maxLatitude; j += 1) {
        const meters = straightLineMeters(here, stops[j].location.coordinates);
        if (meters <= duplicateStopMeters)
          pairs.push({ first: brief(stops[i]), second: brief(stops[j]), straightLineMeters: Math.round(meters) });
      }
    }
    return { radius: duplicateStopMeters, items: pairs.slice(0, 100) };
  }

  function assertInCity([longitude, latitude], activeCity = city) {
    const [w, s, e, n] = activeCity.serviceArea;
    if (longitude < w || longitude > e || latitude < s || latitude > n) {
      const message = `This position is outside the service area of ${activeCity.name}.`;
      throw new AppError(400, 'OUTSIDE_CITY', message, {
        details: [{ field: 'location', message: 'is outside the service area' }],
      });
    }
  }

  async function assertNotDuplicate(actor, location, exclude) {
    const { items } = await nearby(actor, { longitude: location[0], latitude: location[1], exclude });
    if (items.length === 0) return;
    const [{ name, code, straightLineMeters: meters }] = items;
    throw new AppError(
      409,
      'POSSIBLE_DUPLICATE',
      `${name} (${code}) is only ${meters} m away in a straight line. Is this really a different stop?`,
    );
  }

  async function create(actor, { schoolId, location, allowDuplicate, geofenceRadius, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    assertInCity(location, activeCity);
    if (!allowDuplicate) await assertNotDuplicate(actor, location);
    const settings = await readSettings(actor.models);
    const id = await r.transact(actor, request, async (session, models) => {
      const school = await r.resolveSchool(models, schoolId, session, activeCity.key, actor);
      const [code] = await r.nextCodes(models, 'STOP', models.Stop, 'code', 1, session);
      const record = { code, city: activeCity.key, ...fields, schoolId: school._id, location: r.toPoint(location) };
      record.geofenceRadius = geofenceRadius ?? settings.defaultGeofenceRadius;
      const [stop] = await models.Stop.create([record], { session });
      return { audit: { action: 'stop.created', target: target(stop) }, result: stop._id };
    });
    return get(actor, id);
  }

  /** A stop that students use cannot be switched off under them. */
  async function assertUnused(models, stop, session) {
    const lost = {
      morning: stop.status === 'inactive' || !stop.morning,
      evening: stop.status === 'inactive' || !stop.evening,
    };
    for (const direction of ['morning', 'evening']) {
      if (!lost[direction]) continue;
      const filter = { status: 'active', [`${direction}.enabled`]: true, [`${direction}.stopId`]: stop._id };
      const routes = await models.Route.find({ direction, status: 'published', 'periods.stopIds': stop._id })
        .session(session)
        .lean();
      const on = routes.filter((route) =>
        periodsFrom(route, r.today(city.timeZone)).some((period) => period.stopIds.some((id) => String(id) === String(stop._id))),
      );
      if (on.length > 0)
        throw new AppError(
          409,
          'STOP_ON_ROUTE',
          `${stop.name} is on ${on.map((route) => route.name).join(', ')}. Change the route first.`,
        );
      const count = await models.Student.countDocuments(filter).session(session);
      if (count > 0)
        throw new AppError(
          409,
          'STOP_IN_USE',
          `${count} students use ${stop.name} in the ${direction}. Give them another stop first.`,
        );
    }
  }

  async function update(actor, id, { version, location, allowDuplicate, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    if (location) {
      assertInCity(location, activeCity);
      if (!allowDuplicate) await assertNotDuplicate(actor, location, id);
    }
    await r.transact(actor, request, async (session, models) => {
      const stop = await r.load(models.Stop, id, 'stop', session);
      if (activeCity?.key && stop.city && stop.city !== activeCity.key)
        throw new AppError(404, 'NOT_FOUND', 'This stop was not found.');
      r.assertMayHandle(actor, stop.schoolId, 'This stop was not found.');
      r.assertVersion(stop, version);
      const from = stop.status;
      const changed = r.apply(stop, { ...fields, ...(location && { location: r.toPoint(location) }) });
      if (!stop.morning && !stop.evening) throw new AppError(400, 'NO_DIRECTION', 'Choose morning, evening or both.');
      await models.Stop.updateOne({ _id: stop._id }, { $inc: { guard: 1 } }, { session });
      await assertUnused(models, stop, session);
      await stop.save({ session });
      const action = from === stop.status ? 'stop.updated' : stop.status === 'active' ? 'stop.reactivated' : 'stop.deactivated';
      return { audit: { action, target: target(stop), changes: { fields: changed } } };
    });
    return get(actor, id);
  }

  async function setStatusOfMany(actor, { ids, status }, request) {
    const activeCity = r.activeCityOf(actor, city);
    return r.transact(actor, request, async (session, models) => {
      const stops = await models.Stop.find({ _id: r.ids(ids), status: r.not(status) }).session(session);
      if (activeCity?.key && stops.some((stop) => stop.city && stop.city !== activeCity.key))
        throw new AppError(400, 'CROSS_CITY', 'One or more stops belong to another city.');
      if (stops.some((stop) => !r.mayHandle(actor, stop.schoolId)))
        throw new AppError(400, 'UNKNOWN_STOP', 'One or more stops do not exist. Reload the list.');
      for (const stop of stops) {
        stop.status = status;
        await assertUnused(models, stop, session);
        await stop.save({ session });
      }
      const changes = { status, count: stops.length, stops: stops.map((stop) => stop.code) };
      const entry = { action: 'stop.bulk_changed', target: { type: 'stop', id: 'many', name: `${stops.length} stops` }, changes };
      return { audit: stops.length > 0 && entry, result: { changed: stops.length } };
    });
  }

  /** Real road distances to and from the school. Without road routing for the stop's city there is no guess. */
  async function roadDistance(actor, id) {
    const stop = await r.load(actor.models.Stop, id, 'stop');
    r.assertMayHandle(actor, stop.schoolId, 'This stop was not found.');
    const school = await r.load(actor.models.School, stop.schoolId, 'school');
    const hasCity = osrmClient.hasCity ? osrmClient.hasCity(school.city) : !school.city || school.city === city.key;
    if (!hasCity) {
      throw new AppError(
        409,
        'OSRM_CITY_MISMATCH',
        `Road distance is not available for ${school.city} yet because routing is configured for ${city.name}.`,
      );
    }
    const client = osrmClient.forCity ? osrmClient.forCity(school.city) : osrmClient;
    const [from, to] = [stop.location.coordinates, school.location.coordinates];
    const [morning, evening] = await Promise.all([client.route([from, to]), client.route([to, from])]);
    const brief = ({ distanceMeters, durationSeconds }) => ({ roadMeters: distanceMeters, driveSeconds: durationSeconds });
    return { school: school.name, toSchool: brief(morning), fromSchool: brief(evening) };
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'stops.csv',
    text: toCsv(
      [
        ['Stop ID', (stop) => stop.code],
        ['Name', (stop) => stop.name],
        ['Address', (stop) => stop.address],
        ['Latitude', (stop) => stop.location[1]],
        ['Longitude', (stop) => stop.location[0]],
        ['Type', (stop) => stop.type],
        ['Status', (stop) => stop.status],
        ['Geofence radius (m)', (stop) => stop.geofenceRadius],
        ['Students', (stop) => stop.students],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, forMap, get, nearby, duplicates, create, update, setStatusOfMany, roadDistance, exportCsv };
}
