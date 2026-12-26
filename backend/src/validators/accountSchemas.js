import { z } from 'zod';
import { MUTABLE_KINDS } from '../models/operations.js';
import { ALL_PERMISSIONS, PORTALS } from '../config/permissions.js';
import './schemas.js'; // Adds .openapi() to zod.

const id = z.string().regex(/^[0-9a-f]{24}$/, 'is not a valid ID');
const key = z.string().regex(/^[a-z][a-z0-9_]{2,39}$/, 'must use small letters, digits and underscores');
const text = (max) => z.string().trim().min(1, 'is required').max(max);
const email = z.string().trim().toLowerCase().max(254).regex(z.regexes.email, 'is not a valid email address');
const loginIdentifier = z.string().trim().toLowerCase().min(1, 'is required').max(254);
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{6,20}$/, 'is not a valid phone number')
  .nullable();
const permission = z.enum(ALL_PERMISSIONS);
const permissionList = z
  .array(permission)
  .max(ALL_PERMISSIONS.length)
  .refine((list) => new Set(list).size === list.length, 'must not repeat a permission');
const portal = z.enum(PORTALS);
const status = z.enum(['invited', 'active', 'inactive']);
const environment = z.enum(['live', 'simulation']);
const date = z.iso.date();
const time = z.iso.datetime();
const notifyBy = z.enum(['app', 'email', 'push']);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time such as 21:00');
/** No phone messages for the kinds a parent may mute, between two school times (add-notification-channels). */
const quietHours = z
  .strictObject({ from: clockTime, to: clockTime })
  .refine(({ from, to }) => from !== to, 'must start and end at different times');
const relationship = z.enum(['mother', 'father', 'guardian']);

/** Length protects better than required symbols. bcrypt ignores everything after 72 bytes, so that is the limit. */
const newPassword = z
  .string()
  .min(12, 'must have at least 12 characters')
  .refine((value) => Buffer.byteLength(value) <= 72, 'is too long')
  .refine((value) => new Set(value).size >= 5, 'must use at least 5 different characters');

const page = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const search = z.string().trim().max(100).optional();
const pageOf = (item) =>
  z.object({ items: z.array(item), total: z.number().int(), page: z.number().int(), limit: z.number().int() });

export const idParams = z.object({ id });
export const roleParams = z.object({ key });

// What clients send. Unknown fields are refused, so "role" cannot be slipped into a profile update.
export const loginBody = z
  .strictObject({
    email: loginIdentifier,
    password: z.string().min(1).max(200),
    environment: environment.default('live'),
  })
  .superRefine((data, ctx) => {
    if (data.environment === 'live' && !z.regexes.email.test(data.email)) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'is not a valid email address' });
    }
  });
/** "Forgot password": only an address; the environment as on the login page. */
export const recoveryBody = z.strictObject({ email: z.email().max(254), environment: environment.default('live') });
export const recoveryAccepted = z.object({ ok: z.boolean() });
export const forgotPasswordState = z.object({ available: z.boolean() });
export const linkBody = z.strictObject({ token: z.string().min(20).max(200), password: newPassword });
export const passwordBody = z.strictObject({ currentPassword: z.string().min(1).max(200), newPassword });
export const meBody = z.strictObject({
  name: text(100).optional(),
  phone: phone.optional(),
  language: z.enum(['en', 'ta']).optional(),
});

const children = z.array(z.strictObject({ studentId: id, relationship })).max(20);
const staffProfile = z.strictObject({ type: z.literal('staff'), employeeCode: text(30).toUpperCase(), jobTitle: text(60) });
const driverProfile = z.strictObject({
  type: z.literal('driver'),
  licenceNumber: text(30).toUpperCase(),
  licenceExpiry: date,
});
const attendantProfile = z.strictObject({
  type: z.literal('attendant'),
  gender: z.enum(['female', 'male', 'other']),
  idNumber: z.string().trim().max(30).default(''),
});
const parentProfile = z.strictObject({ type: z.literal('parent'), children: children.default([]) });
const studentProfile = z.strictObject({ type: z.literal('student'), studentId: id });

