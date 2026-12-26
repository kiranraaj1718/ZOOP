import { transportOf } from '../services/databaseAccess.js';
import { z } from 'zod';
import { DEFAULT_BACKUP_TIMES_UTC, parseBackupTimes } from '../../../shared/backup-schedule.js';

const port = z.coerce.number().int().min(1).max(65535);
const httpUrl = z.url({ protocol: /^https?$/ });
/** An empty value in .env means "not set". */
const optional = (type) => z.preprocess((value) => (value === '' ? undefined : value), type.optional());

/** True if any server in a MongoDB address uses port 27017, either written out or by leaving the port off. */
function usesDefaultMongoPort(uri) {
  if (uri.startsWith('mongodb+srv://')) return false;
  const [authority] = uri.slice('mongodb://'.length).split(/[/?]/, 1);
  const hosts = authority.slice(authority.lastIndexOf('@') + 1).split(',');
  return hosts.some((host) => /^(.*:27017|[^:]*)$/.test(host));
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['silent', 'fatal', 'error', 'warn', 'info', 'debug']).default('info'),
    CITY: z.string().min(1),
    BACKEND_HOST: z.string().min(1).default('127.0.0.1'),
    BACKEND_PORT: port.default(4100),
    CORS_ORIGINS: z
      .string()
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(httpUrl).min(1)),
    /**
     * Host names of the hosting's health checker, for example "healthcheck.railway.app" (Railway sends its checks
     * with that host). Such a request may call only GET /api/v1/health and /api/v1/health/ready, without an Origin;
     * every other address still refuses it. Unset: no exception (deploy/README.md).
     */
    HEALTHCHECK_HOSTS: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .transform((value) =>
          value
            .split(',')
            .map((host) => host.trim().toLowerCase())
            .filter(Boolean),
        )
        .pipe(
          z.array(
            z
              .string()
              .regex(/^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/, 'must be host names such as healthcheck.railway.app'),
          ),
        )
        .optional(),
    ),
    JWT_SECRET: z.string().min(32, 'must have at least 32 characters'),
    ACCESS_TOKEN_MINUTES: z.coerce.number().positive().max(60).default(15),
    SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
    SESSION_MAX_HOURS: z.coerce.number().positive().default(168),
    /**
     * Office (admin portal) sessions are shorter: a stolen office cookie opens student and family records. Phones
     * of drivers and parents keep the longer times above (harden-security-and-recovery).
     */
    SESSION_IDLE_HOURS_OFFICE: z.coerce.number().positive().default(2),
    SESSION_MAX_HOURS_OFFICE: z.coerce.number().positive().default(12),
    /** Open sessions per account; a new login ends the oldest beyond this. */
    SESSION_LIMIT: z.coerce.number().int().min(1).max(200).optional(),
    /**
     * Roles that must use a second factor (authenticator app). Production always includes super_admin; outside
     * production the default is none, so the demo and the automated tests log in with a password alone.
     */
    MFA_REQUIRED_ROLES: z
      .string()
      .optional()
      .transform((value) =>
        value === undefined
          ? undefined
          : value
              .split(',')
              .map((role) => role.trim())
              .filter(Boolean),
      ),
    /** 32 bytes as base64: encrypts the authenticator secrets. Required in production. */
    MFA_ENCRYPTION_KEY: z.preprocess((value) => (value === '' ? undefined : value), z.base64().optional()),
    /**
     * Which proxies may tell the client's address (X-Forwarded-For). Login limits depend on it. "loopback" for a
     * proxy on the same computer; a number of hops (1 on Railway, whose edge is the only proxy); or addresses.
     */
    TRUST_PROXY: z.string().trim().min(1).optional(),
    // A header that the hosting's edge proxy always sets to the client's address, for example "x-real-ip" on
    // Railway. When set, it is the only source of the client address and X-Forwarded-For is ignored.
    CLIENT_IP_HEADER: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]{1,64}$/, 'must be a header name such as x-real-ip')
      .optional(),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
    /** The project's own local MongoDB (port 27018). Always the database of the automated tests. */
    /** The local database. Not needed when MONGODB_TARGET is atlas (DR-20). */
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must be a MongoDB address')
      .optional(),
    /** Which database the platform uses: the local one, or MongoDB Atlas (MONGODB_ATLAS_URI). */
    MONGODB_TARGET: z.enum(['local', 'atlas']).default('local'),
    MONGODB_ATLAS_URI: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^mongodb\+srv:\/\/[^@/]+@[^/?]+\.mongodb\.net(\/|$|\?)/,
          'must be an Atlas address: mongodb+srv://user:password@….mongodb.net/',
        )
        .optional(),
    ),
    MONGODB_DB_LIVE: z.string().min(1).default('bell'),
    MONGODB_DB_SIMULATION: z.string().min(1).default('bell_sim'),
    REDIS_ENABLED: z.stringbool().default(false),
    REDIS_URL: z
      .string()
      .regex(/^rediss?:\/\//, 'must be a Redis address')
      .optional(),
    /** Login to simulated data. On by default, except in production. */
    SIMULATION_ENABLED: z.stringbool().optional(),
    /**
     * Phone, email and text alerts from the simulated data. Off (the default): they are recorded as skipped and never
     * sent, so a simulated SOS on a demo site cannot reach a real person. On only for a demonstration with the
     * owner's dedicated test phones; every such alert then says "Simulated".
     */
    SIMULATION_PHONE_ALERTS: z.stringbool().default(false),
    AI_SERVICE_URL: httpUrl,
    AI_INTERNAL_KEY: z.string().min(32, 'must have at least 32 characters'),
    OSRM_URL: httpUrl,
    /** Optional JSON map of city slug -> OSRM URL for additional city routing services (e.g. {"chennai":"http://127.0.0.1:5002"}). */
    OSRM_CITY_URLS: z.preprocess(
      (value) => {
        if (value === undefined || value === '') return undefined;
        return typeof value === 'string' ? JSON.parse(value) : value;
      },
      z.record(z.string().min(1), httpUrl).optional(),
    ),
    /** Days new audit entries are kept before the expiry index deletes them. */
    AUDIT_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(90),
    /** Storage of the database plan, for the 70 % / 85 % alerts. Atlas Free tier: 512. */
    STORAGE_LIMIT_MB: z.coerce.number().int().min(64).max(4_000_000).default(512),
    /**
     * DR-47: the times (UTC, "HH:MM,HH:MM") at which the backup job runs; the same value as the backup service's
     * BACKUP_TIMES_UTC and Railway's cron line. The backup watch alerts Super Admin when a scheduled run has not
     * succeeded within two hours. Default: twice a day, 10:30 and 22:30 in India.
     */
    BACKUP_TIMES_UTC: z
      .string()
      .default(DEFAULT_BACKUP_TIMES_UTC)
      .transform((value, context) => {
        try {
          return parseBackupTimes(value);
        } catch (error) {
          context.addIssue({ code: 'custom', message: error.message });
          return z.NEVER;
        }
      }),
    /** Days the minute-by-minute service history is kept (about 1,440 small records a day). */
    HEALTH_HISTORY_DAYS: z.coerce.number().int().min(1).max(31).default(7),
    /**
     * DR-40: Railway keeps running the health check after a deployment is live and restarts a replica that keeps
     * failing (docs.railway.com/reference/healthchecks, read 26 December 2026). A restart cannot repair Atlas, so
     * once this process has reached the database, readiness answers 200 and reports the outage in its body, the
     * health history and the monitoring alerts. Before the first success it still answers 503, so a deployment with
     * a wrong database address never goes live. false restores the earlier behaviour (503 whenever it is down).
     */
    HEALTH_READY_AFTER_FIRST_SUCCESS: z.stringbool().default(true),
    /** Monitoring (infrastructure verification D9): measurements in the health history, and alerts to Super Admin. */
    METRICS_ENABLED: z.stringbool().default(true),
    ALERT_RULES_ENABLED: z.stringbool().default(true),
    ALERT_COOLDOWN_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
    ALERT_SERVICE_DOWN_MINUTES: z.coerce.number().int().min(1).max(60).default(5),
    ALERT_API_ERROR_PERCENT: z.coerce.number().min(0.1).max(100).default(5),
    ALERT_API_MIN_REQUESTS: z.coerce.number().int().min(1).max(100_000).default(20),
    ALERT_GPS_DELAY_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
    ALERT_PUSH_FAILURES: z.coerce.number().int().min(1).max(1000).default(3),
    ALERT_MEMORY_PERCENT: z.coerce.number().int().min(50).max(100).default(80),
    /** The memory limit of this service (Railway: 1024 for the api); unset: no memory alert. */
    MEMORY_LIMIT_MB: optional(z.coerce.number().int().min(64).max(65_536)),
    /** The web service's health address on the private network, for the availability of the front end; unset: off. */
    WEB_HEALTH_URL: optional(z.url({ protocol: /^https?$/ })),
    /** Public services (docs/16-atlas-and-public-apis.md). Weather and place search need no key. */
    WEATHER_ENABLED: z.stringbool().default(true),
    GEOCODING_ENABLED: z.stringbool().default(true),
    /** TomTom traffic: off without a key (free tier, no card). */
    TOMTOM_API_KEY: z.preprocess((value) => (value === '' ? undefined : value), z.string().min(20).optional()),
    /**
     * Phone alerts through Firebase Cloud Messaging (free). The service account key as base64 JSON; without it
     * phone alerts are "not configured" and alerts still reach open apps (add-student-safety-alerts).
     */
    FCM_SERVICE_ACCOUNT_JSON: z.preprocess((value) => (value === '' ? undefined : value), z.string().min(40).optional()),
    /**
     * Whether a deployment may go live only with phone push configured (final audit P1-1). Default: true in
     * production, false elsewhere. In production without FCM_SERVICE_ACCOUNT_JSON, GET /health/ready answers 503 until
     * it is set, so the hosting never puts the deployment live. false is for the test containers only, never Railway.
     */
    PUSH_REQUIRED: optional(z.stringbool()),
    /**
     * The browser's Firebase web configuration (infrastructure verification D5): the JSON object Firebase shows for a
     * web app (apiKey, projectId, messagingSenderId, appId), and the web push key pair's public key. Both are public by
     * design and are given to browsers by GET /devices/push. Unset: browsers get no phone alerts, only the Android app.
     */
    FCM_WEB_CONFIG_JSON: optional(
      z
        .string()
        .max(2000)
        .transform((value, context) => {
          try {
            return JSON.parse(value);
          } catch {
            context.addIssue({ code: 'custom', message: 'must be the JSON object of the Firebase web app' });
            return z.NEVER;
          }
        })
        .pipe(
          z.strictObject({
            apiKey: z.string().min(10).max(100),
            projectId: z.string().min(3).max(100),
            messagingSenderId: z.string().regex(/^\d{5,20}$/),
            appId: z.string().min(10).max(100),
            authDomain: z.string().max(200).optional(),
            storageBucket: z.string().max(200).optional(),
            measurementId: z.string().max(40).optional(),
          }),
        ),
    ),
    FCM_VAPID_KEY: optional(z.string().regex(/^[A-Za-z0-9_-]{80,100}$/, 'must be the public web push key (base64url)')),
    /**
     * How long a phone alert may wait for a phone that is off or offline (D5). Urgent alerts at most 1 hour, others at
     * most 24 hours: an older one would be stale. The alert itself stays in the app, and an open incident keeps
     * escalating, whatever happens to its phone alert.
     */
    PUSH_URGENT_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(3600),
    PUSH_NORMAL_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(86_400),
    /**
     * Email through any SMTP provider (add-notification-channels): off without SMTP_HOST. Used for office roles only:
     * urgent alerts and password recovery. Port 465 uses TLS from the start; any other port must offer STARTTLS.
     */
    SMTP_HOST: optional(z.string().min(3).max(255)),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: optional(z.string().min(1).max(255)),
    SMTP_PASSWORD: optional(z.string().min(1).max(500)),
    MAIL_FROM: optional(z.email()),
    /** The address people open Bell at, for links in emails. */
    PUBLIC_APP_URL: optional(z.url({ protocol: /^https?$/ })),
    /** SMS through a provider's HTTP API: off unless SMS_ENABLED=true, and then only for SOS and unaccounted children. */
    SMS_ENABLED: z.stringbool().default(false),
    SMS_API_URL: optional(z.url({ protocol: /^https$/ })),
    SMS_API_KEY: optional(z.string().min(8).max(500)),
    /** How often the safety sweep looks for GPS loss, offline phones and unanswered urgent alerts. */
    SAFETY_SWEEP_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
    /**
     * add-manual-notifications: stays "honour" until each school's privacy notice covers phone alerts, parents with
     * saved choices are told, and the Atlas count is reviewed. Switching to "ignore" ignores mutedKinds, quietHours
     * and the notifyBy gate without deleting or rewriting stored parent records.
     */
    SAVED_PUSH_CHOICES: z.enum(['honour', 'ignore']).default('honour'),
    /**
     * Enables driver and office manual notices (/notices, /trips/:id/notices). Off answers 404 on those endpoints.
     * Unset: on in development and tests, off in production until the stationary check is verified on real phones
     * (add-manual-notifications 6.5; final audit P1-2). Production turns it on only with NOTICES_ENABLED=true.
     */
    NOTICES_ENABLED: optional(z.stringbool()),
    /** Phase B pickup waiting rule (WAIT_UNTIL refusal, exceptions, ETA floor, simulator wait). Off by default. */
    PICKUP_WAITING: z.stringbool().default(false),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && env.BCRYPT_COST < 12) {
      context.addIssue({ code: 'custom', path: ['BCRYPT_COST'], message: 'must be at least 12 in production' });
    }
    if (env.MFA_ENCRYPTION_KEY && Buffer.from(env.MFA_ENCRYPTION_KEY, 'base64').length !== 32) {
      context.addIssue({ code: 'custom', path: ['MFA_ENCRYPTION_KEY'], message: 'must be 32 bytes as base64' });
    }
    if (env.NODE_ENV === 'production') {
      // The database connection must be encrypted, unless the database runs on this server (harden-security 3.3).
      const uriName = env.MONGODB_TARGET === 'atlas' ? 'MONGODB_ATLAS_URI' : 'MONGODB_URI';
      if (env[uriName] && transportOf(env[uriName]) === 'none')
        context.addIssue({
          code: 'custom',
          path: [uriName],
          message: 'must use TLS in production (mongodb+srv:// or tls=true), unless the database is on this server',
        });
      if (!env.MFA_ENCRYPTION_KEY)
        context.addIssue({ code: 'custom', path: ['MFA_ENCRYPTION_KEY'], message: 'is needed in production' });
      // Behind Railway or another proxy every visitor would otherwise share the proxy's address, and one
      // person's failed logins would lock everyone out. Production must say which proxy to believe.
      if (!env.TRUST_PROXY && !env.CLIENT_IP_HEADER)
        context.addIssue({
          code: 'custom',
          path: ['TRUST_PROXY'],
          message:
            'or CLIENT_IP_HEADER is needed in production: CLIENT_IP_HEADER=x-real-ip on Railway, or TRUST_PROXY=loopback behind a proxy on the same server',
        });
    }
    if (env.TRUST_PROXY && env.CLIENT_IP_HEADER)
      context.addIssue({
        code: 'custom',
        path: ['CLIENT_IP_HEADER'],
        message: 'cannot be combined with TRUST_PROXY: choose the one that matches the hosting',
      });
    if (env.TRUST_PROXY && !/^(loopback|\d{1,2}|[\d.:a-f/, ]+)$/i.test(env.TRUST_PROXY)) {
      context.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY'],
        message: 'must be "loopback", a number of proxies, or proxy addresses (never "true")',
      });
    }
    if (Boolean(env.FCM_WEB_CONFIG_JSON) !== Boolean(env.FCM_VAPID_KEY))
      context.addIssue({
        code: 'custom',
        path: [env.FCM_WEB_CONFIG_JSON ? 'FCM_VAPID_KEY' : 'FCM_WEB_CONFIG_JSON'],
        message: 'is needed with the other web push setting',
      });
    if (env.FCM_WEB_CONFIG_JSON && !env.FCM_SERVICE_ACCOUNT_JSON)
      context.addIssue({ code: 'custom', path: ['FCM_SERVICE_ACCOUNT_JSON'], message: 'is needed for browser phone alerts' });
    if (env.SMTP_HOST)
      for (const name of ['SMTP_USER', 'SMTP_PASSWORD', 'MAIL_FROM', 'PUBLIC_APP_URL'])
        if (!env[name]) context.addIssue({ code: 'custom', path: [name], message: 'is needed when SMTP_HOST is set' });
    if (env.NODE_ENV === 'production' && env.PUBLIC_APP_URL?.startsWith('http:'))
      context.addIssue({ code: 'custom', path: ['PUBLIC_APP_URL'], message: 'must use https in production' });
    if (env.SMS_ENABLED)
      for (const name of ['SMS_API_URL', 'SMS_API_KEY'])
        if (!env[name]) context.addIssue({ code: 'custom', path: [name], message: 'is needed when SMS_ENABLED is true' });
    if (env.REDIS_ENABLED && !env.REDIS_URL) {
      context.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'is needed when REDIS_ENABLED is true' });
    }
    if (env.MONGODB_TARGET === 'local' && !env.MONGODB_URI) {
      context.addIssue({ code: 'custom', path: ['MONGODB_URI'], message: 'is needed when MONGODB_TARGET is local' });
    }
    if (env.MONGODB_TARGET === 'atlas' && !env.MONGODB_ATLAS_URI) {
      context.addIssue({ code: 'custom', path: ['MONGODB_ATLAS_URI'], message: 'is needed when MONGODB_TARGET is atlas' });
    }
    // Atlas is reached over the internet: the connection must stay encrypted.
    if (env.MONGODB_ATLAS_URI && /[?&](tls|ssl)=false/i.test(env.MONGODB_ATLAS_URI)) {
      context.addIssue({ code: 'custom', path: ['MONGODB_ATLAS_URI'], message: 'must not turn off TLS' });
    }
    if (env.MONGODB_DB_LIVE === env.MONGODB_DB_SIMULATION) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_DB_SIMULATION'],
        message: 'must differ from MONGODB_DB_LIVE, so simulated data stays separate',
      });
    }
    // On a development computer, port 27017 may hold other projects' data.
    if (env.NODE_ENV !== 'production' && env.MONGODB_URI && usesDefaultMongoPort(env.MONGODB_URI)) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'must name a port other than 27017 outside production; the project database uses 27018',
      });
    }
  });

