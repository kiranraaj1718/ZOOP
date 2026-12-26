import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppError } from '../utils/errors.js';
import { straightLineMeters } from './stopService.js';

const KEEP = 12;
const RETRIES = [500, 1500];
/** How far a direction may land from the stop's own point on the road and still count as the same road. */
export const SAME_ROAD_METERS = 3;
/** How far a bearing of the road may be off when OSRM places a point for one direction. */
const BEARING_RANGE = 45;
const AT_ONCE = 8;

/**
 * The road matrix for the optimiser: distance and driving time between the school and every stop, both ways,
 * from OSRM. Never straight lines. The same matrix goes to the baseline and to the optimiser.
 *
 * With "headed" (the default) every stop is one node for each direction in which a bus can pass it on its
 * road, because a bus does not turn round at a stop (the rule of route publishing, Phase 4). A route through
 * such nodes then measures exactly what OSRM's route calculation for publishing measures. Without it, one node
 * per stop, as in Phase 8 (contract 1.1): kept to repeat the original evaluation.
 *
 * - A request that times out or finds OSRM down is tried twice more, after 0.5 and 1.5 seconds.
 * - A place the map does not cover is not retried: the answer would be the same.
 * - The last matrices are kept by their points, so a second run on the same stops asks OSRM nothing.
 * - With "models", each new matrix is also stored for STORED_DAYS (RoadMatrix). When OSRM still does not answer
 *   after its retries, a stored copy for these places is used instead: the same school and every asked stop, also
 *   when the copy had more stops. It is OSRM's own earlier answer, never an estimate; the answer says that it is
 *   stored and when it was made ("stored"). Without such a copy the error stays.
 */
export function createMatrixSource({ osrmClient, timeout = 30_000, wait = sleep, headed = true }) {
  const kept = new Map();
  const retried = async (ask) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await ask();
      } catch (error) {
        // An answer such as "no road" (400) would be the same again.
        if (error.code !== 'SERVICE_UNAVAILABLE' || error.upstreamStatus === 400 || attempt >= RETRIES.length) throw error;
        await wait(RETRIES[attempt]);
      }
    }
  };

  return async function matrixOf(points, { models = null } = {}) {
    const key = createHash('sha256')
      .update(JSON.stringify([headed, points]))
      .digest('hex');
    const known = kept.get(key);
    if (known) {
      kept.delete(key);
      kept.set(key, known); // most recently used last
      // Kept in this process, but perhaps not yet stored in this environment's database (or no longer).
      if (models && !(await models.RoadMatrix.exists({ key }).catch(() => true)))
        await storeMatrix(models, headed, points, known).catch(() => {});
      return { ...known, reused: true };
    }
    const started = Date.now();
    let built;
    try {
      built = headed
        ? await headedMatrix(points, retried, osrmClient, timeout)
        : {
            ...checkMatrix(await retried(() => osrmClient.table(points, { timeout })), points.length),
            nodesOf: points.slice(1).map((_, index) => [index + 1]),
            headings: null,
          };
    } catch (error) {
      // Only an OSRM that does not answer: "no road" or a broken answer would be no better from a copy.
      if (!models || error.code !== 'SERVICE_UNAVAILABLE' || error.upstreamStatus === 400) throw error;
      const copy = await storedMatrix(models, headed, points);
      if (!copy) throw error;
      return { ...copy, headed, elapsedMs: Date.now() - started, key, reused: true };
    }
    const matrix = { ...built, headed, elapsedMs: Date.now() - started, key };
    kept.set(key, matrix);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    // Storing is a help for later, never a reason for this run to fail.
    if (models) await storeMatrix(models, headed, points, matrix).catch(() => {});
    return { ...matrix, reused: false };
  };
}

async function inTurn(items, work) {
  const results = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  return results;
}

/**
 * The matrix of nodes with a direction. For each stop, OSRM gives the bearing of its road where a bus leaves it
 * for the school; the stop becomes a node for that bearing and one for the opposite. A direction is kept only
 * where OSRM places it on the same point of the road as the stop itself: on a one-way road or a divided road the
 * opposite direction lands on another road, which is not this stop, and is dropped. A direction without a road
 * to or from the school is dropped too while the stop has another; a stop with none keeps one node, so that the
 * optimiser can name it as unreachable.
 */
async function headedMatrix(points, retried, osrmClient, timeout) {
  const [school, ...stops] = points;
  // OSRM answers 400 when there is no road from the stop to the school: such a stop keeps one node without a
  // direction, and the optimiser names it as unreachable.
  const departures = await inTurn(stops, (stop) =>
    retried(() => osrmClient.departure(stop, school, { timeout })).catch((error) => {
      if (error.upstreamStatus === 400) return null;
      throw error;
    }),
  );
  const nodes = [{ stop: null, location: school, bearing: null }];
  const ownNodes = departures.map((departure, stop) =>
    (departure ? [0, 180] : [null]).map((turn) => {
      nodes.push({ stop, location: stops[stop], bearing: turn === null ? null : (Math.round(departure.bearing) + turn) % 360 });
      return nodes.length - 1;
    }),
  );
  const table = await retried(() =>
    osrmClient.table(
      nodes.map((node) => node.location),
      { timeout, bearings: nodes.map((node) => (node.bearing === null ? null : [node.bearing, BEARING_RANGE])) },
    ),
  );
  const all = checkMatrix(table, nodes.length);
  const reaches = (k) => [all.distanceMeters, all.durationSeconds].every((rows) => rows[0][k] !== null && rows[k][0] !== null);
  const keep = [0];
  const nodesOf = [];
  const headings = [];
  departures.forEach((departure, stop) => {
    const own = ownNodes[stop];
    const onRoad = departure
      ? own.filter((k) => straightLineMeters(table.snapped[k], departure.location) <= SAME_ROAD_METERS)
      : own;
    const usable = onRoad.filter(reaches);
    const chosen = usable.length > 0 ? usable : [onRoad[0] ?? own[0]];
    nodesOf.push(chosen.map((k) => keep.length + chosen.indexOf(k)));
    headings.push(chosen.map((k) => nodes[k].bearing));
    keep.push(...chosen);
  });
  const cut = (rows) => keep.map((i) => keep.map((j) => rows[i][j]));
  const distanceMeters = cut(all.distanceMeters);
  const durationSeconds = cut(all.durationSeconds);
  // A stop is unreachable when none of its nodes has a road to and from the school.
  const unreachable = nodesOf
    .map((own, stop) => (own.some((k) => reaches(keep[k])) ? null : stop + 1))
    .filter((stop) => stop !== null);
  return { distanceMeters, durationSeconds, unreachable, nodesOf, headings };
}

