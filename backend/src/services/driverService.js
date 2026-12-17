import { toCsv } from '../utils/csv.js';
import { AppError, notFound } from '../utils/errors.js';
import { driverProblems, expiryState } from './eligibility.js';
import * as r from './records.js';
import { readSettings } from './settingsService.js';

const JOIN = [...r.lookup('users', 'userId', 'user'), ...r.lookup('buses', '_id', 'bus', 'driverId')];
const target = (driver, user) => ({ type: 'driver', id: driver._id, name: user?.name });
export const driverFields = ({ licenceExpiry, ...rest }) => ({
  ...rest,
  ...(licenceExpiry && { licenceExpiry: r.toDate(licenceExpiry) }),
});

export function createDriverService({ users, city }) {
  const now = () => r.today(city.timeZone);

  const toDriver = (driver, settings) => ({
    id: String(driver._id),
    version: driver.__v,
    userId: String(driver.userId),
    name: driver.user?.name ?? '',
    email: driver.user?.email ?? '',
    phone: driver.user?.phone ?? null,
    status: driver.user?.status ?? 'inactive',
    licenceNumber: driver.licenceNumber,
    licenceExpiry: r.day(driver.licenceExpiry),
    licenceState: expiryState(driver.licenceExpiry, settings.licenceWarningDays, now()),
    licenceCategory: driver.licenceCategory ?? '',
    experienceYears: driver.experienceYears ?? null,
    employment: driver.employment ?? 'permanent',
    availability: driver.availability ?? 'available',
    emergencyContact: { name: driver.emergencyContact?.name ?? '', phone: driver.emergencyContact?.phone ?? '' },
    notes: driver.notes ?? '',
    bus: driver.bus
      ? { id: String(driver.bus._id), name: driver.bus.name, registrationNumber: driver.bus.registrationNumber }
      : null,
    problems: driverProblems({ ...driver, availability: driver.availability ?? 'available' }, driver.user, now()),
  });

  async function list(actor, { search, status, availability, assigned, attention, ...paging }) {
    const settings = await readSettings(actor.models);
    const match = {
      // Records made before this field existed count as available.
      ...(availability && { availability: availability === 'available' ? { $in: ['available', null] } : availability }),
      ...(attention && { licenceExpiry: { $lte: r.toDate(r.addDays(now(), settings.licenceWarningDays)) } }),
    };
    const matchJoined = {
      ...r.searchIn(search, ['user.name', 'user.email', 'user.phone', 'licenceNumber']),
      ...(status && { 'user.status': status }),
      ...(attention && !status && { 'user.status': { $ne: 'inactive' } }),
      ...(assigned !== undefined && { bus: { $exists: assigned } }),
    };
    const result = await r.listPage(actor.models.Driver, { match, join: JOIN, matchJoined, ...paging });
    return { ...result, items: result.items.map((driver) => toDriver(driver, settings)) };
  }

  async function read(actor, match) {
    const [driver] = await actor.models.Driver.aggregate([{ $match: match }, ...JOIN]);
    if (!driver) throw notFound('This driver was not found.');
    return toDriver(driver, await readSettings(actor.models));
  }

  /** Drivers may open their own record, without the notes of the office. Every other record looks missing. */
  async function get(actor, id) {
    if (actor.permissions.has('drivers.read')) return read(actor, { _id: r.toId(id) });
    const own = await read(actor, { _id: r.toId(id), userId: r.toId(actor.id) });
    return { ...own, notes: '' };
  }

  /** Login accounts with a driver role that have no driver record yet. */
  async function accountsWithoutDriver(actor) {
    const roles = await actor.models.Role.distinct('key', { portal: 'driver' });
    const taken = await actor.models.Driver.distinct('userId');
    const filter = { role: r.ids(roles), status: r.not('inactive'), _id: r.notIn(taken) };
    const found = await actor.models.User.find(filter).sort({ name: 1 }).limit(200).lean();
    return { items: found.map((user) => ({ id: String(user._id), name: user.name, email: user.email })) };
  }

  /** Either creates a login account together with the driver record, or adds the record to an existing account. */
  async function create(actor, { userId, account, ...details }, request) {
    if (account) {
      const input = { ...account, role: 'driver', grants: [], profile: { type: 'driver', ...details } };
      const { user, link } = await users.create(actor, input, request);
      return { driver: await read(actor, { userId: r.toId(user.id) }), link };
    }
    const id = await r.transact(actor, request, async (session, models) => {
      const user = await models.User.findById(userId).session(session).lean();
      const role = user && (await models.Role.findOne({ key: user.role }).session(session).lean());
      if (!user || role?.portal !== 'driver' || user.status === 'inactive')
        throw new AppError(400, 'NOT_A_DRIVER_ACCOUNT', 'This account is not an active driver account.');
      if (await models.Driver.exists({ userId }).session(session))
        throw new AppError(409, 'ALREADY_EXISTS', 'This account already has a driver record.');
      const [driver] = await models.Driver.create([{ ...driverFields(details), userId }], { session });
      return { audit: { action: 'driver.created', target: target(driver, user) }, result: driver._id };
    });
    return { driver: await get(actor, id), link: null };
  }

  async function update(actor, id, { version, name, phone, ...details }, request) {
    await r.transact(actor, request, async (session, models) => {
      const driver = await r.load(models.Driver, id, 'driver', session);
      r.assertVersion(driver, version);
      const user = await models.User.findById(driver.userId).session(session);
      const contact = { ...(name !== undefined && { name }), ...(phone !== undefined && { phone }) };
      const changed = [...r.apply(user, contact), ...r.apply(driver, driverFields(details))];
      await user.save({ session });
      driver.increment(); // Also when only the name or phone changed, which belong to the account.
      await driver.save({ session });
      const changes = { fields: changed, ...(changed.includes('availability') && { availability: driver.availability }) };
      return { audit: { action: 'driver.updated', target: target(driver, user), changes } };
    });
    return get(actor, id);
  }

  const exportCsv = async (actor, query) => ({
    fileName: 'drivers.csv',
    text: toCsv(
      [
        ['Name', (driver) => driver.name],
        ['Phone', (driver) => driver.phone],
        ['Email', (driver) => driver.email],
        ['Account', (driver) => driver.status],
        ['Availability', (driver) => driver.availability],
        ['Licence number', (driver) => driver.licenceNumber],
        ['Licence until', (driver) => driver.licenceExpiry],
        ['Bus', (driver) => driver.bus?.name],
      ],
      (await list(actor, { ...query, all: true })).items,
    ),
  });

  return { list, get, accountsWithoutDriver, create, update, exportCsv };
}
