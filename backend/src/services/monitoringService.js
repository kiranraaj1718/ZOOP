import mongoose from 'mongoose';
import { effectivePermissions } from './accessService.js';
import { conditionsOf, createAlertState, DEFAULT_THRESHOLDS } from './alertRules.js';
import * as r from './records.js';

/**
 * The Super Admin monitoring view and its alerts (infrastructure verification D9).
 *
 * Once a minute `collect` answers the minute's measurements: the process's own (metrics.js) and what the live
 * database shows: running trips and buses, open sessions, logins of the last hour (audit log), phone and email
 * deliveries of the last 15 minutes, open urgent incidents and acknowledgement delays, storage and the last
 * backup. The health history stores them with the minute's service states (7 days). `evaluate` applies the alert
 * rules to the recent samples and notifies the watchers (Super Admin by default) through the normal notification
 * path. Simulated trips are counted apart and never mixed into the live figures.
 *
 * Nothing personal is read or kept: counts, durations and states only; no names, addresses, tokens or positions.
 */
const MINUTE_MS = 60_000;
const PERMISSION = 'system.monitor';
const later = (value) => mongoose.trusted({ $gt: value });
const SERIES_FIELDS = (metrics) => ({
  requests: metrics?.requests?.total ?? null,
  errors5xx: metrics?.requests?.byClass?.['5xx'] ?? null,
  p95Ms: metrics?.requests?.p95Ms ?? null,
  gpsPoints: metrics?.gps?.live?.points ?? null,
  gpsDuplicates: metrics?.gps?.live?.duplicate ?? null,
  gpsRejected: (metrics?.gps?.live?.rejected ?? 0) + (metrics?.gps?.live?.failedBatches ?? 0),
  gpsDelayP95Seconds: metrics?.gps?.live?.delayP95Seconds ?? null,
  sockets: metrics?.sockets ?? null,
  rssMb: metrics?.process?.rssMb ?? null,
  cpuPercent: metrics?.process?.cpuPercent ?? null,
  activeTrips: metrics?.operations?.activeTrips ?? null,
  pushFailed: metrics?.deliveries?.push?.failed ?? null,
  clientErrors: metrics?.clientErrors?.total ?? null,
});
const NUMERIC_MAX = new Set(['p95Ms', 'gpsDelayP95Seconds', 'sockets', 'rssMb', 'activeTrips']);

/** Groups minute samples into buckets: counts are added, levels (latency, memory, connections) take the highest. */
export function bucketSeries(samples, bucketMinutes) {
  const buckets = new Map();
  for (const sample of samples) {
    const at = new Date(Math.floor(sample.at.getTime() / (bucketMinutes * MINUTE_MS)) * bucketMinutes * MINUTE_MS);
    const key = at.toISOString();
    const fields = SERIES_FIELDS(sample.metrics);
    const bucket = buckets.get(key) ?? { at: key, status: sample.status, minutes: 0, cpuSum: 0, cpuCount: 0 };
    bucket.minutes += 1;
    if (sample.status === 'unavailable' || (sample.status === 'degraded' && bucket.status === 'ready'))
      bucket.status = sample.status;
    for (const [name, value] of Object.entries(fields)) {
      if (value === null) {
        bucket[name] ??= null;
        continue;
      }
      if (name === 'cpuPercent') {
        bucket.cpuSum += value;
        bucket.cpuCount += 1;
      } else if (NUMERIC_MAX.has(name)) bucket[name] = Math.max(bucket[name] ?? 0, value);
      else bucket[name] = (bucket[name] ?? 0) + value;
    }
    buckets.set(key, bucket);
  }
  return [...buckets.values()].map(({ cpuSum, cpuCount, ...bucket }) => ({
    ...bucket,
    cpuPercent: cpuCount ? Math.round((cpuSum / cpuCount) * 10) / 10 : null,
  }));
}

/** The process start times seen in the samples, oldest first: each change is a restart. */
export function restartsOf(samples) {
  const starts = [];
  for (const sample of samples) {
    const startedAt = sample.metrics?.process?.startedAt;
    if (startedAt && starts.at(-1) !== startedAt) starts.push(startedAt);
  }
  return starts;
}

