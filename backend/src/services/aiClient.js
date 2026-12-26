import { requestJson } from '../utils/httpClient.js';

/** Calls the Python service. The internal key proves that the caller is this backend. */
export function createAiClient({ baseUrl, internalKey, logger }) {
  async function request(path, { requestId, timeout, body }) {
    try {
      return await requestJson('AI service', `${baseUrl}${path}`, {
        headers: {
          'X-Internal-Key': internalKey,
          ...(requestId && { 'X-Request-Id': requestId }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
        timeout,
      });
    } catch (error) {
      if (error.upstreamStatus === 401) logger.error('The AI service refused the internal key. Check AI_INTERNAL_KEY.');
      throw error;
    }
  }

  return {
    health: (requestId) => request('/health', { requestId, timeout: 2000 }),
    /** Waits for the solver's time limit and the baseline, plus a margin for building the answer. */
    optimise: (body) =>
      request('/optimisation', { requestId: body.requestId, body, timeout: (body.solver.timeLimitSeconds + 120) * 1000 }),
    /** Every ETA model on disk with its metadata (Phase 9). */
    training: () => request('/training', { timeout: 5000 }),
    startTraining: () => request('/training', { body: {}, timeout: 5000 }),
    models: () => request('/models', { timeout: 5000 }),
    /** Arrival times by a model. Short timeout: a live estimate must not wait; the baseline is the fallback. */
    eta: (body, timeout = 1500) => request('/eta', { body, timeout }),
  };
}
