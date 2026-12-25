import { ALL_PERMISSIONS } from '../config/permissions.js';
import { forbidden } from '../services/accessService.js';
import { recordAudit } from '../services/auditService.js';
import { unauthenticated } from '../services/authService.js';

/** Finds the logged-in user. Nothing sent by the client decides what that user may do. */
export const authenticated =
  (auth, { duringMfaSetup = false, duringPrivacyNotice = false } = {}) =>
  async (req, _res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthenticated();
    req.actor = await auth.authenticate(token);
    // A required second factor is not set up yet: only the set-up itself and the own account are open.
    if (req.actor.mfaSetupOnly && !duringMfaSetup)
      throw forbidden('Set up your second factor first (My account).', 'MFA_SETUP_REQUIRED');
    // A parent with a new privacy notice to read: only the notice, the own account, logout and deletion requests.
    if (req.actor.privacyNoticeDue && !duringPrivacyNotice)
      throw forbidden('Please read the privacy notice first.', 'PRIVACY_NOTICE_DUE');
    next();
  };

export const requirePermission = (permission) => async (req, _res, next) => {
  if (!req.actor.permissions.has(permission)) {
    const entry = { action: 'access.denied', outcome: 'failure', reason: `${req.method} needs ${permission}`, actor: req.actor };
    await recordAudit(req.actor.models, req, entry);
    throw forbidden();
  }
  next();
};

/**
 * Protects the addresses that work with the login cookie or without login. Another website can neither
 * set this header without the browser asking this server first, nor hide where the request came from.
 */
export const sameSite = (allowedOrigins) => (req, _res, next) => {
  const origin = req.get('origin');
  if (req.get('x-requested-with') !== 'bell' || (origin && !allowedOrigins.includes(origin)))
    throw forbidden('This request did not come from the application.', 'FOREIGN_REQUEST');
  next();
};

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Refuses requests that belong to another application: a page or development server of another project on
 * this computer, or a foreign web address that points here. Programs without an Origin still need a login.
 */
export function ownClient(config) {
  const hosts = new Set([...LOOPBACK, config.BACKEND_HOST, ...config.CORS_ORIGINS.map((origin) => new URL(origin).hostname)]);
  return ({ headers: { host = '', origin } }) => {
    if (!hosts.has(host.replace(/:\d+$/, ''))) return false;
    // The second one is the API description, which this server shows itself.
    return !origin || config.CORS_ORIGINS.includes(origin) || origin === `http://${host}`;
  };
}

/** The only addresses a health checker of the hosting may call with its own host name. Neither needs a login. */
export const HEALTH_PATHS = Object.freeze(['/api/v1/health', '/api/v1/health/ready']);

/**
 * A health check of the hosting (HEALTHCHECK_HOSTS, for example healthcheck.railway.app on Railway): GET or HEAD,
 * one of the two health addresses exactly, the checker's host name, and no Origin, so no web page can use it.
 */
export function healthProbe(config) {
  const hosts = new Set(config.HEALTHCHECK_HOSTS ?? []);
  return (req) =>
    hosts.size > 0 &&
    (req.method === 'GET' || req.method === 'HEAD') &&
    req.headers.origin === undefined &&
    HEALTH_PATHS.includes(req.path) &&
    hosts.has(
      String(req.headers.host ?? '')
        .replace(/:\d+$/, '')
        .toLowerCase(),
    );
}

export function ownClientsOnly(config) {
  const isOwn = ownClient(config);
  const isProbe = healthProbe(config);
  return (req, _res, next) => {
    if (!isOwn(req) && !isProbe(req)) throw forbidden('This request belongs to another application.', 'FOREIGN_REQUEST');
    next();
  };
}

/** The checks for one access rule. An address without a valid rule stops the server from starting. */
export function guards({ access, also, duringMfaSetup = false, duringPrivacyNotice = false }, { auth, config }) {
  if (access === 'public') return [sameSite(config.CORS_ORIGINS)];
  if (access === 'authenticated') return [authenticated(auth, { duringMfaSetup, duringPrivacyNotice })];
  const needed = [access, also].filter(Boolean);
  for (const permission of needed)
    if (!ALL_PERMISSIONS.includes(permission)) throw new Error(`Unknown access rule: ${permission}`);
  return [authenticated(auth, { duringPrivacyNotice }), ...needed.map(requirePermission)];
}
