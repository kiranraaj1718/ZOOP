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
        // Before today: the same rule as expiryState, counted exactly rather than from the short list.
        const gone = { ...filter, [field]: r.atMost(r.toDate(r.addDays(now, -1))) };
        const [total, expired, records] = await Promise.all([Model.countDocuments(matching), Model.countDocuments(gone), query]);
        const items = records.map((record) => ({
          ...{ kind, id: String(record._id), name: record.name ?? record.userId?.name ?? '' },
          ...{ date: r.day(record[field]), state: expiryState(record[field], days, now) },
        }));
        return { total, expired, items };
      }),
    );
    return {
      total: found.reduce((sum, { total }) => sum + total, 0),
      expired: found.reduce((sum, { expired }) => sum + expired, 0),
      items: found
        .flatMap(({ items }) => items)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, LIST),
    };
  }

  async function fleetFigures(models, ofSchool, settings, activeCity, allowed = null) {
    const { Bus, Driver, User, Maintenance, Role, School } = models;
    const now = r.today(activeCity.timeZone);
    const statuses = Object.keys(STATUS_FILTER);
    // Independent reads run together; over the internet every sequential trip to the database adds up.
    const [driverRoles, busIds, cityBusDrivers, otherBusDrivers, otherCities] = await Promise.all([
      Role.distinct('key', { portal: 'driver' }),
      ofSchool.schoolId ? Bus.distinct('_id', ofSchool) : Promise.resolve(null),
      Bus.distinct('driverId', { ...ofSchool, driverId: r.trustedNotNull }),
      // For an office user assigned to schools, every other school counts as elsewhere (DR-09).
      School.distinct('_id', allowed ? { _id: r.notIn(allowed.map(r.toId)) } : { city: r.not(activeCity.key) }).then(
        (otherSchools) => Bus.distinct('driverId', { schoolId: r.ids(otherSchools), driverId: r.trustedNotNull }),
      ),
      School.distinct('city', { city: r.not(activeCity.key) }),
    ]);
    // Driver accounts that are not inactive, without those whose address belongs to another city's demonstration
    // data: one read, then the same address test as before in memory.
    const cleanOthers = otherCities.filter(Boolean);
    const otherCityAddress = cleanOthers.length
      ? new RegExp(`@(${cleanOthers.map((c) => RegExp.escape(c)).join('|')})\\.example\\.com$`, 'i')
      : null;
    const driverAccounts = await User.find({ role: r.ids(driverRoles), status: r.not('inactive') }, { _id: 1, email: 1 }).lean();
    const accounts = driverAccounts
      .filter((account) => !otherCityAddress || !otherCityAddress.test(account.email ?? ''))
      .map((account) => account._id);
    const cityDriverSet = new Set(cityBusDrivers.map(String));
    const excludeDriverIds = otherBusDrivers.filter((id) => !cityDriverSet.has(String(id)));
    const working = {
      $or: [{ _id: r.ids(cityBusDrivers) }, { userId: r.ids(accounts) }],
      ...(excludeDriverIds.length && { _id: r.notIn(excludeDriverIds) }),
    };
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

  async function parentFigures({ User, Role, Parent, Student, School }, activeCity, schoolId, allowed = null) {
    // Independent reads run together; over the internet every sequential trip to the database adds up.
    const parentsOf = async (schools) =>
      Parent.distinct('userId', {
        'children.studentId': r.ids(await Student.distinct('_id', { schoolId: r.ids(schools) })),
      });
    // An office user assigned to schools counts the parents of those schools' children only (DR-09).
    const ofCity = schoolId
      ? Promise.resolve(!allowed || allowed.includes(String(schoolId)) ? [r.toId(schoolId)] : [])
      : allowed
        ? Promise.resolve(allowed.map(r.toId))
        : School.distinct('_id', { city: activeCity.key });
    const [roleKeys, inCityUsers] = await Promise.all([
      Role.distinct('key', { portal: 'parent' }),
      ofCity.then((schoolIds) => parentsOf(schoolIds)),
    ]);
    const role = r.ids(roleKeys);
    let scoped = inCityUsers;
    if (!schoolId && !allowed) {
      const [otherUserIds, rawCities, allAccounts] = await Promise.all([
        School.distinct('_id', { city: r.not(activeCity.key) }).then((otherSchools) => parentsOf(otherSchools)),
        School.distinct('city', { city: r.not(activeCity.key) }),
        User.find({ role, status: r.not('inactive') }, { _id: 1, email: 1 }).lean(),
      ]);
      const otherUsers = new Set(otherUserIds.map(String));
      const otherCities = rawCities.filter(Boolean);
      const inCitySet = new Set(inCityUsers.map(String));
      const otherRe = otherCities.length
        ? new RegExp(`@(${otherCities.map((c) => RegExp.escape(c)).join('|')})\\.example\\.com$`, 'i')
        : null;
      scoped = allAccounts
        .filter((u) => {
          const id = String(u._id);
          if (inCitySet.has(id)) return true;
          if (otherUsers.has(id)) return false;
          return !otherRe || !otherRe.test(u.email ?? '');
        })
        .map((u) => u._id);
    }
    const accounts = await User.distinct('_id', { _id: r.ids(scoped), role, status: r.not('inactive') });
    const [active, linked] = await Promise.all([
      User.countDocuments({ _id: r.ids(accounts), role, status: 'active' }),
      Parent.countDocuments({ userId: r.ids(accounts), 'children.0': r.exists }),
    ]);
    return { registered: accounts.length, active, linked };
  }

  return {
    /** Figures scoped to the active city (or chosen school within it). */
    async get(actor, { schoolId } = {}) {
      const { models, permissions } = actor;
      const activeCity = r.activeCityOf(actor, city);
      const [settings, citySchoolIds] = await Promise.all([
        readSettings(models),
        models.School.distinct('_id', { city: activeCity.key }),
      ]);
      const ofSchool =
        schoolId || r.officeSchools(actor)
          ? await r.citySchoolFilter(models, activeCity.key, schoolId, actor)
          : { schoolId: r.ids(activeCity.key === city.key ? [...citySchoolIds, null] : citySchoolIds) };
      const only = (permission, read) => (permissions.has(permission) ? read() : null);
      const everyone = permissions.has('audit.read');
      const [students, fleet, parents, activity, openConcerns] = await Promise.all([
        only('students.read', () => studentFigures(models, ofSchool)),
        only('drivers.read', () => fleetFigures(models, ofSchool, settings, activeCity, r.officeSchools(actor))),
        only('users.read', () => parentFigures(models, activeCity, schoolId, r.officeSchools(actor))),
        // Without the right to read the audit log, people see their own activity.
        listAudit(models, everyone ? {} : activityFilter(actor.id), { page: 1, limit: LIST }),
        // Concerns are read with students.read, as on the Parent Concerns page.
        only('students.read', () => models.Concern.countDocuments({ ...ofSchool, status: r.not('resolved') })),
      ]);
      return {
        students: students?.students ?? null,
        stops: students?.stops ?? null,
        buses: fleet?.buses ?? null,
        drivers: fleet?.drivers ?? null,
        expiring: fleet?.expiring ?? null,
        maintenance: fleet?.maintenance ?? null,
        parents,
        openConcerns,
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
