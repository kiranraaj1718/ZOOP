import { z } from 'zod';
import { AppError } from '../utils/errors.js';
import { get, post } from './transportEndpoints.js';

/** The monitoring page's measurements and the pages' error reports (infrastructure verification D9). */
export const metricsQuery = z.object({ hours: z.coerce.number().int().min(1).max(168).default(24) });
const reading = z.record(z.string(), z.unknown());
export const metricsResponse = z
  .object({
    at: z.iso.datetime(),
    hours: z.number().int(),
    bucketMinutes: z.number().int(),
    latest: reading.nullable(),
    alerts: z.array(z.object({ key: z.string(), title: z.string(), text: z.string(), since: z.iso.datetime() })),
    alertsEnabled: z.boolean(),
    thresholds: reading,
    restarts: z.array(z.string()),
    series: z.array(reading),
  })
  .openapi('Monitoring');
/** Only the kind and the page's route template: never the message, the stack or anything typed into the page. */
export const clientErrorBody = z.strictObject({
  kind: z.enum(['error', 'unhandledrejection', 'chunk']),
  page: z
    .string()
    .max(80)
    .regex(/^\/[a-z0-9/:_-]*$/i),
});

export function createMonitoringEndpoints({ monitoring = null, metrics = null }) {
  return [
    get('/system/metrics', 'system.monitor', 'System', 'Measurements of the last hours, the active alerts and their thresholds', {
      ...{ query: metricsQuery, response: metricsResponse },
      handler: ({ query }) => {
        if (!monitoring)
          throw new AppError(404, 'MONITORING_OFF', 'Monitoring is switched off on this server (METRICS_ENABLED).');
        return monitoring.overview({ hours: query.hours });
      },
    }),
    // Public: a page that failed may not have a login. Rate-limited per address like every public address.
    post('/client-errors', 'public', 'System', 'A page reports a script error (its kind and page only)', {
      ...{ body: clientErrorBody, response: z.object({ ok: z.boolean() }) },
      handler: ({ body }) => {
        metrics?.recordClientError(body.kind);
        return { ok: true };
      },
    }),
  ];
}
