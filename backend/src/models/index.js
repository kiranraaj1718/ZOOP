import mongoose from 'mongoose';
import { ALL_PERMISSIONS, PORTALS } from '../config/permissions.js';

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
    name: text(100),
    phone: { type: String, trim: true, maxlength: 20, default: null },
    role: { type: String, required: true },
    /** Permissions added to this one user. Must be in the role's "grantable" list. */
    grants: permissionList,
    status: { type: String, enum: ['invited', 'active', 'inactive'], required: true, default: 'invited' },
    // Secrets are left out of every query unless asked for by name.
    passwordHash: { type: String, select: false },
    passwordChangedAt: Date,
    /** One-time link for activation or password reset. Only a hash of it is stored. */
    link: {
      type: new Schema({ hash: String, purpose: { type: String, enum: ['activate', 'reset'] }, expiresAt: Date }, { _id: false }),
      select: false,
    },
    lastLoginAt: Date,
  },
  options,
);
userSchema.index({ role: 1, status: 1, name: 1 });
userSchema.index({ name: 1, _id: 1 });
userSchema.index({ 'link.hash': 1 }, { unique: true, partialFilterExpression: { 'link.hash': { $type: 'string' } } });

const sessionSchema = new Schema(
  {
    userId: { type: ObjectId, required: true, ref: 'User' },
    tokenHash: { type: String, required: true },
    rotatedAt: { type: Date, required: true },
    previousHash: String,
    device: { type: String, maxlength: 200 },
    lastUsedAt: { type: Date, required: true },
    /** Ends earlier than absoluteExpiresAt when the session is not used. */
    expiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: String,
  },
  options,
);
sessionSchema.index({ userId: 1, revokedAt: 1 });
// Kept for a week after they end, so it stays clear why a session stopped.
sessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

const studentSchema = new Schema(
  {
    studentCode: { ...text(30), unique: true },
    name: text(100),
    class: text(10),
    section: text(5),
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  options,
);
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
  },
  options,
);
parentSchema.index({ 'children.studentId': 1 });

const driverSchema = new Schema(
  {
    userId: profileOf,
    licenceNumber: { ...text(30), uppercase: true, unique: true },
    licenceExpiry: { type: Date, required: true },
  },
  options,
);
driverSchema.index({ licenceExpiry: 1 });

const staffSchema = new Schema(
  { userId: profileOf, employeeCode: { ...text(30), uppercase: true, unique: true }, jobTitle: text(60) },
  options,
);

const auditSchema = new Schema(
  {
    at: { type: Date, required: true, default: Date.now },
    action: { type: String, required: true },
    outcome: { type: String, enum: ['success', 'failure'], required: true },
    actorId: { type: ObjectId, default: null },
    actorName: String,
    targetType: String,
    targetId: String,
    targetName: String,
    changes: Schema.Types.Mixed,
    reason: String,
    network: String,
    requestId: String,
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
auditSchema.index({ at: -1 });
auditSchema.index({ actorId: 1, at: -1 });
auditSchema.index({ targetId: 1, at: -1 });
auditSchema.index({ action: 1, at: -1 });
auditSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const rateLimitSchema = new Schema(
  { _id: String, count: { type: Number, required: true }, expireAt: { type: Date, required: true } },
  { strict: 'throw', versionKey: false },
);
rateLimitSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

const SCHEMAS = {
  Role: [roleSchema, 'roles'],
  User: [userSchema, 'users'],
  Session: [sessionSchema, 'sessions'],
  Student: [studentSchema, 'students'],
  Parent: [parentSchema, 'parents'],
  Driver: [driverSchema, 'drivers'],
  Staff: [staffSchema, 'staff'],
  AuditLog: [auditSchema, 'auditLogs'],
  RateLimit: [rateLimitSchema, 'rateLimits'],
};

/** The same models for real and for simulated data, each bound to its own database. */
export const createModels = (connection) =>
  Object.fromEntries(
    Object.entries(SCHEMAS).map(([name, [schema, collection]]) => [name, connection.model(name, schema, collection)]),
  );
