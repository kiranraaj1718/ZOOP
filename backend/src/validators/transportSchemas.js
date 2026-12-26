import { z } from 'zod';
import { createdUserResponse, fields as f } from './accountSchemas.js';
import { coordinates } from './schemas.js';

const { id, text, email, phone, date, time, page, search, pageOf, relationship, status: accountStatus } = f;

const optional = (max) => z.string().trim().max(max);
const phoneOrEmpty = z
  .string()
  .trim()
  .regex(/^(\+?[0-9 ()-]{6,20})?$/, 'is not a valid phone number');
const contact = z.strictObject({ name: optional(100).default(''), phone: phoneOrEmpty.default('') });
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time such as 08:45');
const version = z.number().int().min(0);
const flag = z.stringbool().optional();
const activity = z.enum(['active', 'inactive']);
/** A code people read and type, such as BUS-07. */
const code = (max) =>
  text(max)
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9 /-]*$/, 'can use letters, digits, spaces, - and /');
const day = date.refine((value) => value >= '1990-01-01' && value <= '2100-12-31', 'is not a realistic date');
const unique = (list) => new Set(list).size === list.length;

/** Building blocks that the route and seat schemas use too. */
export { activity, contact, day, exportOf, optional, sortBy, unique, version };

/** Sorting is possible only by the named columns, in both directions. */
const sortBy = (first, ...others) => {
  const names = [first.replace('-', ''), ...others];
  return z.enum(names.flatMap((name) => [name, `-${name}`])).default(first);
};
/** A changed record needs the version it was read with. Fields that are left out stay as they are. */
const changeOf = (fields) => z.strictObject({ ...z.object(fields).partial().shape, version });
/** Defaults belong to new records only: in a change they would overwrite what is stored. */
const withDefaults = (fields, defaults) =>
  Object.fromEntries(
    Object.entries(fields).map(([name, rule]) => [name, name in defaults ? rule.default(defaults[name]) : rule]),
  );
/** The same filters as the list, without pages. */
const exportOf = (query) => query.omit({ page: true, limit: true });

// Schools
const className = text(10);
const schoolFields = {
  code: code(20),
  name: text(120),
  address: text(300),
  phone: phoneOrEmpty,
  /** Optional number of the transport office, shown to families instead of the school's main number. */
  transportPhone: phoneOrEmpty,
  email: z.union([z.literal(''), email]),
  location: coordinates,
  openingTime: clock,
  closingTime: clock,
  morningArrival: clock,
  eveningDeparture: clock,
  operatingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  holidays: z.array(z.strictObject({ date: day, name: text(80) })).max(100),
  classes: z.array(className).min(1).max(40).refine(unique, 'must not repeat a class'),
  sections: z.array(text(5)).min(1).max(30).refine(unique, 'must not repeat a section'),
  /** Safety thresholds (add-student-safety-alerts). No speed limit is preset: null leaves speeding alerts off. */
  safety: z.strictObject({
    gpsLostAfterSeconds: z.number().int().min(30).max(3600).optional(),
    offlineAfterSeconds: z.number().int().min(60).max(7200).optional(),
    escalateAfterSeconds: z.number().int().min(30).max(1800).optional(),
    untrustedEscalateAfterSeconds: z.number().int().min(60).max(3600).optional(),
    signalEscalateAfterSeconds: z.number().int().min(120).max(7200).optional(),
    overdueGraceSeconds: z.number().int().min(300).max(7200).optional(),
    speedLimitKmh: z.number().int().min(10).max(120).nullable().optional(),
    attendantRule: z.enum(['warn', 'block']).optional(),
    emergencySteps: optional(1000).optional(),
  }),
  /** Office users who get urgent alerts first, and school officials who get them when nobody answers. */
  responders: z.array(id).max(20).refine(unique, 'must not repeat a person'),
  officials: z.array(id).max(20).refine(unique, 'must not repeat a person'),
};
export const createSchoolBody = z.strictObject(
  withDefaults(schoolFields, {
    phone: '',
    transportPhone: '',
    email: '',
    holidays: [],
    safety: {},
    responders: [],
    officials: [],
  }),
);
export const updateSchoolBody = changeOf({ ...schoolFields, status: activity });
const school = z.object({
  ...schoolFields,
  ...{ id, version, city: z.string(), timeZone: z.string(), phone: z.string(), email: z.string(), status: activity },
  transportPhone: z.string(),
  holidays: z.array(z.object({ date, name: z.string() })),
  safety: z.object({
    gpsLostAfterSeconds: z.number(),
    offlineAfterSeconds: z.number(),
    escalateAfterSeconds: z.number(),
    untrustedEscalateAfterSeconds: z.number(),
    signalEscalateAfterSeconds: z.number(),
    overdueGraceSeconds: z.number(),
    speedLimitKmh: z.number().nullable(),
    attendantRule: z.enum(['warn', 'block']),
    emergencySteps: z.string(),
  }),
  responders: z.array(id),
  officials: z.array(id),
});
export const schoolsResponse = z.object({ items: z.array(school) }).openapi('Schools');
export const schoolResponse = school
  .extend({ resources: z.object({ students: z.number(), stops: z.number(), buses: z.number() }) })
  .openapi('School');

