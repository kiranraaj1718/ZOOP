import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const options = { timestamps: true, strict: 'throw', optimisticConcurrency: true };
const sub = (fields) => new Schema(fields, { _id: false });
const optionalText = (maxlength) => ({ type: String, trim: true, maxlength, default: '' });
const when = { type: Date, default: null };

/**
 * "closed": ended by an administrator because it was abandoned or interrupted and never completed (administrative
 * closure). It is not a successful completion: reports, on-time figures and the ETA model leave it out.
 */
export const TRIP_STATUSES = ['scheduled', 'ready', 'in_progress', 'interrupted', 'completed', 'cancelled', 'closed'];
/** States in which a trip is over. */
export const ENDED_STATUSES = ['completed', 'cancelled', 'closed'];
/** A bus is on the road in these states, so it may share its position and nobody else may use it. */
export const ACTIVE_STATUSES = ['in_progress', 'interrupted'];
export const POINT_STATES = ['pending', 'arrived', 'departed', 'skipped', 'passed'];
export const INCIDENT_TYPES = [
  'delay',
  'breakdown',
  'accident',
  'medical',
  'traffic',
  'road_closed',
  'other',
  'sos',
  'unaccounted_student',
  'wrong_bus',
  'overdue_unverified',
];
/** Incidents the office must act on at once: they go to the school's responders and escalate if nobody answers. */
export const URGENT_TYPES = ['sos', 'accident', 'medical', 'unaccounted_student', 'wrong_bus', 'overdue_unverified'];
/** Who closed a trip with children not accounted for, and what each child's outcome was (owner decision). */
export const CLOSURE_OUTCOMES = ['handed_to_school', 'collected_by_parent', 'recorded_in_error', 'other'];
/** Authorised exceptions allowing early departure from a pickup stop (add-manual-notifications Phase B). */
export const EXCEPTION_REASONS = ['all_accounted', 'road_closure', 'office_instruction', 'other'];
export const EXCEPTION_OUTCOMES = ['pending', 'approved', 'refused'];

/** GeoJSON point: [longitude, latitude]. */
const point = sub({ type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: { type: [Number], required: true } });

const event = sub({
  at: { type: Date, required: true },
  action: { type: String, required: true },
  from: String,
  to: String,
  byId: ObjectId,
  byName: String,
  note: optionalText(300),
});

/**
 * One point of the trip, in driving order. Morning: the locations and then the school. Evening: the school
 * and then the locations. "segment" is the road from the point before to this one; the first point has none.
 */
const tripPoint = sub({
  kind: { type: String, enum: ['stop', 'school'], required: true },
  stopId: { type: ObjectId, default: null },
  code: String,
  name: { type: String, required: true },
  location: { type: [Number], required: true },
  dwellSeconds: { type: Number, required: true, min: 0 },
  geofenceRadius: { type: Number, default: 100 },
  segmentMeters: { type: Number, default: 0 },
  segmentSeconds: { type: Number, default: 0 },
  /** From the timetable of the version. */
  plannedArrival: { type: Date, required: true },
  students: { type: Number, default: 0 },
  state: { type: String, enum: POINT_STATES, default: 'pending' },
  arrivedAt: when,
  departedAt: when,
  /** "driver", "gps" or "office", so it stays clear who decided. */
  source: { type: String, default: null },
  note: optionalText(200),
  /** Set when departure from a pickup stop occurred before plannedArrival (add-manual-notifications Phase B). */
  departedEarly: {
    type: sub({ seconds: Number, exceptionId: { type: ObjectId, default: null } }),
    default: null,
  },
});

const departureException = sub({
  _id: { type: ObjectId, required: true },
  /** Null means the exception covers the rest of the trip (authorised in advance by the office). */
  stopIndex: { type: Number, default: null },
  reason: { type: String, enum: EXCEPTION_REASONS, required: true },
  text: optionalText(300),
  outcome: { type: String, enum: EXCEPTION_OUTCOMES, required: true },
  requestedById: { type: ObjectId, default: null },
  requestedByName: { type: String, default: '' },
  requestedAt: { type: Date, required: true },
  decidedById: { type: ObjectId, default: null },
  decidedByName: { type: String, default: '' },
  decidedAt: when,
  decisionReason: optionalText(300),
});

