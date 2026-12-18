import { randomUUID } from 'node:crypto';

/*
 * A pretend phone: logs in as a driver and sends positions along the road shape of a trip, through the same
 * API as a real phone, so every check of the backend runs. Used by the GPS test sender and the load test.
 */

const EARTH = 6_371_008.8;
const RAD = Math.PI / 180;

export function createApi(baseUrl) {
  async function call(method, path, { token, body } = {}) {
    const started = performance.now();
    const response = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: {
        'X-Requested-With': 'bell',
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const answer = response.status === 204 ? null : await response.json().catch(() => null);
    return { status: response.status, body: answer, ms: performance.now() - started };
  }
  return {
    call,
    async login(email, password) {
      const { status, body } = await call('POST', '/auth/login', { body: { email, password, environment: 'simulation' } });
      if (status !== 200) throw new Error(`Login of ${email} failed: ${body?.error?.message ?? status}`);
      return body.accessToken;
    },
  };
}

/** Metres along a line, and the place at any distance. */
export function lineOf(coordinates) {
  const along = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
    along.push(along[index - 1] + Math.hypot((x1 - x0) * RAD * EARTH * Math.cos(y0 * RAD), (y1 - y0) * RAD * EARTH));
  }
  return {
    length: along.at(-1),
    at(meters) {
      const target = Math.min(Math.max(meters, 0), along.at(-1));
      const index = Math.max(
        1,
        along.findIndex((value) => value >= target),
      );
      const share = (target - along[index - 1]) / (along[index] - along[index - 1] || 1);
      const [[x0, y0], [x1, y1]] = [coordinates[index - 1], coordinates[index]];
      return [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];
    },
    /** Metres along the line of the vertex closest to a point, from "from" on. */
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

/**
 * Moves along a trip in real time: at the expected road speed times "pace" (below 1 is slower, which makes the
 * bus late), stopping for the planned time at each point.
 */
export function createBus(trip, shape, { pace = 1 } = {}) {
  const line = lineOf(shape.geometry.coordinates);
  let from = 0;
  const marks = trip.points.map((point) => (from = line.near(point.location, from)));
  // Speeds that keep to the timetable: shape length of each segment over its planned time, less a stop.
  const DWELL = 45;
  const speeds = trip.points.map((point, at) => {
    if (at === 0) return 8 * pace;
    const seconds = (Date.parse(point.plannedArrival) - Date.parse(trip.points[at - 1].plannedArrival)) / 1000 - DWELL;
    return Math.max(2, ((marks[at] - marks[at - 1]) / Math.max(seconds, 30)) * pace);
  });
  let meters = 0;
  let index = 0;
  let waitUntil = 0;
  return {
    get done() {
      return index >= trip.points.length - 1 && meters >= marks.at(-1);
    },
    /** Position after "seconds" more of driving. */
    advance(seconds, now) {
      if (now < waitUntil) return { location: line.at(meters), speed: 0 };
      const target = marks[Math.min(index + 1, marks.length - 1)];
      const speed = speeds[Math.min(index + 1, speeds.length - 1)];
      meters = Math.min(target, meters + speed * seconds);
      if (meters >= target && index < trip.points.length - 1) {
        index += 1;
        waitUntil = now + DWELL * 1000;
      }
      return { location: line.at(meters), speed: meters >= target ? 0 : speed };
    },
  };
}

/** A GPS point as a phone sends it, with a little noise. */
export function pointAt(location, speed, at = new Date()) {
  const jitter = () => (Math.random() - 0.5) * 8;
  const [x, y] = location;
  return {
    eventId: randomUUID(),
    location: [x + jitter() / (111_195 * Math.cos(y * RAD)), y + jitter() / 111_195],
    recordedAt: at.toISOString(),
    accuracy: Math.round(5 + Math.random() * 10),
    speed: Math.round(speed * 10) / 10,
    heading: null,
  };
}
