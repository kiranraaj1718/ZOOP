import { z } from 'zod';
import { fields as f } from './accountSchemas.js';
import { coordinates } from './schemas.js';
import { day, exportOf, optional, sortBy, unique, version } from './transportSchemas.js';

const { id, text, date, time, page, search, pageOf } = f;

const direction = z.enum(['morning', 'evening']);
const reason = text(200);
const n = z.number().int();
const named = z.object({ id, name: z.string() });
const second = n.min(0).max(86_399).openapi({ description: 'Seconds after midnight in the time zone of the school' });
/** Calculated times can lie outside the day while a draft is not finished. */
const clock = n.openapi({ description: 'Seconds after midnight' });
const weekdays = z.array(n.min(0).max(6)).max(7).refine(unique, 'must not repeat a day').openapi({ description: '0 is Sunday' });
const range = z.object({ from: date, to: date.nullable() });
const problem = z.object({ code: z.string(), message: z.string() });

// Routes
const routeStatus = z.enum(['draft', 'published', 'inactive', 'archived']);
const stops = z.array(z.strictObject({ stopId: id, dwellSeconds: n.min(0).max(1800) })).max(60);
const bufferPercent = n
  .min(0)
  .max(200)
  .openapi({ description: 'Added to the driving time, because the road network knows no traffic' });

export const createRouteBody = z.strictObject({ schoolId: id.optional(), name: text(80), direction });
export const renameRouteBody = z.strictObject({ version, name: text(80) });
export const duplicateRouteBody = z.strictObject({ name: text(80), opposite: z.boolean().default(false) });
export const saveDraftBody = z
  .strictObject({
    version: version.nullable().openapi({ description: 'Version of the draft that was read, or null to start a new one' }),
    ...{ busId: id.nullable(), driverId: id.nullable(), stops, schoolTime: second, bufferPercent, operatingDays: weekdays },
    ...{ effectiveFrom: day, effectiveTo: day.nullable().default(null), reason: optional(300).default('') },
  })
  .refine((body) => !body.effectiveTo || body.effectiveTo >= body.effectiveFrom, {
    path: ['effectiveTo'],
    message: 'must not be before the first day',
  });
export const draftVersionBody = z.strictObject({ version });
export const publishBody = z.strictObject({ version, fingerprint: z.string().length(32) });
export const restoreBody = z.strictObject({ reason });
export const routeStatusBody = z.strictObject({ version, status: z.enum(['inactive', 'archived']), reason });
export const previewBody = z.strictObject({
  schoolId: id.optional(),
  direction,
  stops: stops.min(1),
  schoolTime: second,
  bufferPercent,
});
export const versionParams = z.object({ id, number: z.coerce.number().int().min(1).max(100_000) });
export const compareQuery = z.strictObject({ from: z.coerce.number().int().min(1), to: z.coerce.number().int().min(1) });
export const usableStopsQuery = z.strictObject({ schoolId: id.optional(), direction });

const routeFilters = { search, schoolId: id.optional(), direction: direction.optional() };
export const routesQuery = z.strictObject({
  ...{ ...page, ...routeFilters, status: routeStatus.optional(), busId: id.optional(), driverId: id.optional() },
  sort: sortBy('name', 'code', 'direction', 'status'),
});
export const routesExport = exportOf(routesQuery);
export const routesResponse = pageOf(
  z.object({
    ...{ id, code: z.string(), name: z.string(), schoolId: id, city: z.string(), direction, status: routeStatus },
    ...{ number: n.nullable(), bus: named.nullable(), driver: named.nullable(), stops: n, operatingDays: z.array(n) },
    ...{ start: clock.nullable(), end: clock.nullable(), distanceMeters: n.nullable(), effectiveFrom: date.nullable() },
    ...{ seats: n.nullable(), students: n, problems: z.array(z.string()) },
  }),
).openapi('Routes');

