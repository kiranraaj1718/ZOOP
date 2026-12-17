import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const httpUrl = z.url({ protocol: /^https?$/ });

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
    JWT_SECRET: z.string().min(32, 'must have at least 32 characters'),
    ACCESS_TOKEN_MINUTES: z.coerce.number().positive().max(60).default(15),
    SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
    SESSION_MAX_HOURS: z.coerce.number().positive().default(168),
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a MongoDB address'),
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
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && env.BCRYPT_COST < 12) {
      context.addIssue({ code: 'custom', path: ['BCRYPT_COST'], message: 'must be at least 12 in production' });
    }
    if (env.REDIS_ENABLED && !env.REDIS_URL) {
      context.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'is needed when REDIS_ENABLED is true' });
    }
    if (env.MONGODB_DB_LIVE === env.MONGODB_DB_SIMULATION) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_DB_SIMULATION'],
        message: 'must differ from MONGODB_DB_LIVE, so simulated data stays separate',
      });
    }
    // On a development computer, port 27017 may hold other projects' data.
    if (env.NODE_ENV !== 'production' && usesDefaultMongoPort(env.MONGODB_URI)) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'must name a port other than 27017 outside production; the project database uses 27018',
      });
    }
  });

/** Reads and checks all settings once at startup. Error messages name the setting but never show its value. */
export function loadConfig(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid settings. Check the .env file:\n${problems.join('\n')}`);
  }
  const isProduction = result.data.NODE_ENV === 'production';
  return Object.freeze({ ...result.data, isProduction, SIMULATION_ENABLED: result.data.SIMULATION_ENABLED ?? !isProduction });
}
