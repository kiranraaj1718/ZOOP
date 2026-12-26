import { speedFactor, trafficLevel } from './scenarios.js';

const EARTH = 6_371_008.8;
const RAD = Math.PI / 180;
const STEP_SECONDS = 2;
export const GPS_SECONDS = 10;
const MAX_SPEED = 22;
/** A late start begins this many minutes after the planned start, at least and at most. */
export const LATE_START_MINUTES = Object.freeze({ least: 4, most: 12 });
/** A live run's clock starts this many minutes before its first planned trip. */
export const RUN_LEAD_MINUTES = 5;

/** Metres along a road shape, and the place and heading at any distance. */
export function lineOf(coordinates) {
  const along = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
    along.push(along[index - 1] + Math.hypot((x1 - x0) * RAD * EARTH * Math.cos(y0 * RAD), (y1 - y0) * RAD * EARTH));
  }
  const segmentAt = (meters) =>
    Math.max(
      1,
      along.findIndex((value) => value >= meters),
    );
  return {
    length: along.at(-1),
    at(meters) {
      const target = Math.min(Math.max(meters, 0), along.at(-1));
      const index = segmentAt(target);
      const share = (target - along[index - 1]) / (along[index] - along[index - 1] || 1);
      const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
      return [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];
    },
    headingAt(meters) {
      const index = segmentAt(Math.min(Math.max(meters, 0.01), along.at(-1)));
      const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
      return Math.round(((Math.atan2((x1 - x0) * Math.cos(y0 * RAD), y1 - y0) / RAD + 360) % 360) * 10) / 10;
    },
    /** Metres along the line of the vertex closest to a point, searched from "from" on, so passes stay in order. */
    near(point, from = 0) {
      let [best, distance] = [from, Infinity];
      coordinates.forEach(([x, y], index) => {
        if (along[index] < from) return;
        const value = ((x - point[0]) * Math.cos(point[1] * RAD)) ** 2 + (y - point[1]) ** 2;
        if (value < distance) [distance, best] = [value, along[index]];
      });
      return best;
    },
  };
}

const offset = ([x, y], east, north) => [x + east / (111_195 * Math.cos(y * RAD)), y + north / 111_195];
const minuteOf = (ms, timeZoneOffsetMinutes) => (((ms / 60_000 + timeZoneOffsetMinutes) % 1440) + 1440) % 1440;

/**
 * Drives one trip and returns what really happened: a sample every 10 seconds with the true place and speed, and
 * the arrival and departure at every point. Nothing here knows about GPS errors; those come in observe().
 *
 * trip.points: [{ location, dwellSeconds, segmentMeters, segmentSeconds, students }], in driving order
 * trip.coordinates: road shape; trip.plannedStart: milliseconds
 */
