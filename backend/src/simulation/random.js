import { createHash } from 'node:crypto';

/** A number from a text, so that every trip and day has its own repeatable chain of random numbers. */
export const seedOf = (text) => createHash('sha256').update(String(text)).digest().readUInt32LE(0);

/** Repeatable random numbers (mulberry32): the same seed always gives the same values, in every run. */
export function createRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    // Box-Muller. 1 - next() is never 0.
    const u = 1 - next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  return {
    next,
    between: (min, max) => min + next() * (max - min),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (probability) => next() < probability,
    normal: (mean = 0, deviation = 1) => mean + normal() * deviation,
    pick: (list, weights) => {
      if (!weights) return list[Math.floor(next() * list.length)];
      let roll = next() * weights.reduce((sum, weight) => sum + weight, 0);
      return list.find((_, index) => (roll -= weights[index]) < 0) ?? list.at(-1);
    },
    /** Another chain that does not depend on how many numbers this one gave. */
    fork: (name) => createRandom(seedOf(`${seed}:${name}`)),
  };
}