const line = z.object({ type: z.literal('LineString'), coordinates: z.array(coordinates) });
export const calculationResponse = z
  .object({
    at: time,
    legs: z.array(z.object({ distanceMeters: z.number(), drivingSeconds: z.number() })),
    ...{ distanceMeters: n, drivingSeconds: n, bufferSeconds: n, dwellSeconds: n, totalSeconds: n },
    ...{ start: clock, end: clock, arrivals: z.array(clock), geometry: line.nullable() },
  })
  .openapi('RouteCalculation', { description: 'From the road network. Times are estimates, not live traffic' });
const summary = z.object({
  ...{ distanceMeters: n.nullable(), totalSeconds: n.nullable(), stops: n, students: n.nullable(), freeSeats: n.nullable() },
});
const versionFields = {
  ...{ id, version, number: n, status: z.enum(['draft', 'published']), basedOn: n.nullable(), reason: z.string() },
  bus: named.extend({ registrationNumber: z.string(), capacity: n }).nullable(),
  driver: named.nullable(),
  ...{ schoolTime: clock, bufferPercent: n, operatingDays: z.array(n), effectiveFrom: date, effectiveTo: date.nullable() },
  ...{ createdBy: z.string(), createdAt: time, publishedBy: z.string().nullable(), publishedAt: time.nullable(), summary },
};
export const routeVersionResponse = z
  .object({
    ...versionFields,
    school: named.extend({ location: coordinates }),
    stops: z.array(
      z.object({
        ...{ id, code: z.string(), name: z.string(), location: coordinates, dwellSeconds: n },
        ...{ arrival: clock.nullable(), students: n },
      }),
    ),
    calculation: calculationResponse.nullable(),
  })
  .openapi('RouteVersion');
export const routeResponse = z
  .object({
    ...{ id, version, code: z.string(), name: z.string(), city: z.string(), schoolId: id, direction, status: routeStatus },
    ...{ current: routeVersionResponse.nullable(), draft: routeVersionResponse.nullable(), problems: z.array(problem) },
    versions: z.array(z.object({ ...versionFields, stopCount: n, calculated: z.boolean(), period: range.nullable() })),
    calculationError: z.string().nullish().openapi({ description: 'Why the road distances could not be calculated' }),
  })
  .openapi('Route');
export const checkResponse = z.object({ problems: z.array(problem), fingerprint: z.string(), version: n }).openapi('RouteCheck');
export const compareResponse = z
  .object({
    ...{ before: routeVersionResponse, after: routeVersionResponse },
    changes: z.object({
      ...{ stopsAdded: z.array(z.string()), stopsRemoved: z.array(z.string()), orderChanged: z.boolean() },
      ...{ scheduleChanged: z.boolean(), busChanged: z.boolean(), driverChanged: z.boolean() },
    }),
  })
  .openapi('RouteComparison');
export const versionsQuery = z.strictObject({
  ...{ ...page, ...routeFilters, status: z.enum(['draft', 'published']).optional() },
  sort: sortBy('-createdAt', 'publishedAt', 'route.name', 'number'),
});
export const versionsResponse = pageOf(
  z.object({
    ...{ id, route: named.extend({ code: z.string() }), direction, number: n, status: z.string(), basedOn: n.nullable() },
    ...{ reason: z.string(), stops: n, distanceMeters: n.nullable(), totalSeconds: n.nullable(), period: range.nullable() },
    ...{ createdBy: z.string(), createdAt: time, publishedBy: z.string().nullable(), publishedAt: time.nullable() },
  }),
).openapi('RouteVersions');
export const usableStopsResponse = z
  .object({
    ...{ school: named.extend({ location: coordinates }), schoolTime: clock, operatingDays: z.array(n) },
    serviceArea: z.array(z.number()).length(4),
    items: z.array(
      z.object({
        ...{ id, code: z.string(), name: z.string(), location: coordinates, students: n, withSeat: n },
        routes: z.array(z.string()),
      }),
    ),
  })
  .openapi('RouteStops');

