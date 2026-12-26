import { z } from 'zod';
import {
  CLOSURE_OUTCOMES,
  EXCEPTION_REASONS,
  INCIDENT_TYPES,
  POINT_STATES,
  TRIP_STATUSES,
  URGENT_TYPES,
} from '../models/tracking.js';
import { fields as f } from './accountSchemas.js';
import { day, optional, version } from './transportSchemas.js';

const { id, text, search } = f;
const moment = z.date().or(z.string());
const at = moment.nullable();
const reason = text(300);
const direction = z.enum(['morning', 'evening']);
const named = z.object({ id, name: z.string() });

export const tripQuery = z.strictObject({
  date: day.optional(),
  schoolId: id.optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  direction: direction.optional(),
  busId: id.optional(),
  driverId: id.optional(),
  search,
});
export const liveQuery = z.strictObject({
  schoolId: id.optional(),
  busId: id.optional(),
  driverId: id.optional(),
  direction: direction.optional(),
  status: z.enum(['in_progress', 'interrupted']).optional(),
});
export const summaryQuery = z.strictObject({ date: day.optional(), schoolId: id.optional() });
export const pointParams = z.object({ id, index: z.coerce.number().int().min(0).max(200) });

export const reasonBody = z.strictObject({ reason });
export const tripAttendantBody = z.strictObject({ attendantId: id.nullable(), reason });
export const busAttendantBody = z.strictObject({ version: z.number().int(), attendantId: id.nullable() });
export const attendantsResponse = z.object({
  items: z.array(z.object({ id, name: z.string(), gender: z.string(), bus: z.string().nullable() })),
});
export const ownAttendantTrips = z.object({
  items: z.array(
    z.object({
      ...{ id, date: z.string(), direction, status: z.string() },
      route: z.object({ name: z.string(), code: z.string() }),
      bus: z.object({ name: z.string(), registrationNumber: z.string() }),
      ...{ plannedStart: moment, plannedEnd: moment, students: z.number() },
      points: z.array(z.object({ name: z.string(), kind: z.string(), state: z.string(), plannedArrival: at.optional() })),
    }),
  ),
});
export const dayCancellationBody = z.strictObject({
  date: day,
  schoolId: id,
  routeIds: z.array(id).max(200).default([]),
  reason,
});
export const dayCancellationQuery = z.strictObject({ schoolId: id.optional() });
export const dayCancellationResponse = z
  .object({
    ...{ id: z.string(), schoolId: z.string(), date: z.string(), routeIds: z.array(z.string()), reason: z.string() },
    ...{ trips: z.number(), children: z.number(), by: z.string().nullish(), at, undoUntil: at, undoneAt: at },
  })
  .openapi('DayCancellation');
export const dayCancellationsResponse = z.object({ items: z.array(dayCancellationResponse) });
export const optionalReasonBody = z.strictObject({ reason: optional(300).optional() });
export const skipBody = z.strictObject({ reason });
export const requestDepartureExceptionBody = z.strictObject({
  stopIndex: z.number().int().min(0).max(200),
  reason: z.enum(EXCEPTION_REASONS.filter((r) => r !== 'all_accounted')),
  text: optional(300).default(''),
});
export const decideDepartureExceptionBody = z.strictObject({
  exceptionId: id,
  outcome: z.enum(['approved', 'refused']),
  reason: text(300),
});
export const grantDepartureExceptionBody = z.strictObject({
  stopIndex: z.number().int().min(0).max(200).nullable().default(null),
  reason: z.enum(EXCEPTION_REASONS.filter((r) => r !== 'all_accounted')),
  text: optional(300).default(''),
});
export const delayBody = z.strictObject({ minutes: z.number().int().min(1).max(240), reason });
export const incidentBody = z.strictObject({
  // SOS, unaccounted and wrong-bus reports have their own addresses.
  type: z.enum(INCIDENT_TYPES.filter((type) => !['delay', 'sos', 'unaccounted_student', 'wrong_bus'].includes(type))),
  description: optional(500).default(''),
  interrupt: z.boolean().default(false),
});
export const resolveBody = z.strictObject({ version, resolution: text(500) });
export const sosBody = z.strictObject({
  requestKey: z
    .string()
    .min(8)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/, 'may contain letters, digits, - and _'),
  location: z
    .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
    .nullable()
    .optional(),
  description: optional(500).default(''),
});
export const stillOnBusBody = z.strictObject({ studentId: id });
export const closeExceptionBody = z.strictObject({
  version,
  children: z
    .array(
      z.strictObject({
        studentId: id,
        outcome: z.enum(CLOSURE_OUTCOMES),
        reason: z.string().trim().min(10, 'must have at least 10 characters').max(300),
      }),
    )
    .min(1)
    .max(100),
});
/** Administrative closure of an abandoned trip (trips.close_admin). */
const childOutcome = z.strictObject({
  studentId: id,
  outcome: z.enum(CLOSURE_OUTCOMES),
  reason: z.string().trim().min(10, 'must have at least 10 characters').max(300),
});
export const closeAdminBody = z.strictObject({
  version,
  reason: z.string().trim().min(10, 'must have at least 10 characters').max(500),
  /** Needed exactly for the children who boarded without a drop-off. */
  children: z.array(childOutcome).max(100).default([]),
  /** Urgent incidents still open on the trip stay open; the closure needs confirmation that they were reviewed. */
  openIncidentsReviewed: z.boolean().default(false),
  /** Only in the simulation data (maintenance): record without alerting anyone. Refused for real trips. */
  suppressNotifications: z.boolean().default(false),
});
export const reassignBody = z
  .strictObject({ version, busId: id.optional(), driverId: id.optional(), reason })
  .refine((body) => body.busId || body.driverId, { message: 'Choose a bus or a driver', path: ['busId'] });
