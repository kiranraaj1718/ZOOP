import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { API_POLICY } from '../../shared/csp.js';
import { ownClientsOnly } from './middleware/access.js';
import { errorHandler, unknownRoute } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { createApiRouter } from './routes/index.js';

/** Builds the Express application from its parts. Tests pass in their own parts. */
export function createApp({ config, logger, ...services }) {
  const app = express();
  app.disable('x-powered-by');
  // A forwarded client address is believed only from the proxy named in TRUST_PROXY (default: this computer).
  // Login limits and the audit network depend on it.
  app.set('trust proxy', config.TRUST_PROXY ?? 'loopback');
  app.use(requestContext(logger));
  // Answers are data: an explicit policy lets nothing in them load or run (harden-security-and-recovery, X-06). The
  // API documentation page exists only outside production and keeps helmet's default policy, which its scripts need.
  const dataOnly = helmet({ contentSecurityPolicy: { useDefaults: false, directives: API_POLICY } });
  const documentation = helmet();
  app.use((req, res, next) =>
    (!config.isProduction && req.path.startsWith('/api/v1/docs') ? documentation : dataOnly)(req, res, next),
  );
  app.use(ownClientsOnly(config));
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true, exposedHeaders: ['X-Request-Id'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', createApiRouter({ config, ...services }));
  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
