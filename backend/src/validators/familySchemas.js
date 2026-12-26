import { z } from 'zod';
import { POINT_STATES } from '../models/tracking.js';
import { fields as f } from './accountSchemas.js';

const { id, page, date, relationship, pageOf } = f;
const moment = z.date().or(z.string());
const at = moment.nullable();
const n = z.number().int();
const direction = z.enum(['morning', 'evening']);
const bus = z.object({ name: z.string(), registrationNumber: z.string() }).nullable();
/** Only the child's own location and the school ever appear as a place. */
const place = z.object({ name: z.string(), location: z.array(z.number()).length(2) }).nullable();
const visit = z
  .object({ name: z.string(), planned: moment, state: z.enum(POINT_STATES), arrivedAt: at, departedAt: at })
  .nullable();

export const LEG_STATUSES = [
  ...['scheduled', 'on_the_way', 'on_time', 'approaching', 'delayed', 'arrived', 'stop_completed', 'stop_missed'],
  'dropped_off',
  ...['gps_lost', 'offline', 'interrupted', 'completed', 'cancelled', 'closed'],
];
const leg = z
  .object({
    key: z.string().openapi({ description: 'Names this view of the trip. Children with the same trip and location share it' }),
    tripId: id,
    direction,
    status: z.enum(LEG_STATUSES),
    tracking: z.boolean(),
    trackingReason: z.string().nullable(),
    target: z.enum(['stop', 'school']),
    planned: at,
    estimated: at,
    delaySeconds: n.nullable(),
    remainingStops: n.nullable(),
    estimateQuality: z.string().nullable(),
    estimateMethod: z.string().nullable(),
    reportedDelayMinutes: n.nullable(),
    stop: visit,
    school: visit,
    plannedStart: moment,
    startedAt: at,
    endedAt: at,
    freshness: z.object({
      ...{ state: z.string(), recordedAt: at, lastContactAt: at, ageSeconds: n.nullable() },
      clock: z.object({ speed: z.number(), paused: z.boolean(), simStart: moment, realStart: moment }).nullable(),
    }),
    position: z.object({ location: z.array(z.number()).length(2), heading: z.number().nullable() }).nullable(),
  })
  .nullable()
  .openapi('ChildTrip', {
    description: "A child's view of today's trip. The position is given only while the bus may be followed",
  });

const child = z.object({
  ...{ id, name: z.string(), class: z.string(), section: z.string(), date, relationship },
  directions: z.array(
    z.object({
      direction,
      transport: z.enum(['not_used', 'no_seat', 'waiting_list', 'seat', 'upcoming', 'suspended', 'ended', 'cancelled']),
      waitingList: z.boolean(),
      from: date.nullable(),
      suspension: z.object({ from: date, to: date }).nullable(),
      stop: place,
      school: place,
      planned: at,
      schoolPlanned: at,
      operatingDays: z.array(n),
      route: z.object({ name: z.string(), code: z.string() }).nullable(),
      bus,
      driver: z.object({ name: z.string() }).nullable(),
      notToday: z.string().nullable(),
      leg,
    }),
  ),
});
export const childrenResponse = z.object({ date, items: z.array(child) }).openapi('OwnChildren');
export const childResponse = child.openapi('OwnChild');
export const studentPortalResponse = child
  .omit({ relationship: true })
  .extend({ studentCode: z.string() })
  .openapi('OwnStudentTransport');
/** Live messages are cut to the same fields as the answers of the API. */
export const legMessage = leg;
export const childDirections = child.shape.directions;

export const scheduleQuery = z.strictObject({ days: z.coerce.number().int().min(1).max(14).default(7) });
const planned = z
  .object({ runs: z.boolean(), reason: z.string().nullable(), planned: at, schoolPlanned: at, stop: z.string().nullable(), bus })
  .nullable();
export const scheduleResponse = z
  .object({ items: z.array(z.object({ date, morning: planned, evening: planned })) })
  .openapi('ChildSchedule');
export const historyQuery = z.strictObject({ ...page, direction: direction.optional() });
export const historyResponse = pageOf(
  z.object({
    ...{ id, date, direction, outcome: z.enum(['completed', 'cancelled', 'closed']), bus, stop: visit, school: visit },
    ...{ startedAt: at, endedAt: at, delaySeconds: n.nullable(), reportedDelayMinutes: n.nullable() },
  }),
).openapi('ChildHistory');