export function simulateTrip(
  trip,
  { random, scenario, weather, dayOfWeek, timeZoneOffsetMinutes = 330, notBefore = 0, pickupWaiting = false },
) {
  const line = lineOf(trip.coordinates);
  let from = 0;
  const marks = trip.points.map((point) => (from = line.near(point.location, from)));
  const driver = Math.min(1.12, Math.max(0.88, random.normal(1, 0.05)));
  const late = random.chance(scenario.lateStart);
  const startShift = late ? random.between(LATE_START_MINUTES.least, LATE_START_MINUTES.most) * 60 : random.normal(0, 1.5) * 60;
  const start = Math.max(trip.plannedStart + startShift * 1000, notBefore);
  // Short jams on some segments: from when, for how long, how slow.
  const jams = trip.points.map((_, index) =>
    index > 0 && random.chance(scenario.congestion)
      ? { from: random.between(0, 0.7), seconds: random.between(60, 300), factor: random.between(0.15, 0.45) }
      : null,
  );
  const breakdown = random.chance(scenario.faults.breakdown)
    ? { segment: random.int(1, trip.points.length - 1), share: random.between(0.2, 0.8), seconds: random.between(6, 22) * 60 }
    : null;

  const samples = [];
  const visits = trip.points.map(() => ({ arrivedAt: null, departedAt: null }));
  const events = [];
  let clock = start;
  let nextSample = start;
  const record = (meters, speed, phase, segment) => {
    while (nextSample <= clock) {
      samples.push({
        t: nextSample,
        location: line.at(meters),
        speed: Math.round(speed * 10) / 10,
        heading: line.headingAt(meters),
        phase,
        segment,
      });
      nextSample += GPS_SECONDS * 1000;
    }
  };
  const wait = (seconds, meters, phase, segment) => {
    const until = clock + seconds * 1000;
    while (clock < until) {
      clock = Math.min(until, clock + STEP_SECONDS * 1000);
      record(meters, 0, phase, segment);
    }
  };

  trip.points.forEach((point, index) => {
    if (index > 0) {
      const [begin, end] = [marks[index - 1], marks[index]];
      const shapeMeters = Math.max(1, end - begin);
      // The road network's speed for this segment, measured along the shape, so that times match its distances.
      const roadSpeed = point.segmentSeconds > 0 ? point.segmentMeters / point.segmentSeconds : 8;
      const scale = shapeMeters / Math.max(1, point.segmentMeters);
      let meters = begin;
      let broken = false;
      const jam = jams[index];
      const jamStart = jam && clock + jam.from * point.segmentSeconds * 1000;
      while (meters < end) {
        if (breakdown?.segment === index && !broken && meters >= begin + breakdown.share * shapeMeters) {
          broken = true;
          events.push({ t: clock, type: 'breakdown_start', index });
          wait(breakdown.seconds, meters, 'breakdown', index);
          events.push({ t: clock, type: 'breakdown_end', index });
        }
        const traffic = trafficLevel(minuteOf(clock, timeZoneOffsetMinutes), dayOfWeek, scenario, weather);
        const jammed = jam && clock >= jamStart && clock < jamStart + jam.seconds * 1000 ? jam.factor : 1;
        const noise = Math.min(1.25, Math.max(0.7, random.normal(1, 0.08)));
        const speed = Math.min(MAX_SPEED, roadSpeed * speedFactor(traffic, weather) * driver * jammed * noise);
        clock += STEP_SECONDS * 1000;
        meters = Math.min(end, meters + speed * scale * STEP_SECONDS);
        record(meters, speed, 'driving', index);
      }
    }
    visits[index].arrivedAt = clock;
    events.push({ t: clock, type: 'arrive', index });
    record(marks[index], 0, 'stop', index);
    if (index === trip.points.length - 1) return;
    // Stops take longer the more children get on or off, and vary.
    const dwell = Math.max(
      10,
      point.dwellSeconds * Math.exp(random.normal(0, 0.3)) + (point.students ?? 0) * random.between(1, 4),
    );
    wait(dwell, marks[index], 'stop', index);
    // Pickup waiting (Phase B): on morning trips, stay at each pickup stop until its planned pickup time.
    if (pickupWaiting && trip.direction === 'morning' && point.plannedArrival && clock < point.plannedArrival) {
      wait((point.plannedArrival - clock) / 1000, marks[index], 'stop', index);
    }
    visits[index].departedAt = clock;
    events.push({ t: clock, type: 'depart', index });
  });
  return { start, end: clock, samples, visits, events, lateStart: late, breakdown, jams: jams.filter(Boolean).length, driver };
}

/**
 * What a phone would send of the true samples: positions with errors, and the faults of real phones. Each
 * transmission has the moment it leaves the phone; points keep the moment they were taken.
 */
