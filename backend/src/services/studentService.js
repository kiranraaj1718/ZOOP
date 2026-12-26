import { toCsv } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';
import { studentForActor } from './accessService.js';
import * as r from './records.js';
import { currentOrLater } from './seatRules.js';

const DIRECTIONS = ['morning', 'evening'];
const target = (student) => ({ type: 'student', id: student._id, name: student.name });

/**
 * What a student still needs before a seat can be allocated (Phase 4):
 * none = no transport wanted, stop_missing = a stop is missing, ready = everything is known.
 */
export function transportStatus(student) {
  const wanted = DIRECTIONS.filter((direction) => student[direction]?.enabled);
  if (wanted.length === 0) return 'none';
  return wanted.every((direction) => student[direction].stopId) ? 'ready' : 'stop_missing';
}
const missingIn = (direction) => ({ [`${direction}.enabled`]: true, [`${direction}.stopId`]: null });
const WANTED = { $or: [{ 'morning.enabled': true }, { 'evening.enabled': true }] };
const MISSING = { $or: DIRECTIONS.map(missingIn) };
export const TRANSPORT_FILTER = {
  none: { 'morning.enabled': { $ne: true }, 'evening.enabled': { $ne: true } },
  wanted: WANTED,
  stop_missing: MISSING,
  ready: { $and: [WANTED, { $nor: DIRECTIONS.map(missingIn) }] },
};

const JOIN_STOPS = [...r.lookup('stops', 'morning.stopId', 'morningStop'), ...r.lookup('stops', 'evening.stopId', 'eveningStop')];
const brief = (stop) => (stop ? { id: String(stop._id), code: stop.code, name: stop.name } : null);

export const toStudent = (student) => ({
  id: String(student._id),
  version: student.__v,
  studentCode: student.studentCode,
  admissionNumber: student.admissionNumber ?? null,
  name: student.name,
  class: student.class,
  section: student.section,
  status: student.status,
  transport: transportStatus(student),
  morning: { enabled: student.morning?.enabled ?? false, stop: brief(student.morningStop) },
  evening: { enabled: student.evening?.enabled ?? false, stop: brief(student.eveningStop) },
});

/** Students with their stops, in the order of the given IDs. Also used for the children of a parent. */
export async function studentsById(models, studentIds) {
  const found = await models.Student.aggregate([{ $match: { _id: { $in: studentIds } } }, ...JOIN_STOPS]);
  const byId = new Map(found.map((student) => [String(student._id), student]));
  return studentIds.map((id) => byId.get(String(id))).filter(Boolean);
}

/** Checks the stops and makes a simultaneous deactivation of one of them wait. */
export async function assertStops(models, school, wanted, session) {
  const all = [...new Set(DIRECTIONS.flatMap((direction) => wanted[direction] ?? []))];
  if (all.length === 0) return;
  await models.Stop.updateMany({ _id: r.ids(all) }, { $inc: { guard: 1 } }, { session });
  const stops = await models.Stop.find({ _id: r.ids(all), status: 'active', schoolId: school._id })
    .session(session)
    .lean();
  const byId = new Map(stops.map((stop) => [String(stop._id), stop]));
  for (const direction of DIRECTIONS) {
    if ((wanted[direction] ?? []).some((id) => !byId.get(id)?.[direction])) {
      const message = `The ${direction} stop does not exist, is inactive or is not used in the ${direction}.`;
      throw new AppError(400, 'WRONG_STOP', message, { details: [{ field: `${direction}.stopId`, message: 'cannot be used' }] });
    }
  }
}

export function assertClass(school, { class: className, section }) {
  const wrong = (field, message) => {
    throw new AppError(400, 'WRONG_CLASS', `${message}.`, { details: [{ field, message: 'does not exist at this school' }] });
  };
  if (className !== undefined && !school.classes.includes(className)) wrong('class', `${school.name} has no class ${className}`);
  if (section !== undefined && !school.sections.includes(section)) wrong('section', `${school.name} has no section ${section}`);
}

/**
 * A seat belongs to a location. The student record cannot drift away from it unnoticed: the seat has to be
 * changed or cancelled first, which also keeps the history right.
 */
