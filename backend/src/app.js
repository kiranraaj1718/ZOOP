import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { ownClientsOnly } from './middleware/access.js';
import { errorHandler, unknownRoute } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { createApiRouter } from './routes/index.js';

/** Builds the Express application from its parts. Tests pass in their own parts. */
export function createApp({ config, logger, ...services }) {
  const app = express();
  app.disable('x-powered-by');
  // A forwarded client address is believed only from a proxy on this computer. Login limits depend on it.
  app.set('trust proxy', 'loopback');
  app.use(requestContext(logger));
  app.use(helmet());
  app.use(ownClientsOnly(config));
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true, exposedHeaders: ['X-Request-Id'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', createApiRouter({ config, ...services }));
  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
