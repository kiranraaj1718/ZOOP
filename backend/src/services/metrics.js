import { monitorEventLoopDelay } from 'node:perf_hooks';

/**
 * Measurements of this process (infrastructure verification D9), in memory, rolled up once a minute. Only what
 * the process saw is counted: nothing is estimated or filled in, and a value nobody measured is null.
 *
 * - Requests by Express route template and method (never the raw path, so no IDs) and by status class, with
 *   latency quantiles from a sample of at most RESERVOIR values a minute.
 * - GPS answers per environment (accepted, late, duplicate, rejected, failed batches) and the ingestion delay: the
 *   time from the phone's position to the server's answer. Positions over a minute old came from a phone's queue.
 * - Front-end error reports (kind and page template only).
 * Logins are counted from the audit log instead (monitoringService.js): both login steps answer 200.
 * - Process: start time (a change means a restart), memory, CPU share of one core, event-loop delay.
 *
 * The minute's roll-up goes into the health history (7 days); the last hour also stays here.
 */
const RESERVOIR = 2000;
const MAX_ROUTES = 300;
const RECENT_MINUTES = 60;
export const QUEUED_AFTER_SECONDS = 60;

/** Keeps a uniform random sample of at most `size` values (reservoir sampling), for quantiles. */
function reservoir(size = RESERVOIR) {
  const values = [];
  let seen = 0;
  return {
    add(value) {
      seen += 1;
      if (values.length < size) values.push(value);
      else {
        const index = Math.floor(Math.random() * seen);
        if (index < size) values[index] = value;
      }
    },
    get count() {
      return seen;
    },
    values: () => values,
  };
}

/** The q-quantile (nearest rank) of the values, or null without values. */
export function quantileOf(values, q) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}
const round = (value, digits = 0) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));

const statusClass = (status) => `${Math.floor(status / 100)}xx`;

function emptyMinute() {
  return {
    requests: { total: 0, byClass: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 }, latencies: reservoir(), routes: new Map() },
    gps: new Map(),
    clientErrors: { total: 0, byKind: {} },
  };
}
const emptyGps = () => ({
  batches: 0,
  failedBatches: 0,
  points: 0,
  accepted: 0,
  late: 0,
  duplicate: 0,
  rejected: 0,
  queued: 0,
  delays: reservoir(),
});