export const createUserBody = z.strictObject({
  email,
  name: text(100),
  phone: phone.default(null),
  role: key,
  grants: permissionList.default([]),
  /** Only a driver's or student's link may follow later. */
  profile: z
    .discriminatedUnion('type', [staffProfile, driverProfile, attendantProfile, parentProfile, studentProfile])
    .optional(),
});
export const updateUserBody = z.strictObject({
  email: email.optional(),
  /** Office users only: the schools this person answers for. Child safety alerts follow this list. */
  schoolIds: z
    .array(id)
    .max(50)
    .refine((list) => new Set(list).size === list.length, 'must not repeat a school')
    .optional(),
  name: text(100).optional(),
  phone: phone.optional(),
  profile: z.discriminatedUnion('type', [staffProfile, driverProfile, attendantProfile]).optional(),
});
export const userRoleBody = z.strictObject({
  role: key,
  grants: permissionList.default([]),
  /** Needed when a safety exception is granted (REASON_NEEDED); kept in the audit. */
  reason: z.string().trim().max(300).optional(),
});
export const deactivateBody = z.strictObject({ reason: text(200) });
export const childrenBody = z.strictObject({ children });

const description = z.string().trim().max(200);
export const createRoleBody = z.strictObject({
  key,
  name: text(60),
  description: description.default(''),
  portal,
  permissions: permissionList,
  grantable: permissionList.default([]),
});
export const updateRoleBody = z.strictObject({
  name: text(60).optional(),
  description: description.optional(),
  permissions: permissionList.optional(),
  grantable: permissionList.optional(),
  /** Needed when a permission of REASON_NEEDED (roleService.js) is added; kept in the audit. */
  reason: z.string().trim().max(200).optional(),
});

export const usersQuery = z.strictObject({ ...page, search, role: key.optional(), status: status.optional() });
export const parentBody = z.strictObject({
  secondaryContact: z
    .strictObject({ name: z.string().trim().max(100), phone: z.union([z.literal(''), phone.unwrap()]) })
    .optional(),
  notifyBy: z
    .array(notifyBy)
    .max(3)
    .refine((list) => new Set(list).size === list.length, 'must not repeat a choice')
    .optional(),
  mutedKinds: z
    .array(z.enum(MUTABLE_KINDS))
    .max(MUTABLE_KINDS.length)
    .refine((list) => new Set(list).size === list.length, 'must not repeat a kind')
    .optional(),
  quietHours: quietHours.nullable().optional(),
});
export const pageQuery = z.strictObject(page);
const auditFilters = {
  action: z
    .string()
    .regex(/^[a-z._]{1,50}$/)
    .optional(),
  outcome: z.enum(['success', 'failure']).optional(),
  from: date.optional(),
  to: date.optional(),
  /** Entries by or about this user. */
  user: id.optional(),
  role: key.optional(),
  targetType: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
};
export const auditQuery = z.strictObject({ ...page, ...auditFilters });
export const sessionsQuery = z.strictObject({
  ...page,
  status: z.enum(['open', 'ended', 'expired']).default('open'),
  search,
  role: key.optional(),
  device: z.enum(['android', 'iphone', 'ipad', 'windows', 'mac', 'linux']).optional(),
  /** Calendar days of the last activity, in the city's time zone. */
  from: date.optional(),
  to: date.optional(),
});
export const auditExportQuery = z.strictObject(auditFilters);