// Buses
const busStatus = z.enum(['available', 'assigned', 'maintenance', 'unavailable', 'inactive']);
const vehicleType = z.enum(['bus', 'minibus', 'van']);
const fuelType = z.enum(['diesel', 'petrol', 'cng', 'electric']);
const expiry = z.enum(['valid', 'expiring', 'expired']);
const busFields = {
  code: code(20),
  name: text(60),
  // Spaces and dashes are written in many ways. One form means that a duplicate is always found.
  registrationNumber: code(20).transform((value) => value.replace(/[ /-]+/g, '-').replace(/-$/, '')),
  manufacturer: optional(60),
  model: optional(60),
  year: z.number().int().min(1980).max(2100).nullable(),
  capacity: z.number().int('must be a whole number').min(1).max(100),
  vehicleType,
  fuelType,
  kmPerUnit: z.number().min(0.5).max(50).nullable(),
  insuranceExpiry: day,
  fitnessExpiry: day,
  registrationExpiry: day,
  notes: optional(500),
};
const busDefaults = {
  ...{ manufacturer: '', model: '', year: null, kmPerUnit: null, notes: '' },
  ...{ vehicleType: 'bus', fuelType: 'diesel' },
};
export const createBusBody = z.strictObject({ ...withDefaults(busFields, busDefaults), schoolId: id.optional() });
export const updateBusBody = changeOf(busFields);
export const busStateBody = z.strictObject({
  version,
  state: z.enum(['available', 'unavailable', 'inactive']),
  reason: text(200),
});
export const busDriverBody = z.strictObject({ version, driverId: id.nullable(), move: z.boolean().default(false) });
export const busesQuery = z.strictObject({
  ...{
    ...page,
    search,
    schoolId: id.optional(),
    status: busStatus.optional(),
    vehicleType: vehicleType.optional(),
    attention: flag,
  },
  sort: sortBy('name', 'code', 'registrationNumber', 'capacity', 'state', 'driverUser.name', 'insuranceExpiry', 'fitnessExpiry'),
});
export const busesExport = exportOf(busesQuery);
export const busResponse = z
  .object({
    ...busFields,
    ...{ registrationNumber: z.string(), year: z.number().nullable() },
    ...{ insuranceExpiry: date, fitnessExpiry: date, registrationExpiry: date },
    ...{ id, version, schoolId: id, status: busStatus, driver: z.object({ id, name: z.string() }).nullable() },
    attendantId: id.nullable(),
    ...{ insuranceState: expiry, fitnessState: expiry, registrationState: expiry },
    problems: z.array(z.string()).openapi({ description: 'Why this bus cannot be used today. Empty if it can.' }),
  })
  .openapi('Bus');
export const busesResponse = pageOf(busResponse).openapi('Buses');

// Maintenance
const work = z.enum(['service', 'repair', 'inspection', 'tyres', 'other']);
const workStatus = z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']);
const maintenanceFields = {
  type: work,
  description: text(500),
  startDate: day,
  expectedEnd: day.nullable(),
  completedOn: day.nullable(),
  cost: z.number().min(0).max(100_000_000).nullable(),
};
export const createMaintenanceBody = z.strictObject({
  ...withDefaults(maintenanceFields, { expectedEnd: null, completedOn: null, cost: null }),
  ...{ busId: id, status: workStatus.exclude(['cancelled']).default('scheduled') },
});
export const updateMaintenanceBody = changeOf({ ...maintenanceFields, status: workStatus });
export const maintenanceQuery = z.strictObject({
  ...{ ...page, search, busId: id.optional(), status: workStatus.optional(), type: work.optional() },
  sort: sortBy('-startDate', 'bus.name', 'type', 'status', 'cost', 'expectedEnd'),
});
export const maintenanceExport = exportOf(maintenanceQuery);
export const fuelBody = z.strictObject({
  kind: z.enum(['fill', 'reading']),
  date: day,
  odometerKm: z.number().int().min(0).max(5_000_000),
  quantity: z.number().positive().max(2000).nullable().optional(),
  cost: z.number().min(0).max(10_000_000).nullable().optional(),
});
export const fuelResponse = z
  .object({
    unit: z.string(),
    measuredKmPerUnit: z.number().nullable(),
    statedKmPerUnit: z.number().nullable(),
    items: z.array(
      z.object({
        ...{ id: z.string(), kind: z.enum(['fill', 'reading']), date: z.string(), odometerKm: z.number() },
        ...{ quantity: z.number().nullable(), cost: z.number().nullable(), by: z.string() },
      }),
    ),
  })
  .openapi('FuelRecords');