export function observe(run, { random, faults, key }) {
  const window = (probability, minSeconds, maxSeconds) => {
    if (!random.chance(probability) || run.samples.length < 20) return null;
    const from = run.samples[random.int(3, run.samples.length - 15)].t;
    return { from, to: from + random.between(minSeconds, maxSeconds) * 1000 };
  };
  const lost = window(faults.gpsLoss, 60, 180);
  const offline = window(faults.disconnect, 60, 240);
  const fixes = [];
  const sends = [];
  let held = [];
  let delayed = null;
  run.samples.forEach((sample, index) => {
    const inside = (period) => period && sample.t >= period.from && sample.t < period.to;
    const accuracy = Math.round(random.between(4, 18));
    const error = random.normal(0, accuracy / 2.5);
    const angle = random.between(0, 2 * Math.PI);
    const fix = {
      eventId: `${key}-${String(index).padStart(5, '0')}`,
      location: offset(sample.location, error * Math.cos(angle), error * Math.sin(angle)),
      recordedAt: sample.t,
      accuracy,
      speed: sample.speed,
      heading: sample.speed > 0.5 ? sample.heading : null,
      flags: [],
    };
    if (inside(lost)) {
      fixes.push({ ...fix, location: null, flags: ['gps_lost'] });
      sends.push({ at: sample.t, points: [], contact: 'unavailable' });
      return;
    }
    if (random.chance(faults.jump)) {
      const far = random.between(3000, 8000);
      fix.location = offset(sample.location, far * Math.cos(angle), far * Math.sin(angle));
      fix.flags.push('jump');
    }
    fixes.push(fix);
    if (inside(offline)) {
      fix.flags.push('sent_late');
      held.push(fix);
      return;
    }
    const batch = [...held, fix];
    held = [];
    if (delayed) batch.push(delayed);
    delayed = null;
    if (random.chance(faults.late) && index < run.samples.length - 1) {
      fix.flags.push('out_of_order');
      delayed = fix;
      batch.pop();
    }
    if (batch.length > 0) sends.push({ at: sample.t, points: batch });
    if (random.chance(faults.duplicate)) {
      fix.flags.push('duplicate');
      sends.push({ at: sample.t + 1000, points: [fix] });
    }
  });
  if (held.length > 0 || delayed) sends.push({ at: run.end, points: [...held, ...(delayed ? [delayed] : [])] });
  return { fixes, sends: sends.sort((a, b) => a.at - b.at), lost, offline };
}

const STEP_MS = GPS_SECONDS * 1000;

/**
 * Generates smooth 10-second live GPS steps from an arbitrary position/time on the route forward to the final stop,
 * used when live demo scenarios (heavy traffic, early arrival, or resuming after a detour) override the precomputed trip.
 */
export function synthesizeTail({ line, marks, points, fromMeters, fromAt, pace = 'normal', heavyUntil = 0 }) {
  const sends = [];
  let meters = Math.min(Math.max(0, fromMeters), line.length);
  let t = fromAt;
  let nextStop = marks.findIndex((mark, idx) => idx > 0 && mark > meters + 25);
  if (nextStop === -1) nextStop = points.length - 1;
  const maxPace = pace === 'early' ? 21.5 : pace === 'heavy' ? 1.5 : 13.5;

  const pushAt = (at, locMeters, lateralEast = 0, lateralNorth = 0, speed) => {
    const base = line.at(locMeters);
    const location = lateralEast || lateralNorth ? offset(base, lateralEast, lateralNorth) : base;
    sends.push({
      at,
      points: [
        {
          location,
          recordedAt: at,
          accuracy: 6,
          speed: Math.round(speed * 10) / 10,
          heading: speed > 0.5 ? line.headingAt(locMeters) : null,
        },
      ],
    });
  };

  while (meters < line.length && sends.length < 2000) {
    t += STEP_MS;
    const isHeavy = pace === 'heavy' && t <= heavyUntil;
    const cruise = isHeavy ? 1.5 : maxPace;
    const target = nextStop >= 0 ? marks[nextStop] : line.length;
    const nextMeters = Math.min(target, line.length, meters + cruise * GPS_SECONDS);
    const actualSpeed = (nextMeters - meters) / GPS_SECONDS;
    meters = nextMeters;
    pushAt(t, meters, 0, 0, actualSpeed);

    if (nextStop >= 0 && Math.abs(meters - marks[nextStop]) < 1) {
      // Dwell so two consecutive positions inside reach trigger detectStops; shorter dwell for early_arrival.
      const dwellSteps = nextStop === points.length - 1 ? 1 : pace === 'early' ? 1 : 2;
      for (let i = 0; i < dwellSteps; i += 1) {
        t += STEP_MS;
        pushAt(t, marks[nextStop], 0, 0, 0);
      }
      nextStop = marks.findIndex((mark, idx) => idx > nextStop && mark > meters + 1);
      if (nextStop === -1 && meters < line.length) break;
    }
  }
  if (sends.length === 0 || Math.abs(meters - line.length) >= 1) {
    t += STEP_MS;
    pushAt(t, line.length, 0, 0, 0);
    t += STEP_MS;
    pushAt(t, line.length, 0, 0, 0);
  }
  return { sends, endAt: t };
}