async function assertSeatsFit(models, students, today, session) {
  const seats = await models.SeatAllocation.find({
    studentId: r.ids(students.map((student) => student._id)),
    ...currentOrLater(today),
  })
    .session(session)
    .lean();
  const byId = new Map(students.map((student) => [String(student._id), student]));
  for (const { studentId, direction, stopId } of seats) {
    const student = byId.get(String(studentId));
    const isKept =
      student.status === 'active' && student[direction].enabled && String(student[direction].stopId) === String(stopId);
    if (!isKept && (student.isModified(direction) || student.isModified('status')))
      throw new AppError(
        409,
        'SEAT_ALLOCATED',
        `${student.name} has a seat in the ${direction}. Change or cancel the seat first.`,
      );
  }
}

const stopIds = (fields) =>
  Object.fromEntries(DIRECTIONS.map((direction) => [direction, fields[direction]?.stopId ? [fields[direction].stopId] : []]));

export function createStudentService({ city }) {
  async function list(actor, { search, schoolId, class: className, section, status, transport, stopId, ...paging }) {
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = schoolId
      ? await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor)
      : activeCity?.key
        ? { schoolId: r.ids([...(await r.schoolIdsOfCity(actor.models, activeCity.key, actor)), null]) }
        : {};
    const conditions = [
      r.searchIn(search, ['name', 'studentCode', 'admissionNumber']),
      schoolFilter,
      className && { class: className },
      section && { section },
      status && { status },
      transport && TRANSPORT_FILTER[transport],
      stopId && { $or: [{ 'morning.stopId': r.toId(stopId) }, { 'evening.stopId': r.toId(stopId) }] },
    ].filter(Boolean);
    const result = await r.listPage(actor.models.Student, { match: { $and: conditions }, ...paging });
    // Stops are added after paging, so they are looked up for one page only.
    const items = await studentsById(
      actor.models,
      result.items.map((student) => student._id),
    );
    return { ...result, items: items.map(toStudent) };
  }

  async function get(actor, id) {
    const { Parent, User } = actor.models;
    const found = await studentForActor(actor, id);
    const activeCity = r.activeCityOf(actor, city);
    if (actor.permissions.has('students.read') && activeCity?.key && found.schoolId) {
      const school = await actor.models.School.findById(found.schoolId, { city: 1 }).lean();
      if (school && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This student was not found.');
    }
    if (actor.permissions.has('students.read')) r.assertMayHandle(actor, found.schoolId, 'This student was not found.');
    const [student] = await studentsById(actor.models, [found._id]);
    const assistance = student.assistance ?? '';
    // A parent does not see who else is linked to the child, nor the notes of the office.
    if (!actor.permissions.has('students.read')) return { ...toStudent(student), assistance, notes: null, guardians: null };
    const parents = await Parent.find({ 'children.studentId': student._id }).lean();
    const accounts = await User.find({ _id: r.ids(parents.map((parent) => parent.userId)) }).lean();
    const byId = new Map(accounts.map((user) => [String(user._id), user]));
    const seesContacts = actor.permissions.has('users.read');
    return {
      ...toStudent(student),
      assistance,
      notes: actor.permissions.has('students.manage') ? (student.notes ?? '') : null,
      guardians: parents.map((parent) => {
        const user = byId.get(String(parent.userId));
        return {
          id: String(parent.userId),
          name: user?.name ?? '',
          phone: seesContacts ? (user?.phone ?? null) : null,
          relationship: parent.children.find((child) => String(child.studentId) === String(student._id)).relationship,
        };
      }),
    };
  }

  async function create(actor, { schoolId, studentCode, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    const id = await r.transact(actor, request, async (session, models) => {
      const school = await r.resolveSchool(models, schoolId, session, activeCity?.key, actor);
      assertClass(school, fields);
      await assertStops(models, school, stopIds(fields), session);
      const code = studentCode ?? (await r.nextCodes(models, 'STU', models.Student, 'studentCode', 1, session))[0];
      const [student] = await models.Student.create([{ ...fields, studentCode: code, schoolId: school._id }], { session });
      return { audit: { action: 'student.created', target: target(student) }, result: student._id };
    });
    return get(actor, id);
  }

  async function update(actor, id, { version, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const student = await r.load(models.Student, id, 'student', session);
      r.assertMayHandle(actor, student.schoolId, 'This student was not found.');
      r.assertVersion(student, version);
      const school = await r.resolveSchool(models, student.schoolId, session, activeCity?.key, actor);
      // An old class or stop that is not being changed must not block other changes.
      const changedClass = Object.fromEntries(
        ['class', 'section']
          .filter((name) => fields[name] !== undefined && fields[name] !== student[name])
          .map((name) => [name, fields[name]]),
      );
      assertClass(school, changedClass);
      const from = student.status;
      const changed = r.apply(student, fields);
      const returns = from === 'inactive' && student.status === 'active';
      const newStops = DIRECTIONS.filter((direction) => student[direction].stopId && (returns || student.isModified(direction)));
      await assertStops(
        models,
        school,
        Object.fromEntries(newStops.map((direction) => [direction, [String(student[direction].stopId)]])),
        session,
      );
      await assertSeatsFit(models, [student], r.today(city.timeZone), session);
      await student.save({ session });
      const action = from === student.status ? 'student.updated' : returns ? 'student.reactivated' : 'student.deactivated';
      return { audit: { action, target: target(student), changes: { fields: changed } } };
    });
    return get(actor, id);
  }

  /** One change for many students. Either all of them change or none. */
  async function updateMany(actor, { ids, ...change }, request) {
    const activeCity = r.activeCityOf(actor, city);
    return r.transact(actor, request, async (session, models) => {
      const unique = [...new Set(ids)];
      const students = await models.Student.find({ _id: r.ids(unique) }).session(session);
      if (students.length !== unique.length)
        throw new AppError(400, 'UNKNOWN_STUDENT', 'One of the students does not exist. Reload the list.');
      const schools = [...new Set(students.map((student) => String(student.schoolId)))];
      if (activeCity?.key) {
        for (const schoolId of schools) await r.assertSchoolInCity(models, schoolId, activeCity.key, session, actor);
      }
      const { action, direction, stopId, enabled, status } = change;
      if (action === 'stop') {
        if (schools.length > 1) throw new AppError(400, 'DIFFERENT_SCHOOLS', 'Choose students of one school only.');
        await assertStops(models, await r.resolveSchool(models, schools[0], session), { [direction]: [stopId] }, session);
      }
      const set = {
        stop: { [`${direction}.stopId`]: stopId, [`${direction}.enabled`]: true },
        transport: { [`${direction}.enabled`]: enabled },
        status: { status },
      }[action];
      for (const student of students) student.set(set);
      const changed = students.filter((student) => student.isModified());
      // Students who travel again need a stop that is still in use.
      for (const schoolId of schools) {
        const wanted = {};
        for (const side of DIRECTIONS)
          wanted[side] = [
            ...new Set(
              changed
                .filter(
                  (student) =>
                    String(student.schoolId) === schoolId &&
                    student.status === 'active' &&
                    student[side].enabled &&
                    student[side].stopId,
                )
                .map((student) => String(student[side].stopId)),
            ),
          ];
        if (changed.length > 0) await assertStops(models, { _id: schoolId }, wanted, session);
      }
      await assertSeatsFit(models, changed, r.today(city.timeZone), session);
      const operations = changed.map((student) => ({
        updateOne: { filter: { _id: student._id, __v: student.__v }, update: { $set: set, $inc: { __v: 1 } } },
      }));
      if (operations.length > 0) {
        const { matchedCount } = await models.Student.bulkWrite(operations, { session });
        if (matchedCount !== operations.length)
          throw new AppError(409, 'CONFLICT', 'A student was changed at the same time. Please try again.');
      }
      const entry = {
        action: 'student.bulk_changed',
        target: { type: 'student', id: 'many', name: `${changed.length} students` },
        changes: { ...change, count: changed.length, students: changed.map((student) => student.studentCode) },
      };
      return { audit: changed.length > 0 && entry, result: { changed: changed.length } };
    });
  }

  async function exportCsv(actor, query) {
    const { items } = await list(actor, { ...query, all: true });
    const yesNo = (value) => (value ? 'yes' : 'no');
    return {
      fileName: 'students.csv',
      text: toCsv(
        [
          ['Student ID', (student) => student.studentCode],
          ['Admission number', (student) => student.admissionNumber],
          ['Name', (student) => student.name],
          ['Class', (student) => student.class],
          ['Section', (student) => student.section],
          ['Status', (student) => student.status],
          ['Morning transport', (student) => yesNo(student.morning.enabled)],
          ['Morning stop', (student) => student.morning.stop?.code],
          ['Evening transport', (student) => yesNo(student.evening.enabled)],
          ['Evening stop', (student) => student.evening.stop?.code],
        ],
        items,
      ),
    };
  }

  return { list, get, create, update, updateMany, exportCsv };
}