export const maintenanceResponse = z
  .object({
    ...maintenanceFields,
    ...{ id, version, startDate: date, expectedEnd: date.nullable(), completedOn: date.nullable(), status: workStatus },
    bus: z.object({ id, name: z.string(), registrationNumber: z.string() }),
    late: z.boolean(),
  })
  .openapi('Maintenance');
export const maintenanceListResponse = pageOf(maintenanceResponse).openapi('MaintenanceList');

// Drivers
const availability = z.enum(['available', 'unavailable']);
const employment = z.enum(['permanent', 'contract', 'temporary']);
const driverFields = {
  licenceNumber: text(30).toUpperCase(),
  licenceExpiry: day,
  licenceCategory: optional(30),
  experienceYears: z.number().int().min(0).max(60).nullable(),
  employment,
  availability,
  emergencyContact: contact,
  notes: optional(500),
};
const driverDefaults = {
  ...{ licenceCategory: '', experienceYears: null, employment: 'permanent', availability: 'available', notes: '' },
  emergencyContact: { name: '', phone: '' },
};
export const createDriverBody = z
  .strictObject({
    ...withDefaults(driverFields, driverDefaults),
    userId: id.optional(),
    account: z.strictObject({ email, name: text(100), phone: phone.default(null) }).optional(),
  })
  .refine((body) => Boolean(body.userId) !== Boolean(body.account), {
    path: ['account'],
    message: 'must be either an existing account or the details of a new one',
  });
export const updateDriverBody = changeOf({ ...driverFields, name: text(100), phone });
export const driversQuery = z.strictObject({
  ...{ ...page, search, status: accountStatus.optional(), availability: availability.optional() },
  ...{ assigned: flag, attention: flag },
  sort: sortBy('user.name', 'licenceExpiry', 'licenceNumber', 'experienceYears', 'bus.name'),
});
export const driversExport = exportOf(driversQuery);
export const driverResponse = z
  .object({
    ...driverFields,
    ...{ id, version, userId: id, name: z.string(), email: z.string(), phone: z.string().nullable(), status: accountStatus },
    ...{ licenceExpiry: date, licenceState: expiry, emergencyContact: z.object({ name: z.string(), phone: z.string() }) },
    bus: z.object({ id, name: z.string(), registrationNumber: z.string() }).nullable(),
    problems: z.array(z.string()),
  })
  .openapi('Driver');
export const driversResponse = pageOf(driverResponse).openapi('Drivers');
export const createdDriverResponse = z
  .object({ driver: driverResponse, link: createdUserResponse.shape.link.nullable() })
  .openapi('CreatedDriver');
export const accountsResponse = z
  .object({ items: z.array(z.object({ id, name: z.string(), email: z.string() })) })
  .openapi('DriverAccounts');

// Stops
const stopType = z.enum(['pickup', 'drop_off', 'both']);
const stopFields = {
  name: text(120),
  address: optional(300),
  location: coordinates,
  morning: z.boolean(),
  evening: z.boolean(),
  geofenceRadius: z.number().int().min(20).max(1000),
  notes: optional(500),
};
const allowDuplicate = z.boolean().default(false).openapi({ description: 'Save although another stop is very close' });
export const createStopBody = z
  .strictObject({
    ...withDefaults(stopFields, { address: '', notes: '', morning: true, evening: true }),
    ...{ geofenceRadius: stopFields.geofenceRadius.optional(), schoolId: id.optional(), allowDuplicate },
  })
  .refine((stop) => stop.morning || stop.evening, { path: ['morning'], message: 'or evening must be chosen' });