export function createMetrics({ now = () => Date.now(), startedAt = new Date(now() - process.uptime() * 1000) } = {}) {
  let minute = emptyMinute();
  let minuteStart = now();
  let cpu = process.cpuUsage();
  // Measured only in the running server (watchEventLoop), so test systems start no timers.
  const loop = monitorEventLoopDelay({ resolution: 20 });
  let watching = false;
  const recent = [];

  function recordRequest(method, template, status, durationMs) {
    const requests = minute.requests;
    requests.total += 1;
    const kind = statusClass(status);
    if (kind in requests.byClass) requests.byClass[kind] += 1;
    requests.latencies.add(durationMs);
    const key = `${method} ${template}`;
    let route = requests.routes.get(key);
    if (!route) {
      if (requests.routes.size >= MAX_ROUTES) return;
      route = { count: 0, errors: 0, statuses: {}, latencies: reservoir(200) };
      requests.routes.set(key, route);
    }
    route.count += 1;
    if (status >= 500) route.errors += 1;
    route.statuses[status] = (route.statuses[status] ?? 0) + 1;
    route.latencies.add(durationMs);
  }

  /** The answers of one batch of positions (trackService.receive), or its failure. */
  function recordGps(environment, { points = [], results = [], failed = false, at = now() } = {}) {
    let gps = minute.gps.get(environment);
    if (!gps) minute.gps.set(environment, (gps = emptyGps()));
    gps.batches += 1;
    if (failed) {
      gps.failedBatches += 1;
      return;
    }
    gps.points += results.length;
    for (const { result } of results) {
      const kind = result === 'inaccurate' ? 'late' : result;
      if (kind in gps && kind !== 'points') gps[kind] += 1;
    }
    for (const point of points) {
      const recordedAt = Date.parse(point.recordedAt);
      if (!Number.isFinite(recordedAt)) continue;
      const delaySeconds = Math.max(0, (at - recordedAt) / 1000);
      gps.delays.add(delaySeconds);
      if (delaySeconds > QUEUED_AFTER_SECONDS) gps.queued += 1;
    }
  }

  function recordClientError(kind) {
    minute.clientErrors.total += 1;
    minute.clientErrors.byKind[kind] = (minute.clientErrors.byKind[kind] ?? 0) + 1;
  }

  /** Rolls the current minute up, starts the next one and keeps the roll-up among the recent ones. */
  function rollUp({ sockets = null } = {}) {
    const at = now();
    const elapsedMs = Math.max(1, at - minuteStart);
    const used = process.cpuUsage(cpu);
    const memory = process.memoryUsage();
    const { requests, gps, clientErrors } = minute;
    const latencies = requests.latencies.values();
    const routes = [...requests.routes]
      .map(([key, route]) => ({
        route: key,
        count: route.count,
        errors: route.errors,
        p95Ms: round(quantileOf(route.latencies.values(), 0.95)),
      }))
      .sort((a, b) => b.count - a.count);
    const snapshot = {
      at: new Date(minuteStart).toISOString(),
      minutes: round(elapsedMs / 60_000, 2),
      requests: {
        total: requests.total,
        byClass: { ...requests.byClass },
        p50Ms: round(quantileOf(latencies, 0.5)),
        p95Ms: round(quantileOf(latencies, 0.95)),
        p99Ms: round(quantileOf(latencies, 0.99)),
        slowest: [...routes]
          .filter((route) => route.p95Ms !== null)
          .sort((a, b) => b.p95Ms - a.p95Ms)
          .slice(0, 5),
        failing: routes.filter((route) => route.errors > 0).slice(0, 5),
      },
      gps: Object.fromEntries(
        [...gps].map(([environment, item]) => [
          environment,
          {
            ...{ batches: item.batches, failedBatches: item.failedBatches, points: item.points },
            ...{ accepted: item.accepted, late: item.late, duplicate: item.duplicate, rejected: item.rejected },
            queued: item.queued,
            delayP50Seconds: round(quantileOf(item.delays.values(), 0.5), 1),
            delayP95Seconds: round(quantileOf(item.delays.values(), 0.95), 1),
          },
        ]),
      ),
      clientErrors: { total: clientErrors.total, byKind: { ...clientErrors.byKind } },
      sockets,
      process: {
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.round((at - startedAt.getTime()) / 1000),
        rssMb: round(memory.rss / 1_048_576),
        heapUsedMb: round(memory.heapUsed / 1_048_576),
        cpuPercent: round(((used.user + used.system) / 1000 / elapsedMs) * 100, 1),
        eventLoopP99Ms: watching && loop.count > 0 ? round(loop.percentile(99) / 1e6, 1) : null,
      },
    };
    minute = emptyMinute();
    minuteStart = at;
    cpu = process.cpuUsage();
    loop.reset();
    recent.push(snapshot);
    if (recent.length > RECENT_MINUTES) recent.shift();
    return snapshot;
  }

  return {
    recordRequest,
    recordGps,
    recordClientError,
    rollUp,
    startedAt,
    /** The roll-ups of up to the last hour, oldest first. */
    recent: () => [...recent],
    watchEventLoop() {
      loop.enable();
      watching = true;
    },
    stop: () => {
      loop.disable();
      watching = false;
    },
  };
}

/** Express middleware: records each answered request under its route template once it is finished. */
export function requestMetrics(metrics) {
  return (req, res, next) => {
    const startedAt = performance.now();
    res.on('finish', () => {
      const template = req.route?.path ? `${req.baseUrl}${req.route.path}` : '(no route)';
      metrics.recordRequest(req.method, template, res.statusCode, performance.now() - startedAt);
    });
    next();
  };
}

/** Wraps the tracking service at composition so its answers are counted; the tracking code does not change. */
export function withGpsMetrics(tracking, metrics) {
  if (!metrics) return tracking;
  return {
    ...tracking,
    async receive(actor, id, body) {
      const environment = actor?.environment?.name ?? 'live';
      try {
        const answer = await tracking.receive(actor, id, body);
        metrics.recordGps(environment, { points: body?.points ?? [], results: answer?.results ?? [] });
        return answer;
      } catch (error) {
        metrics.recordGps(environment, { failed: true });
        throw error;
      }
    },
  };
}
