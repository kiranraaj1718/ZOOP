import { transportOf } from '../services/databaseAccess.js';
import { z } from 'zod';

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
    /** Days the minute-by-minute service history is kept (about 1,440 small records a day). */
    HEALTH_HISTORY_DAYS: z.coerce.number().int().min(1).max(31).default(7),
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
    // 5 in production; outside it the demo and the parallel browser tests log the same people in many times.
    SESSION_LIMIT: result.data.SESSION_LIMIT ?? (isProduction ? 5 : 100),
    MFA_REQUIRED_ROLES: [...new Set([...(result.data.MFA_REQUIRED_ROLES ?? []), ...(isProduction ? ['super_admin'] : [])])],
    // A number of proxy hops is passed to Express as a number; other values as they are.
    TRUST_PROXY: /^\d+$/.test(result.data.TRUST_PROXY ?? '')
      ? Number(result.data.TRUST_PROXY)
      : (result.data.TRUST_PROXY ?? 'loopback'),
  });
}
