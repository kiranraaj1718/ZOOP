/**
 * Service status history (harden-security-and-recovery 5.1): once a minute the state of the database, cache,
 * routing, AI service, notification dispatcher and backup job is stored in healthChecks, one record per minute even
 * with several servers, kept HEALTH_HISTORY_DAYS (7). The Status page shows each part's current state and every
 * change with its time. A minute without a record means that no server could record it (the app or the database was
 * down); the history shows those gaps instead of guessing.
 */
import * as r from './records.js';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
export const MAX_HOURS = 7 * 24;

/** The changes of one part over the samples (sorted by time): its state from each first differing sample on. */
export function changesOf(samples, name) {
  const changes = [];
  for (const sample of samples) {
    const status = sample.services.find((service) => service.name === name)?.status ?? null;
    if (status && changes.at(-1)?.status !== status) changes.push({ at: sample.at, status });
  }
  return changes;
}

/** Periods of more than two minutes without any record. */
export function gapsOf(samples, from, to) {
  const gaps = [];
  let last = from;
  for (const sample of [...samples, { at: to }]) {
    if (sample.at - last > 2 * MINUTE_MS) gaps.push({ from: new Date(last.getTime() + MINUTE_MS), to: sample.at });
    last = sample.at;
  }
  return gaps;
}

export function createHealthHistory({ database, days = 7 }) {
  const extra = new Map();
  // The readiness checks (database, cache, routing, AI); the server sets them at start.
  let readiness = async () => ({ status: 'ready', services: [] });
  const model = () => database.environments.live.models.HealthCheck;

  return {
    /** Uses the readiness answer of the health service (database, cache, routing, AI). */
    useReadiness(run) {
      readiness = run;
    },

    /** Adds a part that is not in the readiness answer, such as the dispatcher. `run` resolves to up, down or off. */
    addCheck(name, run) {
      extra.set(name, run);
    },

    /** Records the current minute, once: a second server in the same minute adds nothing. */
    async sample(now = new Date(), { metrics = null } = {}) {
      const result = await readiness();
      const extras = await Promise.all(
        [...extra].map(async ([name, run]) => {
          try {
            return { name, status: await run() };
          } catch {
            return { name, status: 'down' };
          }
        }),
      );
      const minute = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
      const services = [
        ...result.services.map(({ name, status, latencyMs }) => ({ name, status, ...(latencyMs !== null && { latencyMs }) })),
        ...extras,
      ];
      await model().updateOne(
        { _id: minute.toISOString() },
        {
          $setOnInsert: {
            ...{ at: minute, status: result.status, services, expireAt: new Date(minute.getTime() + days * DAY_MS) },
            ...(metrics && { metrics }),
          },
        },
        { upsert: true },
      );
      return { at: minute, status: result.status, services, ...(metrics && { metrics }) };
    },

    /** The last `hours` hours: per part its current state, its changes and its share of minutes up; and the gaps. */
    async history({ hours = 24, now = new Date() } = {}) {
      const from = new Date(now.getTime() - Math.min(hours, MAX_HOURS) * 3_600_000);
      const samples = await model()
        .find({ at: r.atLeast(from) }, { at: 1, status: 1, services: 1 })
        .sort({ at: 1 })
        .lean();
      const names = [...new Set(samples.flatMap((sample) => sample.services.map((service) => service.name)))];
      const parts = names.map((name) => {
        const states = samples.map((sample) => sample.services.find((service) => service.name === name)?.status).filter(Boolean);
        const counted = states.filter((status) => status !== 'off');
        return {
          name,
          current: states.at(-1) ?? null,
          upShare: counted.length
            ? Math.round((counted.filter((status) => status === 'up').length / counted.length) * 1000) / 1000
            : null,
          changes: changesOf(samples, name).map((change) => ({ at: change.at.toISOString(), status: change.status })),
        };
      });
      return {
        from: from.toISOString(),
        to: now.toISOString(),
        samples: samples.length,
        lastSampleAt: samples.at(-1)?.at.toISOString() ?? null,
        parts,
        gaps: gapsOf(samples, from, now).map((gap) => ({ from: gap.from.toISOString(), to: gap.to.toISOString() })),
      };
    },
  };
}

/** Takes a sample every minute (the first right away). A failure, such as the database being down, is logged once. */
export function startHealthSampler(history, logger, { everyMs = MINUTE_MS } = {}) {
  let failing = false;
  async function round() {
    try {
      await history.sample();
      if (failing) logger?.info('health history recording again');
      failing = false;
    } catch (error) {
      if (!failing) logger?.warn({ reason: error.message }, 'health history not recorded');
      failing = true;
    }
  }
  const first = setTimeout(round, 5_000);
  const timer = setInterval(round, everyMs);
  first.unref?.();
  timer.unref?.();
  return { stop: () => (clearTimeout(first), clearInterval(timer)), round };
}
