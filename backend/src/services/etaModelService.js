import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';
import { estimate } from './etaBaseline.js';
import { trustedHorizonSeconds, withinHorizon } from './etaHorizon.js';
import * as r from './records.js';
import { transact } from './records.js';

const { trusted } = mongoose;
const ACTIVE_CACHE_MS = 30_000;
/** A live estimate must not wait for the model: past this the shared baseline answers. */
const MODEL_TIMEOUT_MS = 1500;
const LIVE_WINDOW_DAYS = 14;

/** Seconds since local midnight and weekday (0 = Sunday) of a moment in a time zone. */
export function localClock(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    localSeconds: Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second),
    dayOfWeek: days[parts.weekday],
  };
}

/** The code of a point as the training data names it: the school, or "<city>:<stop code>". */
export const pointCode = (point, city) => (point.kind === 'school' ? 'SCHOOL' : `${city}:${point.code ?? ''}`);

const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);

const toModel = (record, offered) => ({
  version: record.version,
  status: record.status,
  // Whether the AI service can serve it now (null when the AI service could not be asked).
  offered: offered ? offered.has(record.version) : null,
  simulated: record.simulated,
  criterionMet: record.criterionMet,
  trainedAt: record.trainedAt?.toISOString() ?? null,
  datasetHash: record.datasetHash ?? null,
  modelSha256: record.modelSha256,
  activatedAt: record.activatedAt?.toISOString() ?? null,
  activatedBy: record.activatedByName ?? null,
  test: record.metadata?.test ?? null,
  // How far ahead the model is used (etaHorizon.js): null without bands, Infinity as "no limit" is sent as null too.
  horizonSeconds: finiteOrNull(trustedHorizonSeconds(record.metadata?.test)),
  dataset: record.metadata?.dataset ?? null,
  trips: record.metadata?.trips ?? null,
  rows: record.metadata?.rows ?? null,
  parameters: record.metadata?.parameters ?? null,
  featureImportance: record.metadata?.featureImportanceGain ?? null,
  notice: record.metadata?.notice ?? null,
});

/**
 * ETA models of Phase 9. Python trains and stores the files; here they are recorded, activated by an
 * administrator, and asked for live estimates with the shared baseline as the fallback.
 */
