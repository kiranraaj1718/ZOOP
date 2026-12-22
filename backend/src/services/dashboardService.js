import { activityFilter, listAudit } from './auditService.js';
import { expiryState } from './eligibility.js';
import { STATUS_FILTER } from './fleetService.js';
import * as r from './records.js';
import { readSettings } from './settingsService.js';

const LIST = 8;

/** All figures of the dashboard. Each section appears only for people who may open the lists behind it. */
export function createDashboardService({ city }) {
  async function studentFigures({ Student, Stop }, ofSchool) {
    const isWanted = { $or: [{ $eq: ['$morning.enabled', true] }, { $eq: ['$evening.enabled', true] }] };
    const morningMissing = { $and: [{ $eq: ['$morning.enabled', true] }, { $eq: ['$morning.stopId', null] }] };
    const eveningMissing = { $and: [{ $eq: ['$evening.enabled', true] }, { $eq: ['$evening.stopId', null] }] };
    const isStopMissing = { $or: [morningMissing, eveningMissing] };
    const [[studentFacet], [stopTotals]] = await Promise.all([
      Student.aggregate([
        { $match: ofSchool },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  registered: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
                  inactive: { $sum: { $cond: [{ $eq: ['$status', 'inactive'] }, 1, 0] } },
                  wanted: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, isWanted] }, 1, 0] } },
                  ready: {
                    $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, isWanted, { $not: isStopMissing }] }, 1, 0] },
                  },
                  stopMissing: {
                    $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, isStopMissing] }, 1, 0] },
                  },
                  morning: {
                    $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$morning.enabled', true] }] }, 1, 0] },
                  },
                  evening: {
                    $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$evening.enabled', true] }] }, 1, 0] },
                  },
                },
              },
            ],
            byClass: [
              { $match: { status: 'active' } },
              {
                $group: {
                  _id: '$class',
                  students: { $sum: 1 },
                  withTransport: { $sum: { $cond: [isWanted, 1, 0] } },
                },
              },
              { $sort: { _id: 1 } },
            ],
          },
        },
      ]).collation({ locale: 'en', numericOrdering: true }),
      Stop.aggregate([
        { $match: ofSchool },
        {
          $group: {
            _id: null,
            active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
            inactive: { $sum: { $cond: [{ $eq: ['$status', 'inactive'] }, 1, 0] } },
            pickup: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$morning', true] }] }, 1, 0] } },
            dropOff: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'active'] }, { $eq: ['$evening', true] }] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const t = studentFacet?.totals?.[0] ?? {};
    return {
      students: {
        registered: t.registered ?? 0,
        inactive: t.inactive ?? 0,
        wanted: t.wanted ?? 0,
        ready: t.ready ?? 0,
        stopMissing: t.stopMissing ?? 0,
        morning: t.morning ?? 0,
        evening: t.evening ?? 0,
        byClass: (studentFacet?.byClass ?? []).map(({ _id, ...figures }) => ({ class: _id, ...figures })),
      },
      stops: {
        active: stopTotals?.active ?? 0,
        inactive: stopTotals?.inactive ?? 0,
        pickup: stopTotals?.pickup ?? 0,
        dropOff: stopTotals?.dropOff ?? 0,
      },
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
    const [accounts, busIds] = await Promise.all([
      User.distinct('_id', { role: r.ids(driverRoles), status: r.not('inactive') }),
      ofSchool.schoolId ? Bus.distinct('_id', ofSchool) : Promise.resolve(null),
    ]);
    const working = { userId: r.ids(accounts) };
    const soon = r.atMost(r.toDate(r.addDays(now, settings.maintenanceWarningDays)));
    const ofBuses = busIds ? { busId: r.ids(busIds) } : {};
    const open = { ...ofBuses, $or: [{ status: 'in_progress' }, { status: 'scheduled', startDate: soon }] };
    const canDrive = { ...working, availability: r.not('unavailable'), licenceExpiry: r.atLeast(r.toDate(now)) };
    const [[busSummary], activeDrivers, available, expiring, work] = await Promise.all([
      Bus.aggregate([
        { $match: ofSchool },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            available: {
              $sum: { $cond: [{ $and: [{ $eq: ['$state', 'available'] }, { $eq: ['$driverId', null] }] }, 1, 0] },
            },
            assigned: {
              $sum: { $cond: [{ $and: [{ $eq: ['$state', 'available'] }, { $ne: ['$driverId', null] }] }, 1, 0] },
            },
            maintenance: { $sum: { $cond: [{ $eq: ['$state', 'maintenance'] }, 1, 0] } },
            unavailable: { $sum: { $cond: [{ $eq: ['$state', 'unavailable'] }, 1, 0] } },
            inactive: { $sum: { $cond: [{ $eq: ['$state', 'inactive'] }, 1, 0] } },
            seats: { $sum: { $cond: [{ $ne: ['$state', 'inactive'] }, '$capacity', 0] } },
            seatsAvailable: { $sum: { $cond: [{ $eq: ['$state', 'available'] }, '$capacity', 0] } },
            withBus: { $sum: { $cond: [{ $ne: ['$driverId', null] }, 1, 0] } },
          },
        },
      ]),
      Driver.countDocuments(working),
      Driver.countDocuments(canDrive),
      expiringDocuments(models, { working, ofSchool, settings, now }),
      Maintenance.find(open).sort({ status: 1, startDate: 1 }).limit(LIST).populate({ path: 'busId', select: 'name' }).lean(),
    ]);
    return {
      buses: {
        total: busSummary?.total ?? 0,
        ...Object.fromEntries(statuses.map((status) => [status, busSummary?.[status] ?? 0])),
        seats: busSummary?.seats ?? 0,
        seatsAvailable: busSummary?.seatsAvailable ?? 0,
      },
      drivers: { active: activeDrivers, available, withBus: busSummary?.withBus ?? 0 },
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
