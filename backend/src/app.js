import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { API_POLICY } from '../../shared/csp.js';
import { ownClientsOnly } from './middleware/access.js';
import { errorHandler, unknownRoute } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { createHealthController } from './controllers/healthController.js';
import { createApiRouter } from './routes/index.js';

/**
 * The edge proxy replaces this header on every request with the address it received the connection from, so the
 * value cannot be chosen by the client. A missing or malformed value falls back to the connection's own address.
 */
function useClientIpHeader(app, header) {
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(app.request), 'ip');
  Object.defineProperty(app.request, 'ip', {
    configurable: true,
    enumerable: true,
    get() {
      const value = String(this.headers[header] ?? '').trim();
      return isIP(value) ? value : own.get.call(this);
    },
  });
}

/** Builds the Express application from its parts. Tests pass in their own parts. */
export function createApp({ config, logger, ...services }) {
  const app = express();
  app.disable('x-powered-by');
  // A forwarded client address is believed only from the proxy named in TRUST_PROXY (default: this computer), or
  // only from the header named in CLIENT_IP_HEADER (Railway: x-real-ip). Login limits and the audit network depend
  // on it, so an address a client writes itself must never count.
  if (config.CLIENT_IP_HEADER) {
    app.set('trust proxy', false);
    useClientIpHeader(app, config.CLIENT_IP_HEADER);
  } else app.set('trust proxy', config.TRUST_PROXY ?? 'loopback');
  app.use(requestContext(logger));
  // Outside production every answer says which server process and which database answered, so the browser tests
  // can refuse to run against any other backend (F-26: a preview once proxied to the Atlas demo).
  if (!config.isProduction) {
    const instance = randomUUID();
    const database = config.MONGODB_TARGET === 'atlas' ? 'atlas' : 'local';
    app.use((req, res, next) => {
      res.set({ 'X-Bell-Instance': instance, 'X-Bell-Database': database });
      next();
    });
  }
  // Answers are data: an explicit policy lets nothing in them load or run (harden-security-and-recovery, X-06). The
  // API documentation page exists only outside production and keeps helmet's default policy, which its scripts need.
  const liveness = createHealthController({ healthService: null });
  const dataOnly = helmet({ contentSecurityPolicy: { useDefaults: false, directives: API_POLICY } });
  const documentation = helmet();
  app.use((req, res, next) =>
    (!config.isProduction && req.path.startsWith('/api/v1/docs') ? documentation : dataOnly)(req, res, next),
  );
  // Hosting platforms check liveness under their own host name (Railway: healthcheck.railway.app), which the host
  // check below refuses. The liveness answer holds no data, so it comes first (DR-01). Readiness stays behind it.
  app.get('/api/v1/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    liveness.live(req, res);
  });
  app.use(ownClientsOnly(config));
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true, exposedHeaders: ['X-Request-Id'] }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1', createApiRouter({ config, ...services }));
  app.use(unknownRoute);
  app.use(errorHandler);
  return app;
}
