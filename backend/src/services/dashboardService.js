import { activityFilter, listAudit } from './auditService.js';
import { expiryState } from './eligibility.js';
import { STATUS_FILTER } from './fleetService.js';
import * as r from './records.js';
import { readSettings } from './settingsService.js';
import { TRANSPORT_FILTER } from './studentService.js';

const LIST = 8;

/** All figures of the dashboard. Each section appears only for people who may open the lists behind it. */
export function createDashboardService({ city }) {
  async function studentFigures({ Student, Stop }, ofSchool) {
    const active = { ...ofSchool, status: 'active' };
    const count = (filter) => Student.countDocuments({ ...active, ...filter });
    const [registered, inactive, wanted, ready, stopMissing, morning, evening, byClass] = await Promise.all([
      count({}),
      Student.countDocuments({ ...ofSchool, status: 'inactive' }),
      count(TRANSPORT_FILTER.wanted),
      count(TRANSPORT_FILTER.ready),
      count(TRANSPORT_FILTER.stop_missing),
      count({ 'morning.enabled': true }),
      count({ 'evening.enabled': true }),
      Student.aggregate([
        { $match: active },
        {
          $group: {
            _id: '$class',
            students: { $sum: 1 },
            withTransport: { $sum: { $cond: [{ $or: ['$morning.enabled', '$evening.enabled'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]).collation({ locale: 'en', numericOrdering: true }),
    ]);
    const [stops, inactiveStops, pickup, dropOff] = await Promise.all([
      Stop.countDocuments(active),
      Stop.countDocuments({ ...ofSchool, status: 'inactive' }),
      Stop.countDocuments({ ...active, morning: true }),
      Stop.countDocuments({ ...active, evening: true }),
    ]);
    return {
      students: {
        ...{ registered, inactive, wanted, ready, stopMissing, morning, evening },
        byClass: byClass.map(({ _id, ...figures }) => ({ class: _id, ...figures })),
      },
      stops: { active: stops, inactive: inactiveStops, pickup, dropOff },
    };
  }

  /** Documents that have expired or soon will, for buses in use and drivers who still work here. */
  async function expiringDocuments({ Bus, Driver }, { working, ofSchool, settings, now }) {
    const inUse = { ...ofSchool, state: r.not('inactive') };
    const kinds = [
      [Bus, 'insurance', 'insuranceExpiry', settings.insuranceWarningDays, inUse],
      [Bus, 'fitness', 'fitnessExpiry', settings.fitnessWarningDays, inUse],
      [Bus, 'registration', 'registrationExpiry', settings.registrationWarningDays, inUse],
      [Driver, 'licence', 'licenceExpiry', settings.licenceWarningDays, working],
    ];
    const found = await Promise.all(
      kinds.map(async ([Model, kind, field, days, filter]) => {
        const matching = { ...filter, [field]: r.atMost(r.toDate(r.addDays(now, days))) };
        const query = Model.find(matching)
          .sort({ [field]: 1 })
          .limit(LIST)
          .lean();
        if (Model === Driver) query.populate({ path: 'userId', select: 'name' });
        const [total, records] = await Promise.all([Model.countDocuments(matching), query]);
        const items = records.map((record) => ({
          ...{ kind, id: String(record._id), name: record.name ?? record.userId?.name ?? '' },
          ...{ date: r.day(record[field]), state: expiryState(record[field], days, now) },
        }));
        return { total, items };
      }),
    );
    return {
      total: found.reduce((sum, { total }) => sum + total, 0),
      items: found
        .flatMap(({ items }) => items)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, LIST),
    };
  }

  async function fleetFigures(models, ofSchool, settings) {
    const { Bus, Driver, User, Maintenance, Role } = models;
    const now = r.today(city.timeZone);
    const statuses = Object.keys(STATUS_FILTER);
    const driverRoles = await Role.distinct('key', { portal: 'driver' });
    const accounts = await User.distinct('_id', { role: r.ids(driverRoles), status: r.not('inactive') });
    const working = { userId: r.ids(accounts) };
    const soon = r.atMost(r.toDate(r.addDays(now, settings.maintenanceWarningDays)));
    const ofBuses = ofSchool.schoolId ? { busId: r.ids(await Bus.distinct('_id', ofSchool)) } : {};
    const open = { ...ofBuses, $or: [{ status: 'in_progress' }, { status: 'scheduled', startDate: soon }] };
    const canDrive = { ...working, availability: r.not('unavailable'), licenceExpiry: r.atLeast(r.toDate(now)) };
    const [counts, seats, activeDrivers, available, withBus, expiring, work] = await Promise.all([
      Promise.all(statuses.map((status) => Bus.countDocuments({ ...ofSchool, ...STATUS_FILTER[status] }))),
      Bus.aggregate([
        { $match: { ...ofSchool, state: { $ne: 'inactive' } } },
        { $group: { _id: '$state', seats: { $sum: '$capacity' } } },
      ]),
      Driver.countDocuments(working),
      Driver.countDocuments(canDrive),
      Bus.countDocuments({ ...ofSchool, driverId: r.not(null) }),
      expiringDocuments(models, { working, ofSchool, settings, now }),
      Maintenance.find(open).sort({ status: 1, startDate: 1 }).limit(LIST).populate({ path: 'busId', select: 'name' }).lean(),
    ]);
    return {
      buses: {
        total: counts.reduce((sum, count) => sum + count, 0),
        ...Object.fromEntries(statuses.map((status, index) => [status, counts[index]])),
        seats: seats.reduce((sum, group) => sum + group.seats, 0),
        seatsAvailable: seats.find((group) => group._id === 'available')?.seats ?? 0,
      },
      drivers: { active: activeDrivers, available, withBus },
      expiring,
      maintenance: work.map((record) => ({
        ...{ id: String(record._id), busId: String(record.busId?._id ?? ''), bus: record.busId?.name ?? '' },
        ...{ type: record.type, status: record.status },
        ...{ startDate: r.day(record.startDate), expectedEnd: r.day(record.expectedEnd) },
      })),
    };
  }

  async function parentFigures({ User, Role, Parent }) {
    const role = r.ids(await Role.distinct('key', { portal: 'parent' }));
    const accounts = await User.distinct('_id', { role, status: r.not('inactive') });
    const [active, linked] = await Promise.all([
      User.countDocuments({ role, status: 'active' }),
      Parent.countDocuments({ userId: r.ids(accounts), 'children.0': r.exists }),
    ]);
    return { registered: accounts.length, active, linked };
  }

  return {
    /** Drivers and parents belong to no single school, so their figures are always complete (all cities). */
    async get(actor, { schoolId } = {}) {
      const { models, permissions } = actor;
      const settings = await readSettings(models);
      // Without a chosen school: the schools of the city this platform runs for, as in analytics, and students
      // not yet given a school (null). Other cities' data in the same database (kept, not used) stays out.
      const ofSchool = schoolId
        ? r.ofSchool(schoolId)
        : { schoolId: r.ids([...(await models.School.distinct('_id', { city: city.key })), null]) };
      const only = (permission, read) => (permissions.has(permission) ? read() : null);
      const everyone = permissions.has('audit.read');
      const [students, fleet, parents, activity] = await Promise.all([
        only('students.read', () => studentFigures(models, ofSchool)),
        only('drivers.read', () => fleetFigures(models, ofSchool, settings)),
        only('users.read', () => parentFigures(models)),
        // Without the right to read the audit log, people see their own activity.
        listAudit(models, everyone ? {} : activityFilter(actor.id), { page: 1, limit: LIST }),
      ]);
      return {
        students: students?.students ?? null,
        stops: students?.stops ?? null,
        buses: fleet?.buses ?? null,
        drivers: fleet?.drivers ?? null,
        expiring: fleet?.expiring ?? null,
        maintenance: fleet?.maintenance ?? null,
        parents,
        activity: {
          everyone,
          items: activity.items.map(({ id, at, action, outcome, actor: by, target }) => ({
            ...{ id, at, action, outcome, by: by?.name ?? null, target: target?.name ?? null },
          })),
        },
      };
    },
  };
}
