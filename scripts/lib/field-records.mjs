/**
 * Turns one recorded trip into the field formats (infrastructure verification D10, D11): a `zoop-gps-trace` with
 * relative times, `zoop-eta-observation` lines (one per stop visit) and `zoop-eta-prediction` lines (every stored
 * estimate, the one shown and the shadow one). Identifiers become pseudonyms; names, the driver, the bus, the
 * children and event IDs are left out. Pure: the export command reads the records and stores the result encrypted.
 */
import { pseudonymOf } from './field-store.mjs';

const ms = (value) => (value ? new Date(value).getTime() : null);
const iso = (value) => (value ? new Date(value).toISOString() : null);
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Morning peak, school day, evening peak or other, in the trip's own time zone. */
export function timeBandOf(date, timeZone = 'Asia/Kolkata') {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(date))
    .split(':')
    .map(Number);
  const minutes = hour * 60 + minute;
  if (minutes >= 420 && minutes < 570) return 'morning_peak';
  if (minutes >= 570 && minutes < 900) return 'school_day';
  if (minutes >= 900 && minutes < 1110) return 'evening_peak';
  return 'other';
}

/** Network and GPS quality in the ten minutes before an arrival (from the trip start when that is later). */
export function conditionsBefore(points, arrivalMs, { startMs = -Infinity, windowSeconds = 600 } = {}) {
  const from = Math.max(arrivalMs - windowSeconds * 1000, startMs);
  const slotCount = Math.max(1, Math.ceil((arrivalMs - from) / 30_000));
  const inside = points.filter((point) => ms(point.recordedAt) >= from && ms(point.recordedAt) <= arrivalMs);
  const slots = new Set(
    inside
      .filter((point) => ms(point.receivedAt) - ms(point.recordedAt) <= 30_000)
      .map((point) => Math.floor((ms(point.recordedAt) - from) / 30_000)),
  );
  const times = [from, ...inside.map((point) => ms(point.recordedAt)).sort((a, b) => a - b), arrivalMs];
  let gap = 0;
  for (let index = 1; index < times.length; index += 1) gap = Math.max(gap, times[index] - times[index - 1]);
  return {
    networkShare: Math.round((slots.size / slotCount) * 100) / 100,
    gpsMedianAccuracy: median(inside.map((point) => point.accuracy).filter((value) => value !== null && value !== undefined)),
    gpsLongestGapSeconds: Math.round(gap / 1000),
  };
}

export function fieldRecordsOf({ trip, gps, predictions, key, label }) {
  if (!['synthetic', 'field'].includes(label)) throw new Error('Label the records synthetic or field.');
  const tripRef = pseudonymOf(key, 'trip', String(trip._id));
  const routeRef = pseudonymOf(key, 'route', String(trip.routeId));
  const startMs = ms(trip.actualStart) ?? Math.min(...gps.map((point) => ms(point.recordedAt)));
  const sorted = [...gps].sort((a, b) => ms(a.recordedAt) - ms(b.recordedAt));
  const stopRef = (point, index) =>
    point.kind === 'school' ? 'school' : pseudonymOf(key, 'stop', String(point.stopId ?? point.code ?? index));

  const trace = {
    header: {
      format: 'zoop-gps-trace',
      version: 1,
      label,
      scenario: 'recorded trip',
      city: trip.city ?? null,
      route: routeRef,
      seed: null,
      generator: 'scripts/field/export-field-data.mjs v1',
      createdAt: new Date().toISOString(),
      intervalSeconds: null,
      description: `${trip.direction} trip of ${trip.serviceDate}, relative times, no identifiers`,
    },
    events: sorted.map((point, index) => ({
      type: 'fix',
      id: `f${String(index + 1).padStart(5, '0')}`,
      t: Math.round((ms(point.recordedAt) - startMs) / 100) / 10,
      receivedAfter: Math.round((ms(point.receivedAt) - ms(point.recordedAt)) / 100) / 10,
      lon: point.location.coordinates[0],
      lat: point.location.coordinates[1],
      accuracy: point.accuracy ?? null,
      speed: point.speed ?? null,
      heading: point.heading ?? null,
      mock: point.mock ?? null,
      quality: point.quality,
    })),
  };

  const observations = [];
  trip.points.forEach((point, index) => {
    if (!point.arrivedAt) return;
    const arrival = ms(point.arrivedAt);
    const previousDeparture = index > 0 ? ms(trip.points[index - 1].departedAt) : startMs;
    const segment = sorted.filter(
      (item) => previousDeparture && ms(item.recordedAt) >= previousDeparture && ms(item.recordedAt) <= arrival,
    );
    const speeds = segment.map((item) => item.speed).filter((value) => value !== null && value !== undefined);
    observations.push({
      schema: 'zoop-eta-observation',
      version: 1,
      label,
      trip: tripRef,
      route: routeRef,
      direction: trip.direction,
      serviceDate: trip.serviceDate,
      stopIndex: index,
      stop: stopRef(point, index),
      plannedArrival: iso(point.plannedArrival),
      actualArrival: iso(point.arrivedAt),
      actualSource: point.source ?? null,
      departure: iso(point.departedAt),
      dwellSeconds: point.departedAt ? Math.round((ms(point.departedAt) - arrival) / 1000) : null,
      plannedDwellSeconds: point.dwellSeconds ?? null,
      timeBand: timeBandOf(point.arrivedAt, trip.timeZone),
      ...conditionsBefore(sorted, arrival, { startMs }),
      segmentMeanSpeedKmh: speeds.length
        ? Math.round((speeds.reduce((sum, value) => sum + value, 0) / speeds.length) * 3.6 * 10) / 10
        : null,
    });
  });

  // The method is per stop (points[i].method, agreed with Window 1): a model record can carry baseline fallbacks
  // past the model's horizon. Records from before that field take the record's method: the horizon did not exist
  // then, so they hold that method's times only (Window 1, 26 Dec). A record whose points carry the field only in
  // part is not such a legacy record: a point without it is unknown (Codex's acceptance, 26 Dec), never given the
  // record's method. Anything unknown is left out and counted.
  let unknownMethod = 0;
  const known = (method) => (method === 'model' || method === 'baseline' ? method : null);
  const methodOf = (prediction, item) => {
    const annotated = (prediction.points ?? []).some((point) => point.method !== undefined && point.method !== null);
    return known(annotated ? item.method : prediction.method);
  };
  const lines = predictions.flatMap((prediction) =>
    (prediction.points ?? [])
      .filter((item) => item.estimated)
      .flatMap((item) => {
        const method = methodOf(prediction, item);
        if (!method) {
          unknownMethod += 1;
          return [];
        }
        return [
          {
            schema: 'zoop-eta-prediction',
            version: 1,
            label,
            trip: tripRef,
            stopIndex: item.index,
            method,
            methodVersion: method === 'model' ? (prediction.modelVersion ?? null) : (prediction.baselineVersion ?? null),
            madeAt: iso(prediction.madeAt),
            positionTime: iso(prediction.basedOn),
            predictedArrival: iso(item.estimated),
            leadSeconds: Math.round((ms(item.estimated) - ms(prediction.basedOn)) / 1000),
            source: prediction.role === 'shadow' ? 'shadow' : 'live',
            ...(item.held && { held: true }),
          },
        ];
      }),
  );
  return { trace, observations, predictions: lines, unknownMethod };
}