// What the server answers. Fields that are not listed here are removed before sending.
const roleName = z.object({ key: z.string(), name: z.string() });
const service = z.object({
  enabled: z.boolean(),
  stop: z.object({ id, code: z.string(), name: z.string() }).nullable(),
});
const student = z.object({
  id,
  version: z.number().int(),
  studentCode: z.string(),
  admissionNumber: z.string().nullable(),
  name: z.string(),
  class: z.string(),
  section: z.string(),
  status: z.string(),
  transport: z.enum(['none', 'stop_missing', 'ready']),
  morning: service,
  evening: service,
});
/** The present or next seat of a child, as a parent sees it. */
const ownSeat = z
  .object({
    ...{ state: z.string(), from: date, operatingDays: z.array(z.number()), time: z.number().nullable() },
    bus: z.object({ name: z.string(), registrationNumber: z.string() }).nullable(),
  })
  .nullable();
const ownTrip = z.object({
  ...{ route: z.string(), direction: z.string(), start: z.number(), end: z.number(), stops: z.number() },
  ...{ operatingDays: z.array(z.number()), from: date, to: date.nullable() },
});
const profile = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('staff'), employeeCode: z.string(), jobTitle: z.string() }),
    z.object({
      type: z.literal('driver'),
      id,
      licenceNumber: z.string(),
      licenceExpiry: date,
      availability: z.string(),
      bus: z.object({ name: z.string(), registrationNumber: z.string() }).nullable(),
      trips: z.array(ownTrip),
    }),
    z.object({
      type: z.literal('attendant'),
      id,
      gender: z.enum(['female', 'male', 'other']),
      idNumber: z.string(),
      bus: z.object({ name: z.string(), registrationNumber: z.string() }).nullable(),
    }),
    z.object({
      type: z.literal('parent'),
      children: z.array(student.extend({ relationship, morningSeat: ownSeat, eveningSeat: ownSeat })),
      secondaryContact: z.object({ name: z.string(), phone: z.string() }),
      notifyBy: z.array(notifyBy),
      mutedKinds: z.array(z.string()),
      quietHours: z.object({ from: z.string(), to: z.string() }).nullable(),
    }),
    student.extend({ type: z.literal('student'), morningSeat: ownSeat, eveningSeat: ownSeat }),
  ])
  .nullable();
const person = { id, email: z.string(), name: z.string(), phone: z.string().nullable(), role: roleName };
const user = z.object({
  ...person,
  grants: z.array(permission),
  schoolIds: z.array(id),
  status,
  /** Whether the person uses a second factor (never the secret). */
  mfaEnabled: z.boolean(),
  lastLoginAt: time.nullable(),
  createdAt: time,
});

export const userResponse = user
  .extend({ portal, permissions: z.array(permission), profile, activeSessions: z.number().int(), canManage: z.boolean() })
  .openapi('User');
export const usersResponse = pageOf(user).openapi('Users');
export const summaryResponse = z
  .object({
    roles: z.array(roleName.extend({ active: z.number().int(), invited: z.number().int(), inactive: z.number().int() })),
  })
  .openapi('UserSummary');
const link = z.object({ token: z.string(), purpose: z.enum(['activate', 'reset']), expiresAt: time });
export const linkResponse = z.object({ link }).openapi('OneTimeLink');
export const createdUserResponse = z.object({ user: userResponse, link }).openapi('CreatedUser');
const mfaState = z.object({ enabled: z.boolean(), required: z.boolean(), setupOnly: z.boolean() });
export const meResponse = z
  .object({
    ...person,
    username: z.string().nullable(),
    portal,
    permissions: z.array(permission),
    environment,
    profile,
    mfa: mfaState,
    /** A parent has a privacy notice version to read before using the app. */
    privacyNoticeDue: z.boolean(),
    /** The language of the screens and notifications (add-tamil-and-driver-mode). */
    language: z.enum(['en', 'ta']),
    /** Server switches the screens follow: manual notices (NOTICES_ENABLED), pickup waiting (PICKUP_WAITING). */
    features: z.object({ notices: z.boolean(), pickupWaiting: z.boolean() }),
  })
  .openapi('Me');