const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** The alert thresholds from the settings (env.js), with the defaults of alertRules.js. */
export function alertThresholdsOf(config = {}) {
  const pick = (value, fallback) => (value === undefined || value === null ? fallback : value);
  return {
    serviceDownMinutes: pick(config.ALERT_SERVICE_DOWN_MINUTES, DEFAULT_THRESHOLDS.serviceDownMinutes),
    apiErrorPercent: pick(config.ALERT_API_ERROR_PERCENT, DEFAULT_THRESHOLDS.apiErrorPercent),
    apiMinRequests: pick(config.ALERT_API_MIN_REQUESTS, DEFAULT_THRESHOLDS.apiMinRequests),
    gpsDelaySeconds: pick(config.ALERT_GPS_DELAY_SECONDS, DEFAULT_THRESHOLDS.gpsDelaySeconds),
    pushFailures: pick(config.ALERT_PUSH_FAILURES, DEFAULT_THRESHOLDS.pushFailures),
    memoryPercent: pick(config.ALERT_MEMORY_PERCENT, DEFAULT_THRESHOLDS.memoryPercent),
    memoryLimitMb: pick(config.MEMORY_LIMIT_MB, null),
    cooldownMinutes: pick(config.ALERT_COOLDOWN_MINUTES, DEFAULT_THRESHOLDS.cooldownMinutes),
    windowMinutes: DEFAULT_THRESHOLDS.windowMinutes,
  };
}

