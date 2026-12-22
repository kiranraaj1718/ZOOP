import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/errors.js';

/** General limit per IP (public/unauthenticated) or per verified user ID (authenticated). */
export const apiRateLimit = ({ limit = 600, windowMs = 60_000, ...more } = {}) =>
  rateLimit({
    limit,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...more,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many requests. Please wait a minute and try again.')),
  });

export const userOrIpKey = (req) => (req.actor?.id ? `user:${req.actor.id}` : ipKeyGenerator(req.ip));