const correctedTime = z.iso.datetime().nullable().optional();
export const correctionBody = z.strictObject({
  version,
  reason,
  actualStart: correctedTime,
  actualEnd: correctedTime,
  points: z
    .array(z.strictObject({ index: z.number().int().min(0).max(200), arrivedAt: correctedTime, departedAt: correctedTime }))
    .max(200)
    .optional(),
});

/** A position from the phone. Coordinates are checked here; whether they make sense, in the service. */
const gpsPoint = z.strictObject({
  eventId: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'may contain letters, digits, - and _'),
  location: z
    .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
    .openapi({ description: '[longitude, latitude]' }),
  recordedAt: z.iso.datetime({ offset: true }).openapi({ description: 'Time on the phone when the position was taken' }),
  accuracy: z.number().min(0).max(100_000).nullable().default(null),
  speed: z.number().min(0).max(200).nullable().default(null).openapi({ description: 'Metres per second' }),
  heading: z.number().min(0).max(360).nullable().default(null),
  /** Which kind of sender took it (C1). A vehicle device gets its own endpoint later, never this one. */
  source: z.enum(['phone_web', 'phone_android']).default('phone_web'),
  /** Android's "this location is from a mock provider". null: the sender cannot tell (browsers). */
  mock: z.boolean().nullable().default(null),
});
export const positionsBody = z.strictObject({
  points: z
    .array(gpsPoint)
    .min(1)
    .max(100)
    .refine((points) => new Set(points.map((point) => point.eventId)).size === points.length, 'must not repeat an event'),
});
export const contactBody = z.strictObject({ gpsState: z.enum(['ok', 'denied', 'unavailable', 'waiting', 'inaccurate']) });

const eta = z
  .object({
    method: z.string(),
    baselineVersion: z.string().nullable(),
    modelVersion: z.string().nullable(),
    basedOn: moment,
    quality: z.string(),
    next: z.number().int().nullable(),
    delaySeconds: z.number().int().nullable(),
    estimatedEnd: at,
  })
  .nullable()
  .openapi({
    description:
      'Estimates only: by the active ETA model (method "model") or the shared baseline. Left out when the position is too old.',
  });
const clock = z
  .object({ speed: z.number(), paused: z.boolean(), simStart: moment, realStart: moment })
  .nullable()
  .openapi({ description: 'Only for simulated trips: their own clock. Without it the trip is on real time' });