export const updateStopBody = changeOf({ ...stopFields, status: activity }).extend({ allowDuplicate });
export const stopsStatusBody = z.strictObject({ ids: z.array(id).min(1).max(200).refine(unique), status: activity });
export const stopsQuery = z.strictObject({
  ...{ ...page, search, schoolId: id.optional(), status: activity.optional(), type: stopType.optional() },
  sort: sortBy('code', 'name', 'students', 'geofenceRadius', 'status'),
});
export const stopsExport = exportOf(stopsQuery);
export const nearbyQuery = z.strictObject({
  longitude: z.coerce.number().min(-180).max(180),
  latitude: z.coerce.number().min(-90).max(90),
  radius: z.coerce.number().int().min(1).max(5000).optional(),
  exclude: id.optional(),
});
export const stopResponse = z
  .object({
    ...stopFields,
    ...{ id, version, code: z.string(), city: z.string(), schoolId: id, type: stopType, status: activity },
    students: z.number().int(),
  })
  .openapi('Stop');
export const stopsResponse = pageOf(stopResponse).openapi('Stops');
const briefStop = z.object({ id, code: z.string(), name: z.string() });
export const stopsMapResponse = z
  .object({
    serviceArea: z.array(z.number()).length(4).openapi({ description: 'West, south, east, north' }),
    schools: z.array(z.object({ id, name: z.string(), location: coordinates })),
    stops: z.array(briefStop.extend({ location: coordinates, type: stopType, status: activity })),
  })
  .openapi('StopsMap');
const straightLineMeters = z.number().int().openapi({ description: 'Straight line. This is not the distance by road.' });
export const nearbyResponse = z
  .object({ radius: z.number(), items: z.array(briefStop.extend({ straightLineMeters })) })
  .openapi('NearbyStops');
export const duplicatesResponse = z
  .object({ radius: z.number(), items: z.array(z.object({ first: briefStop, second: briefStop, straightLineMeters })) })
  .openapi('CloseStops');
const road = z.object({ roadMeters: z.number(), driveSeconds: z.number() });
export const roadDistanceResponse = z.object({ school: z.string(), toSchool: road, fromSchool: road }).openapi('RoadDistance');

// Students
const service = z.strictObject({ enabled: z.boolean(), stopId: id.nullable().default(null) });
const studentFields = {
  admissionNumber: code(30),
  name: text(100),
  class: text(10),
  section: text(5),
  morning: service,
  evening: service,
  assistance: optional(300),
  notes: optional(500),
};
const noService = { enabled: false, stopId: null };
export const createStudentBody = z.strictObject({
  ...withDefaults(studentFields, { morning: noService, evening: noService, assistance: '', notes: '' }),
  ...{ studentCode: code(30).optional(), schoolId: id.optional() },
});
export const updateStudentBody = changeOf({ ...studentFields, status: activity });
const direction = z.enum(['morning', 'evening']);
const studentIds = z.array(id).min(1).max(500).refine(unique, 'must not repeat a student');
export const bulkStudentsBody = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('stop'), ids: studentIds, direction, stopId: id }),
  z.strictObject({ action: z.literal('transport'), ids: studentIds, direction, enabled: z.boolean() }),
  z.strictObject({ action: z.literal('status'), ids: studentIds, status: activity }),
]);
export const changedResponse = z.object({ changed: z.number().int() }).openapi('Changed');
export const guardiansBody = z.strictObject({ guardians: z.array(z.strictObject({ userId: id, relationship })).max(10) });
const filterText = z.string().trim().max(10).optional();
export const studentsQuery = z.strictObject({
  ...{ ...page, search, schoolId: id.optional(), class: filterText, section: filterText, status: activity.optional() },
  ...{ transport: z.enum(['none', 'wanted', 'stop_missing', 'ready']).optional(), stopId: id.optional() },
  sort: sortBy('name', 'studentCode', 'admissionNumber', 'class', 'section', 'status'),
});
export const studentsExport = exportOf(studentsQuery);
export const studentsResponse = pageOf(f.student).openapi('Students');
export const studentResponse = f.student
  .extend({
    ...{ assistance: z.string(), notes: z.string().nullable() },
    guardians: z
      .array(z.object({ id, name: z.string(), phone: z.string().nullable(), relationship }))
      .nullable()
      .openapi({ description: 'Null for parents, who do not see who else is linked' }),
  })
  .openapi('Student');

// Parents
export const parentsQuery = z.strictObject({
  ...{ ...page, search, status: accountStatus.optional(), children: flag },
  sort: sortBy('name', 'email', 'status'),
});
export const parentsExport = exportOf(parentsQuery);
export const parentsResponse = pageOf(
  z.object({
    ...{ id, name: z.string(), email: z.string(), phone: z.string().nullable(), status: accountStatus },
    children: z.array(z.object({ id, name: z.string(), class: z.string(), section: z.string() })),
  }),
).openapi('Parents');

