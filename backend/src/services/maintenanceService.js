import { toCsv } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';
import * as r from './records.js';

const JOIN_BUS = r.lookup('buses', 'busId', 'bus');
const target = (bus) => ({ type: 'bus', id: bus._id, name: `${bus.name} (${bus.registrationNumber})` });
/** What can follow what. A finished record stays as it is, because it is history. */
const NEXT = {
  scheduled: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};
const dates = ({ startDate, expectedEnd, completedOn, ...rest }) => ({
  ...rest,
  ...(startDate !== undefined && { startDate: r.toDate(startDate) }),
  ...(expectedEnd !== undefined && { expectedEnd: r.toDate(expectedEnd) }),
  ...(completedOn !== undefined && { completedOn: r.toDate(completedOn) }),
});

export function createMaintenanceService({ city }) {
  const now = () => r.today(city.timeZone);
  const toRecord = (record) => {
    const { bus } = record;
    const [start, end] = [r.day(record.startDate), r.day(record.expectedEnd)];
    const late = (record.status === 'in_progress' && end && end < now()) || (record.status === 'scheduled' && start < now());
    return {
      id: String(record._id),
      version: record.__v,
      bus: { id: String(record.busId), name: bus?.name ?? '', registrationNumber: bus?.registrationNumber ?? '' },
      type: record.type,
      description: record.description,
      startDate: start,
      expectedEnd: end,
      completedOn: r.day(record.completedOn),
      status: record.status,
      late: Boolean(late),
      cost: record.cost,
    };
  };

  async function list(actor, { search, busId, status, type, ...paging }) {
    const activeCity = r.activeCityOf(actor, city);
    let busFilter = busId ? { busId: r.toId(busId) } : {};
    if (activeCity?.key) {
      const schoolIds = await r.schoolIdsOfCity(actor.models, activeCity.key, actor);
      const cityBusIds = await actor.models.Bus.distinct('_id', { schoolId: r.ids(schoolIds) });
      if (busId) {
        busFilter = cityBusIds.some((id) => String(id) === String(busId)) ? { busId: r.toId(busId) } : { busId: r.ids([]) };
      } else {
        busFilter = { busId: r.ids(cityBusIds) };
      }
    }
    const match = { ...busFilter, ...(status && { status }), ...(type && { type }) };
    const matchJoined = search && r.searchIn(search, ['description', 'bus.name', 'bus.registrationNumber', 'bus.code']);
    const result = await r.listPage(actor.models.Maintenance, { match, join: JOIN_BUS, matchJoined, ...paging });
    return { ...result, items: result.items.map(toRecord) };
  }

  async function get(actor, id) {
    const activeCity = r.activeCityOf(actor, city);
    const [record] = await actor.models.Maintenance.aggregate([{ $match: { _id: r.toId(id) } }, ...JOIN_BUS]);
    if (!record) throw new AppError(404, 'NOT_FOUND', 'This maintenance record was not found.');
    if (activeCity?.key && record.bus?.schoolId) {
      const school = await actor.models.School.findById(record.bus.schoolId, { city: 1 }).lean();
      if (school && school.city !== activeCity.key)
        throw new AppError(404, 'NOT_FOUND', 'This maintenance record was not found.');
    }
    r.assertMayHandle(actor, record.bus?.schoolId, 'This maintenance record was not found.');
    return toRecord(record);
  }

  function assertDates({ startDate, expectedEnd, completedOn, status }) {
    const fail = (field, message) => {
      throw new AppError(400, 'WRONG_DATES', `${message}.`, { details: [{ field, message: 'does not fit the other dates' }] });
    };
    if (expectedEnd && expectedEnd < startDate) fail('expectedEnd', 'The expected end is before the start');
    if (completedOn && completedOn < startDate) fail('completedOn', 'The work cannot end before it starts');
    if (completedOn && r.day(completedOn) > now()) fail('completedOn', 'The end date is in the future');
    if (status === 'in_progress' && r.day(startDate) > now())
      fail('startDate', 'Work that has started cannot have a start date in the future');
  }

  /** Keeps the status of the bus in step with its maintenance, inside the same transaction. */
  async function syncBus(models, bus, status, session) {
    const before = bus.state;
    if (status === 'in_progress') {
      if (bus.state === 'inactive') throw new AppError(409, 'BUS_INACTIVE', 'This bus is inactive. Reactivate it first.');
      if (bus.state !== 'maintenance') await r.assertNotOnTrip(models, bus._id, session);
      bus.state = 'maintenance';
    } else if (bus.state === 'maintenance') bus.state = 'available';
    if (bus.state !== before) await bus.save({ session });
  }

  async function create(actor, { busId, ...input }, request) {
    const activeCity = r.activeCityOf(actor, city);
    const id = await r.transact(actor, request, async (session, models) => {
      const bus = await r.load(models.Bus, busId, 'bus', session);
      if (activeCity?.key) await r.assertSchoolInCity(models, bus.schoolId, activeCity.key, session, actor);
      const fields = { ...dates(input), completedOn: input.status === 'completed' ? r.toDate(input.completedOn ?? now()) : null };
      assertDates(fields);
      const [record] = await models.Maintenance.create([{ ...fields, busId }], { session });
      if (fields.status === 'in_progress') await syncBus(models, bus, 'in_progress', session);
      const changes = { type: record.type, status: record.status, record: String(record._id) };
      return { audit: { action: 'maintenance.created', target: target(bus), changes }, result: record._id };
    });
    return get(actor, id);
  }

  async function update(actor, id, { version, ...input }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const record = await r.load(models.Maintenance, id, 'maintenance record', session);
      r.assertVersion(record, version);
      const bus = await r.load(models.Bus, record.busId, 'bus', session);
      if (activeCity?.key) await r.assertSchoolInCity(models, bus.schoolId, activeCity.key, session, actor);
      const from = record.status;
      const to = input.status ?? from;
      if (NEXT[from].length === 0) throw new AppError(409, 'RECORD_CLOSED', 'This record is closed and stays as it is.');
      if (to !== from && !NEXT[from].includes(to))
        throw new AppError(409, 'WRONG_ORDER', 'This status cannot follow the present one.');
      const fields = dates(input);
      if (to === 'completed') fields.completedOn ??= r.toDate(now());
      else fields.completedOn = null;
      const changed = r.apply(record, fields);
      assertDates(record);
      await record.save({ session });
      if (to !== from && (from === 'in_progress' || to === 'in_progress')) await syncBus(models, bus, to, session);
      const changes = { fields: changed, record: String(record._id), ...(to !== from && { status: { from, to } }) };
      return { audit: { action: 'maintenance.updated', target: target(bus), changes } };
    });
    return get(actor, id);
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'maintenance.csv',
    text: toCsv(
      [
        ['Bus', (record) => record.bus.name],
        ['Registration number', (record) => record.bus.registrationNumber],
        ['Type', (record) => record.type],
        ['Description', (record) => record.description],
        ['Status', (record) => record.status],
        ['Start', (record) => record.startDate],
        ['Expected end', (record) => record.expectedEnd],
        ['Completed', (record) => record.completedOn],
        ['Cost', (record) => record.cost],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, create, update, exportCsv };
}
