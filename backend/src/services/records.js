import mongoose from 'mongoose';
import { SUPER_ADMIN } from '../config/permissions.js';
import { AppError, notFound } from '../utils/errors.js';
import { recordAudit } from './auditService.js';

const { trusted, Types } = mongoose;
const EXPORT_LIMIT = 10_000;

export const toId = (value) => new Types.ObjectId(String(value));
export const ids = (values) => trusted({ $in: values });
/** Text typed by a user, as a search pattern in which no character has a special meaning. */
export const contains = (text) => trusted({ $regex: RegExp.escape(text), $options: 'i' });
export const searchIn = (text, fields) => (text ? { $or: fields.map((field) => ({ [field]: contains(text) })) } : {});

export const day = (date) => date?.toISOString().slice(0, 10) ?? null;
/** Calendar days are stored as midnight UTC, so they never shift with the time zone. */
export const toDate = (text) => (text ? new Date(`${text}T00:00:00Z`) : null);
export const today = (timeZone) => new Date().toLocaleDateString('sv-SE', { timeZone });
export const addDays = (text, days) => day(new Date(Date.parse(text) + days * 86_400_000));

/**
 * One page of a list. "join" adds data of other collections before filtering and sorting. The database does
 * all of it, so only one page travels. Numbers inside text sort as numbers: class 9 comes before class 10.
 */
export async function listPage(Model, { match = {}, join = [], matchJoined, sort, page, limit, all = false }) {
  const descending = sort.startsWith('-');
  const field = descending ? sort.slice(1) : sort;
  const paging = all ? [{ $limit: EXPORT_LIMIT }] : [{ $skip: (page - 1) * limit }, { $limit: limit }];
  const [result] = await Model.aggregate([
    { $match: match },
    ...join,
    ...(matchJoined ? [{ $match: matchJoined }] : []),
    { $sort: { [field]: descending ? -1 : 1, _id: 1 } },
    { $facet: { items: paging, total: [{ $count: 'count' }] } },
  ]).collation({ locale: 'en', numericOrdering: true, strength: 2 });
  return { items: result.items, total: result.total[0]?.count ?? 0, page, limit };
}

/** Limits a list to one school, if one was chosen. */
export const ofSchool = (schoolId) => (schoolId ? { schoolId: toId(schoolId) } : {});

/** Active city for a request: admin city header when set, otherwise the platform's default city. */
export const activeCityOf = (actor, fallback) => actor?.city ?? fallback;

/*
 * School-level access of office users (DR-09, 25 Dec 2026). An office user assigned to schools (User.schoolIds) reads
 * and changes only the records of those schools; one without assigned schools works for the whole active city, as
 * the office of a single transport operator; Super Admin sees everything. The same rule already applied to safety
 * incidents (safetyService.mayHandleSchool). Records of another school answer "not found", like those of another
 * city, so nobody can test which ones exist. Drivers, parents and students keep their own rules ("own" records).
 */

/** The schools an office user is limited to, as strings, or null when the whole city is theirs. */
export function officeSchools(actor) {
  if (!actor?.role || actor.role.key === SUPER_ADMIN || actor.role.portal !== 'admin') return null;
  const assigned = actor.user?.schoolIds ?? [];
  return assigned.length > 0 ? assigned.map(String) : null;
}

/**
 * The schools each driver and attendant works for: those of the buses they are assigned to and, for drivers, of the
 * routes they drive (route periods). Keys are driver or attendant IDs as strings; values are sets of school IDs.
 */
export async function crewSchools(models, session = null) {
  const [buses, routes] = await Promise.all([
    models.Bus.find({}, { schoolId: 1, driverId: 1, attendantId: 1 }).session(session).lean(),
    models.Route.find({ status: not('archived') }, { schoolId: 1, 'periods.driverId': 1 })
      .session(session)
      .lean(),
  ]);
  const drivers = new Map();
  const attendants = new Map();
  const link = (map, id, schoolId) => {
    if (!id || !schoolId) return;
    if (!map.has(String(id))) map.set(String(id), new Set());
    map.get(String(id)).add(String(schoolId));
  };
  for (const bus of buses) {
    link(drivers, bus.driverId, bus.schoolId);
    link(attendants, bus.attendantId, bus.schoolId);
  }
  for (const route of routes) for (const period of route.periods ?? []) link(drivers, period.driverId, route.schoolId);
  return { drivers, attendants };
}

/** A filter on the given field for lists: nothing for unlimited users, the assigned schools otherwise (DR-09). */
export function schoolScope(actor, field = 'schoolId') {
  const allowed = officeSchools(actor);
  return allowed ? { [field]: ids(allowed.map(toId)) } : {};
}

/** Whether the actor may handle records of this school. A record of no school is for unlimited users only. */
export function mayHandle(actor, schoolId) {
  const allowed = officeSchools(actor);
  return !allowed || (schoolId !== null && schoolId !== undefined && allowed.includes(String(schoolId)));
}

/** Refuses a record of a school the actor is not assigned to, with the record's own "not found" message. */
export function assertMayHandle(actor, schoolId, message = 'This address does not exist.') {
  if (!mayHandle(actor, schoolId)) throw notFound(message);
}

/** IDs of all schools belonging to a city; with an actor, only those the actor may handle. */
export async function schoolIdsOfCity(models, cityKey, actor = null) {
  const found = await models.School.distinct('_id', { city: cityKey });
  const allowed = officeSchools(actor);
  return allowed ? found.filter((id) => allowed.includes(String(id))) : found;
}

/**
 * Limits a query to the active city (and optional schoolId), and to the actor's schools when given. If a requested
 * schoolId belongs to another city, or to a school the actor is not assigned to, matches nothing instead of leaking
 * other schools' data.
 */
