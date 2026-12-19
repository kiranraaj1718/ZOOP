import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppError } from '../utils/errors.js';

const KEEP = 12;
const RETRIES = [500, 1500];

/**
 * The road matrix for the optimiser: distance and driving time between the school and every stop, both ways,
 * from OSRM. Never straight lines. The same matrix goes to the baseline and to the optimiser.
 *
 * - A request that times out or finds OSRM down is tried twice more, after 0.5 and 1.5 seconds.
 * - A place the map does not cover is not retried: the answer would be the same.
 * - The last matrices are kept by their points, so a second run on the same stops asks OSRM nothing.
 */
export function createMatrixSource({ osrmClient, timeout = 30_000, wait = sleep }) {
  const kept = new Map();

  return async function matrixOf(points) {
    const key = createHash('sha256').update(JSON.stringify(points)).digest('hex');
    const known = kept.get(key);
    if (known) {
      kept.delete(key);
      kept.set(key, known); // most recently used last
      return { ...known, reused: true };
    }
    const started = Date.now();
    let table;
    for (let attempt = 0; ; attempt += 1) {
      try {
        table = await osrmClient.table(points, { timeout });
        break;
      } catch (error) {
        if (error.code !== 'SERVICE_UNAVAILABLE' || attempt >= RETRIES.length) throw error;
        await wait(RETRIES[attempt]);
      }
    }
    const matrix = { ...checkMatrix(table, points.length), elapsedMs: Date.now() - started, key };
    kept.set(key, matrix);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    return { ...matrix, reused: false };
  };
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