const correction = sub({
  at: { type: Date, required: true },
  byId: ObjectId,
  byName: String,
  field: { type: String, required: true },
  from: Schema.Types.Mixed,
  to: Schema.Types.Mixed,
  reason: { type: String, required: true, maxlength: 300 },
});

/**
 * A trip is one run of a route on one day. It copies what it needs from the published version, which itself
 * never changes, so later changes of the route cannot touch a trip that is running or over.
 */
export const tripSchema = new Schema(
  {
    serviceDate: { type: Date, required: true },
    schoolId: { type: ObjectId, required: true, ref: 'School' },
    city: { type: String, required: true },
    timeZone: { type: String, required: true },
    direction: { type: String, enum: ['morning', 'evening'], required: true },
    routeId: { type: ObjectId, required: true, ref: 'Route' },
    routeCode: { type: String, required: true },
    routeName: { type: String, required: true },
    versionId: { type: ObjectId, required: true, ref: 'RouteVersion' },
    versionNumber: { type: Number, required: true },
    busId: { type: ObjectId, required: true, ref: 'Bus' },
    driverId: { type: ObjectId, required: true, ref: 'Driver' },
    /** Set when the office chose another bus or driver for this one trip. Later route changes keep it. */
    reassigned: { type: Boolean, default: false },
    status: { type: String, enum: TRIP_STATUSES, default: 'scheduled', required: true },
    /** True while in progress or interrupted. The database allows one such trip per bus and per driver. */
    active: { type: Boolean, default: false },
    bufferPercent: { type: Number, required: true },
    plannedStart: { type: Date, required: true },
    plannedEnd: { type: Date, required: true },
    actualStart: when,
    actualEnd: when,
    /** Set once a deduplicated normal trip_overdue reminder was sent for this overdue running trip. */
    overdueAlertedAt: when,
    points: [tripPoint],
    /** Students with a seat on this day, when the trip was planned or started. Names stay with the students. */
    studentIds: [ObjectId],
    /** Students the driver recorded as dropped off: their parents no longer see the bus (Phase 11). */
    trackingEndedFor: [ObjectId],
    /** Delay the driver reported, as a condition of the trip, not a status. */
    reportedDelay: { type: sub({ minutes: Number, reason: String, at: Date }), default: null },
    reason: optionalText(300),
    /**
     * The attendant of this trip (add-fleet-compliance-operations). Until "attendantChosen", the bus's attendant
     * counts; the office can choose another, or none, for one trip. Fixed when the trip starts.
     */
    attendantId: { type: ObjectId, default: null },
    attendantChosen: { type: Boolean, default: false },
    /** Set while the trip is cancelled as part of a whole day (add-fleet-compliance-operations). */
    dayCancellationId: { type: ObjectId, default: null },
    /** Only for simulated trips: the run that drives it, and its own clock (see services/simClock.js). */
    simulationRunId: { type: ObjectId, default: null },
    clock: { type: sub({ speed: Number, simStart: Date, realStart: Date, paused: Boolean }), default: null },
    /** Problems known when the trip was planned, such as an expired certificate. */
    warnings: [String],
    history: [event],
    corrections: [correction],
    /** Requests and authorisations to depart from pickup stops before plannedArrival (Phase B). */
    departureExceptions: { type: [departureException], default: [] },
    /**
     * Set when an authorised user closed the trip although boarded children had no drop-off ("exception", status
     * completed), or ended an abandoned trip ("administrative", status closed). Attendance rows are never changed:
     * the record stays honest that no drop-off was recorded.
     */
    closure: {
      type: sub({
        kind: { type: String, enum: ['exception', 'administrative'], required: true },
        at: { type: Date, required: true },
        byId: ObjectId,
        byName: String,
        /** Administrative closure: why, and what was told to whom. */
        reason: { type: String, maxlength: 500 },
        notifications: {
          type: sub({
            safety: { type: String, enum: ['sent', 'none_needed', 'suppressed_simulation'] },
            families: { type: String, enum: ['not_sent', 'suppressed_simulation'] },
          }),
          default: undefined,
        },
        /** Urgent incidents still open at closure: they stay open until a person resolves them. */
        openIncidents: { type: Number },
        children: [
          sub({
            studentId: { type: ObjectId, required: true },
            name: String,
            outcome: { type: String, enum: CLOSURE_OUTCOMES, required: true },
            reason: { type: String, required: true, maxlength: 300 },
          }),
        ],
      }),
      default: null,
    },
  },
  options,
);
tripSchema.index({ routeId: 1, serviceDate: 1 }, { unique: true });
tripSchema.index({ busId: 1 }, { name: 'one_active_trip_per_bus', unique: true, partialFilterExpression: { active: true } });
tripSchema.index(
  { driverId: 1 },
  { name: 'one_active_trip_per_driver', unique: true, partialFilterExpression: { active: true } },
);
tripSchema.index({ serviceDate: 1, status: 1 });
tripSchema.index({ driverId: 1, serviceDate: -1 });
tripSchema.index({ busId: 1, serviceDate: -1 });
tripSchema.index({ schoolId: 1, serviceDate: -1 });
// A parent's history of one child.
tripSchema.index({ studentIds: 1, serviceDate: -1 });
tripSchema.pre('validate', function setActive() {
  this.active = ACTIVE_STATUSES.includes(this.status);
});