export async function citySchoolFilter(models, cityKey, schoolId, actor = null) {
  const allowed = officeSchools(actor);
  if (schoolId && !mayHandle(actor, schoolId)) return { schoolId: ids([]) };
  if (!schoolId && allowed && !cityKey) return { schoolId: ids(allowed.map(toId)) };
  if (schoolId) {
    if (!cityKey) return ofSchool(schoolId);
    const school = await models.School.findOne({ _id: schoolId }, { city: 1 }).lean();
    if (!school || school.city !== cityKey) return { schoolId: ids([]) };
    return ofSchool(schoolId);
  }
  if (!cityKey) return {};
  return { schoolId: ids(await schoolIdsOfCity(models, cityKey, actor)) };
}

/** City key filter for documents belonging to one school or city when an admin switches cities. */
export async function cityIdsFilter(models, cityKey, schoolId, field = 'schoolId', actor = null) {
  const filter = await citySchoolFilter(models, cityKey, schoolId, actor);
  return filter.schoolId ? { [field]: filter.schoolId } : {};
}

/**
 * Refuses a school that does not exist or belongs to another city (when specified), and, with an actor, a school the
 * actor is not assigned to.
 */
export async function assertSchoolInCity(models, schoolId, cityKey, session = null, actor = null) {
  assertMayHandle(actor, schoolId, 'This school was not found.');
  if (!cityKey) return;
  const school = await models.School.findById(schoolId, { city: 1 }).session(session).lean();
  if (!school) throw notFound('This school was not found.');
  if (school.city !== cityKey) throw new AppError(400, 'CROSS_CITY', 'This school belongs to another city.');
}

/** Adds one related record as "as", or leaves it out. */
export const lookup = (from, localField, as, foreignField = '_id') => [
  { $lookup: { from, localField, foreignField, as } },
  { $unwind: { path: `$${as}`, preserveNullAndEmptyArrays: true } },
];

export async function load(Model, id, name, session = null) {
  const record = await Model.findById(id).session(session);
  if (!record) throw notFound(`This ${name} was not found.`);
  return record;
}

/** A bus with children on board cannot be taken out of use. Call it inside the transaction that changes the bus. */
export async function assertNotOnTrip(models, busId, session) {
  const trip = await models.Trip.findOne({ busId, status: 'in_progress' }, { routeName: 1 }).session(session).lean();
  if (trip)
    throw new AppError(409, 'BUS_ON_TRIP', `This bus is on the road with ${trip.routeName}. Interrupt or end that trip first.`);
}

/** The form was opened with an older version of the record: saving it would undo somebody else's change. */
export function assertVersion(record, version) {
  if (version !== record.__v)
    throw new AppError(409, 'CONFLICT', 'Someone else changed this in the meantime. Reload the page and try again.');
}

/** Sets fields and returns the names of those that really changed. */
export function apply(record, fields) {
  record.set(fields);
  return Object.keys(fields).filter((field) => record.isModified(field));
}

/** Runs a change and its audit entries as one transaction. "work" returns { audit, result }. */
export async function transact(actor, request, work) {
  let outcome;
  await actor.environment.transaction(async (session) => {
    outcome = await work(session, actor.models);
    for (const entry of [outcome.audit].flat().filter(Boolean))
      await recordAudit(actor.models, request, { actor, ...entry }, session);
  });
  return outcome.result;
}

/** The next free codes of a series, such as STU-00001. */
export async function nextCodes(models, prefix, Model, field, amount, session) {
  const codes = [];
  while (codes.length < amount) {
    const missing = amount - codes.length;
    const counter = await models.Setting.findOneAndUpdate(
      { key: `counter.${prefix}` },
      { $inc: { value: missing } },
      { upsert: true, returnDocument: 'after', session },
    ).lean();
    const found = Array.from(
      { length: missing },
      (_, index) => `${prefix}-${String(counter.value - missing + index + 1).padStart(5, '0')}`,
    );
    const taken = new Set(await Model.distinct(field, { [field]: ids(found) }).session(session));
    codes.push(...found.filter((code) => !taken.has(code)));
  }
  return codes;
}

/** There is usually one school per city. Then nobody has to choose it. */
/**
 * The school a new record belongs to: the one given, or the only active one. With an actor, a school the actor is not
 * assigned to counts as unknown (DR-09), and without a school given only the actor's schools are considered.
 */
export async function resolveSchool(models, schoolId, session = null, cityKey = null, actor = null) {
  if (schoolId) {
    const school = await models.School.findOne({ _id: schoolId, status: 'active' }).session(session).lean();
    if (!school || !mayHandle(actor, school._id))
      throw new AppError(400, 'UNKNOWN_SCHOOL', 'This school does not exist or is not active.');
    if (cityKey && school.city !== cityKey) throw new AppError(400, 'CROSS_CITY', 'This school belongs to another city.');
    return school;
  }
  const allowed = officeSchools(actor);
  const filter = { status: 'active', ...(cityKey && { city: cityKey }), ...(allowed && { _id: ids(allowed.map(toId)) }) };
  const schools = await models.School.find(filter).limit(2).session(session).lean();
  if (schools.length === 0) throw new AppError(409, 'NO_SCHOOL', 'Please register the school first.');
  if (schools.length > 1) throw new AppError(400, 'SCHOOL_REQUIRED', 'Please choose a school.');
  return schools[0];
}

export const toPoint = ([longitude, latitude]) => ({ type: 'Point', coordinates: [longitude, latitude] });
export const not = (value) => trusted({ $ne: value });
export const trustedNotNull = trusted({ $ne: null });
export const notIn = (values) => trusted({ $nin: values });
export const atMost = (value) => trusted({ $lte: value });
export const atLeast = (value) => trusted({ $gte: value });
export const exists = trusted({ $exists: true });
