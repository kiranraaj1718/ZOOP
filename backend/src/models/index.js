import mongoose from 'mongoose';
import { ALL_PERMISSIONS, PORTALS } from '../config/permissions.js';
import {
  etaPredictionSchema,
  gpsPointSchema,
  latestPositionSchema,
  locationAccessSchema,
  simulationRunSchema,
  tripIncidentSchema,
  tripSchema,
} from './tracking.js';
import { modelVersionSchema } from './ml.js';
import {
  absenceNoticeSchema,
  attendanceSchema,
  concernSchema,
  deletionRequestSchema,
  deviceTokenSchema,
  channelDeliverySchema,
  dayCancellationSchema,
  MUTABLE_KINDS,
  noticeSchema,
  notificationSchema,
} from './operations.js';
import { optimisationRunSchema, roadMatrixSchema } from './optimisation.js';
import { routeSchema, routeVersionSchema, seatAllocationSchema, waitingSchema } from './transport.js';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const options = { timestamps: true, strict: 'throw', optimisticConcurrency: true };
const text = (maxlength) => ({ type: String, trim: true, required: true, maxlength });
const permissionList = { type: [{ type: String, enum: ALL_PERMISSIONS }], default: [] };

const roleSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, match: /^[a-z][a-z0-9_]{2,39}$/ },
    name: { ...text(60), unique: true },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    portal: { type: String, enum: PORTALS, required: true },
    system: { type: Boolean, required: true },
    permissions: permissionList,
    grantable: permissionList,
    /** Changed by transactions that must not run side by side, such as removing a Super Admin. */
    guard: { type: Number, default: 0, select: false },
  },
  options,
);

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    username: { type: String, lowercase: true, trim: true, maxlength: 140 },
    name: text(100),
    phone: { type: String, trim: true, maxlength: 20, default: null },
    /** The language of the screens and of this person's notifications (add-tamil-and-driver-mode). */
    language: { type: String, enum: ['en', 'ta'], default: 'en' },
    role: { type: String, required: true },
    /** Permissions added to this one user. Must be in the role's "grantable" list. */
    grants: permissionList,
    /**
     * Office users only: the schools this person answers for (add-student-safety-alerts). Child safety alerts go
     * only to people assigned to the school or designated as its responders. Empty: no school duties, so no
     * automatic child safety alerts; the person's other office access is unchanged.
     */
    schoolIds: { type: [{ type: ObjectId, ref: 'School' }], default: [] },
    status: { type: String, enum: ['invited', 'active', 'inactive'], required: true, default: 'invited' },
    // Secrets are left out of every query unless asked for by name.
    passwordHash: { type: String, select: false },
    passwordChangedAt: Date,
    /** One-time link for activation or password reset. Only a hash of it is stored. */
    link: {
      // recover: asked for by the person on the login page (add-notification-channels); the password stays until used.
      type: new Schema(
        { hash: String, purpose: { type: String, enum: ['activate', 'reset', 'recover'] }, expiresAt: Date },
        { _id: false },
      ),
      select: false,
    },
    lastLoginAt: Date,
    /** When the second factor was turned on; empty when it is off (harden-security-and-recovery). */
    mfaEnabledAt: { type: Date, default: undefined },
    /** Set while a parent has a school privacy notice version to read (harden-security-and-recovery 6.1). */
    privacyNoticeDue: { type: Date, default: undefined },
    /**
     * The authenticator secret, encrypted with MFA_ENCRYPTION_KEY; a set-up waiting for its first code; the last
     * time step used (no replay); recovery codes as hashes. Never read unless asked for by name.
     */
    mfa: {
      type: new Schema(
        { secret: String, pending: String, pendingAt: Date, lastStep: Number, recovery: { type: [String], default: undefined } },
        { _id: false },
      ),
      select: false,
    },
  },
  options,
);
userSchema.index({ role: 1, status: 1, name: 1 });
userSchema.index({ name: 1, _id: 1 });
userSchema.index({ schoolIds: 1, status: 1 });
userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: 'string' } } });
userSchema.index({ 'link.hash': 1 }, { unique: true, partialFilterExpression: { 'link.hash': { $type: 'string' } } });

