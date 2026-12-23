import { AppError } from '../utils/errors.js';
import * as r from './records.js';

const target = (school) => ({ type: 'school', id: school._id, name: school.name });
const fieldsOf = ({ location, holidays, operatingDays, ...rest }) => ({
  ...rest,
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
});

export function createSchoolService({ city }) {
  async function list(actor) {
    const activeCity = r.activeCityOf(actor, city);
    const filter = activeCity?.key ? { city: activeCity.key } : {};
    const schools = await actor.models.School.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
    return { items: schools.map(toSchool) };
  }

  async function get(actor, id) {
    const { School, Student, Stop, Bus } = actor.models;
    const school = await r.load(School, id, 'school');
    const activeCity = r.activeCityOf(actor, city);
    if (activeCity?.key && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This school was not found.');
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
    const activeCity = r.activeCityOf(actor, city);
    const id = await r.transact(actor, request, async (session, models) => {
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
    return get(actor, id);
  }

  return { list, get, create, update };
}