export const scheduleQuery = z.strictObject({ date: day.optional(), schoolId: id.optional() });
export const scheduleResponse = z
  .object({
    date,
    holidays: z.array(z.object({ school: z.string(), name: z.string() })),
    items: z.array(
      z.object({
        ...{ routeId: id, code: z.string(), name: z.string(), direction, number: n, start: clock, end: clock },
        bus: named.extend({ registrationNumber: z.string(), capacity: n }).nullable(),
        ...{ driver: named.nullable(), operatingDays: z.array(n), runs: z.boolean(), reason: z.string().nullable() },
        ...{ students: n, stops: z.array(named.extend({ arrival: clock.nullable() })) },
        problems: z.array(z.string()).openapi({ description: 'Why the plan cannot be kept on this day' }),
      }),
    ),
  })
  .openapi('Schedule');

// Seats
const seatState = z.enum(['current', 'upcoming', 'suspended', 'ended', 'cancelled']);
const event = z.object({ at: time, action: z.string(), by: z.string(), note: z.string() });
const student = named.extend({ studentCode: z.string(), class: z.string(), section: z.string() });
export const allocateBody = z.strictObject({
  items: z
    .array(z.strictObject({ studentId: id, direction, routeId: id, stopId: id.optional() }))
    .min(1)
    .max(200),
  ...{ from: day, to: day.nullable().default(null) },
  mode: z
    .enum(['together', 'separate'])
    .default('together')
    .openapi({ description: 'together: all seats or none. separate: each seat for itself' }),
  replace: z.boolean().default(false).openapi({ description: 'End an existing seat of the same direction' }),
  source: z.enum(['manual', 'suggested']).default('manual'),
  overrideReason: optional(200).optional().openapi({ description: 'Why waiting students are passed over' }),
});
export const allocateResponse = z
  .object({
    results: z.array(
      z.object({
        ...{ studentId: id, direction, routeId: id, ok: z.boolean(), allocationId: id.nullable() },
        ...{ code: z.string().nullable(), message: z.string().nullable() },
      }),
    ),
  })
  .openapi('AllocationResult');
export const cancelSeatBody = z.strictObject({ version, from: day.optional(), reason });
export const suspendSeatBody = z.strictObject({ version, from: day, to: day, reason });
export const resumeSeatBody = z.strictObject({ version });
const allocation = z.object({
  ...{ id, version, direction, state: seatState, student: student.nullish(), source: z.string() },
  ...{ route: named.extend({ code: z.string() }).nullish(), stop: named.extend({ code: z.string() }).nullish() },
  ...{ startDate: date, endDate: date.nullable() },
  suspension: z.object({ from: date, to: date, reason: z.string() }).nullable(),
});
export const allocationResponse = allocation.extend({ events: z.array(event) }).openapi('SeatAllocation');
export const studentSeatsResponse = z
  .object({
    seats: z.array(allocationResponse),
    requests: z.array(
      z.object({ id, direction, status: z.string(), reason: z.string(), requestedAt: time, events: z.array(event) }),
    ),
  })
  .openapi('StudentSeats');
export const allocationsQuery = z.strictObject({
  ...{ ...page, ...routeFilters, routeId: id.optional() },
  state: z.enum(['current', 'upcoming', 'ended', 'cancelled']).optional(),
  sort: sortBy('student.name', 'startDate', 'route.name', 'direction'),
});
export const allocationsExport = exportOf(allocationsQuery);
export const allocationsResponse = pageOf(allocation).openapi('SeatAllocations');

const shortText = z.string().trim().max(10).optional();
const demandFilters = {
  ...{ schoolId: id.optional(), class: shortText, section: shortText, stopId: id.optional() },
  ...{ routeId: id.optional(), busId: id.optional(), direction: direction.optional() },
};
export const summaryQuery = z.strictObject(demandFilters);
const directionFigures = z.object({
  ...{ demand: n, allocated: n, unallocated: n, waiting: n, suspended: n, seats: n, used: n, free: n },
});
export const summaryResponse = z
  .object({
    ...{ date, students: n, both: n, morning: directionFigures, evening: directionFigures, fullTrips: n, tripsWithSeats: n },
    trips: z.array(
      z.object({
        ...{ routeId: id, route: z.string(), direction, bus: named.nullable(), start: clock.nullable() },
        ...{ seats: n, students: n, problems: z.array(z.string()) },
      }),
    ),
    conflicts: z.array(z.object({ routeId: id.nullable(), studentId: id.nullable(), name: z.string(), message: z.string() })),
  })
  .openapi('AllocationSummary');
