import { ZodError } from 'zod';
import { AppError, notFound } from '../utils/errors.js';

export const unknownRoute = (_req, _res, next) => next(notFound());

function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError(400, 'VALIDATION_FAILED', 'Some of the information sent is not valid.', {
      details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    });
  }
  if (error?.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'The request is not valid JSON.');
  if (error?.type === 'entity.too.large') return new AppError(413, 'TOO_LARGE', 'The request is too large.');
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please try again.', { cause: error });
}

/** The single place where errors become responses. Express needs all four parameters. */
export function errorHandler(error, req, res, _next) {
  const appError = toAppError(error);
  if (appError.status >= 500) req.log.error({ err: appError.cause ?? appError, code: appError.code }, appError.message);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      requestId: req.id,
      ...(appError.details && { details: appError.details }),
    },
  });
}