/**
 * Every accepted GPS point. Not a time-series collection, because those cannot have the unique index that
 * stops a point from being stored twice. Points expire after the retention time.
 */
export const gpsPointSchema = new Schema(
  {
    tripId: { type: ObjectId, required: true },
    /** Made by the phone, so a point sent twice is recognised. Extra headroom fits ~0/~1 confirmation suffixes. */
    eventId: { type: String, required: true, maxlength: 68 },
    busId: { type: ObjectId, required: true },
    location: { type: point, required: true },
    accuracy: { type: Number, default: null },
    speed: { type: Number, default: null },
    heading: { type: Number, default: null },
    source: { type: String, enum: ['phone_web', 'phone_android', 'vehicle_device'], default: 'phone_web' },
    /** Android reported a mock location provider; null when the sender cannot tell. Kept and marked, never dropped. */
    mock: { type: Boolean, default: null },
    /** Time on the phone when the position was taken. */
    recordedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    /**
     * live: became the current position. late: arrived after a newer one. inaccurate: too imprecise to show.
     * untrusted: possibly not where the bus is (gpsTrust.js); kept for the office, never shown to families.
     */
    quality: { type: String, enum: ['live', 'late', 'inaccurate', 'after_end', 'untrusted'], required: true },
    /** Why an untrusted point is not trusted (gpsTrust.js). Left out of the other points. */
    trustReasons: {
      type: [{ type: String, enum: ['mock_location', 'frozen_position', 'unconfirmed'] }],
      default: undefined,
    },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
gpsPointSchema.index({ tripId: 1, eventId: 1 }, { unique: true });
gpsPointSchema.index({ tripId: 1, recordedAt: 1 });
gpsPointSchema.index({ location: '2dsphere' });
gpsPointSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const eta = sub({
  method: { type: String, required: true },
  baselineVersion: String,
  /** The ETA model that made it (Phase 9), when the method is "model". */
  modelVersion: String,
  /** Time of the position the estimate was made from. */
  basedOn: { type: Date, required: true },
  quality: { type: String, required: true },
  next: { type: Number, default: null },
  /** method: what gave this time, "model" or "baseline" (past the model's horizon). held: shifted by pickup waiting. */
  points: [sub({ index: Number, planned: Date, estimated: Date, method: String, held: { type: Boolean, default: undefined } })],
});

/**
 * The newest accepted position of each running trip, changed only by a newer one. Kept apart from the trip
 * because it changes every 10 seconds. _id is the trip.
 */
export const latestPositionSchema = new Schema(
  {
    _id: ObjectId,
    busId: { type: ObjectId, required: true },
    driverId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    location: { type: point, default: null },
    accuracy: { type: Number, default: null },
    speed: { type: Number, default: null },
    heading: { type: Number, default: null },
    source: { type: String, default: null },
    mock: { type: Boolean, default: null },
    recordedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    /** Metres along the road shape of the version, and whether the bus is away from it. */
    progress: { type: sub({ meters: Number, offRoute: Boolean }), default: null },
    eta: { type: eta, default: null },
    /** The phone's last message of any kind, and what it said about its GPS. */
    lastContactAt: { type: Date, default: null },
    gpsState: { type: String, default: 'unknown' },
    /** The point the bus was first seen inside, and when. A second position inside counts as arrival. */
    inside: { type: sub({ index: Number, since: Date }), default: null },
    /** Points that were refused as a jump. Three that agree with each other replace the reference. */
    suspects: [sub({ location: [Number], recordedAt: Date, accuracy: Number })],
    /**
     * Predicted delay of each upcoming point (Phase 10). "episode" counts how often the point became late;
     * with the trip and the stop it gives the stable delay event ID of the contract.
     */
    delays: [sub({ index: Number, episode: Number, delayed: Boolean, seconds: Number })],
    /** Predicted early-running state of each upcoming stop (Phase B), next to delays. */
    early: [sub({ index: Number, episode: Number, early: Boolean, seconds: Number })],
    /** Points whose families were told the bus is close. */
    approached: [Number],
    /** What was already told about missed stops, early arrivals, leaving the route and unexpected stops (tripWatch.js). */
    watch: { type: Schema.Types.Mixed, default: null },
    /**
     * Whether the phone's positions are trusted (gpsTrust.js): the state, its episode for one alert each, the newest
     * untrusted position for the office, and the counters that decide when trust returns. null: always trusted.
     */
    trust: { type: Schema.Types.Mixed, default: null },
    /**
     * GPS loss and phone-offline episodes, judged by the safety sweep (safetyService.js). Kept apart from "watch",
     * which every new position rewrites, so a position arriving during a sweep cannot undo an episode.
     */
    /** Tracking escalations already sent to the school's responders, as "<reason>:<episode>" (safetyService.js). */
    escalated: { type: [String], default: undefined },
    signal: {
      type: sub({
        lost: { type: Boolean, default: false },
        lostEpisode: { type: Number, default: 0 },
        offline: { type: Boolean, default: false },
        offlineEpisode: { type: Number, default: 0 },
      }),
      default: null,
    },
    counts: {
      accepted: { type: Number, default: 0 },
      late: { type: Number, default: 0 },
      duplicate: { type: Number, default: 0 },
      rejected: { type: Number, default: 0 },
      untrusted: { type: Number, default: 0 },
    },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
latestPositionSchema.index({ busId: 1 });
latestPositionSchema.index({ schoolId: 1 });

/** Every estimate that was made, so a later model can be judged against the baseline on the same moments. */
export const etaPredictionSchema = new Schema(
  {
    tripId: { type: ObjectId, required: true },
    madeAt: { type: Date, required: true },
    basedOn: { type: Date, required: true },
    method: { type: String, required: true },
    baselineVersion: String,
    modelVersion: String,
    quality: String,
    progressMeters: Number,
    /** in_force: the estimate shown; shadow: the other method's estimate from the same position, for comparison only. */
    role: { type: String, enum: ['in_force', 'shadow'], default: 'in_force' },
    /** method: what gave this time, "model" or "baseline" (past the model's horizon). held: shifted by pickup waiting. */
    points: [sub({ index: Number, planned: Date, estimated: Date, method: String, held: { type: Boolean, default: undefined } })],
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
etaPredictionSchema.index({ tripId: 1, basedOn: 1 });
etaPredictionSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const tripIncidentSchema = new Schema(
  {
    tripId: { type: ObjectId, required: true, ref: 'Trip' },
    schoolId: { type: ObjectId, required: true },
    busId: { type: ObjectId, required: true },
    driverId: { type: ObjectId, required: true },
    type: { type: String, enum: INCIDENT_TYPES, required: true },
    description: optionalText(500),
    /**
     * Only in the simulation data, when an administrator closed an abandoned simulated trip as maintenance: the
     * incident is recorded and stays open, but nobody is alerted and it does not escalate. Never set for real data.
     */
    notificationsSuppressed: { type: Boolean, default: false },
    delayMinutes: { type: Number, default: null },
    reportedAt: { type: Date, required: true },
    reportedById: ObjectId,
    reportedByName: String,
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    resolution: optionalText(500),
    resolvedAt: when,
    resolvedByName: String,
    resolvedById: { type: ObjectId, default: null },
    /** Urgent incidents (URGENT_TYPES) go to the school's responders, are acknowledged and escalate (safetyService.js). */
    urgent: { type: Boolean, default: false },
    /** The child an unaccounted-student or wrong-bus incident is about. */
    studentId: { type: ObjectId, default: null },
    /** The last known position of the bus when it was reported, [longitude, latitude]. */
    location: { type: [Number], default: undefined },
    /** Sent by the driver's phone with an SOS, so a retried request after a lost connection stores it once. */
    requestKey: { type: String, default: null, maxlength: 80 },
    acknowledgedAt: when,
    acknowledgedById: { type: ObjectId, default: null },
    acknowledgedByName: String,
    escalations: [
      sub({
        level: { type: String, enum: ['officials', 'super_admin'], required: true },
        at: { type: Date, required: true },
        reason: {
          type: String,
          enum: ['unacknowledged', 'not_delivered', 'closure_exception', 'administrative_closure'],
          required: true,
        },
        recipients: { type: Number, default: 0 },
      }),
    ],
    /** Whether anyone was reached: "delivered" once a recipient's app answered or a phone alert was sent. */
    delivery: {
      type: sub({ state: { type: String, enum: ['pending', 'delivered', 'not_delivered'] }, checkedAt: Date }),
      default: () => ({ state: 'pending', checkedAt: null }),
    },
    familiesToldAt: when,
    familiesToldByName: String,
  },
  options,
);
tripIncidentSchema.index({ tripId: 1, reportedAt: 1 });
tripIncidentSchema.index({ status: 1, reportedAt: -1 });
// The safety sweep looks only at urgent incidents nobody has acknowledged.
tripIncidentSchema.index({ urgent: 1, acknowledgedAt: 1, reportedAt: 1 });
tripIncidentSchema.index(
  { tripId: 1, requestKey: 1 },
  { name: 'one_per_request', unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } },
);

/** Who looked at where a bus was, when and how. Kept apart from the audit log so it can expire on its own. */
export const locationAccessSchema = new Schema(
  {
    userId: { type: ObjectId, required: true },
    userName: String,
    role: String,
    channel: { type: String, enum: ['live', 'trip', 'history', 'parent'], required: true },
    tripId: { type: ObjectId, default: null },
    /** Only for parents: the child whose bus it was, the way of access, and whether it was allowed. */
    studentId: { type: ObjectId, default: null },
    method: { type: String, enum: ['request', 'subscription', null], default: null },
    outcome: { type: String, enum: ['allowed', 'refused'], default: 'allowed' },
    /** Why access was refused or ended, such as "trip_completed". */
    reason: { type: String, default: null, maxlength: 60 },
    startedAt: { type: Date, required: true },
    endedAt: when,
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
locationAccessSchema.index({ userId: 1, startedAt: -1 });
locationAccessSchema.index({ tripId: 1, startedAt: -1 });
// To find and clear a child's entries when its data is deleted (Phase 13).
locationAccessSchema.index({ studentId: 1, startedAt: -1 });
locationAccessSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/** A run of the simulator: live, through the same API as a phone, or a dataset written to files. */
export const simulationRunSchema = new Schema(
  {
    type: { type: String, enum: ['live', 'dataset'], required: true },
    status: { type: String, enum: ['running', 'paused', 'completed', 'stopped', 'failed', 'interrupted'], required: true },
    /** True while a live run is running or paused. The database allows one such run. */
    active: { type: Boolean, default: false },
    config: { type: Schema.Types.Mixed, required: true },
    clock: { type: sub({ speed: Number, simStart: Date, realStart: Date, paused: Boolean }), default: null },
    tripIds: [ObjectId],
    counters: { type: Schema.Types.Mixed, default: {} },
    /** The last 300 events, for the log on the dashboard. */
    events: [sub({ at: Date, kind: String, bus: String, route: String, detail: String })],
    dataset: { type: Schema.Types.Mixed, default: null },
    startedById: ObjectId,
    startedByName: String,
    endedAt: when,
    error: optionalText(500),
  },
  { timestamps: true, strict: 'throw', optimisticConcurrency: false },
);
simulationRunSchema.index({ type: 1, createdAt: -1 });
simulationRunSchema.index({ type: 1 }, { name: 'one_active_live_run', unique: true, partialFilterExpression: { active: true } });
