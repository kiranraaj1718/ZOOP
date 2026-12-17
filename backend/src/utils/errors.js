/**
 * An expected failure with a message that is safe to show to the user.
 * Any other error is treated as a bug: it is logged in full and the user sees a general message.
 */
export class AppError extends Error {
  constructor(status, code, message, { details, cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (message = 'This address does not exist.') => new AppError(404, 'NOT_FOUND', message);

export const serviceUnavailable = (service, cause) =>
  new AppError(503, 'SERVICE_UNAVAILABLE', `${service} is not available at the moment. Please try again shortly.`, { cause });
