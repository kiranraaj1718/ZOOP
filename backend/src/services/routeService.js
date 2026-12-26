import { toCsv } from '../utils/csv.js';
import { AppError, notFound } from '../utils/errors.js';
import * as r from './records.js';
import { calculateRoute, inputHash, planSummary } from './routePlan.js';
import { clock, differences, fingerprint, planOf, readWorld, reviewVersion, toPeriod, toSeconds } from './routeReview.js';
import { currentOrLater, DIRECTIONS, endOf, peakLoad, periodOn, periodRange, periodsFrom, saveBusLoads } from './seatRules.js';
import { whyNotRunning } from './calendar.js';
import { readSettings } from './settingsService.js';

const target = (route) => ({ type: 'route', id: route._id, name: `${route.name} (${route.code})` });
const same = (a, b) => String(a) === String(b);
const yesterday = (date) => r.toDate(r.addDays(date, -1));
const toRange = (period) => ({ from: r.day(period.from), to: r.day(period.to) });
const brief = (record, name = record?.name) => (record ? { id: String(record._id), name: name ?? '' } : null);
const reasonMissing = () =>
  new AppError(400, 'REASON_REQUIRED', 'Please say why this route is being changed.', {
    details: [{ field: 'reason', message: 'is required' }],
  });
const noDraft = () => new AppError(409, 'NO_DRAFT', 'This route has no draft. It may have been published or discarded.');
const seatsOn = (world, route, date) => peakLoad(world.seatsOf.get(String(route._id)) ?? [], { from: date, to: date });
/** The period that counts for a list: in force today, else the next one. */
const leading = (route, today) => periodOn(route, today) ?? periodsFrom(route, today)[0] ?? null;
const later = (a, b) => (a > b ? a : b);