// Import
export const importQuery = z.strictObject({ schoolId: id.optional() });
const n = z.number().int();
export const importResponse = z
  .object({
    ...{ id, createdAt: time, createdBy: z.string(), finishedAt: time.nullable() },
    status: z.enum(['checked', 'running', 'interrupted', 'completed', 'cancelled']),
    counts: z.object({ total: n, valid: n, invalid: n, duplicate: n, imported: n, skipped: n }),
    processed: n,
    problems: z
      .array(z.object({ line: n, column: z.string(), kind: z.enum(['invalid', 'duplicate']), message: z.string() }))
      .openapi({ description: 'The first 200. The CSV download has all of them.' }),
  })
  .openapi('Import');
export const checkedImportResponse = importResponse
  .extend({
    preview: z.array(
      z.object({
        ...{ line: n, state: z.enum(['valid', 'invalid', 'duplicate']), admissionNumber: z.string() },
        ...{ name: z.string(), class: z.string(), section: z.string() },
      }),
    ),
  })
  .openapi('CheckedImport');
export const importsResponse = pageOf(importResponse).openapi('Imports');

// Settings
const days = z.number().int().min(1).max(365);
const settingFields = {
  licenceWarningDays: days,
  insuranceWarningDays: days,
  fitnessWarningDays: days,
  registrationWarningDays: days,
  maintenanceWarningDays: days,
  defaultGeofenceRadius: stopFields.geofenceRadius,
  duplicateStopMeters: z.number().int().min(1).max(500),
  maxRouteMinutes: z.number().int().min(10).max(300),
  turnaroundMinutes: z.number().int().min(0).max(120),
  defaultDwellSeconds: z.number().int().min(0).max(1800),
  defaultBufferPercent: z.number().int().min(0).max(200),
  gpsIntervalSeconds: z.number().int().min(5).max(60),
  maxSpeedKmh: z.number().int().min(30).max(200),
  maxAccuracyMeters: z.number().int().min(10).max(1000),
  futureToleranceSeconds: z.number().int().min(0).max(600),
  lateAfterEndMinutes: z.number().int().min(0).max(1440),
  gpsRetentionDays: z.number().int().min(1).max(3650),
  offRouteMeters: z.number().int().min(50).max(2000),
  arrivalDwellSeconds: z.number().int().min(0).max(300),
  startBeforeMinutes: z.number().int().min(0).max(240),
  scheduleToleranceMinutes: z.number().int().min(1).max(60),
};
export const settingsBody = changeOf(settingFields);
export const settingsResponse = z.object({ ...settingFields, version }).openapi('Settings');

// Dashboard
export const dashboardQuery = z.strictObject({ schoolId: id.optional() });
export const dashboardResponse = z
  .object({
    students: z
      .object({
        ...{ registered: n, inactive: n, wanted: n, ready: n, stopMissing: n, morning: n, evening: n },
        byClass: z.array(z.object({ class: z.string(), students: n, withTransport: n })),
      })
      .nullable(),
    stops: z.object({ active: n, inactive: n, pickup: n, dropOff: n }).nullable(),
    buses: z
      .object({
        ...{ total: n, available: n, assigned: n, maintenance: n, unavailable: n, inactive: n },
        ...{ seats: n, seatsAvailable: n },
      })
      .nullable(),
    drivers: z.object({ active: n, available: n, withBus: n }).nullable(),
    expiring: z
      .object({
        total: n,
        expired: n,
        items: z.array(
          z.object({
            kind: z.enum(['insurance', 'fitness', 'registration', 'licence']),
            ...{ id, name: z.string(), date, state: expiry },
          }),
        ),
      })
      .nullable(),
    maintenance: z
      .array(
        z.object({
          ...{ id, busId: z.string(), bus: z.string(), type: work, status: workStatus },
          ...{ startDate: date, expectedEnd: date.nullable() },
        }),
      )
      .nullable(),
    parents: z.object({ registered: n, active: n, linked: n }).nullable(),
    openConcerns: n.nullable(),
    activity: z.object({
      everyone: z.boolean(),
      items: z.array(
        z.object({
          ...{ id, at: time, action: z.string(), outcome: z.string(), by: z.string().nullable(), target: z.string().nullable() },
        }),
      ),
    }),
  })
  .openapi('Dashboard');
