import { toCsv } from '../utils/csv.js';
import { AppError } from '../utils/errors.js';
import { busProblems, driverProblems, expiryState } from './eligibility.js';
import * as r from './records.js';
import { countBusLoad, periodsFrom } from './seatRules.js';
import { readSettings } from './settingsService.js';

/** "Assigned" is an available bus that has a driver, so the two can never contradict each other. */
export const busStatus = (bus) => (bus.state === 'available' && bus.driverId ? 'assigned' : bus.state);
export const STATUS_FILTER = {
  available: { state: 'available', driverId: null },
  assigned: { state: 'available', driverId: r.trustedNotNull },
  maintenance: { state: 'maintenance' },
  unavailable: { state: 'unavailable' },
  inactive: { state: 'inactive' },
};
const target = (bus) => ({ type: 'bus', id: bus._id, name: `${bus.name} (${bus.registrationNumber})` });
const DATES = ['insuranceExpiry', 'fitnessExpiry', 'registrationExpiry'];
const withDates = (fields) =>
  Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, DATES.includes(name) ? r.toDate(value) : value]));

const JOIN_DRIVER = [...r.lookup('drivers', 'driverId', 'driver'), ...r.lookup('users', 'driver.userId', 'driverUser')];

export function createFleetService({ city }) {
  const now = () => r.today(city.timeZone);

  function toBus(bus, settings) {
    const on = now();
    const { driver, driverUser } = bus;
    return {
      id: String(bus._id),
      version: bus.__v,
      code: bus.code,
      name: bus.name,
      registrationNumber: bus.registrationNumber,
      schoolId: String(bus.schoolId),
      manufacturer: bus.manufacturer,
      model: bus.model,
      year: bus.year,
      capacity: bus.capacity,
      vehicleType: bus.vehicleType,
      fuelType: bus.fuelType,
      kmPerUnit: bus.kmPerUnit,
      status: busStatus(bus),
      driver: driver ? { id: String(driver._id), name: driverUser?.name ?? '' } : null,
      attendantId: bus.attendantId ? String(bus.attendantId) : null,
      insuranceExpiry: r.day(bus.insuranceExpiry),
      insuranceState: expiryState(bus.insuranceExpiry, settings.insuranceWarningDays, on),
      fitnessExpiry: r.day(bus.fitnessExpiry),
      fitnessState: expiryState(bus.fitnessExpiry, settings.fitnessWarningDays, on),
      registrationExpiry: r.day(bus.registrationExpiry),
      registrationState: expiryState(bus.registrationExpiry, settings.registrationWarningDays, on),
      notes: bus.notes,
      problems: busProblems(bus, driver, driverUser, on),
    };
  }

  async function list(actor, { search, schoolId, status, vehicleType, attention, ...paging }) {
    const settings = await readSettings(actor.models);
    const activeCity = r.activeCityOf(actor, city);
    const schoolFilter = await r.citySchoolFilter(actor.models, activeCity?.key, schoolId, actor);
    const soon = (days) => ({ $lte: r.toDate(r.addDays(now(), days)) });
    const match = {
      ...r.searchIn(search, ['code', 'name', 'registrationNumber', 'manufacturer', 'model']),
      ...schoolFilter,
      ...(status && STATUS_FILTER[status]),
      ...(vehicleType && { vehicleType }),
    };
    const expiring = attention && {
      state: { $ne: 'inactive' },
      $or: [
        { insuranceExpiry: soon(settings.insuranceWarningDays) },
        { fitnessExpiry: soon(settings.fitnessWarningDays) },
        { registrationExpiry: soon(settings.registrationWarningDays) },
      ],
    };
    const result = await r.listPage(actor.models.Bus, { match, join: JOIN_DRIVER, matchJoined: expiring, ...paging });
    return { ...result, items: result.items.map((bus) => toBus(bus, settings)) };
  }

  async function assertDriverFitsCity(models, driver, user, schoolCity, session) {
    if (!schoolCity) return;
    const otherSchools = await models.School.distinct('_id', { city: r.not(schoolCity) }).session(session);
    const onOtherBus = await models.Bus.exists({
      driverId: driver._id,
      schoolId: r.ids(otherSchools),
    }).session(session);
    if (onOtherBus) throw new AppError(400, 'CROSS_CITY', 'This driver is assigned to a bus in another city.');
    const otherCities = (await models.School.distinct('city', { city: r.not(schoolCity) }).session(session)).filter(Boolean);
    if (otherCities.length) {
      const re = new RegExp(`@(${otherCities.map((c) => RegExp.escape(c)).join('|')})\\.example\\.com$`, 'i');
      if (re.test(user?.email ?? '')) throw new AppError(400, 'CROSS_CITY', 'This driver belongs to another city.');
    }
  }

  async function get(actor, id) {
    const activeCity = r.activeCityOf(actor, city);
    const found = await r.load(actor.models.Bus, id, 'bus');
    if (activeCity?.key) {
      const school = await actor.models.School.findById(found.schoolId, { city: 1 }).lean();
      if (school && school.city !== activeCity.key) throw new AppError(404, 'NOT_FOUND', 'This bus was not found.');
    }
    r.assertMayHandle(actor, found.schoolId, 'This bus was not found.');
    const [bus] = await actor.models.Bus.aggregate([{ $match: { _id: r.toId(id) } }, ...JOIN_DRIVER]);
    return toBus(bus, await readSettings(actor.models));
  }

  async function create(actor, { schoolId, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    const id = await r.transact(actor, request, async (session, models) => {
      const school = await r.resolveSchool(models, schoolId, session, activeCity?.key, actor);
      const [bus] = await models.Bus.create([{ ...withDates(fields), schoolId: school._id }], { session });
      return { audit: { action: 'bus.created', target: target(bus), changes: { capacity: bus.capacity } }, result: bus._id };
    });
    return get(actor, id);
  }

  async function update(actor, id, { version, ...fields }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const bus = await r.load(models.Bus, id, 'bus', session);
      if (activeCity?.key) await r.assertSchoolInCity(models, bus.schoolId, activeCity.key, session, actor);
      r.assertVersion(bus, version);
      // Counted again under the lock of this bus: seats that have ended in the meantime no longer count.
      if (fields.capacity !== undefined) bus.occupied = await countBusLoad(models, bus._id, now(), session);
      const seatsInUse = Math.max(bus.occupied.morning, bus.occupied.evening);
      if (fields.capacity < seatsInUse)
        throw new AppError(
          409,
          'SEATS_IN_USE',
          `${seatsInUse} seats are in use on the fullest trip of this bus. Move those students first.`,
        );
      const from = bus.capacity;
      const changed = r.apply(bus, withDates(fields));
      await bus.save({ session });
      const changes = { fields: changed, ...(from !== bus.capacity && { capacity: { from, to: bus.capacity } }) };
      return { audit: { action: 'bus.updated', target: target(bus), changes } };
    });
    return get(actor, id);
  }

  /** Names of the published routes that use something now or later. */
  async function routesOf(models, filter, session) {
    const routes = await models.Route.find({ ...filter, status: 'published' })
      .session(session)
      .lean();
    const [[field, id]] = Object.entries(filter);
    const name = field.replace('periods.', '');
    return routes
      .filter((route) => periodsFrom(route, now()).some((period) => String(period[name]) === String(id)))
      .map((route) => route.name);
  }

  /** Sets a bus to available, unavailable or inactive. "Maintenance" follows from maintenance records. */
  async function setState(actor, id, { version, state, reason }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const bus = await r.load(models.Bus, id, 'bus', session);
      if (activeCity?.key) await r.assertSchoolInCity(models, bus.schoolId, activeCity.key, session, actor);
      r.assertVersion(bus, version);
      if (bus.state === state) throw new AppError(409, 'NO_CHANGE', 'The bus already has this status.');
      if (await models.Maintenance.exists({ busId: bus._id, status: 'in_progress' }).session(session))
        throw new AppError(409, 'IN_MAINTENANCE', 'This bus is in maintenance. Complete or cancel that record first.');
      if (state !== 'available') await r.assertNotOnTrip(models, bus._id, session);
      if (state === 'inactive') {
        const routes = await routesOf(models, { 'periods.busId': bus._id }, session);
        if (routes.length > 0)
          throw new AppError(409, 'BUS_ON_ROUTE', `This bus is on ${routes.join(', ')}. Give those routes another bus first.`);
      }
      const changes = { status: { from: busStatus(bus), to: state } };
      if (state === 'inactive' && bus.driverId) {
        changes.driver = { from: String(bus.driverId), to: null };
        bus.driverId = null;
      }
      bus.state = state;
      await bus.save({ session });
      const action =
        { inactive: 'bus.deactivated' }[state] ?? (changes.status.from === 'inactive' ? 'bus.reactivated' : 'bus.status_changed');
      return { audit: { action, target: target(bus), changes, reason } };
    });
    return get(actor, id);
  }

  /**
   * Assigns, changes or removes the driver. One driver can have one bus: a unique index guarantees it even
   * if two people do this at the same moment. Taking a driver from another bus needs "move".
   */
  async function setDriver(actor, id, { version, driverId, move }, request) {
    const activeCity = r.activeCityOf(actor, city);
    await r.transact(actor, request, async (session, models) => {
      const bus = await r.load(models.Bus, id, 'bus', session);
      if (activeCity?.key) await r.assertSchoolInCity(models, bus.schoolId, activeCity.key, session, actor);
      r.assertVersion(bus, version);
      const from = bus.driverId && String(bus.driverId);
      const audit = [];
      if (driverId) {
        if (bus.state === 'inactive') throw new AppError(409, 'BUS_INACTIVE', 'This bus is inactive. Reactivate it first.');
        const driver = await r.load(models.Driver, driverId, 'driver', session);
        // Waits for, or stops, a simultaneous change that makes the driver unavailable.
        await models.Driver.updateOne({ _id: driver._id }, { $inc: { guard: 1 } }, { session });
        const user = await models.User.findById(driver.userId).session(session).lean();
        const school = await models.School.findById(bus.schoolId, { city: 1 }).session(session).lean();
        await assertDriverFitsCity(models, driver, user, school?.city, session);
        const [problem] = driverProblems(driver, user, now());
        if (problem) throw new AppError(409, 'DRIVER_NOT_AVAILABLE', `${problem}.`);
        const other = await models.Bus.findOne({ driverId: driver._id, _id: r.not(bus._id) }).session(session);
        if (other && !move) throw new AppError(409, 'DRIVER_ASSIGNED', `${user.name} already drives ${other.name}.`);
        if (other) {
          other.driverId = null;
          await other.save({ session });
          audit.push({ action: 'bus.driver_changed', target: target(other), changes: { driver: { from: driverId, to: null } } });
        }
      }
      bus.driverId = driverId;
      await bus.save({ session });
      audit.push({ action: 'bus.driver_changed', target: target(bus), changes: { driver: { from, to: driverId } } });
      return { audit };
    });
    return get(actor, id);
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'buses.csv',
    text: toCsv(
      [
        ['Bus ID', (bus) => bus.code],
        ['Name', (bus) => bus.name],
        ['Registration number', (bus) => bus.registrationNumber],
        ['Manufacturer', (bus) => bus.manufacturer],
        ['Model', (bus) => bus.model],
        ['Seats', (bus) => bus.capacity],
        ['Status', (bus) => bus.status],
        ['Driver', (bus) => bus.driver?.name],
        ['Insurance until', (bus) => bus.insuranceExpiry],
        ['Fitness certificate until', (bus) => bus.fitnessExpiry],
        ['Registration until', (bus) => bus.registrationExpiry],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, get, create, update, setState, setDriver, exportCsv };
}