export const tracking = z.object({
  state: z.enum(['not_started', 'waiting', 'live', 'delayed', 'gps_lost', 'offline', 'ended']),
  recordedAt: at,
  lastContactAt: at,
  ageSeconds: z.number().int().nullable(),
  gpsState: z.string(),
  position: z
    .object({
      location: z.array(z.number()),
      accuracy: z.number().nullable(),
      speed: z.number().nullable(),
      heading: z.number().nullable(),
      source: z.string().nullable(),
      mock: z.boolean().nullable(),
    })
    .nullable(),
  progressMeters: z.number().nullable(),
  offRoute: z.boolean(),
  eta,
  trust: z
    .object({
      state: z.enum(['trusted', 'untrusted']),
      reasons: z.array(z.string()),
      since: at,
      untrustedPoints: z.number().int(),
      position: z
        .object({
          location: z.array(z.number()),
          recordedAt: moment,
          accuracy: z.number().nullable(),
          source: z.string().nullable(),
          mock: z.boolean().nullable(),
          reasons: z.array(z.string()),
        })
        .nullable(),
    })
    .nullable()
    .openapi({
      description:
        "Office and the trip driver only, while the trip runs: whether the phone's positions are trusted (mock location, " +
        'frozen position). Untrusted positions never become the position above; position here is the newest untrusted one',
    }),
  clock,
});
const point = z.object({
  index: z.number().int(),
  kind: z.enum(['stop', 'school']),
  name: z.string(),
  code: z.string(),
  location: z.array(z.number()),
  plannedArrival: moment,
  students: z.number().int(),
  state: z.enum(POINT_STATES),
  arrivedAt: at,
  departedAt: at,
  source: z.string().nullable(),
  note: z.string(),
  departedEarly: z.object({ seconds: z.number(), exceptionId: id.nullable() }).nullable().optional(),
  estimated: at,
});
const incident = z.object({
  id,
  tripId: id,
  type: z.enum(INCIDENT_TYPES),
  description: z.string(),
  delayMinutes: z.number().nullable(),
  reportedAt: moment,
  reportedBy: z.string(),
  status: z.enum(['open', 'resolved']),
  resolution: z.string(),
  resolvedAt: at,
  resolvedBy: z.string(),
  urgent: z.boolean(),
  studentId: id.nullable(),
  acknowledgedAt: at,
  acknowledgedBy: z.string(),
  escalations: z.array(z.object({ level: z.string(), at: moment, reason: z.string(), recipients: z.number() })),
  delivery: z.enum(['pending', 'delivered', 'not_delivered']),
  familiesToldAt: at,
  /** Urgent only: people told about it, and how many of them were reached. Acknowledgement is separate. */
  reach: z.object({ told: z.number().int(), reached: z.number().int() }).nullable().optional(),
  version: z.number().int(),
});
export const tripResponse = z
  .object({
    id,
    date: z.string(),
    direction,
    status: z.enum(TRIP_STATUSES),
    schoolId: id,
    city: z.string(),
    version: z.number().int(),
    route: z.object({ id, code: z.string(), name: z.string() }),
    routeVersion: z.object({ id, number: z.number().int() }),
    bus: z.object({ id, name: z.string(), registrationNumber: z.string() }),
    driver: z.object({ id, name: z.string(), phone: z.string().nullable() }),
    attendant: z.object({ id, name: z.string(), phone: z.string().nullable(), gender: z.string() }).nullable(),
    attendantChosen: z.boolean(),
    reassigned: z.boolean(),
    plannedStart: moment,
    plannedEnd: moment,
    actualStart: at,
    actualEnd: at,
    reportedDelay: z.object({ minutes: z.number(), reason: z.string(), at: moment }).nullable(),
    reason: z.string(),
    warnings: z.array(z.string()),
    students: z.number().int(),
    points: z.array(point),
    departureExceptions: z
      .array(
        z.object({
          id,
          stopIndex: z.number().int().nullable(),
          reason: z.enum(EXCEPTION_REASONS),
          text: z.string(),
          outcome: z.string(),
          requestedByName: z.string(),
          requestedAt: moment,
          decidedByName: z.string(),
          decidedAt: at,
          decisionReason: z.string(),
        }),
      )
      .optional(),
    tracking,
    history: z
      .array(
        z.object({
          at: moment,
          action: z.string(),
          from: z.string().nullish(),
          to: z.string().nullish(),
          byName: z.string().nullish(),
          note: z.string().nullish(),
        }),
      )
      .optional(),
    corrections: z
      .array(
        z.object({
          at: moment,
          byName: z.string().nullish(),
          field: z.string(),
          from: z.string().nullable(),
          to: z.string().nullable(),
          reason: z.string(),
        }),
      )
      .optional(),
    inferredDelayCauses: z.array(z.string()).optional(),
    incidents: z.array(incident).optional(),
    closure: z
      .object({
        kind: z.enum(['exception', 'administrative']),
        at: moment,
        byName: z.string(),
        reason: z.string().optional(),
        notifications: z.object({ safety: z.string(), families: z.string() }).optional(),
        openIncidents: z.number().optional(),
        children: z.array(z.object({ studentId: id, name: z.string(), outcome: z.string(), reason: z.string() })),
      })
      .nullable()
      .optional(),
  })
  .openapi('Trip');
export const tripsResponse = z.object({ date: z.string(), items: z.array(tripResponse) }).openapi('Trips');
export const liveResponse = z.object({ items: z.array(tripResponse), at: moment }).openapi('LiveTrips');
export const driverTripsResponse = z
  .object({ date: z.string(), today: z.array(tripResponse), recent: z.array(tripResponse) })
  .openapi('DriverTrips');
