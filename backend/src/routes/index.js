import { BlockList, isIPv4 } from 'node:net';
import express, { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { loadCities } from '../config/city.js';
import { createOpenApiDocument } from '../config/openapi.js';
import { createHealthController } from '../controllers/healthController.js';
import { guards, healthProbe } from '../middleware/access.js';
import { apiRateLimit, userOrIpKey } from '../middleware/rateLimit.js';
import { MAX_FILE_BYTES } from '../services/importFile.js';
import { AppError } from '../utils/errors.js';
import { createEndpoints } from './endpoints.js';

/** Turns one entry of the endpoint list into a request handler: check the input, do the work, filter the answer. */
const handle = (endpoint) => async (req, res) => {
  const data = await endpoint.handler({
    actor: req.actor,
    params: endpoint.params?.parse(req.params),
    query: endpoint.query?.parse(req.query),
    body: endpoint.upload ? req.body : endpoint.body?.parse(req.body ?? {}),
    req,
    res,
  });
  if (endpoint.download) {
    const fileName = String(data.fileName).replace(/["\\\r\n]/g, '');
    res.set('Content-Disposition', `attachment; filename="${fileName}"`).type('text/csv').send(data.text);
  } else if (!endpoint.response) res.status(204).end();
  // Only described fields are sent, so a secret cannot leave by accident.
  else res.status(endpoint.status ?? 200).json(endpoint.response.parse(data));
};

/** A file is read only after the access checks, and as plain bytes. */
const readFile = express.raw({ type: 'text/csv', limit: MAX_FILE_BYTES });

/** All routes under /api/v1. */
const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
])
  PRIVATE.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
])
  PRIVATE.addSubnet(network, prefix, 'ipv6');

/**
 * A caller on this computer or on the private network, talking to this server directly. A request relayed by a
 * proxy (it carries X-Forwarded-For) may come from anyone, so it does not count, whatever address the proxy has.
 */
export function privateCaller(req) {
  if (req.get('x-forwarded-for')) return false;
  const address = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
  return Boolean(address) && PRIVATE.check(address, isIPv4(address) ? 'ipv4' : 'ipv6');
}

export function createApiRouter({ config, healthService, rateLimitOptions, ...services }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Health checks come before the rate limit, so monitoring keeps working during a traffic peak.
  const health = createHealthController({ healthService });
  router.get('/health', health.live);
  // Readiness names the services behind Bell and how they answer: for the private network, the hosting's configured
  // health checker (HEALTHCHECK_HOSTS, its host only: DR-01), or with system.read (DR-21).
  const readinessChecks = guards({ access: 'system.read' }, { auth: services.auth, config });
  const isProbe = healthProbe(config);
  const mayReadReadiness = async (req, res, next) => {
    // healthProbe knows the full paths (/api/v1/health/ready); inside this router req.path lacks the /api/v1 part.
    const probe = isProbe({ method: req.method, headers: req.headers, path: req.baseUrl + req.path });
    if (!privateCaller(req) && !probe)
      for (const check of readinessChecks)
        await new Promise((resolve, reject) => {
          Promise.resolve(check(req, res, (error) => (error ? reject(error) : resolve()))).catch(reject);
        });
    next();
  };
  router.get('/health/ready', mayReadReadiness, health.ready);

  // Public/unauthenticated endpoints limit per IP; authenticated traffic limits per verified user ID so
  // multi-user school networks and parallel E2E workers do not collide while keeping per-IP unauth limits strict.
  const ipRateLimit = apiRateLimit({ limit: config.RATE_LIMIT_PER_MINUTE, ...rateLimitOptions });
  const userRateLimit = apiRateLimit({
    limit: config.RATE_LIMIT_PER_MINUTE,
    ...rateLimitOptions,
    keyGenerator: userOrIpKey,
  });
  const allCities = loadCities();
  const defaultCity = services.city ?? allCities[config.CITY];
  const attachCity = (req) => {
    if (!req.actor) return;
    if (req.actor.role?.portal !== 'admin') {
      req.actor.city = defaultCity;
      return;
    }
    const requested = req.get('x-bell-city')?.trim().toLowerCase();
    if (!requested) {
      req.actor.city = defaultCity;
      return;
    }
    if (!Object.hasOwn(allCities, requested)) {
      throw new AppError(400, 'UNKNOWN_CITY', `Unknown city "${requested}".`);
    }
    req.actor.city = allCities[requested];
  };
  const endpoints = createEndpoints({ config, ...services, allCities });
  for (const endpoint of endpoints) {
    const checks = guards(endpoint, { auth: services.auth, config });
    if (endpoint.access === 'public') {
      router[endpoint.method](endpoint.path, ipRateLimit, ...checks, handle(endpoint));
      continue;
    }
    const [authCheck, ...permissionChecks] = checks;
    const authWithIpLimit = async (req, res, next) => {
      try {
        await authCheck(req, res, () => {});
        attachCity(req);
        next();
      } catch (error) {
        if (error?.status === 401) {
          ipRateLimit(req, res, (limitError) => next(limitError ?? error));
        } else {
          next(error);
        }
      }
    };
    router[endpoint.method](
      endpoint.path,
      authWithIpLimit,
      userRateLimit,
      ...permissionChecks,
      ...(endpoint.upload ? [readFile] : []),
      handle(endpoint),
    );
  }
  router.use(ipRateLimit);

  if (!config.isProduction) {
    const document = createOpenApiDocument(endpoints);
    router.get('/openapi.json', (_req, res) => res.json(document));
    router.use('/docs', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'School Transport API' }));
  }
  return router;
}
