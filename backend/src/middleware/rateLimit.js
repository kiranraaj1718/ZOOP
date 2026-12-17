import { rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/errors.js';

/** General limit per client address. Login will have its own, stricter limit. */
export const apiRateLimit = ({ limit = 300, windowMs = 60_000 } = {}) =>
  rateLimit({
    limit,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many requests. Please wait a minute and try again.')),
  });