const sessionSchema = new Schema(
  {
    userId: { type: ObjectId, required: true, ref: 'User' },
    tokenHash: { type: String, required: true },
    rotatedAt: { type: Date, required: true },
    previousHash: String,
    device: { type: String, maxlength: 200 },
    /** Truncated network of the login (IPv4 /24), as in the audit log; never the full address. */
    network: { type: String, maxlength: 60 },
    lastUsedAt: { type: Date, required: true },
    /** Ends earlier than absoluteExpiresAt when the session is not used. */
    expiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: String,
    /** Who ended the session, when a person did (recorded since the pilot readiness update). */
    revokedByName: { type: String, maxlength: 100 },
    /** Role key at login (recorded since the pilot readiness update); older sessions show "Not recorded". */
    role: { type: String, maxlength: 60 },
    /** "mfa_setup": a required second factor is not set up yet; the session may only set it up. */
    scope: { type: String, enum: ['full', 'mfa_setup'], default: 'full' },
    /** When the second factor was checked for this session. */
    mfaAt: { type: Date, default: undefined },
  },
  options,
);
sessionSchema.index({ userId: 1, revokedAt: 1 });
// The administrators' overview of open sessions, most recently used first.
sessionSchema.index({ revokedAt: 1, expiresAt: 1, lastUsedAt: -1 });
// Ended and expired sessions of all users, most recently used first.
sessionSchema.index({ revokedAt: 1, lastUsedAt: -1 });
/** Days a session stays listable after its final end (owner decision of 23 December 2026). */
export const SESSION_HISTORY_DAYS = 90;
// Kept after they end, so it stays clear who used which device and why a session stopped. An existing index with
// another period is changed in place by prepareDatabase (collMod), which deletes nothing.
sessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: SESSION_HISTORY_DAYS * 24 * 3600 });

/** GeoJSON point: [longitude, latitude]. */
const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number],
      required: true,
      validate: ([longitude, latitude]) => Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90,
    },
  },
  { _id: false },
);
const optionalText = (maxlength) => ({ type: String, trim: true, maxlength, default: '' });
const time = { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ };
/** Raised by changes to other records that depend on this one, so that they cannot pass each other. */
const guard = { type: Number, default: 0, select: false };