/** Reads and checks all settings once at startup. Error messages name the setting but never show its value. */
export function loadConfig(source = process.env) {
  // Hostings such as Railway tell the port in PORT. An explicit BACKEND_PORT (as written by the setup) still wins.
  const port = source.BACKEND_PORT === undefined || source.BACKEND_PORT === '' ? source.PORT : source.BACKEND_PORT;
  const result = schema.safeParse(port === undefined ? source : { ...source, BACKEND_PORT: port });
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid settings. Check the .env file, or the service variables on the hosting:\n${problems.join('\n')}`);
  }
  const isProduction = result.data.NODE_ENV === 'production';
  const atlas = result.data.MONGODB_TARGET === 'atlas';
  return Object.freeze({
    ...result.data,
    // The address the platform connects to; the local one stays available to the tests and setup scripts.
    MONGODB_LOCAL_URI: result.data.MONGODB_URI ?? null,
    MONGODB_URI: atlas ? result.data.MONGODB_ATLAS_URI : result.data.MONGODB_URI,
    isProduction,
    SIMULATION_ENABLED: result.data.SIMULATION_ENABLED ?? !isProduction,
    NOTICES_ENABLED: result.data.NOTICES_ENABLED ?? !isProduction,
    PUSH_REQUIRED: result.data.PUSH_REQUIRED ?? isProduction,
    // 5 in production; outside it the demo and the parallel browser tests log the same people in many times.
    SESSION_LIMIT: result.data.SESSION_LIMIT ?? (isProduction ? 5 : 100),
    MFA_REQUIRED_ROLES: [...new Set([...(result.data.MFA_REQUIRED_ROLES ?? []), ...(isProduction ? ['super_admin'] : [])])],
    // A number of proxy hops is passed to Express as a number; other values as they are.
    TRUST_PROXY: /^\d+$/.test(result.data.TRUST_PROXY ?? '')
      ? Number(result.data.TRUST_PROXY)
      : (result.data.TRUST_PROXY ?? 'loopback'),
  });
}
