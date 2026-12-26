import { AppError } from '../utils/errors.js';
import * as r from './records.js';
import { forgetSafety, SAFETY_DEFAULTS } from './schoolSafety.js';
import { forbidden } from './accessService.js';

const target = (school) => ({ type: 'school', id: school._id, name: school.name });
const fieldsOf = ({ location, holidays, operatingDays, responders, officials, ...rest }) => ({
  ...rest,
  ...(responders && { responders: responders.map(r.toId) }),
  ...(officials && { officials: officials.map(r.toId) }),
  ...(location && { location: r.toPoint(location) }),
  ...(operatingDays && { operatingDays: [...new Set(operatingDays)].sort() }),
  ...(holidays && {
    holidays: holidays.map(({ date, name }) => ({ date: r.toDate(date), name })).sort((a, b) => a.date - b.date),
  }),
});

const toSchool = (school) => ({
  id: String(school._id),
  version: school.__v,
  code: school.code,
  name: school.name,
  address: school.address,
  city: school.city,
  phone: school.phone,
  transportPhone: school.transportPhone ?? '',
  email: school.email,
  location: school.location.coordinates,
  timeZone: school.timeZone,
  openingTime: school.openingTime,
  closingTime: school.closingTime,
  morningArrival: school.morningArrival,
  eveningDeparture: school.eveningDeparture,
  operatingDays: school.operatingDays,
  holidays: school.holidays.map((holiday) => ({ date: r.day(holiday.date), name: holiday.name })),
  classes: school.classes,
  sections: school.sections,
  status: school.status,
  safety: {
    ...{ ...SAFETY_DEFAULTS, emergencySteps: '' },
    // A loaded school's safety is a sub-document: its fields are read from toObject(), not from the document's own
    // properties, which are Mongoose's (found 26 December: the stored thresholds were never shown, and saving the
    // form put the defaults back).
    ...Object.fromEntries(
      Object.entries(school.safety?.toObject?.() ?? school.safety ?? {}).filter(([, value]) => value !== undefined),
    ),
  },
  responders: (school.responders ?? []).map(String),
  officials: (school.officials ?? []).map(String),
});

/**
 * Responders and officials must be active office users: a parent or a driver cannot receive office alerts. Only
 * people being added are checked: someone already chosen who has left keeps no alerts (they are inactive), and
 * must not block every other change of the school. The office sees them in the list and can remove them.
 */
async function checkPeople(models, { responders = [], officials = [] }, session, school = null) {
  const already = new Set([...(school?.responders ?? []), ...(school?.officials ?? [])].map(String));
  const added = (list) => list.map(String).filter((value) => !already.has(value));
  responders = added(responders);
  officials = added(officials);
  const wanted = [...new Set([...responders, ...officials])];
  if (wanted.length === 0) return;
  const roles = await models.Role.find({ portal: 'admin' }, { key: 1 }).session(session).lean();
  const found = await models.User.find(
    { _id: r.ids(wanted.map(r.toId)), status: 'active', role: r.ids(roles.map((role) => role.key)) },
    { _id: 1, schoolIds: 1 },
  )
    .session(session)
    .lean();
  // Someone assigned only to other schools may not receive this school's child safety alerts.
  const forThisSchool = (user) =>
    !(user.schoolIds ?? []).length || (school && user.schoolIds.some((other) => String(other) === String(school._id)));
  const ok = new Set(found.filter(forThisSchool).map((user) => String(user._id)));
  const field = responders.some((value) => !ok.has(String(value))) ? 'responders' : 'officials';
  if (wanted.some((value) => !ok.has(value)))
    throw new AppError(400, 'NOT_OFFICE_USER', 'Responders and officials must be active office users of this school.', {
      details: [{ field, message: 'must be an active office user who is not assigned only to other schools' }],
    });
}

export function createSchoolService({ city }) {
  async function list(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const filter = activeCity?.key ? { city: activeCity.key } : {};
    // An office user assigned to schools sees only those (DR-09).
    const allowed = r.officeSchools(actor);
    if (allowed) filter._id = r.ids(allowed.map(r.toId));
    const schools = await actor.models.School.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
    return { items: schools.map(toSchool) };
  }

  async function get(actor, id) {
    const { School, Student, Stop, Bus } = actor.models;
    const school = await r.load(School, id, 'school');
    const activeCity = r.activeCityOf(actor, city);
    if (activeCity?.key && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This school was not found.');
    r.assertMayHandle(actor, school._id, 'This school was not found.');
    const of = { schoolId: school._id };
    const [students, stops, buses] = await Promise.all([
      Student.countDocuments({ ...of, status: 'active' }),
      Stop.countDocuments({ ...of, status: 'active' }),
      Bus.countDocuments({ ...of, state: r.not('inactive') }),
    ]);
    return { ...toSchool(school), resources: { students, stops, buses } };
  }

  function check(school) {
    const wrong = (field, message) => {
      throw new AppError(400, 'WRONG_TIMES', `${message}.`, { details: [{ field, message: 'does not fit the other times' }] });
    };
    if (school.openingTime >= school.closingTime) wrong('closingTime', 'The school must open before it closes');
    if (school.morningArrival >= school.closingTime) wrong('morningArrival', 'Buses must arrive before the school closes');
    if (school.eveningDeparture <= school.morningArrival) wrong('eveningDeparture', 'Buses must leave after they arrive');
    const days = school.holidays.map((holiday) => r.day(holiday.date));
    if (new Set(days).size !== days.length) wrong('holidays', 'A holiday is listed twice');
  }

  async function create(actor, input, request) {
    // A new school is not among an assigned user's schools: such a user could never see it.
    if (r.officeSchools(actor)) throw forbidden('Only a user who works for the whole city can register a school.');
    const activeCity = r.activeCityOf(actor, city);
    const id = await r.transact(actor, request, async (session, models) => {
      await checkPeople(models, input, session);
      const school = new models.School(fieldsOf({ city: activeCity.key, timeZone: activeCity.timeZone, ...input }));
      check(school);
      await school.save({ session });
      return { audit: { action: 'school.created', target: target(school) }, result: school._id };
    });
    return get(actor, id);
  }

  async function update(actor, id, { version, ...input }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const school = await r.load(models.School, id, 'school', session);
      if (activeCity?.key && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This school was not found.');
      r.assertVersion(school, version);
      r.assertMayHandle(actor, school._id, 'This school was not found.');
      await checkPeople(models, input, session, school);
      // Safety settings that are left out stay as they are.
      if (input.safety) input = { ...input, safety: { ...(school.safety?.toObject?.() ?? {}), ...input.safety } };
      const changed = r.apply(school, fieldsOf(input));
      check(school);
      if (
        input.status === 'inactive' &&
        (await models.Student.exists({ schoolId: school._id, status: 'active' }).session(session))
      )
        throw new AppError(409, 'SCHOOL_IN_USE', 'This school still has active students.');
      // A class that students are in cannot disappear from the list.
      for (const [list, field] of [
        ['classes', 'class'],
        ['sections', 'section'],
      ]) {
        const used = await models.Student.distinct(field, { schoolId: school._id, status: 'active' }).session(session);
        const lost = changed.includes(list) ? used.filter((value) => !school[list].includes(value)) : [];
        if (lost.length > 0) throw new AppError(409, 'CLASS_IN_USE', `Students are still in: ${lost.join(', ')}.`);
      }
      await school.save({ session });
      return { audit: { action: 'school.updated', target: target(school), changes: { fields: changed } } };
    });
    forgetSafety(id);
    return get(actor, id);
  }

  return { list, get, create, update };
}