const schoolSchema = new Schema(
  {
    code: { ...text(20), uppercase: true, unique: true },
    name: text(120),
    address: text(300),
    city: text(40),
    phone: optionalText(20),
    email: optionalText(254),
    /** Phone of the transport office, shown to families; optional (pilot readiness). */
    transportPhone: optionalText(20),
    location: { type: pointSchema, required: true },
    timeZone: text(60),
    openingTime: time,
    closingTime: time,
    morningArrival: time,
    eveningDeparture: time,
    /** 0 is Sunday. */
    operatingDays: { type: [{ type: Number, min: 0, max: 6 }], required: true },
    holidays: [new Schema({ date: { type: Date, required: true }, name: text(80) }, { _id: false })],
    classes: { type: [String], required: true },
    sections: { type: [String], required: true },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    /**
     * Safety thresholds (add-student-safety-alerts). The defaults are provisional (owner decision, 24 December 2026).
     * No speed limit is preset: speeding alerts stay off until the office enters a limit checked against the rules.
     */
    safety: {
      type: new Schema(
        {
          gpsLostAfterSeconds: { type: Number, min: 30, max: 3600, default: 120 },
          offlineAfterSeconds: { type: Number, min: 60, max: 7200, default: 300 },
          escalateAfterSeconds: { type: Number, min: 30, max: 1800, default: 120 },
          /** Unreliable tracking that lasts this long goes to the responders (schoolSafety.js). */
          untrustedEscalateAfterSeconds: { type: Number, min: 60, max: 3600, default: 300 },
          signalEscalateAfterSeconds: { type: Number, min: 120, max: 7200, default: 600 },
          /** Running trips past plannedEnd + this grace raise overdue safety alerts (add-overdue-trip-safety-alert). */
          overdueGraceSeconds: { type: Number, min: 300, max: 7200, default: 1200 },
          speedLimitKmh: { type: Number, min: 10, max: 120, default: null },
          /** A trip without an attendant: "warn" the office, or "block" its start (add-fleet-compliance-operations). */
          attendantRule: { type: String, enum: ['warn', 'block'], default: 'warn' },
          emergencySteps: optionalText(1000),
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /** Office users who receive urgent alerts of this school first. */
    responders: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
    /** School officials who receive urgent alerts that nobody acknowledged in time. */
    officials: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
  },
  options,
);
schoolSchema.index({ location: '2dsphere' });

const stopSchema = new Schema(
  {
    code: { ...text(30), uppercase: true, unique: true },
    name: text(120),
    address: optionalText(300),
    city: text(40),
    schoolId: { type: ObjectId, required: true, ref: 'School' },
    location: { type: pointSchema, required: true },
    /** Used for pickup in the morning, for drop-off in the evening, or both. */
    morning: { type: Boolean, required: true },
    evening: { type: Boolean, required: true },
    geofenceRadius: { type: Number, required: true, min: 20, max: 1000 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    notes: optionalText(500),
    guard,
  },
  options,
);
stopSchema.index({ location: '2dsphere' });
stopSchema.index({ schoolId: 1, status: 1, name: 1 });

const service = {
  type: new Schema(
    { enabled: { type: Boolean, default: false }, stopId: { type: ObjectId, ref: 'Stop', default: null } },
    { _id: false },
  ),
  default: () => ({}),
};
const studentSchema = new Schema(
  {
    studentCode: { ...text(30), unique: true },
    admissionNumber: { type: String, trim: true, maxlength: 30 },
    name: text(100),
    class: text(10),
    section: text(5),
    schoolId: { type: ObjectId, ref: 'School' },
    morning: service,
    evening: service,
    /** Help the student needs on the bus. Visible to everyone who may see the student. */
    assistance: optionalText(300),
    /** Visible only to people who may change students. */
    notes: optionalText(500),
    /** Adults who received the child at a drop-off on behalf of the parents, remembered for the next time. */
    handoverNames: { type: [{ type: String, maxlength: 80 }], default: [] },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    guard,
  },
  options,
);
studentSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } });
studentSchema.index(
  { schoolId: 1, admissionNumber: 1 },
  { unique: true, partialFilterExpression: { admissionNumber: { $type: 'string' } } },
);
studentSchema.index({ 'morning.stopId': 1 });
studentSchema.index({ 'evening.stopId': 1 });
studentSchema.index({ status: 1, class: 1, section: 1 });
studentSchema.index({ name: 1, _id: 1 });
studentSchema.index({ class: 1, section: 1 });

const profileOf = { type: ObjectId, required: true, unique: true, ref: 'User' };

const parentSchema = new Schema(
  {
    userId: profileOf,
    children: {
      type: [
        new Schema(
          {
            studentId: { type: ObjectId, required: true, ref: 'Student' },
            relationship: { type: String, enum: ['mother', 'father', 'guardian'], default: 'guardian' },
          },
          { _id: false },
        ),
      ],
      default: [],
      validate: {
        validator: (children) => new Set(children.map((child) => String(child.studentId))).size === children.length,
        message: 'A child can be linked only once',
      },
    },
    /** Somebody else to call. The first contact is the account itself. */
    secondaryContact: { name: optionalText(100), phone: optionalText(20) },
    /** Channels the parent wants. Messages are sent from Phase 10 on. */
    notifyBy: { type: [{ type: String, enum: ['app', 'email', 'push'] }], default: ['app'] },
    /** Kinds the parent does not want on the phone; they still appear in the app (add-notification-channels). */
    mutedKinds: { type: [{ type: String, enum: MUTABLE_KINDS }], default: [] },
    /** No phone messages for mutable kinds between these school times ("HH:MM"), for example 21:00 to 06:30. */
    quietHours: {
      type: new Schema(
        { from: { type: String, match: /^\d{2}:\d{2}$/ }, to: { type: String, match: /^\d{2}:\d{2}$/ } },
        { _id: false },
      ),
      default: null,
    },
  },
  options,
);
parentSchema.index({ 'children.studentId': 1 });

const driverSchema = new Schema(
  {
    userId: profileOf,
    licenceNumber: { ...text(30), uppercase: true, unique: true },
    licenceExpiry: { type: Date, required: true },
    licenceCategory: optionalText(30),
    experienceYears: { type: Number, min: 0, max: 60, default: null },
    employment: { type: String, enum: ['permanent', 'contract', 'temporary'], default: 'permanent' },
    availability: { type: String, enum: ['available', 'unavailable'], default: 'available' },
    emergencyContact: { name: optionalText(100), phone: optionalText(20) },
    notes: optionalText(500),
    guard,
  },
  options,
);
driverSchema.index({ licenceExpiry: 1 });

/** A bus attendant (add-fleet-compliance-operations). No photo is stored; the ID number is optional. */
const attendantSchema = new Schema(
  {
    userId: profileOf,
    gender: { type: String, enum: ['female', 'male', 'other'], required: true },
    idNumber: optionalText(30),
  },
  options,
);

const staffSchema = new Schema(
  { userId: profileOf, employeeCode: { ...text(30), uppercase: true, unique: true }, jobTitle: text(60) },
  options,
);

const busSchema = new Schema(
  {
    code: { ...text(20), uppercase: true, unique: true },
    name: text(60),
    registrationNumber: { ...text(20), uppercase: true, unique: true },
    schoolId: { type: ObjectId, required: true, ref: 'School' },
    manufacturer: optionalText(60),
    model: optionalText(60),
    year: { type: Number, min: 1980, max: 2100, default: null },
    capacity: { type: Number, required: true, min: 1, max: 100, validate: Number.isInteger },
    vehicleType: { type: String, enum: ['bus', 'minibus', 'van'], required: true },
    fuelType: { type: String, enum: ['diesel', 'petrol', 'cng', 'electric'], required: true },
    /** Kilometres per litre, per kilogram (CNG) or per kilowatt-hour (electric). */
    kmPerUnit: { type: Number, min: 0.5, max: 50, default: null },
    /** "Assigned" is not stored: it is an available bus with a driver. */
    state: { type: String, enum: ['available', 'maintenance', 'unavailable', 'inactive'], default: 'available' },
    driverId: { type: ObjectId, ref: 'Driver', default: null },
    /** The attendant who goes with this bus by default; a trip can have another (add-fleet-compliance-operations). */
    attendantId: { type: ObjectId, ref: 'Attendant', default: null },
    insuranceExpiry: { type: Date, required: true },
    fitnessExpiry: { type: Date, required: true },
    registrationExpiry: { type: Date, required: true },
    notes: optionalText(500),
    /**
     * Seats in use on the fullest trip of each direction, now or on any later day. One bus can make several
     * trips. Changed only by seat allocation. The database refuses more than the capacity.
     */
    occupied: { morning: { type: Number, default: 0, min: 0 }, evening: { type: Number, default: 0, min: 0 } },
    guard,
  },
  options,
);
busSchema.index({ driverId: 1 }, { unique: true, partialFilterExpression: { driverId: { $type: 'objectId' } } });
busSchema.index({ attendantId: 1 }, { unique: true, partialFilterExpression: { attendantId: { $type: 'objectId' } } });
busSchema.index({ state: 1, name: 1 });
for (const field of ['insuranceExpiry', 'fitnessExpiry', 'registrationExpiry']) busSchema.index({ [field]: 1 });

const maintenanceSchema = new Schema(
  {
    busId: { type: ObjectId, required: true, ref: 'Bus' },
    type: { type: String, enum: ['service', 'repair', 'inspection', 'tyres', 'other'], required: true },
    description: text(500),
    startDate: { type: Date, required: true },
    expectedEnd: { type: Date, default: null },
    completedOn: { type: Date, default: null },
    status: { type: String, enum: ['scheduled', 'in_progress', 'completed', 'cancelled'], required: true },
    cost: { type: Number, min: 0, max: 100_000_000, default: null },
  },
  options,
);
maintenanceSchema.index({ busId: 1, startDate: -1 });

/** A fuel fill-up or an odometer reading of a bus (add-fleet-compliance-operations). Kept as history. */
const fuelRecordSchema = new Schema(
  {
    busId: { type: ObjectId, required: true, ref: 'Bus' },
    kind: { type: String, enum: ['fill', 'reading'], required: true },
    date: { type: Date, required: true },
    odometerKm: { type: Number, required: true, min: 0, max: 5_000_000 },
    quantity: { type: Number, min: 0, max: 2000, default: null },
    cost: { type: Number, min: 0, max: 10_000_000, default: null },
    byId: ObjectId,
    byName: String,
  },
  { versionKey: false, timestamps: true },
);
fuelRecordSchema.index({ busId: 1, odometerKm: -1 });
maintenanceSchema.index({ status: 1, startDate: 1 });
// One bus can be in the workshop only once at a time.
maintenanceSchema.index(
  { busId: 1 },
  { name: 'one_in_progress', unique: true, partialFilterExpression: { status: 'in_progress' } },
);

const importSchema = new Schema(
  {
    fileHash: { type: String, required: true },
    fileSize: { type: Number, required: true },
    schoolId: { type: ObjectId, required: true, ref: 'School' },
    createdBy: { type: ObjectId, required: true, ref: 'User' },
    createdByName: String,
    status: { type: String, enum: ['checked', 'running', 'completed', 'cancelled'], required: true },
    counts: {
      total: Number,
      valid: Number,
      invalid: Number,
      duplicate: Number,
      imported: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
    },
    /** Problems by line number. They do not repeat personal values. */
    problems: [
      new Schema(
        { line: Number, column: String, kind: { type: String, enum: ['invalid', 'duplicate'] }, message: String },
        { _id: false },
      ),
    ],
    /** Checked lines that wait for confirmation. Removed when the import is finished or cancelled. */
    rows: { type: [Schema.Types.Mixed], select: false, default: undefined },
    nextRow: { type: Number, default: 0 },
    /** While an import runs, this time is moved forward. If it passes, the import was interrupted. */
    lockedUntil: Date,
    finishedAt: Date,
    /** Files that nobody confirms are deleted after a day. */
    expireAt: Date,
  },
  options,
);
importSchema.index({ createdAt: -1 });
importSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const settingSchema = new Schema(
  { key: { type: String, required: true, unique: true }, value: Schema.Types.Mixed, updatedBy: { type: ObjectId, ref: 'User' } },
  options,
);

const auditSchema = new Schema(
  {
    at: { type: Date, required: true, default: Date.now },
    action: { type: String, required: true },
    outcome: { type: String, enum: ['success', 'failure'], required: true },
    actorId: { type: ObjectId, default: null },
    actorName: String,
    /** Role key of the actor at the time of the action (entries from 23 December 2026 on). */
    actorRole: String,
    /** City key the request worked in, when known. */
    city: String,
    targetType: String,
    targetId: String,
    targetName: String,
    changes: Schema.Types.Mixed,
    reason: String,
    network: String,
    /** "Chrome on Windows", never the full browser text (recorded since the pilot readiness update). */
    device: { type: String, maxlength: 60 },
    requestId: String,
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
auditSchema.index({ at: -1, _id: -1 });
auditSchema.index({ actorId: 1, at: -1, _id: -1 });
auditSchema.index({ targetId: 1, at: -1, _id: -1 });
auditSchema.index({ action: 1, at: -1, _id: -1 });
auditSchema.index({ actorRole: 1, at: -1, _id: -1 });
auditSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const rateLimitSchema = new Schema(
  { _id: String, count: { type: Number, required: true }, expireAt: { type: Date, required: true } },
  { strict: 'throw', versionKey: false },
);
rateLimitSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Backup and restore-check runs, written by the backup job (scripts/backup-job.mjs) with its own database user and
 * read by the storage and backup watch. Each record carries its expiry (400 days).
 */
const backupRunSchema = new Schema(
  {
    kind: { type: String, enum: ['backup', 'restore_check'], required: true },
    at: { type: Date, required: true },
    ok: { type: Boolean, required: true },
    expireAt: { type: Date, required: true },
  },
  // The job adds the details of a run (sizes, off-site copy, results); the app only reads them.
  { strict: false, versionKey: false },
);
backupRunSchema.index({ kind: 1, at: -1 });
backupRunSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/** A school's privacy notice; every change is a new version (harden-security-and-recovery 6.1). */
const privacyNoticeSchema = new Schema(
  {
    schoolId: { type: ObjectId, required: true },
    version: { type: Number, required: true, min: 1 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    text: { type: String, required: true, trim: true, maxlength: 20_000 },
    publishedAt: { type: Date, required: true },
    publishedById: { type: ObjectId, required: true },
    publishedByName: String,
  },
  { strict: 'throw', versionKey: false },
);
privacyNoticeSchema.index({ schoolId: 1, version: -1 }, { unique: true });

/** A parent read and accepted one version of a school's notice. Kept as the record of it. */
const privacyAcknowledgementSchema = new Schema(
  {
    userId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    version: { type: Number, required: true },
    at: { type: Date, required: true },
    network: String,
  },
  { strict: 'throw', versionKey: false },
);
privacyAcknowledgementSchema.index({ userId: 1, schoolId: 1, version: 1 }, { unique: true });
privacyAcknowledgementSchema.index({ schoolId: 1, version: 1 });

/** One sample a minute of each service's state (harden-security-and-recovery 5.1). The id is the minute. */
const healthCheckSchema = new Schema(
  {
    _id: String,
    at: { type: Date, required: true },
    status: { type: String, enum: ['ready', 'degraded', 'unavailable'], required: true },
    services: [{ _id: false, name: String, status: { type: String, enum: ['up', 'down', 'off'] }, latencyMs: Number }],
    /** The minute's measurements (monitoringService.collect): counts, durations and states only. */
    metrics: { type: Schema.Types.Mixed, default: undefined },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
healthCheckSchema.index({ at: -1 });
healthCheckSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const SCHEMAS = {
  Role: [roleSchema, 'roles'],
  User: [userSchema, 'users'],
  Session: [sessionSchema, 'sessions'],
  School: [schoolSchema, 'schools'],
  Stop: [stopSchema, 'stops'],
  Bus: [busSchema, 'buses'],
  Maintenance: [maintenanceSchema, 'maintenanceRecords'],
  FuelRecord: [fuelRecordSchema, 'fuelRecords'],
  Route: [routeSchema, 'routes'],
  RouteVersion: [routeVersionSchema, 'routeVersions'],
  SeatAllocation: [seatAllocationSchema, 'seatAllocations'],
  Waiting: [waitingSchema, 'waitingList'],
  Trip: [tripSchema, 'trips'],
  GpsPoint: [gpsPointSchema, 'gpsHistory'],
  LatestPosition: [latestPositionSchema, 'latestBusPositions'],
  EtaPrediction: [etaPredictionSchema, 'etaPredictions'],
  TripIncident: [tripIncidentSchema, 'tripIncidents'],
  LocationAccess: [locationAccessSchema, 'locationAccessLogs'],
  SimulationRun: [simulationRunSchema, 'simulationRuns'],
  OptimisationRun: [optimisationRunSchema, 'optimisationRuns'],
  RoadMatrix: [roadMatrixSchema, 'roadMatrices'],
  ModelVersion: [modelVersionSchema, 'modelVersions'],
  Notification: [notificationSchema, 'notifications'],
  Notice: [noticeSchema, 'notices'],
  DeviceToken: [deviceTokenSchema, 'deviceTokens'],
  ChannelDelivery: [channelDeliverySchema, 'channelDeliveries'],
  DayCancellation: [dayCancellationSchema, 'dayCancellations'],
  Attendance: [attendanceSchema, 'attendance'],
  AbsenceNotice: [absenceNoticeSchema, 'absenceNotices'],
  DeletionRequest: [deletionRequestSchema, 'deletionRequests'],
  Concern: [concernSchema, 'concerns'],
  Import: [importSchema, 'importHistory'],
  Setting: [settingSchema, 'systemSettings'],
  Student: [studentSchema, 'students'],
  Parent: [parentSchema, 'parents'],
  Driver: [driverSchema, 'drivers'],
  Attendant: [attendantSchema, 'attendants'],
  Staff: [staffSchema, 'staff'],
  AuditLog: [auditSchema, 'auditLogs'],
  RateLimit: [rateLimitSchema, 'rateLimits'],
  BackupRun: [backupRunSchema, 'backupRuns'],
  HealthCheck: [healthCheckSchema, 'healthChecks'],
  PrivacyNotice: [privacyNoticeSchema, 'privacyNotices'],
  PrivacyAcknowledgement: [privacyAcknowledgementSchema, 'privacyAcknowledgements'],
};

/** The same models for real and for simulated data, each bound to its own database. */
export const createModels = (connection) =>
  Object.fromEntries(
    Object.entries(SCHEMAS).map(([name, [schema, collection]]) => [name, connection.model(name, schema, collection)]),
  );
