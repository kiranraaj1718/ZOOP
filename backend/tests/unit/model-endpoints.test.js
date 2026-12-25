import { describe, expect, it } from 'vitest';
import { createModelEndpoints } from '../../src/routes/modelEndpoints.js';

/**
 * DR-16 (independent review, 25 Dec 2026): on a hosting platform the training dataset is absent and a trained model
 * would vanish with the next deployment, so production does not offer retraining. Elsewhere it stays as it was.
 */
const started = [];
const etaModels = {
  training: async () => ({ state: 'idle', version: null }),
  startTraining: async () => {
    started.push(new Date());
    return { state: 'running', version: 'candidate-1' };
  },
};
const endpoint = (config, method) =>
  createModelEndpoints({ etaModels, config }).find((item) => item.path === '/ai/training' && item.method === method);

describe('ETA retraining', () => {
  it('is not offered in production, and starting it is refused without starting a job', async () => {
    const config = { isProduction: true };
    expect(await endpoint(config, 'get').handler({})).toEqual({ state: 'idle', version: null, offered: false });
    await expect(endpoint(config, 'post').handler({ actor: {}, req: {} })).rejects.toMatchObject({
      status: 409,
      code: 'TRAINING_NOT_OFFERED',
    });
    expect(started).toEqual([]);
  });

  it('is offered outside production', async () => {
    expect((await endpoint({ isProduction: false }, 'get').handler({})).offered).toBe(true);
  });
});
