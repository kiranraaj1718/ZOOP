import { ALL_PERMISSIONS } from '../config/permissions.js';
import { forbidden } from '../services/accessService.js';
import { recordAudit } from '../services/auditService.js';
import { unauthenticated } from '../services/authService.js';

/** Finds the logged-in user. Nothing sent by the client decides what that user may do. */
export const authenticated = (auth) => async (req, _res, next) => {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthenticated();
  req.actor = await auth.authenticate(token);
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

/** The checks for one access rule. An address without a valid rule stops the server from starting. */
export function guards(access, { auth, config }) {
  if (access === 'public') return [sameSite(config.CORS_ORIGINS)];
  if (access === 'authenticated') return [authenticated(auth)];
  if (ALL_PERMISSIONS.includes(access)) return [authenticated(auth), requirePermission(access)];
  throw new Error(`Unknown access rule: ${access}`);
}