/**
 * Checks an answer of OSRM before anything is built on it: n x n, numbers that are not negative, 0 from a place
 * to itself. A missing value means there is no road between two places; such places are named.
 */
export function checkMatrix({ distanceMeters, durationSeconds }, size) {
  const invalid = (why) => new AppError(502, 'INVALID_MATRIX', `The road matrix cannot be used: ${why}.`);
  for (const rows of [distanceMeters, durationSeconds]) {
    if (!Array.isArray(rows) || rows.length !== size || rows.some((row) => !Array.isArray(row) || row.length !== size))
      throw invalid(`it is not ${size} by ${size}`);
    rows.forEach((row, i) =>
      row.forEach((value, j) => {
        if (value === null) {
          if (i === j) throw invalid('a place has no value to itself');
          return;
        }
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
          throw invalid('it holds a value that is not a distance');
        if (i === j && value > 1) throw invalid('a place is not 0 from itself');
      }),
    );
  }
  // From the school to a stop or back without a road: the bus cannot serve it at all.
  const unreachable = [];
  for (let i = 1; i < size; i += 1) {
    const gone = (rows) => rows[0][i] === null || rows[i][0] === null;
    if (gone(distanceMeters) || gone(durationSeconds)) unreachable.push(i);
  }
  return { distanceMeters, durationSeconds, unreachable };
}

/** Days a stored OSRM matrix is kept, and copies kept per school. */
export const STORED_DAYS = 30;
const STORED_PER_SCHOOL = 5;
/** Larger matrices are not stored: one document must stay well below MongoDB's 16 MB. */
const MAX_STORED_NODES = 400;
const placeKey = (point) => `${point[0]},${point[1]}`;

async function storeMatrix(models, headed, points, matrix) {
  if (matrix.distanceMeters.length > MAX_STORED_NODES) return;
  const builtAt = new Date();
  const schoolPoint = placeKey(points[0]);
  await models.RoadMatrix.create({
    ...{ schoolPoint, key: matrix.key, headed, points },
    ...{ distanceMeters: matrix.distanceMeters, durationSeconds: matrix.durationSeconds },
    ...{ nodesOf: matrix.nodesOf, headings: matrix.headings ?? null, unreachable: matrix.unreachable ?? [] },
    ...{ builtAt, expireAt: new Date(builtAt.getTime() + STORED_DAYS * 86_400_000) },
  });
  const older = await models.RoadMatrix.find({ schoolPoint, headed }, { _id: 1 })
    .sort({ builtAt: -1 })
    .skip(STORED_PER_SCHOOL)
    .lean();
  if (older.length > 0) await models.RoadMatrix.deleteMany({ _id: { $in: older.map((item) => item._id) } });
}

/**
 * The matrix of "points" cut from the newest stored copy of the same school that has every asked stop. A stop's
 * nodes depend only on that stop and the school, so the cut is what OSRM would have answered for these places.
 */
export async function storedMatrix(models, headed, points) {
  const copies = await models.RoadMatrix.find({ schoolPoint: placeKey(points[0]), headed })
    .sort({ builtAt: -1 })
    .limit(STORED_PER_SCHOOL)
    .lean();
  for (const copy of copies) {
    const cut = cutMatrix(copy, points);
    if (cut) return { ...cut, stored: { builtAt: copy.builtAt } };
  }
  return null;
}

/** The part of a stored matrix for the asked points, in their order, or null when a stop is missing. */
export function cutMatrix(copy, points) {
  const position = new Map(copy.points.slice(1).map((point, index) => [placeKey(point), index]));
  const picks = points.slice(1).map((point) => position.get(placeKey(point)));
  if (picks.some((index) => index === undefined)) return null;
  const keep = [0];
  const nodesOf = [];
  for (const index of picks) {
    const own = copy.nodesOf[index];
    nodesOf.push(own.map((_, k) => keep.length + k));
    keep.push(...own);
  }
  const cut = (rows) => keep.map((i) => keep.map((j) => rows[i][j]));
  const was = new Set(copy.unreachable ?? []);
  return {
    distanceMeters: cut(copy.distanceMeters),
    durationSeconds: cut(copy.durationSeconds),
    nodesOf,
    headings: copy.headings ? picks.map((index) => copy.headings[index]) : null,
    unreachable: picks.map((index, stop) => (was.has(index + 1) ? stop + 1 : null)).filter((stop) => stop !== null),
  };
}