export function createEtaModelService({ aiClient, logger }) {
  const activeCache = new Map(); // models of an environment (live or simulation) -> { at, record }
  /** Recent progress along the route of each trip, for the recent speed (kept in memory, last 3 minutes). */
  const recent = new Map();

  /**
   * Records every model the AI service can serve that is not recorded yet. Existing records stay as they are.
   * Returns the versions it offers now, or null when it could not be asked.
   */
  async function sync(models) {
    let found;
    try {
      found = await aiClient.models();
    } catch (error) {
      logger?.warn({ reason: error.message }, 'The AI service did not list its models');
      return null;
    }
    for (const meta of found) {
      if (!meta?.version || !meta.modelSha256) continue;
      await models.ModelVersion.updateOne(
        { version: meta.version },
        {
          $setOnInsert: {
            version: meta.version,
            kind: 'eta',
            status: 'available',
            simulated: meta.simulated === true,
            modelSha256: meta.modelSha256,
            datasetHash: meta.dataset?.hash ?? null,
            trainedAt: meta.trainedAt ? new Date(meta.trainedAt) : null,
            criterionMet: meta.test?.met === true,
            metadata: meta,
          },
        },
        { upsert: true },
      );
    }
    return new Set(found.map((meta) => meta?.version).filter(Boolean));
  }

  async function list(actor) {
    const offered = await sync(actor.models);
    const records = await actor.models.ModelVersion.find({}).sort({ trainedAt: -1 }).lean();
    return { aiServiceReachable: offered !== null, models: records.map((record) => toModel(record, offered)) };
  }

  async function activate(actor, version, request) {
    // A recorded model that the AI service no longer offers (for example an experiment on other features)
    // would only fail live and leave the baseline answering: refuse it. Without an answer, the old rule holds.
    const offered = await sync(actor.models);
    if (offered && !offered.has(version) && (await actor.models.ModelVersion.exists({ version })))
      throw new AppError(409, 'NOT_OFFERED', 'The AI service cannot use this model, so it cannot be activated.');
    await transact(actor, request, async (session, models) => {
      const record = await models.ModelVersion.findOne({ version }).session(session);
      if (!record) throw new AppError(404, 'NOT_FOUND', 'This model was not found.');
      if (!record.criterionMet)
        throw new AppError(
          409,
          'CRITERION_NOT_MET',
          'This model was not better than the shared baseline on its test days, so it cannot be used.',
        );
      if (record.status === 'active') return { audit: null };
      const before = await models.ModelVersion.findOneAndUpdate(
        { status: 'active' },
        { $set: { status: 'available' } },
        { session },
      );
      record.set({ status: 'active', activatedAt: new Date(), activatedById: actor.id, activatedByName: actor.name });
      await record.save({ session });
      return {
        audit: {
          action: 'model.activated',
          target: { type: 'model', id: version, name: version },
          changes: { active: { from: before?.version ?? null, to: version } },
        },
      };
    });
    activeCache.clear();
    return list(actor);
  }

  async function deactivate(actor, version, request) {
    await transact(actor, request, async (session, models) => {
      const record = await models.ModelVersion.findOne({ version, status: 'active' }).session(session);
      if (!record) throw new AppError(404, 'NOT_FOUND', 'This model is not in use.');
      record.set({ status: 'available' });
      await record.save({ session });
      return {
        audit: {
          action: 'model.deactivated',
          target: { type: 'model', id: version, name: version },
          changes: { active: { from: version, to: null } },
        },
      };
    });
    activeCache.clear();
    return list(actor);
  }

  async function active(models) {
    const cached = activeCache.get(models);
    if (cached && Date.now() - cached.at < ACTIVE_CACHE_MS) return cached.record;
    const found = await models.ModelVersion.findOne({ status: 'active' }, { version: 1, 'metadata.test.byRemaining': 1 }).lean();
    const record = found && { version: found.version, horizonSeconds: trustedHorizonSeconds(found.metadata?.test) };
    activeCache.set(models, { at: Date.now(), record });
    return record;
  }

  function remember(tripId, t, meters) {
    if (meters === null || meters === undefined) return [];
    const key = String(tripId);
    const list = (recent.get(key) ?? []).filter(([at]) => t - at <= 180 && at < t);
    list.push([t, meters]);
    recent.set(key, list);
    if (recent.size > 2000) recent.delete(recent.keys().next().value);
    return list;
  }

  /**
   * Arrival times (epoch seconds per point, null where none) by the active model, or null when there is no
   * active model, it does not answer in time, or its test trusts it for no look-ahead at all. The baseline input is
   * the same as the shared baseline's. Points further ahead than the model's trusted horizon (etaHorizon.js) keep
   * the shared baseline's time, computed here from the same input as trackService's, and no point is earlier than
   * the one before it.
   */
  async function predict({ models, trip, city, point, next, remainingMeters, remainingSeconds, progress }) {
    const positionTime = point.recordedAt / 1000;
    const history = remember(trip._id, positionTime, progress);
    const record = await active(models);
    if (!record || record.horizonSeconds === 0) return null;
    const seconds = (date) => (date ? new Date(date).getTime() / 1000 : null);
    const clock = localClock(point.recordedAt, trip.timeZone ?? 'Asia/Kolkata');
    const situation = {
      direction: trip.direction,
      bufferPercent: trip.bufferPercent ?? 25,
      positionTime,
      ...clock,
      points: trip.points.map((item) => ({
        code: pointCode(item, trip.city ?? city),
        segmentMeters: item.segmentMeters ?? 0,
        segmentSeconds: item.segmentSeconds ?? 0,
        dwellSeconds: item.dwellSeconds ?? 0,
        state: item.state,
        arrivedAt: seconds(item.arrivedAt),
        plannedArrival: seconds(item.plannedArrival),
        students: item.students ?? 0,
      })),
      next,
      remainingMeters,
      progressMeters: progress,
      recent: history,
      positionAgeSeconds: Math.max(0, (Date.now() - point.recordedAt) / 1000),
      accuracy: point.accuracy ?? null,
      startedAt: seconds(trip.actualStart),
      plannedStart: seconds(trip.plannedStart),
    };
    try {
      const answer = await aiClient.eta({ modelVersion: record.version, situation }, MODEL_TIMEOUT_MS);
      const { arrivals: baseline } = estimate({
        ...{ bufferPercent: trip.bufferPercent, positionTime, next, remainingMeters, remainingSeconds },
        points: trip.points.map((item) => ({
          ...{ dwellSeconds: item.dwellSeconds, segmentMeters: item.segmentMeters, segmentSeconds: item.segmentSeconds },
          ...{ state: item.state, arrivedAt: seconds(item.arrivedAt) },
        })),
      });
      const { arrivals, methods } = withinHorizon(answer.arrivals, baseline, positionTime, record.horizonSeconds);
      return { version: record.version, arrivals, methods, horizonSeconds: finiteOrNull(record.horizonSeconds) };
    } catch (error) {
      logger?.warn({ reason: error.message, model: record.version }, 'ETA model unavailable; the baseline answers');
      return null;
    }
  }

  /**
   * Accuracy of the estimates made live, by method, against the arrivals that happened: every stored estimate
   * of a completed trip of the last two weeks, for the points it estimated and that were then reached, if it was made
   * and based on a position before that arrival. Each point counts under its own method (model or baseline past the
   * horizon); comparison copies ("shadow") are not counted. A record from before per-point methods uses its own method;
   * a point of a record annotated only in part, or with any other method, is unknown: left out and counted
   * (`unknownMethod`), as in Window 2's field benchmark (`scripts/lib/field-records.mjs`).
   */
  async function performance(actor, filter, days = LIVE_WINDOW_DAYS) {
    const { models } = actor;
    const since = new Date(Date.now() - LIVE_WINDOW_DAYS * 86_400_000);
    const cityFilter = !filter && actor?.city?.key ? await r.citySchoolFilter(models, actor.city.key, null) : {};
    const [trips, { models: recorded }] = await Promise.all([
      models.Trip.find(
        { ...(filter ?? { serviceDate: trusted({ $gte: since }), ...cityFilter }), status: 'completed' },
        { 'points.arrivedAt': 1, serviceDate: 1 },
      )
        .sort({ serviceDate: -1 })
        .limit(filter ? 0 : 200)
        .lean(),
      list(actor),
    ]);
    const tripPoints = new Map(trips.map((trip) => [String(trip._id), trip.points]));
    const byMethod = {};
    let unknownMethod = 0;
    let heldEstimates = 0;
    if (trips.length > 0) {
      const predictions = await models.EtaPrediction.find(
        { tripId: trusted({ $in: trips.map((trip) => trip._id) }) },
        { tripId: 1, method: 1, basedOn: 1, madeAt: 1, role: 1, points: 1 },
      )
        .limit(trips.length * 2000)
        .lean();
      for (const prediction of predictions) {
        const points = tripPoints.get(String(prediction.tripId));
        // A comparison copy (Window 2's baseline "shadow", DR-44) was never shown: only shown estimates are scored.
        if (!points || prediction.role === 'shadow') continue;
        const annotated = (prediction.points ?? []).some((item) => item.method !== undefined && item.method !== null);
        for (const item of prediction.points ?? []) {
          const arrived = points[item.index]?.arrivedAt;
          // A forecast counts only if it existed before the arrival: made (madeAt) and based on a position
          // (basedOn) strictly earlier. One made at or after the arrival was no forecast (release review acceptance).
          if (!arrived || !item.estimated || !prediction.madeAt) continue;
          if (prediction.madeAt >= arrived || prediction.basedOn >= arrived) continue;
          const error = Math.abs(new Date(item.estimated).getTime() - new Date(arrived).getTime()) / 1000;
          // Each stop under the method that gave its time: past the model's horizon that is the baseline (finding 6).
          // Only a record with no per-point method at all takes the record's method (Codex's acceptance, 26 Dec).
          const method = annotated ? item.method : prediction.method;
          if (method !== 'model' && method !== 'baseline') {
            unknownMethod += 1;
            continue;
          }
          const entry = (byMethod[method] ??= { estimates: 0, held: 0, sum: 0, sumSquares: 0, trips: new Set() });
          entry.estimates += 1;
          if (item.held) {
            entry.held += 1;
            heldEstimates += 1;
          }
          entry.sum += error;
          entry.sumSquares += error * error;
          entry.trips.add(String(prediction.tripId));
        }
      }
    }
    return {
      models: recorded,
      live: {
        days,
        completedTrips: trips.length,
        unknownMethod,
        heldEstimates,
        byMethod: Object.entries(byMethod).map(([method, entry]) => ({
          method,
          estimates: entry.estimates,
          held: entry.held,
          trips: entry.trips.size,
          maeSeconds: Math.round((entry.sum / entry.estimates) * 10) / 10,
          rmseSeconds: Math.round(Math.sqrt(entry.sumSquares / entry.estimates) * 10) / 10,
        })),
      },
    };
  }

  /** Forgets the cached active model and recent progress (tests, or after records were changed by hand). */
  function forget() {
    activeCache.clear();
    recent.clear();
  }

  return {
    training: () => aiClient.training(),
    startTraining: () => aiClient.startTraining(),
    list,
    activate,
    deactivate,
    predict,
    performance,
    sync,
    forget,
  };
}