/** A login answers with access, or (with a second factor) with a challenge for POST /auth/mfa. */
export const loginResponse = z
  .union([
    z.object({ accessToken: z.string(), user: meResponse }),
    z.object({ mfaRequired: z.literal(true), challenge: z.string(), expiresInSeconds: z.number().int() }),
  ])
  .openapi('Login');
export const sessionResponse = z.object({ accessToken: z.string(), user: meResponse }).openapi('Session');

// Second factor (harden-security-and-recovery)
const totp = z.string().regex(/^\d{6}$/, 'must be the 6-digit code from the app');
export const mfaLoginBody = z
  .strictObject({
    challenge: z.string().min(20).max(2000),
    code: totp.optional(),
    recoveryCode: z.string().trim().min(10).max(20).optional(),
  })
  .refine((body) => Boolean(body.code) !== Boolean(body.recoveryCode), { message: 'give either a code or a recovery code' });
export const mfaPasswordBody = z.strictObject({ password: z.string().min(1).max(200) });
export const mfaConfirmBody = z.strictObject({ code: totp });
export const mfaChangeBody = z.strictObject({ password: z.string().min(1).max(200), code: totp });
export const mfaResetBody = z.strictObject({ reason: z.string().trim().min(10, 'must have at least 10 characters').max(300) });
export const mfaStatusResponse = mfaState
  .extend({ enabledAt: time.nullable(), recoveryCodesLeft: z.number().int() })
  .openapi('SecondFactor');
const recoveryLevel = z.enum(['ok', 'warn', 'critical']);
export const recoveryResponse = z
  .object({
    checkedAt: time,
    storage: z.object({
      usedBytes: z.number(),
      limitBytes: z.number(),
      share: z.number(),
      level: recoveryLevel,
      databases: z.array(z.object({ name: z.string(), bytes: z.number() })),
    }),
    backups: z.object({
      level: recoveryLevel,
      reason: z.enum(['never_checked', 'check_failed', 'check_overdue']).nullable(),
      lastCheck: z
        .object({
          at: time,
          ok: z.boolean(),
          backupAt: time.nullable(),
          target: z.string().nullable(),
          seconds: z.number().nullable(),
        })
        .nullable(),
      lastPassedAt: time.nullable(),
    }),
    runs: z.object({
      level: recoveryLevel,
      reason: z.enum(['backup_never', 'backup_failed', 'backup_missing']).nullable(),
      /** DR-47: the scheduled time that was missed (backup_missing), else null. */
      dueAt: time.nullable(),
      /** DR-47: BACKUP_TIMES_UTC, the longest wait between two runs, and the next and the last due run. */
      schedule: z.object({
        timesUtc: z.array(z.string()),
        maxGapHours: z.number(),
        nextAt: time,
        lastDueAt: time.nullable(),
        graceMinutes: z.number(),
      }),
      lastRun: z
        .object({
          at: time,
          ok: z.boolean(),
          offsite: z.enum(['verified', 'failed', 'not_configured']),
          documents: z.number().nullable(),
          bytes: z.number().nullable(),
          slot: z.string().nullable(),
          attempts: z.number().int(),
          error: z.string().nullable(),
        })
        .nullable(),
      lastSucceededAt: time.nullable(),
    }),
  })
  .openapi('StorageAndBackups');
export const pendingNoticesResponse = z
  .object({
    items: z.array(
      z.object({
        school: z.object({ id, name: z.string() }),
        version: z.number().int(),
        title: z.string(),
        text: z.string(),
        publishedAt: time,
        children: z.array(z.object({ id, name: z.string() })),
      }),
    ),
  })
  .openapi('PendingPrivacyNotices');
