/**
 * Administrative alert rules (infrastructure verification D9). Pure: given the recent minute samples (oldest first,
 * the current one last) and the thresholds, `conditionsOf` says which conditions hold now, and `createAlertState`
 * turns their changes into messages: one when a condition starts, a reminder after the cooldown while it lasts, and
 * one "resolved" when it ends. Urgent-incident escalation is Window 1's (safetyService) and is not repeated here.
 */
export const DEFAULT_THRESHOLDS = Object.freeze({
  serviceDownMinutes: 5,
  apiErrorPercent: 5,
  apiMinRequests: 20,
  gpsDelaySeconds: 60,
  pushFailures: 3,
  memoryPercent: 80,
  memoryLimitMb: null,
  cooldownMinutes: 30,
  windowMinutes: 5,
});

/** The parts whose outage is alerted. The backup has its own daily alert (recoveryService). */
const WATCHED = Object.freeze({
  database: 'Database',
  cache: 'Cache',
  routing: 'Road routing',
  ai: 'AI service',
  dispatcher: 'Notification delivery',
  web: 'Web front end',
});

const lastOf = (samples, count) => samples.slice(-count);

/** The conditions that hold in the latest samples: [{ key, title, text }]. */
export function conditionsOf(samples, thresholds = DEFAULT_THRESHOLDS) {
  const limits = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const conditions = [];
  const current = samples.at(-1);
  if (!current) return conditions;

  // A part down in each of the last N samples (a missing sample does not count as up).
  const downWindow = lastOf(samples, limits.serviceDownMinutes);
  if (downWindow.length >= limits.serviceDownMinutes)
    for (const [name, title] of Object.entries(WATCHED)) {
      const down = downWindow.every((sample) => sample.services?.find((service) => service.name === name)?.status === 'down');
      if (down)
        conditions.push({
          key: `service_down:${name}`,
          title: `${title} not running`,
          text: `${title} has not been running for at least ${limits.serviceDownMinutes} minutes.`,
        });
    }

  const window = lastOf(samples, limits.windowMinutes)
    .map((sample) => sample.metrics)
    .filter(Boolean);
  // Server errors as a share of all requests over the window.
  const total = window.reduce((sum, metrics) => sum + (metrics.requests?.total ?? 0), 0);
  const errors = window.reduce((sum, metrics) => sum + (metrics.requests?.byClass?.['5xx'] ?? 0), 0);
  if (total >= limits.apiMinRequests && (errors / total) * 100 > limits.apiErrorPercent)
    conditions.push({
      key: 'api_errors',
      title: 'Many server errors',
      text: `${errors} of ${total} requests failed with a server error in the last ${limits.windowMinutes} minutes.`,
    });

  // Live positions arriving late while trips run: every minute with positions above the limit, at least three.
  const gpsMinutes = window.filter(
    (metrics) => (metrics.gps?.live?.points ?? 0) > 0 && (metrics.operations?.activeTrips ?? 0) > 0,
  );
  if (gpsMinutes.length >= 3 && gpsMinutes.every((metrics) => (metrics.gps.live.delayP95Seconds ?? 0) > limits.gpsDelaySeconds))
    conditions.push({
      key: 'gps_delay',
      title: 'Bus positions arrive late',
      text: `Most live positions reached the server more than ${limits.gpsDelaySeconds} seconds after they were taken.`,
    });

  const latest = current.metrics;
  const failedPush = latest?.deliveries?.push?.failed ?? 0;
  if (failedPush >= limits.pushFailures)
    conditions.push({
      key: 'push_failures',
      title: 'Phone alerts failing',
      text: `${failedPush} phone alerts failed in the last 15 minutes.`,
    });
  if (latest?.notifications?.providerProblem)
    conditions.push({
      key: 'push_credentials',
      title: 'Phone-alert credentials refused',
      text: 'Firebase refused the server key, so no phone alert can be sent. Alerts still reach open apps.',
    });
  if (
    limits.memoryLimitMb &&
    latest?.process?.rssMb &&
    (latest.process.rssMb / limits.memoryLimitMb) * 100 > limits.memoryPercent
  )
    conditions.push({
      key: 'memory',
      title: 'Backend memory high',
      text: `The backend uses ${latest.process.rssMb} MB of its ${limits.memoryLimitMb} MB.`,
    });
  return conditions;
}

/**
 * Tracks the conditions between rounds and answers the messages to send. A message's eventId names the condition
 * and when it started, so a second server in the same round, or a repeated round, sends nothing twice.
 */
export function createAlertState({ cooldownMinutes = DEFAULT_THRESHOLDS.cooldownMinutes } = {}) {
  const open = new Map();
  return {
    update(conditions, now = new Date()) {
      const messages = [];
      const holding = new Set(conditions.map((condition) => condition.key));
      for (const condition of conditions) {
        const known = open.get(condition.key);
        if (!known) {
          const since = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
          open.set(condition.key, { ...condition, since, notifiedAt: now, reminders: 0 });
          messages.push({
            eventId: `system:${condition.key}:${since.toISOString()}`,
            title: condition.title,
            text: condition.text,
          });
        } else if (now - known.notifiedAt >= cooldownMinutes * 60_000) {
          known.notifiedAt = now;
          known.reminders += 1;
          messages.push({
            eventId: `system:${condition.key}:${known.since.toISOString()}:reminder-${known.reminders}`,
            title: `Still: ${condition.title}`,
            text: condition.text,
          });
        }
      }
      for (const [key, known] of open)
        if (!holding.has(key)) {
          open.delete(key);
          messages.push({
            eventId: `system:${key}:${known.since.toISOString()}:resolved`,
            title: `Resolved: ${known.title}`,
            text: `Back to normal after ${Math.max(1, Math.round((now - known.since) / 60_000))} minutes.`,
          });
        }
      return messages;
    },
    /** The conditions holding now, for the monitoring page. */
    active: () => [...open.values()].map(({ key, title, text, since }) => ({ key, title, text, since: since.toISOString() })),
  };
}
