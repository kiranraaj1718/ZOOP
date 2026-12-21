import { describe, expect, it } from 'vitest';
import { createTrafficService, readFlow } from '../../src/services/trafficService.js';

const city = {
  name: 'Coimbatore',
  trafficPoints: [
    { name: 'Avinashi Road', location: [76.98, 11.0] },
    { name: 'Trichy Road', location: [77.06, 11.0] },
  ],
};
const flow = (currentSpeed, freeFlowSpeed = 50) => ({
  flowSegmentData: {
    frc: 'FRC2',
    currentSpeed,
    freeFlowSpeed,
    currentTravelTime: 90,
    freeFlowTravelTime: 60,
    confidence: 0.95,
    roadClosure: false,
  },
});

function world() {
  const state = { now: 0, calls: [], fail: false, logged: [] };
  const service = createTrafficService({
    city,
    apiKey: 'secret-key-0123456789abcdef',
    now: () => state.now,
    logger: { warn: (fields) => state.logged.push(fields) },
    fetchJson: async (service, url) => {
      state.calls.push(url);
      if (state.fail) throw Object.assign(new Error(`failed ${url}`), { upstreamStatus: 403 });
      return flow(url.includes('77.06') ? 20 : 45);
    },
  });
  return { state, service };
}

describe('Traffic from TomTom', () => {
  it('without a key it asks nothing and says how to get one', async () => {
    const service = createTrafficService({ city, apiKey: null, fetchJson: async () => flow(10) });
    const answer = await service.current();
    expect(answer).toMatchObject({ available: false, reason: expect.stringMatching(/TOMTOM_API_KEY/) });
    expect(answer.setup.join(' ')).toMatch(/developer\.tomtom\.com/);
  });

  it('compares the speed with an empty road on each sample road', async () => {
    const { service, state } = world();
    const answer = await service.current();
    expect(answer.roads).toEqual([
      expect.objectContaining({ name: 'Avinashi Road', currentSpeedKmh: 45, speedRatio: 0.9, level: 'free', delaySeconds: 30 }),
      expect.objectContaining({ name: 'Trichy Road', currentSpeedKmh: 20, speedRatio: 0.4, level: 'heavy' }),
    ]);
    expect(state.calls[0]).toContain('flowSegmentData/absolute/10/json?point=11,76.98');
  });

  it('asks at most every 10 minutes, and never logs the key', async () => {
    const { service, state } = world();
    await service.current();
    state.now += 9 * 60_000;
    await service.current();
    expect(state.calls).toHaveLength(2);
    state.now += 2 * 60_000;
    state.fail = true;
    const old = await service.current();
    expect(old).toMatchObject({ available: true, stale: true });
    expect(JSON.stringify(state.logged)).not.toContain('secret-key');
  });

  it('marks a closed road', () => {
    expect(readFlow('X', { flowSegmentData: { currentSpeed: 0, freeFlowSpeed: 40, roadClosure: true } }).level).toBe('closed');
  });
});