/**
 * Generates plausible, speed-bounded GPS steps perpendicular to the route corridor either to trigger an
 * off-route deviation (>200m) or to bypass an upcoming stop's geofence cleanly and rejoin beyond it.
 */
export function buildDetourSteps({ line, fromMeters, fromAt, mode, targetStopMeters = null, geofenceRadius = 100 }) {
  const sends = [];
  let meters = Math.min(Math.max(0, fromMeters), Math.max(0, line.length - 25));
  let t = fromAt;

  const tangentUnit = (atMeters) => {
    const m0 = Math.max(0, atMeters - 20);
    const m1 = Math.min(line.length, atMeters + 20);
    const [x0, y0] = line.at(m0);
    const [x1, y1] = line.at(m1);
    const dx = (x1 - x0) * 111_195 * Math.cos(y0 * RAD);
    const dy = (y1 - y0) * 111_195;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular unit vector (east, north)
    return [-dy / len, dx / len];
  };

  const pushPoint = (locMeters, lateralMeters, speed) => {
    t += STEP_MS;
    const [pe, pn] = tangentUnit(locMeters);
    const location =
      lateralMeters === 0 ? line.at(locMeters) : offset(line.at(locMeters), pe * lateralMeters, pn * lateralMeters);
    sends.push({
      at: t,
      points: [
        {
          location,
          recordedAt: t,
          accuracy: 6,
          speed: Math.round(speed * 10) / 10,
          heading: line.headingAt(locMeters),
        },
      ],
    });
  };

  if (mode === 'route_deviation') {
    const laterals = [90, 190, 290, 350, 360, 340, 250, 150, 60, 0];
    for (const lat of laterals) {
      meters = Math.min(line.length - 10, meters + 70);
      pushPoint(meters, lat, 12);
    }
    return { sends, endMeters: meters, endAt: t };
  }

  // missed_stop: cruise on-route until 160m before target stop, skirt outside geofence + 140m, merge past stop.
  const entryMeters = Math.max(meters, targetStopMeters - 160);
  while (meters < entryMeters - 1) {
    meters = Math.min(entryMeters, meters + 175);
    pushPoint(meters, 0, 17.5);
  }
  const clearance = Math.max(260, geofenceRadius + 150);
  const targetLoc = line.at(targetStopMeters);
  const distToTarget = (loc) =>
    Math.hypot((loc[0] - targetLoc[0]) * RAD * EARTH * Math.cos(targetLoc[1] * RAD), (loc[1] - targetLoc[1]) * RAD * EARTH);
  let rejoin = Math.min(line.length, targetStopMeters + Math.max(175, geofenceRadius + 85));
  while (rejoin < line.length && distToTarget(line.at(rejoin)) <= geofenceRadius + 70) {
    rejoin = Math.min(line.length, rejoin + 30);
  }
  const arc = [
    [targetStopMeters - 90, Math.round(clearance * 0.65)],
    [targetStopMeters, clearance],
    [targetStopMeters + 85, clearance],
    [Math.round((targetStopMeters + 85 + rejoin) / 2), Math.round(clearance * 0.5)],
    [rejoin, 0],
  ];
  for (const [m, lat] of arc) {
    meters = Math.min(line.length, Math.max(meters, m));
    pushPoint(meters, lat, 15);
  }
  return { sends, endMeters: meters, endAt: t };
}