export function createMonitoring({
  database,
  metrics,
  recovery = null,
  fcm = null,
  notifications = null,
  logger = null,
  thresholds = {},
  alertsEnabled = true,
  simulationEnabled = false,
  sockets: givenSockets = () => null,
  now = () => new Date(),
}) {
  let sockets = givenSockets;
  const failing = new Set();
  const recentSamples = [];
  const limits = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const alerts = createAlertState({ cooldownMinutes: limits.cooldownMinutes });
  const models = () => database.environments.live.models;
  let lastStorage = null;
  let lastStorageAt = 0;

  async function operationsOf(environmentModels, at) {
    // "active" is set for exactly the running statuses; the partial index holds running trips only.
    const active = await environmentModels.Trip.find({ active: true }, { busId: 1 }).hint('one_active_trip_per_bus').lean();
    return { activeTrips: active.length, activeBuses: new Set(active.map((trip) => String(trip.busId))).size, at };
  }

  /** The minute's measurements; a part that cannot be read is null, never guessed. */
  async function collect() {
    const at = now();
    const snapshot = metrics.rollUp({ sockets: sockets() });
    const live = models();
    const hourAgo = new Date(at.getTime() - 60 * MINUTE_MS);
    const quarterAgo = new Date(at.getTime() - 15 * MINUTE_MS);
    const read = async (name, run) => {
      try {
        const value = await run();
        failing.delete(name);
        return value;
      } catch (error) {
        // Logged once until it can be read again, so an outage does not flood the log.
        if (!failing.has(name)) logger?.warn({ part: name, reason: error.message }, 'monitoring value not read');
        failing.add(name);
        return null;
      }
    };
    const [operations, simulation, sessions, logins, deliveries, incidents, backup] = await Promise.all([
      read('operations', () => operationsOf(live, at)),
      read('simulation', async () =>
        simulationEnabled && database.environments.simulation ? operationsOf(database.environments.simulation.models, at) : null,
      ),
      read('sessions', () =>
        live.Session.countDocuments({ revokedAt: null, expiresAt: later(at), absoluteExpiresAt: later(at) }),
      ),
      read('logins', async () => {
        const rows = await live.AuditLog.aggregate([
          { $match: { action: 'auth.login', at: { $gte: hourAgo } } },
          { $group: { _id: '$outcome', count: { $sum: 1 } } },
        ]);
        const of = (outcome) => rows.find((row) => row._id === outcome)?.count ?? 0;
        return { succeeded: of('success'), failed: of('failure') };
      }),
      read('deliveries', async () => {
        const rows = await live.ChannelDelivery.aggregate([
          { $match: { updatedAt: { $gte: quarterAgo } } },
          { $group: { _id: { channel: '$channel', state: '$state' }, count: { $sum: 1 } } },
        ]);
        const result = {};
        for (const { _id, count } of rows) (result[_id.channel] ??= {})[_id.state] = count;
        return result;
      }),
      read('incidents', async () => {
        const open = await live.TripIncident.find({ status: 'open', urgent: true }, { reportedAt: 1, acknowledgedAt: 1 }).lean();
        const answered = await live.TripIncident.find(
          { urgent: true, acknowledgedAt: r.atLeast(hourAgo) },
          { reportedAt: 1, acknowledgedAt: 1 },
        ).lean();
        const delays = answered.map((item) => Math.max(0, (item.acknowledgedAt - item.reportedAt) / 1000));
        const waiting = open.filter((item) => !item.acknowledgedAt);
        return {
          openUrgent: open.length,
          unacknowledged: waiting.length,
          oldestUnacknowledgedSeconds: waiting.length
            ? Math.round(Math.max(...waiting.map((item) => (at - item.reportedAt) / 1000)))
            : null,
          acknowledgedLastHour: delays.length,
          ackMedianSeconds: delays.length ? Math.round(median(delays)) : null,
          ackMaxSeconds: delays.length ? Math.round(Math.max(...delays)) : null,
        };
      }),
      read('backup', async () => {
        if (!recovery) return null;
        const runs = await recovery.backupRuns();
        const lastGood = runs.lastSucceededAt ? new Date(runs.lastSucceededAt) : null;
        return {
          level: runs.level ?? null,
          lastRunAt: runs.lastRun?.at ?? null,
          lastRunOk: runs.lastRun?.ok ?? null,
          offsite: runs.lastRun?.offsite ?? null,
          ageHours: lastGood ? Math.round(((at - lastGood) / 3_600_000) * 10) / 10 : null,
          // DR-47: when the next scheduled backup runs, and the scheduled one that was missed.
          nextAt: runs.schedule?.nextAt ?? null,
          missedAt: runs.dueAt ?? null,
        };
      }),
    ]);
    // Storage size changes slowly: read every 15 minutes.
    if (recovery && at - lastStorageAt >= 15 * MINUTE_MS) {
      const storage = await read('storage', () => recovery.storage());
      if (storage)
        lastStorage = {
          usedBytes: storage.usedBytes,
          limitBytes: storage.limitBytes,
          share: storage.share,
          level: storage.level,
        };
      lastStorageAt = at.getTime();
    }
    const provider = fcm?.health?.() ?? null;
    return {
      ...snapshot,
      operations,
      simulation,
      sessions,
      logins,
      deliveries,
      incidents,
      backup,
      storage: lastStorage,
      notifications: { configured: Boolean(fcm?.configured), providerProblem: provider?.lastProblem?.code ?? null },
    };
  }

  async function watchers(environmentModels) {
    const roles = new Map((await environmentModels.Role.find({}).lean()).map((role) => [role.key, role]));
    const users = await environmentModels.User.find(
      { status: 'active', role: r.ids([...roles.keys()]) },
      { role: 1, grants: 1 },
    ).lean();
    return users
      .filter((user) => effectivePermissions(roles.get(user.role), user.grants ?? []).has(PERMISSION))
      .map((user) => user._id);
  }

  /** Applies the rules to the recent samples (oldest first, the newest last) and sends the messages they give. */
  async function evaluate(samples, at = now()) {
    const conditions = conditionsOf(samples, limits);
    const messages = alerts.update(conditions, at);
    if (!alertsEnabled || messages.length === 0 || !notifications) return messages;
    const live = models();
    const userIds = await watchers(live);
    if (userIds.length === 0) logger?.warn({ alerts: messages.length }, 'nobody receives the system alerts');
    for (const message of messages)
      await notifications.toUsers(live, userIds, {
        ...{ ...message, kind: 'system_alert', occurredAt: at, urgent: false },
        audience: { permission: PERMISSION },
      });
    return messages;
  }

  /** The monitoring page: the latest measurements, the active alerts, the thresholds and the series of the period. */
  async function overview({ hours = 24 } = {}) {
    const at = now();
    const from = new Date(at.getTime() - hours * 3_600_000);
    const samples = await models()
      .HealthCheck.find({ at: r.atLeast(from) }, { at: 1, status: 1, services: 1, metrics: 1 })
      .sort({ at: 1 })
      .lean();
    const bucketMinutes = hours <= 6 ? 1 : hours <= 24 ? 5 : 30;
    const latest = samples.findLast((sample) => sample.metrics)?.metrics ?? metrics.recent().at(-1) ?? null;
    return {
      at: at.toISOString(),
      hours,
      bucketMinutes,
      latest,
      alerts: alerts.active(),
      alertsEnabled,
      thresholds: limits,
      restarts: restartsOf(samples),
      series: bucketSeries(samples, bucketMinutes),
    };
  }

  /**
   * One minute: collects, stores with the service states in the health history and applies the rules. The samples
   * of the last two hours also stay in memory, so the rules still run when the database cannot be written; their
   * messages are then sent once it can (a database outage itself is reported by the outside uptime check).
   */
  async function round(history, at = now()) {
    const measured = await collect();
    let sample;
    let storeError = null;
    try {
      sample = await history.sample(at, { metrics: measured });
    } catch (error) {
      storeError = error;
      sample = { at, status: 'unavailable', services: [{ name: 'database', status: 'down' }], metrics: measured };
    }
    recentSamples.push(sample);
    if (recentSamples.length > 120) recentSamples.shift();
    try {
      await evaluate(recentSamples, at);
    } catch (error) {
      logger?.warn({ reason: error.message }, 'system alerts not sent this minute');
    }
    if (storeError) throw storeError;
    return sample;
  }

  return {
    collect,
    evaluate,
    overview,
    round,
    /** How many live connections there are; set by the server once Socket.IO runs. */
    useSockets(count) {
      sockets = count;
    },
  };
}
