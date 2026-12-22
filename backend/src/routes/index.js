import express, { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { createOpenApiDocument } from '../config/openapi.js';
import { createHealthController } from '../controllers/healthController.js';
import { guards } from '../middleware/access.js';
import { apiRateLimit, userOrIpKey } from '../middleware/rateLimit.js';
import { MAX_FILE_BYTES } from '../services/importFile.js';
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
export function createApiRouter({ config, healthService, rateLimitOptions, ...services }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Health checks come before the rate limit, so monitoring keeps working during a traffic peak.
  const health = createHealthController({ healthService });
  router.get('/health', health.live);
  router.get('/health/ready', health.ready);

  // Public/unauthenticated endpoints limit per IP; authenticated traffic limits per verified user ID so
  // multi-user school networks and parallel E2E workers do not collide while keeping per-IP unauth limits strict.
  const ipRateLimit = apiRateLimit({ limit: config.RATE_LIMIT_PER_MINUTE, ...rateLimitOptions });
  const userRateLimit = apiRateLimit({
    limit: config.RATE_LIMIT_PER_MINUTE,
    ...rateLimitOptions,
    keyGenerator: userOrIpKey,
  });
  const endpoints = createEndpoints({ config, ...services });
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
        next();
      } catch (error) {
        ipRateLimit(req, res, (limitError) => next(limitError ?? error));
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