export const shapeResponse = z.object({
  geometry: z.object({ type: z.string(), coordinates: z.array(z.array(z.number())) }).nullable(),
  points: z.array(z.object({ index: z.number().int(), name: z.string(), kind: z.string(), location: z.array(z.number()) })),
});
export const positionsResponse = z.object({
  results: z.array(
    z.object({
      eventId: z.string(),
      result: z.enum(['accepted', 'late', 'inaccurate', 'duplicate', 'rejected']),
      reason: z.string().optional(),
      /** Stored for the office but not trusted (mock location, frozen position): never shown as the bus position. */
      trust: z.enum(['untrusted']).optional(),
    }),
  ),
  tracking,
});
export const contactResponse = z.object({ tracking });
export const historyResponse = z.object({
  tripId: id,
  points: z.array(
    z.object({
      location: z.array(z.number()),
      recordedAt: moment,
      speed: z.number().nullable(),
      accuracy: z.number().nullable(),
      quality: z.string(),
      mock: z.boolean().nullable(),
      trustReasons: z.array(z.string()),
    }),
  ),
});
export const incidentsQuery = z.strictObject({
  status: z.enum(['open', 'resolved']).optional(),
  /** Only urgent incidents nobody has acknowledged yet: the office banner. */
  urgent: z.enum(['open', 'active']).optional(),
  date: day.optional(),
  schoolId: id.optional(),
});
export const incidentsResponse = z.object({
  items: z.array(
    incident.extend({
      trip: z.object({ id, route: z.string(), code: z.string(), date: z.string() }).nullable(),
      bus: named.extend({ registrationNumber: z.string() }).nullable(),
      driver: named.extend({ phone: z.string().nullable() }).nullable(),
    }),
  ),
});
export const okResponse = z.object({ ok: z.boolean() });
export const accessQuery = z.strictObject({
  tripId: id.optional(),
  studentId: id.optional(),
  outcome: z.enum(['allowed', 'refused']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export const accessResponse = z.object({
  items: z.array(
    z.object({
      id,
      userName: z.string(),
      role: z.string(),
      channel: z.string(),
      tripId: id.nullable(),
      startedAt: moment,
      endedAt: at,
      studentId: id.nullable(),
      method: z.string().nullable(),
      outcome: z.string(),
      reason: z.string().nullable(),
    }),
  ),
});
const count = z.number().int();
export const summaryResponse = z
  .object({
    date: z.string(),
    statuses: z.object({
      scheduled: count,
      ready: count,
      in_progress: count,
      interrupted: count,
      completed: count,
      cancelled: count,
      closed: count,
    }),
    total: count,
    notStartedLate: count,
    sharingGps: count,
    stale: count,
    behind: count,
    openIncidents: count,
    durations: z.array(
      z.object({ id, route: z.string(), direction, plannedMinutes: z.number(), actualMinutes: z.number().nullable() }),
    ),
  })
  .openapi('TripSummary');

export const URGENT_INCIDENT_TYPES = URGENT_TYPES;
export const deviceTokenBody = z.strictObject({
  token: z.string().min(20).max(4096),
  platform: z.enum(['web', 'android']),
});
export const deviceTokenRemoveBody = z.strictObject({ token: z.string().min(20).max(4096) });
/** The Firebase web app's public configuration, for browsers (FCM_WEB_CONFIG_JSON); null when browsers get no alerts. */
const pushWebConfig = z
  .object({
    config: z.object({
      apiKey: z.string(),
      projectId: z.string(),
      messagingSenderId: z.string(),
      appId: z.string(),
      authDomain: z.string().optional(),
      storageBucket: z.string().optional(),
      measurementId: z.string().optional(),
    }),
    vapidKey: z.string(),
  })
  .nullable();
export const pushReceiptBody = z.strictObject({ receipt: z.string().min(10).max(400) });
export const pushStatusResponse = z
  .object({ configured: z.boolean(), provider: z.enum(['fcm']).nullable(), web: pushWebConfig })
  .openapi('PushStatus');
export const emergencyResponse = z.object({
  schools: z.array(
    z.object({
      schoolId: id,
      name: z.string(),
      officePhone: z.string().nullable(),
      steps: z.string(),
    }),
  ),
  numbers: z.array(z.object({ number: z.string(), label: z.string() })),
  phoneAlerts: z.object({ configured: z.boolean() }),
});
export const incidentResponse = z.object({ incident });
