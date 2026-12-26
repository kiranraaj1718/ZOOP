import { randomUUID } from 'node:crypto';

const VALID_ID = /^[\w-]{8,64}$/;

/** Gives each request an ID that appears in its response, its log lines and calls to the AI service. */
export function requestContext(logger) {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = VALID_ID.test(incoming ?? '') ? incoming : randomUUID();
    req.log = logger.child({ requestId: req.id });
    res.set('X-Request-Id', req.id);

    const startedAt = performance.now();
    res.on('finish', () => {
      const entry = {
        method: req.method,
        // Query strings are left out because they can contain names or positions.
        path: req.originalUrl.split('?', 1)[0],
        status: res.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      };
      if (res.statusCode >= 500) req.log.error(entry, 'request failed');
      // Health checks arrive every few seconds and would hide everything else.
      else if (entry.path.startsWith('/api/v1/health')) req.log.debug(entry, 'request');
      else req.log.info(entry, 'request');
    });
    next();
  };
}
