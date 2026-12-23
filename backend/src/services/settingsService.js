import { AppError } from '../utils/errors.js';
import { assertVersion, transact } from './records.js';

const KEY = 'transport';
export const DEFAULT_SETTINGS = Object.freeze({
  licenceWarningDays: 60,
  insuranceWarningDays: 30,
  fitnessWarningDays: 30,
  registrationWarningDays: 30,
  maintenanceWarningDays: 7,
  defaultGeofenceRadius: 100,
  duplicateStopMeters: 100,
  /** A route may not take longer than this, from the first to the last point. */
  maxRouteMinutes: 90,
  /** Time a bus or driver needs between two trips. */
  turnaroundMinutes: 10,
  defaultDwellSeconds: 45,
  /** Added to the driving time of the road network, which knows no traffic. */
  defaultBufferPercent: 25,
  /** How often a driver's phone sends its position during a trip. */
  gpsIntervalSeconds: 10,
  /** Faster than this between two points is treated as a GPS error. */
  maxSpeedKmh: 120,
  /** Points less precise than this are kept in the history but not shown as the bus's position. */
  maxAccuracyMeters: 100,
  /** A phone clock may be this far ahead before its points are refused. */
  futureToleranceSeconds: 120,
  /** Points taken during a trip may still arrive this long after it ended, for example after a lost connection. */
  lateAfterEndMinutes: 30,
  /** GPS history and ETA estimates are deleted automatically after this many days. */
  gpsRetentionDays: 30,
  /** Further than this from the road shape counts as away from the route. */
  offRouteMeters: 200,
  /**
   * How long the bus must stay inside a point's area before it counts as arrived (GEO-1). 0: two positions in a
   * row inside are enough, which a passing bus seldom gives.
   */
  arrivalDwellSeconds: 0,
  /** A driver can get ready and start this long before the planned start. */
  startBeforeMinutes: 60,
  /** Up to this much later than planned still counts as on time for parents. */
  scheduleToleranceMinutes: 5,
});

export async function readSettings(models) {
  const stored = await models.Setting.findOne({ key: KEY }).lean();
  return { ...DEFAULT_SETTINGS, ...stored?.value, version: stored?.__v ?? 0 };
}

export function createSettingsService() {
  const get = (actor) => readSettings(actor.models);

  async function update(actor, { version, ...value }, request) {
    await transact(actor, request, async (session, models) => {
      const setting = await models.Setting.findOne({ key: KEY }).session(session);
      const before = { ...DEFAULT_SETTINGS, ...setting?.value };
      if (setting) assertVersion(setting, version);
      else if (version !== 0) throw new AppError(409, 'CONFLICT', 'Someone else changed this in the meantime.');
      // Version 0 is the defaults. A stored document starts at version 1 and rises with each change.
      const updated = await models.Setting.findOneAndUpdate(
        setting ? { _id: setting._id } : { key: KEY },
        { $set: { value: { ...before, ...value }, updatedBy: actor.id }, $inc: { __v: 1 } },
        { upsert: !setting, returnDocument: 'after', session },
      );
      if (!updated) throw new AppError(409, 'CONFLICT', 'Someone else changed this in the meantime.');
      const changed = Object.keys(value).filter((name) => before[name] !== value[name]);
      const changes = Object.fromEntries(changed.map((name) => [name, { from: before[name], to: value[name] }]));
      return { audit: { action: 'settings.updated', target: { type: 'settings', id: KEY, name: 'Settings' }, changes } };
    });
    return get(actor);
  }
  return { get, update };
}