const sideState = z.enum(['none', 'waiting', 'current', 'upcoming', 'suspended']);
export const seatStudentsQuery = z.strictObject({
  ...{ ...page, search, ...demandFilters },
  state: z.enum(['none', 'waiting', 'allocated', 'upcoming', 'suspended']).optional(),
  sort: sortBy('name', 'class', 'studentCode'),
});
const side = z
  .object({
    ...{ state: sideState, stop: named.nullable() },
    seat: z
      .object({
        ...{ id, version, startDate: date, endDate: date.nullable() },
        route: named.extend({ bus: z.string() }),
      })
      .nullable(),
  })
  .nullable();
export const seatStudentsResponse = pageOf(student.extend({ schoolId: id, morning: side, evening: side })).openapi(
  'SeatStudents',
);

export const suggestQuery = z.strictObject({ studentId: id, direction, from: day.optional() });
export const suggestResponse = z
  .object({
    stop: named,
    roadsAvailable: z.boolean(),
    items: z.array(
      z.object({
        ...{ routeId: id, route: z.string(), code: z.string(), bus: named.nullable(), driver: named.nullable() },
        ...{ start: clock.nullable(), capacity: n, free: n, reserved: n, served: z.boolean(), reasons: z.array(z.string()) },
        extraMeters: n.nullable().openapi({ description: 'Extra distance by road if the bus stopped here as well' }),
        nearest: named.extend({ roadMeters: n }).nullable(),
      }),
    ),
  })
  .openapi('SeatSuggestions');
export const planBody = z.strictObject({
  ...{ schoolId: id.optional(), studentIds: z.array(id).min(1).max(500).optional(), from: day.optional() },
  directions: z.array(direction).min(1).max(2).refine(unique).default(['morning', 'evening']),
  limit: n.min(1).max(200).default(200),
});
const planned = { studentId: id, name: z.string(), class: z.string(), direction, stop: z.string().nullable() };
export const planResponse = z
  .object({
    from: date,
    proposals: z.array(z.object({ ...planned, routeId: id, route: z.string(), bus: z.string() })),
    unplaced: z.array(z.object({ ...planned, reason: z.string() })),
    unplacedTotal: n,
  })
  .openapi('SeatPlan');

// Waiting list
const waitingState = z.enum(['waiting', 'seat_available', 'allocated', 'cancelled', 'expired']);
export const waitingQuery = z.strictObject({ ...page, ...routeFilters, state: waitingState.optional() });
export const waitingExport = exportOf(waitingQuery);
export const addWaitingBody = z.strictObject({
  ...{ studentId: id, direction, stopId: id.optional(), preferredRouteId: id.nullable().default(null) },
  ...{ expiresOn: day.nullable().default(null), reason },
});
export const addedResponse = z.object({ id }).openapi('Added');
export const cancelWaitingBody = z.strictObject({ version, reason });
export const priorityBody = z.strictObject({ version, priority: n.min(0).max(9), reason });
export const allocateWaitingBody = z.strictObject({
  ...{ version, routeId: id, from: day.optional(), overrideReason: optional(200).optional() },
});
export const waitingResponse = pageOf(
  z.object({
    ...{ id, version, direction, state: waitingState, student: student.nullish(), stop: named.nullish() },
    ...{ preferredRoute: named.nullable(), position: n.nullable(), requestedAt: time, expiresOn: date.nullable() },
    place: named.extend({ bus: z.string() }).nullable().openapi({ description: 'Route with a free seat for this request' }),
    ...{ reason: z.string(), priority: n, priorityReason: z.string(), events: z.array(event) },
  }),
).openapi('WaitingList');