export function createRouteService({ city, osrmClient, onChange = () => {} }) {
  const now = () => r.today(city.timeZone);
  /** A route of another city, or of a school the office user is not assigned to, is not found (DR-09). */
  const assertRouteOf = (actor, route) => {
    const cityKey = r.activeCityOf(actor, city)?.key;
    if (cityKey && route.city && route.city !== cityKey) throw notFound('This route was not found.');
    r.assertMayHandle(actor, route.schoolId, 'This route was not found.');
  };

  // Reading

  function toVersion(version, route, world) {
    const school = world.schools.get(String(route.schoolId));
    const bus = world.buses.get(String(version.busId));
    const driver = world.drivers.get(String(version.driverId));
    const { calculation } = version;
    const date = later(r.day(version.effectiveFrom), world.today);
    const seats = (world.seatsOf.get(String(route._id)) ?? []).filter((seat) => endOf(seat.endDate) >= date);
    // A version that is no longer in force shows the numbers from the moment it was approved.
    const isPast =
      version.status === 'published' && !periodsFrom(route, world.today).some((period) => same(period.versionId, version._id));
    return {
      ...{ id: String(version._id), version: version.__v },
      ...{ number: version.number, status: version.status, basedOn: version.basedOn, reason: version.reason },
      bus: bus ? { ...brief(bus), registrationNumber: bus.registrationNumber, capacity: bus.capacity } : null,
      driver: driver ? brief(driver, world.users.get(String(driver.userId))?.name) : null,
      school: { id: String(route.schoolId), name: school?.name ?? '', location: school?.location.coordinates ?? [0, 0] },
      stops: version.stops.map((stop, index) => ({
        ...{ id: String(stop.stopId), code: stop.code, name: stop.name, location: stop.location },
        ...{ dwellSeconds: stop.dwellSeconds, arrival: calculation?.arrivals?.[index] ?? null },
        students: seats.filter((seat) => same(seat.stopId, stop.stopId)).length,
      })),
      ...{ schoolTime: version.schoolTime, bufferPercent: version.bufferPercent, operatingDays: version.operatingDays },
      ...{ effectiveFrom: r.day(version.effectiveFrom), effectiveTo: r.day(version.effectiveTo) },
      calculation: calculation && { ...calculation, at: calculation.at.toISOString(), geometry: calculation.geometry ?? null },
      summary: planSummary({
        ...{ calculation, stops: version.stops },
        capacity: (isPast && version.approved?.capacity) || (bus?.capacity ?? null),
        students: isPast ? (version.approved?.students ?? null) : seatsOn(world, route, date),
      }),
      ...{ createdBy: version.createdByName ?? '', createdAt: version.createdAt.toISOString() },
      ...{ publishedBy: version.publishedByName ?? null, publishedAt: version.publishedAt?.toISOString() ?? null },
    };
  }

  /** The version that counts for each route, and everything needed to judge it. */
  async function describe(models, routes) {
    const today = now();
    const settings = await readSettings(models);
    const inForce = routes.map((route) => leading(route, today)?.versionId).filter(Boolean);
    const others = routes.filter((route) => !leading(route, today)).map((route) => route._id);
    const versions = await models.RouteVersion.find({ $or: [{ _id: r.ids(inForce) }, { routeId: r.ids(others) }] })
      .select('-calculation.geometry')
      .sort({ number: 1 })
      .lean();
    const versionOf = new Map(versions.map((version) => [String(version.routeId), version])); // The newest wins.
    const world = await readWorld(models, routes, [...versionOf.values()], { today, settings, osrmClient });
    return { today, versionOf, world };
  }

  function toListed(route, version, world, today) {
    const bus = world.buses.get(String(version?.busId));
    const driver = world.drivers.get(String(version?.driverId));
    const from = version ? r.day(version.effectiveFrom) : today;
    const date = later(from, today);
    const isPublished = version && route.status === 'published';
    return {
      ...{ id: String(route._id), code: route.code, name: route.name, schoolId: String(route.schoolId), city: route.city },
      ...{ direction: route.direction, status: route.status, number: version?.number ?? null },
      ...{ bus: brief(bus), driver: driver ? brief(driver, world.users.get(String(driver.userId))?.name) : null },
      ...{ stops: version?.stops.length ?? 0, operatingDays: version?.operatingDays ?? [] },
      ...{ start: version?.calculation?.start ?? null, end: version?.calculation?.end ?? null },
      distanceMeters: version?.calculation?.distanceMeters ?? null,
      effectiveFrom: version ? from : null,
      seats: bus?.capacity ?? null,
      students: seatsOn(world, route, date),
      problems: isPublished ? reviewVersion(route, version, world, date).map((item) => item.message) : [],
    };
  }

  async function list(actor, { search, schoolId, direction, status, busId, driverId, ...paging }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(models, activeCity?.key, schoolId, actor);
    const match = {
      ...r.searchIn(search, ['code', 'name']),
      ...schoolFilter,
      ...(direction && { direction }),
      status: status ?? { $ne: 'archived' },
      ...(busId && { 'periods.busId': r.toId(busId) }),
      ...(driverId && { 'periods.driverId': r.toId(driverId) }),
    };
    const result = await r.listPage(models.Route, { match, ...paging });
    const { today, versionOf, world } = await describe(models, result.items);
    return { ...result, items: result.items.map((route) => toListed(route, versionOf.get(String(route._id)), world, today)) };
  }

  /** All published routes with their problems, for the allocation pages. */
  async function published(models, filter = {}) {
    const routes = await models.Route.find({ ...filter, status: 'published' })
      .sort({ name: 1 })
      .lean();
    const { today, versionOf, world } = await describe(models, routes);
    const items = routes.map((route) => {
      const version = versionOf.get(String(route._id));
      return { route, version, ...toListed(route, version, world, today) };
    });
    return { world, items };
  }

  async function get(actor, id) {
    const { models } = actor;
    const route = (await r.load(models.Route, id, 'route')).toObject();
    assertRouteOf(actor, route);
    const versions = await models.RouteVersion.find({ routeId: route._id }).sort({ number: -1 }).lean();
    const today = now();
    const world = await readWorld(models, [route], versions, { today, settings: await readSettings(models), osrmClient });
    const inForce = leading(route, today);
    const current = versions.find((version) => same(version._id, inForce?.versionId));
    const draft = versions.find((version) => version.status === 'draft');
    const isPublished = current && route.status === 'published';
    return {
      ...{ id: String(route._id), version: route.__v, code: route.code, name: route.name, city: route.city },
      ...{ schoolId: String(route.schoolId), direction: route.direction, status: route.status },
      current: current ? toVersion(current, route, world) : null,
      draft: draft ? toVersion(draft, route, world) : null,
      problems: isPublished ? reviewVersion(route, current, world, later(r.day(inForce.from), today)) : [],
      versions: versions.map((version) => {
        const { calculation, stops, ...rest } = toVersion(version, route, world);
        const period = route.periods.find((item) => same(item.versionId, version._id));
        return { ...rest, stopCount: stops.length, calculated: Boolean(calculation), period: period ? toRange(period) : null };
      }),
    };
  }

  async function getVersion(actor, id, number) {
    const { models } = actor;
    const route = (await r.load(models.Route, id, 'route')).toObject();
    assertRouteOf(actor, route);
    const version = await models.RouteVersion.findOne({ routeId: route._id, number }).lean();
    if (!version) throw notFound('This version was not found.');
    const world = await readWorld(models, [route], [version], { today: now(), settings: await readSettings(models), osrmClient });
    return toVersion(version, route, world);
  }

  async function compare(actor, id, { from, to }) {
    const [before, after] = await Promise.all([getVersion(actor, id, from), getVersion(actor, id, to)]);
    const asStored = ({ stops, bus, driver, ...rest }) => ({
      ...{ ...rest, busId: bus?.id, driverId: driver?.id },
      stops: stops.map((stop) => ({ ...stop, stopId: stop.id })),
    });
    return { before, after, changes: differences(asStored(before), asStored(after)) };
  }

  /** The history over all routes. */
  async function listVersions(actor, { search, schoolId, direction, status, ...paging }) {
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const result = await r.listPage(actor.models.RouteVersion, {
      match: { ...(status && { status }) },
      join: [{ $unset: 'calculation.geometry' }, ...r.lookup('routes', 'routeId', 'route')],
      matchJoined: {
        ...r.searchIn(search, ['route.code', 'route.name', 'reason', 'publishedByName', 'createdByName']),
        ...(schoolFilter.schoolId && { 'route.schoolId': schoolFilter.schoolId }),
        ...(direction && { 'route.direction': direction }),
      },
      ...paging,
    });
    return {
      ...result,
      items: result.items.map(({ route, calculation, ...version }) => {
        const period = route.periods.find((item) => same(item.versionId, version._id));
        return {
          ...{ id: String(version._id), number: version.number, status: version.status, reason: version.reason },
          route: { id: String(route._id), code: route.code, name: route.name },
          ...{ direction: route.direction, basedOn: version.basedOn, stops: version.stops.length },
          ...{ distanceMeters: calculation?.distanceMeters ?? null, totalSeconds: calculation?.totalSeconds ?? null },
          ...{ createdBy: version.createdByName ?? '', createdAt: version.createdAt.toISOString() },
          ...{ publishedBy: version.publishedByName ?? null, publishedAt: version.publishedAt?.toISOString() ?? null },
          period: period ? toRange(period) : null,
        };
      }),
    };
  }

  /** Locations that a route could serve, with the number of students who want to use them. */
  async function usableStops(actor, { schoolId, direction }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const school = await r.resolveSchool(models, schoolId, null, activeCity?.key, actor);
    const today = now();
    const of = { schoolId: school._id };
    const [stops, demand, seats, routes] = await Promise.all([
      models.Stop.find({ ...of, status: 'active', [direction]: true })
        .sort({ name: 1 })
        .lean(),
      models.Student.aggregate([
        { $match: { ...of, status: 'active', [`${direction}.enabled`]: true } },
        { $group: { _id: `$${direction}.stopId`, count: { $sum: 1 } } },
      ]),
      models.SeatAllocation.find({ ...of, direction, ...currentOrLater(today) }, { stopId: 1 }).lean(),
      models.Route.find({ ...of, direction, status: 'published' }, { name: 1, periods: 1 }).lean(),
    ]);
    const wanted = new Map(demand.map((group) => [String(group._id), group.count]));
    const seated = Map.groupBy(seats, (seat) => String(seat.stopId));
    const serves = (route, stop) =>
      periodsFrom(route, today).some((period) => period.stopIds.some((stopId) => same(stopId, stop._id)));
    return {
      school: { id: String(school._id), name: school.name, location: school.location.coordinates },
      schoolTime: toSeconds(direction === 'morning' ? school.morningArrival : school.eveningDeparture),
      operatingDays: school.operatingDays,
      serviceArea: (r.activeCityOf(actor, city) ?? city).serviceArea,
      items: stops.map((stop) => ({
        ...{ id: String(stop._id), code: stop.code, name: stop.name, location: stop.location.coordinates },
        ...{ students: wanted.get(String(stop._id)) ?? 0, withSeat: seated.get(String(stop._id))?.length ?? 0 },
        routes: routes.filter((route) => serves(route, stop)).map((route) => route.name),
      })),
    };
  }

  // Preparing drafts

  /** Adds codes, names and positions to the chosen locations. They must belong to the school and direction. */
  async function resolveStops(models, { schoolId, direction }, chosen, session = null) {
    const ids = chosen.map((stop) => String(stop.stopId));
    if (new Set(ids).size !== ids.length) throw new AppError(400, 'DUPLICATE_STOP', 'A location can be on a route only once.');
    const found = await models.Stop.find({ _id: r.ids(ids), schoolId })
      .session(session)
      .lean();
    const byId = new Map(found.map((stop) => [String(stop._id), stop]));
    return chosen.map(({ stopId, dwellSeconds }) => {
      const stop = byId.get(String(stopId));
      if (!stop?.[direction])
        throw new AppError(400, 'WRONG_STOP', `A location does not belong to this school or is not used in the ${direction}.`);
      return { stopId: stop._id, code: stop.code, name: stop.name, location: stop.location.coordinates, dwellSeconds };
    });
  }

  /** Returns a calculation, or the reason why there is none. A draft can be kept without one. */
  async function tryToCalculate(plan) {
    if (plan.stops.length === 0) return { calculation: null, calculationError: null };
    try {
      return { calculation: await calculateRoute(osrmClient, plan), calculationError: null };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { calculation: null, calculationError: error.message };
    }
  }

  /** Distances and times of a route that is being drawn. Nothing is saved. */
  async function preview(actor, { schoolId, direction, stops, schoolTime, bufferPercent }) {
    const activeCity = r.activeCityOf(actor, city);
    const school = await r.resolveSchool(actor.models, schoolId, null, activeCity?.key, actor);
    const resolved = await resolveStops(actor.models, { schoolId: school._id, direction }, stops);
    const plan = { direction, school: school.location.coordinates, stops: resolved, schoolTime, bufferPercent };
    const calculation = await calculateRoute(osrmClient, plan);
    return { ...calculation, at: calculation.at.toISOString() };
  }

  /** Creates a route with its first draft. */
  async function insertRoute(models, { name, direction, school, draft }, actor, session) {
    const [code] = await r.nextCodes(models, 'ROUTE', models.Route, 'code', 1, session);
    const route = { code, name, direction, schoolId: school._id, city: school.city, lastNumber: 1 };
    const [saved] = await models.Route.create([route], { session });
    const version = { ...draft, routeId: saved._id, number: 1, effectiveFrom: r.toDate(now()) };
    await models.RouteVersion.create([{ ...version, createdById: actor.id, createdByName: actor.name }], { session });
    return saved;
  }
  const usualTime = (school, direction) => toSeconds(direction === 'morning' ? school.morningArrival : school.eveningDeparture);

  async function create(actor, { schoolId, name, direction }, request) {
    const activeCity = r.activeCityOf(actor, city);
    const { defaultBufferPercent: bufferPercent } = await readSettings(actor.models);
    const id = await r.transact(actor, request, async (session, models) => {
      const school = await r.resolveSchool(models, schoolId, session, activeCity?.key, actor);
      const draft = {
        stops: [],
        schoolTime: usualTime(school, direction),
        operatingDays: school.operatingDays,
        bufferPercent,
      };
      const route = await insertRoute(models, { name, direction, school, draft }, actor, session);
      return { audit: { action: 'route.created', target: target(route), changes: { direction } }, result: route._id };
    });
    return get(actor, id);
  }

  async function rename(actor, id, { version, name }, request) {
    await r.transact(actor, request, async (session, models) => {
      const route = await r.load(models.Route, id, 'route', session);
      assertRouteOf(actor, route);
      r.assertVersion(route, version);
      const from = route.name;
      r.apply(route, { name });
      await route.save({ session });
      return { audit: { action: 'route.updated', target: target(route), changes: { name: { from, to: name } } } };
    });
    return get(actor, id);
  }

  /** Locks the route, so that nothing else can change it or its seats until this transaction ends. */
  async function lockRoute(models, id, session) {
    const lock = { session, returnDocument: 'after', timestamps: false };
    const route = await models.Route.findOneAndUpdate({ _id: id }, { $inc: { guard: 1 } }, lock);
    if (!route) throw notFound('This route was not found.');
    return route;
  }
  const findDraft = (models, routeId, session) => models.RouteVersion.findOne({ routeId, status: 'draft' }).session(session);

  const assertEditable = (route) => {
    if (route.status === 'archived') throw new AppError(409, 'ARCHIVED', 'An archived route cannot be changed.');
  };

  /** Starts a new draft from fields that are already checked. A published version is never touched. */
  async function startDraft(models, route, fields, actor, session) {
    if (await findDraft(models, route._id, session))
      throw new AppError(409, 'DRAFT_EXISTS', 'There is already a draft of this route. Continue with it or discard it first.');
    route.lastNumber += 1;
    await route.save({ session });
    const record = { ...fields, routeId: route._id, number: route.lastNumber };
    const [draft] = await models.RouteVersion.create([{ ...record, createdById: actor.id, createdByName: actor.name }], {
      session,
    });
    return draft;
  }

  /**
   * Saves the draft. If the route has been published before, this is a new version and needs a reason. The
   * server calculates the road distances itself: figures from a browser are never stored.
   */
  async function saveDraft(actor, id, { version, reason, ...input }, request) {
    const before = (await r.load(actor.models.Route, id, 'route')).toObject();
    assertRouteOf(actor, before);
    assertEditable(before);
    const { schoolTime, bufferPercent } = input;
    const school = await r.load(actor.models.School, before.schoolId, 'school');
    const chosen = await resolveStops(actor.models, before, input.stops);
    const plan = {
      direction: before.direction,
      school: school.location.coordinates,
      stops: chosen,
      schoolTime,
      bufferPercent,
    };
    const known = await findDraft(actor.models, before._id, null).lean();
    const isKnown = known?.calculation?.inputHash === inputHash(plan);
    const { calculation, calculationError } = isKnown
      ? { calculation: known.calculation, calculationError: null }
      : await tryToCalculate(plan);

    await r.transact(actor, request, async (session, models) => {
      const route = await lockRoute(models, id, session);
      assertRouteOf(actor, route);
      assertEditable(route);
      const fields = {
        ...{ busId: input.busId, driverId: input.driverId, schoolTime, bufferPercent, calculation },
        operatingDays: [...new Set(input.operatingDays)].sort(),
        ...{ effectiveFrom: r.toDate(input.effectiveFrom), effectiveTo: r.toDate(input.effectiveTo) },
        stops: await resolveStops(models, route, input.stops, session),
      };
      let draft = await findDraft(models, route._id, session);
      let previous;
      if (draft) {
        r.assertVersion(draft, version);
        previous = draft.toObject();
        draft.set({ ...fields, reason: reason || draft.reason });
        if (route.status !== 'draft' && !draft.reason) throw reasonMissing();
        await draft.save({ session });
      } else {
        if (version !== null) throw noDraft();
        if (!reason) throw reasonMissing();
        previous = await models.RouteVersion.findOne({ routeId: route._id }).sort({ number: -1 }).session(session).lean();
        draft = await startDraft(models, route, { ...fields, reason, basedOn: previous.number }, actor, session);
      }
      const changes = { number: draft.number, ...differences(previous, draft.toObject()) };
      return { audit: { action: 'route.draft_saved', target: target(route), changes, reason: reason || undefined } };
    });
    return { ...(await get(actor, id)), calculationError };
  }

  /** Tries the road calculation again, for example after the routing service has come back. */
  async function calculateDraft(actor, id, { version }, request) {
    const { models: read } = actor;
    const route = (await r.load(read.Route, id, 'route')).toObject();
    assertRouteOf(actor, route);
    const draft = await findDraft(read, route._id, null).lean();
    if (!draft) throw noDraft();
    if (draft.stops.length === 0) throw new AppError(400, 'NO_STOPS', 'Add at least one location first.');
    const school = await r.load(read.School, route.schoolId, 'school');
    const stops = await resolveStops(read, route, draft.stops);
    const plan = planOf(route, { ...draft, stops }, school, new Map());
    const calculation = await calculateRoute(osrmClient, plan);
    await r.transact(actor, request, async (session, models) => {
      await lockRoute(models, id, session);
      const record = await findDraft(models, id, session);
      if (!record) throw noDraft();
      r.assertVersion(record, version);
      record.set({ calculation, stops });
      await record.save({ session });
      return { audit: { action: 'route.calculated', target: target(route), changes: { number: record.number } } };
    });
    return get(actor, id);
  }

  async function discardDraft(actor, id, { version }, request) {
    await r.transact(actor, request, async (session, models) => {
      const route = await lockRoute(models, id, session);
      assertRouteOf(actor, route);
      const draft = await findDraft(models, route._id, session);
      if (!draft) throw noDraft();
      r.assertVersion(draft, version);
      if (route.status === 'draft')
        throw new AppError(409, 'ONLY_VERSION', 'This route has never been published. Archive it instead.');
      await models.RouteVersion.deleteOne({ _id: draft._id, status: 'draft' }, { session });
      return { audit: { action: 'route.draft_discarded', target: target(route), changes: { number: draft.number } } };
    });
    return get(actor, id);
  }

  const copyOf = (version) => ({
    ...{ busId: version.busId, driverId: version.driverId, stops: version.stops, schoolTime: version.schoolTime },
    ...{ bufferPercent: version.bufferPercent, operatingDays: version.operatingDays, calculation: version.calculation },
  });

  /** An earlier version comes back as a new draft. It has to be checked and approved like any other. */
  async function restore(actor, id, number, { reason }, request) {
    await r.transact(actor, request, async (session, models) => {
      const route = await lockRoute(models, id, session);
      assertRouteOf(actor, route);
      assertEditable(route);
      const old = await models.RouteVersion.findOne({ routeId: route._id, number }).session(session).lean();
      if (!old) throw notFound('This version was not found.');
      const fields = { ...copyOf(old), effectiveFrom: r.toDate(now()), reason, basedOn: old.number };
      const draft = await startDraft(models, route, fields, actor, session);
      const changes = { restored: old.number, number: draft.number };
      return { audit: { action: 'route.version_restored', target: target(route), changes, reason } };
    });
    return get(actor, id);
  }

  /** A new route from an existing one, on request for the other direction with the order turned round. */
  async function duplicate(actor, id, { name, opposite }, request) {
    const newId = await r.transact(actor, request, async (session, models) => {
      const route = await r.load(models.Route, id, 'route', session);
      assertRouteOf(actor, route);
      const newest = await models.RouteVersion.findOne({ routeId: route._id }).sort({ number: -1 }).session(session).lean();
      const direction = opposite ? DIRECTIONS.find((item) => item !== route.direction) : route.direction;
      const school = await r.resolveSchool(models, route.schoolId, session);
      const draft = copyOf(newest);
      if (opposite) {
        const onRoute = { _id: r.ids(newest.stops.map((stop) => stop.stopId)), [direction]: true };
        const usable = new Set((await models.Stop.distinct('_id', onRoute).session(session)).map(String));
        draft.stops = newest.stops.filter((stop) => usable.has(String(stop.stopId))).toReversed();
        draft.schoolTime = usualTime(school, direction);
        draft.calculation = null;
      }
      const copy = await insertRoute(models, { name, direction, school, draft }, actor, session);
      const changes = { direction, copiedFrom: route.code };
      return { audit: { action: 'route.created', target: target(copy), changes }, result: copy._id };
    });
    return get(actor, newId);
  }

  // Approval

  async function readReview(models, route, draft, session = null) {
    const today = now();
    const settings = await readSettings(models);
    const world = await readWorld(models, [route], [draft], { today, settings, session, thorough: true, osrmClient });
    const from = r.day(draft.effectiveFrom);
    const problems = reviewVersion(route, draft, world, later(from, today));
    if (from < today) problems.unshift({ code: 'DATES', message: 'The first day is in the past.' });
    return { world, from, problems, fingerprint: fingerprint(route, draft, world) };
  }

  async function check(actor, id) {
    const route = (await r.load(actor.models.Route, id, 'route')).toObject();
    assertRouteOf(actor, route);
    const draft = await findDraft(actor.models, route._id, null).lean();
    if (!draft) throw noDraft();
    const { problems, fingerprint: seen } = await readReview(actor.models, route, draft);
    return { problems, fingerprint: seen, version: draft.__v };
  }

  /**
   * Approves a draft. Route, bus, driver and locations are locked first and then judged again, so two
   * publications for the same bus or driver cannot both succeed, even from two servers.
   */
  async function publish(actor, id, { version, fingerprint: seen }, request) {
    await r.transact(actor, request, async (session, models) => {
      const route = await lockRoute(models, id, session);
      assertRouteOf(actor, route);
      assertEditable(route);
      const draft = await findDraft(models, route._id, session);
      if (!draft) throw noDraft();
      r.assertVersion(draft, version);
      return { audit: await publishLocked(models, session, actor, route, draft, seen) };
    });
    onChange();
    return get(actor, id);
  }

  /**
   * The approval itself, inside a transaction that has locked the route. Bus, driver and locations are locked
   * too and everything is judged again. "seen" is the fingerprint the person checked; null when the caller has
   * just made the draft itself in this transaction.
   */
  async function publishLocked(models, session, actor, route, draft, seen) {
    const lock = [{ $inc: { guard: 1 } }, { session, timestamps: false }];
    await models.Bus.updateOne({ _id: draft.busId }, ...lock);
    await models.Driver.updateOne({ _id: draft.driverId }, ...lock);
    await models.Stop.updateMany({ _id: r.ids(draft.stops.map((stop) => stop.stopId)) }, ...lock);

    const review = await readReview(models, route.toObject(), draft.toObject(), session);
    if (review.problems.length > 0)
      throw new AppError(409, 'ROUTE_NOT_READY', 'This route cannot be published yet.', {
        details: review.problems.map(({ code, message }) => ({ field: code, message })),
      });
    if (seen !== null && review.fingerprint !== seen)
      throw new AppError(409, 'STALE', 'Something about this route has changed since you checked it. Check it again.');

    // The new version takes over on its first day. Periods that have not begun by then are replaced.
    const affected = [...route.periods.map((period) => period.busId), draft.busId];
    const earlier = route.periods.filter((period) => periodRange(period).from < review.from);
    for (const period of earlier) if (periodRange(period).to >= review.from) period.to = yesterday(review.from);
    const previous = earlier.at(-1)?.number ?? null;
    const bus = review.world.buses.get(String(draft.busId));
    const students = seatsOn(review.world, route, review.from);
    route.periods = [...earlier, toPeriod(draft.toObject())];
    route.status = 'published';
    await route.save({ session });
    draft.set({
      ...{ status: 'published', publishedAt: new Date(), publishedById: actor.id, publishedByName: actor.name },
      approved: { students, capacity: bus.capacity },
    });
    await draft.save({ session });
    await saveBusLoads(models, affected, now(), session);
    const changes = { number: draft.number, previous, from: review.from, bus: bus.code };
    return { action: 'route.published', target: target(route), changes, reason: draft.reason || undefined };
  }

  /**
   * For an approved optimisation, inside the caller's transaction: a new version of a route with the given
   * stops from a day on, approved at once. Calculated before, as for a person's draft. The versions before stay.
   */
  async function replaceInSession(models, session, actor, { routeId, stops, calculation, from, reason, bufferPercent }) {
    const route = await lockRoute(models, routeId, session);
    assertEditable(route);
    const previous = await models.RouteVersion.findOne({ routeId: route._id, status: 'published' })
      .sort({ number: -1 })
      .session(session)
      .lean();
    const fields = {
      ...copyOf(previous),
      // The buffer the calculation was made with, when the optimisation planned with another one (trafficProfile.js).
      ...(bufferPercent !== undefined && { bufferPercent }),
      ...{ stops: await resolveStops(models, route, stops, session), calculation },
      ...{ effectiveFrom: r.toDate(from), effectiveTo: null, reason, basedOn: previous.number },
    };
    const draft = await startDraft(models, route, fields, actor, session);
    const saved = { action: 'route.draft_saved', target: target(route), changes: { number: draft.number }, reason };
    const published = await publishLocked(models, session, actor, route, draft, null);
    return { routeId: route._id, versionId: draft._id, number: draft.number, audit: [saved, published] };
  }

  /** For an approved optimisation: a new route for a bus that had none in this direction, approved at once. */
  async function createInSession(models, session, actor, fields) {
    const { school, name, direction, busId, driverId, stops, calculation, from, reason } = fields;
    const bufferPercent = fields.bufferPercent ?? (await readSettings(models)).defaultBufferPercent;
    const draft = {
      ...{ busId, driverId, stops: [], calculation: null, bufferPercent, reason },
      ...{ schoolTime: usualTime(school, direction), operatingDays: school.operatingDays },
    };
    const created = await insertRoute(models, { name, direction, school, draft }, actor, session);
    const route = await lockRoute(models, created._id, session);
    const first = await findDraft(models, route._id, session);
    first.set({ stops: await resolveStops(models, route, stops, session), calculation, effectiveFrom: r.toDate(from) });
    await first.save({ session });
    const made = { action: 'route.created', target: target(route), changes: { direction, by: 'optimisation' }, reason };
    const published = await publishLocked(models, session, actor, route, first, null);
    return { routeId: route._id, versionId: first._id, number: first.number, audit: [made, published] };
  }

  /**
   * For an approved optimisation: a route whose students all moved stops running from a day on. Its versions and
   * the days before stay as they were; trips of earlier days are not touched.
   */
  async function endInSession(models, session, actor, { routeId, from, reason }) {
    const route = await lockRoute(models, routeId, session);
    // Seats moved by the caller end the day before; any other seat would be left on a route that does not run.
    const seats = await models.SeatAllocation.countDocuments({ routeId: route._id, ...currentOrLater(from) }).session(session);
    if (seats > 0)
      throw new AppError(
        409,
        'ROUTE_IN_USE',
        `${seats} students have seats on ${route.name} from that day and are not part of the change. Move or cancel them first.`,
      );
    const before = route.periods.length;
    route.periods = route.periods
      .filter((period) => r.day(period.from) < from)
      .map((period) => (endOf(period.to) >= from ? { ...period.toObject(), to: yesterday(from) } : period));
    await route.save({ session });
    await saveBusLoads(
      models,
      route.periods.map((period) => period.busId),
      now(),
      session,
    );
    const changes = { lastDay: r.addDays(from, -1), periodsBefore: before };
    return { action: 'route.ended', target: target(route), changes, reason };
  }

  /** The time the school expects buses in a direction, for a new route. */
  const schoolTimeOf = (school, direction) => usualTime(school, direction);

  /** Publishing is not in this list: it has its own way, because it needs a review. */
  const NEXT = { draft: ['archived'], published: ['inactive'], inactive: ['archived'], archived: [] };

  /** Takes a route out of service, or archives it. */
  async function setStatus(actor, id, { version, status, reason }, request) {
    await r.transact(actor, request, async (session, models) => {
      const route = await lockRoute(models, id, session);
      assertRouteOf(actor, route);
      r.assertVersion(route, version);
      const from = route.status;
      if (!NEXT[from].includes(status))
        throw new AppError(409, 'WRONG_ORDER', `A route that is ${from} cannot become ${status}.`);
      const today = now();
      const buses = route.periods.map((period) => period.busId);
      if (status === 'inactive') {
        const inUse = { routeId: route._id, ...currentOrLater(today) };
        const seats = await models.SeatAllocation.countDocuments(inUse).session(session);
        if (seats > 0)
          throw new AppError(409, 'ROUTE_IN_USE', `${seats} students have seats on this route. Move or cancel them first.`);
        route.periods = route.periods.filter((period) => periodRange(period).from < today);
        for (const period of route.periods) if (periodRange(period).to >= today) period.to = yesterday(today);
      }
      route.status = status;
      await route.save({ session });
      await saveBusLoads(models, buses, today, session);
      const action = status === 'inactive' ? 'route.deactivated' : 'route.archived';
      return { audit: { action, target: target(route), changes: { status: { from, to: status } }, reason } };
    });
    onChange();
    return get(actor, id);
  }

  // Timetables

  /** What runs on one day, and why something does not. */
  async function schedule(actor, { date = now(), schoolId }) {
    const { models } = actor;
    const activeCity = r.activeCityOf(actor, city);
    const schools = await models.School.find({
      ...r.schoolScope(actor, '_id'),
      ...(schoolId && { _id: r.mayHandle(actor, schoolId) ? schoolId : r.ids([]) }),
      ...(activeCity?.key && { city: activeCity.key }),
      status: 'active',
    }).lean();
    const schoolOf = new Map(schools.map((school) => [String(school._id), school]));
    const routes = await models.Route.find({ schoolId: r.ids(schools.map((school) => school._id)), status: 'published' }).lean();
    const inForce = routes.filter((route) => periodOn(route, date));
    const versions = await models.RouteVersion.find({
      _id: r.ids(inForce.map((route) => periodOn(route, date).versionId)),
    })
      .select('-calculation.geometry')
      .lean();
    const settings = await readSettings(models);
    const world = await readWorld(models, inForce, versions, { today: date, settings, osrmClient });
    const versionOf = new Map(versions.map((version) => [String(version.routeId), version]));
    const items = inForce.map((route) => {
      const period = periodOn(route, date);
      const version = versionOf.get(String(route._id));
      const { bus, driver, stops } = toVersion(version, route, world);
      const reason = whyNotRunning(period, schoolOf.get(String(route.schoolId)), date);
      return {
        ...{ routeId: String(route._id), code: route.code, name: route.name, direction: route.direction },
        ...{ number: period.number, bus, driver, start: period.start, end: period.end, operatingDays: period.days },
        ...{ runs: !reason, reason, students: seatsOn(world, route, date) },
        problems: reason ? [] : reviewVersion(route, version, world, date).map((problem) => problem.message),
        stops: stops.map(({ id, name, arrival }) => ({ id, name, arrival })),
      };
    });
    return {
      date,
      holidays: schools.flatMap((school) =>
        school.holidays
          .filter((holiday) => r.day(holiday.date) === date)
          .map((holiday) => ({ school: school.name, name: holiday.name })),
      ),
      items: items.sort((a, b) => a.start - b.start),
    };
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'routes.csv',
    text: toCsv(
      [
        ['Route ID', (route) => route.code],
        ['Name', (route) => route.name],
        ['Direction', (route) => route.direction],
        ['Status', (route) => route.status],
        ['Version', (route) => route.number],
        ['Bus', (route) => route.bus?.name],
        ['Driver', (route) => route.driver?.name],
        ['Start', (route) => (route.start === null ? null : clock(route.start))],
        ['End', (route) => (route.end === null ? null : clock(route.end))],
        ['Locations', (route) => route.stops],
        ['Road distance (km)', (route) => (route.distanceMeters === null ? null : route.distanceMeters / 1000)],
        ['Students', (route) => route.students],
        ['Seats', (route) => route.seats],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return {
    ...{ list, published, get, getVersion, compare, listVersions, usableStops, preview, create, rename, saveDraft },
    ...{ calculateDraft, discardDraft, restore, duplicate, check, publish, setStatus, schedule, exportCsv },
    ...{ replaceInSession, createInSession, endInSession, schoolTimeOf },
    calculate: (plan) => calculateRoute(osrmClient, plan),
    changed: () => onChange(),
  };
}