export const acknowledgeNoticeBody = z.strictObject({ schoolId: id, version: z.number().int().min(1) });
export const publishNoticeBody = z.strictObject({
  title: z.string().trim().min(3).max(120),
  text: z.string().trim().min(20).max(20_000),
});
export const publishedNoticeResponse = z.object({ version: z.number().int() }).openapi('PublishedPrivacyNotice');
export const noticeVersionsResponse = z
  .object({
    items: z.array(
      z.object({
        version: z.number().int(),
        title: z.string(),
        text: z.string(),
        publishedAt: time,
        publishedBy: z.string().nullable(),
        acknowledgements: z.number().int(),
      }),
    ),
  })
  .openapi('PrivacyNoticeVersions');
const partState = z.enum(['up', 'down', 'off']);
export const healthHistoryQuery = z.object({ hours: z.coerce.number().int().min(1).max(168).default(24) });
export const healthHistoryResponse = z
  .object({
    from: time,
    to: time,
    samples: z.number().int(),
    lastSampleAt: time.nullable(),
    parts: z.array(
      z.object({
        name: z.string(),
        current: partState.nullable(),
        upShare: z.number().nullable(),
        changes: z.array(z.object({ at: time, status: partState })),
      }),
    ),
    gaps: z.array(z.object({ from: time, to: time })),
  })
  .openapi('HealthHistory');
export const mfaSetupResponse = z.object({ secret: z.string(), uri: z.string() }).openapi('SecondFactorSetup');
export const recoveryCodesResponse = z.object({ recoveryCodes: z.array(z.string()) }).openapi('RecoveryCodes');
export const sessionsResponse = z
  .object({
    items: z.array(
      z.object({ id, device: z.string().nullable(), startedAt: time, lastUsedAt: time, expiresAt: time, current: z.boolean() }),
    ),
  })
  .openapi('Sessions');
export const roleResponse = z
  .object({
    ...roleName.shape,
    description: z.string(),
    portal,
    system: z.boolean(),
    permissions: z.array(permission),
    grantable: z.array(permission),
    /** Standard roles: permissions of this version's defaults that the stored role lacks, for review. */
    newDefaults: z.array(permission),
    users: z.number().int(),
  })
  .openapi('Role');
export const rolesResponse = z.object({ items: z.array(roleResponse) }).openapi('Roles');
export const permissionsResponse = z
  .object({ items: z.array(z.object({ key: permission, label: z.string(), group: z.string(), phase: z.number().int() })) })
  .openapi('Permissions');
export const auditResponse = pageOf(
  z.object({
    id,
    at: time,
    action: z.string(),
    outcome: z.string(),
    actor: z.object({ id, name: z.string() }).nullable(),
    target: z.object({ type: z.string(), id: z.string(), name: z.string() }).nullable(),
    changes: z.record(z.string(), z.any()).nullable(),
    reason: z.string().nullable(),
    network: z.string().nullable(),
    device: z.string().nullable(),
    role: z.string().nullable(),
    city: z.string().nullable(),
  }),
)
  .extend({ retentionDays: z.number().int() })
  .openapi('AuditLog');
const loginCounts = z.object({ succeeded: z.number().int(), failed: z.number().int() });
export const openSessionsResponse = pageOf(
  z.object({
    id,
    user: z.object({ id, name: z.string() }),
    role: z.string().nullable(),
    device: z.string().nullable(),
    network: z.string().nullable(),
    status: z.enum(['open', 'ended', 'expired']),
    startedAt: time,
    lastUsedAt: time,
    expiresAt: time,
    endedAt: time.nullable(),
    endedReason: z.string().nullable(),
    endedBy: z.string().nullable(),
    current: z.boolean(),
  }),
)
  .extend({ summary: z.object({ open: z.number().int(), last24Hours: loginCounts, last7Days: loginCounts }) })
  .openapi('Sessions');
export const activityResponse = pageOf(
  z.object({ id, at: time, action: z.string(), outcome: z.string(), reason: z.string().nullable(), byMe: z.boolean() }),
).openapi('MyActivity');

/** Building blocks that the transport schemas use too. */
export const fields = { id, text, email, phone, date, time, page, search, pageOf, relationship, status, student };
