import { ZodError } from 'zod';
import { AppError, notFound, serviceUnavailable } from '../utils/errors.js';

export const unknownRoute = (_req, _res, next) => next(notFound());

const OUTAGE =
  /^Mongo(Network|NotConnected|ServerSelection|TopologyClosed|PoolCleared|WaitQueueTimeout|ExpiredSession|ClientClosed|OperationTimeout)/;
const isDatabaseOutage = (error) =>
  OUTAGE.test(error?.name ?? '') || /before initial connection|bufferCommands = false/.test(error?.message ?? '');

const LABELS = {
  email: 'email address',
  licenceNumber: 'licence number',
  employeeCode: 'employee code',
  registrationNumber: 'registration number',
  admissionNumber: 'admission number',
  studentCode: 'student ID',
  driverId: 'driver',
  code: 'ID',
  name: 'name',
  key: 'key',
};

function toAppError(error) {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError(400, 'VALIDATION_FAILED', 'Some of the information sent is not valid.', {
      details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    });
  }
  if (error?.code === 11000) {
    // The last field of a combined index is the one a person typed.
    const field = Object.keys(error.keyPattern ?? {}).at(-1);
    const what = LABELS[field] ?? 'value';
    return new AppError(409, 'ALREADY_EXISTS', `This ${what} is already in use.`, {
      details: [{ field: field ?? '', message: 'is already in use' }],
    });
  }
  if (error?.name === 'VersionError')
    return new AppError(409, 'CONFLICT', 'Someone else changed this at the same time. Reload and try again.');
  if (isDatabaseOutage(error)) return serviceUnavailable('The database', error);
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
  if (appError.retryAfter) res.set('Retry-After', String(appError.retryAfter));
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      requestId: req.id,
      ...(appError.details && { details: appError.details }),
    },
  });
}
