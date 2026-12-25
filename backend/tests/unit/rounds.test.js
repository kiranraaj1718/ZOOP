import { describe, expect, it } from 'vitest';
import { serialRounds } from '../../src/utils/rounds.js';

const later = () => {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
};

describe('serialRounds (F-43)', () => {
  it('the timer skips a tick while a round runs', async () => {
    let runs = 0;
    const gate = later();
    const rounds = serialRounds(async () => {
      runs += 1;
      await gate.promise;
    });
    const first = rounds.tick();
    expect(rounds.tick()).toBe(first);
    gate.release();
    await first;
    expect(runs).toBe(1);
  });

  it('a direct call waits for the running round and then runs its own', async () => {
    const seen = [];
    const store = [];
    const gate = later();
    let call = 0;
    const rounds = serialRounds(async () => {
      call += 1;
      if (call === 1) await gate.promise;
      seen.push([...store]);
    });
    const background = rounds.tick();
    // Stored after the background round looked: the direct call must still handle it.
    store.push('new item');
    let done = false;
    const direct = rounds.now().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    gate.release();
    await background;
    await direct;
    expect(seen.length).toBe(2);
    expect(seen.at(-1)).toEqual(['new item']);
  });

  it('a failed round does not block the next one', async () => {
    let call = 0;
    const rounds = serialRounds(async () => {
      call += 1;
      if (call === 1) throw new Error('boom');
    });
    await expect(rounds.tick()).rejects.toThrow('boom');
    await rounds.now();
    expect(call).toBe(2);
  });
});
