import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { createOpenApiDocument } from '../config/openapi.js';
import { createHealthController } from '../controllers/healthController.js';
import { apiRateLimit } from '../middleware/rateLimit.js';

/** All routes under /api/v1. */
export function createApiRouter({ config, city, healthService, demoDataService, rateLimitOptions }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Health checks come before the rate limit, so monitoring keeps working during a traffic peak.
  const health = createHealthController({ healthService });
  router.get('/health', health.live);
  router.get('/health/ready', health.ready);

  router.use(apiRateLimit(rateLimitOptions));
  router.get('/city', (_req, res) => res.json(city));

  if (!config.isProduction) {
    router.get('/demo/map-preview', async (_req, res) => res.json(await demoDataService.mapPreview()));
    const document = createOpenApiDocument();
    router.get('/openapi.json', (_req, res) => res.json(document));
    router.use('/docs', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'School Transport API' }));
  }
  return router;
}
