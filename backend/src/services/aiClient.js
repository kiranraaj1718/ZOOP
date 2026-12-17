import { requestJson } from '../utils/httpClient.js';

/** Calls the Python service. The internal key proves that the caller is this backend. */
export function createAiClient({ baseUrl, internalKey, logger }) {
  async function request(path, { requestId, timeout }) {
    try {
      return await requestJson('AI service', `${baseUrl}${path}`, {
        headers: { 'X-Internal-Key': internalKey, ...(requestId && { 'X-Request-Id': requestId }) },
        timeout,
      });
    } catch (error) {
      if (error.upstreamStatus === 401) logger.error('The AI service refused the internal key. Check AI_INTERNAL_KEY.');
      throw error;
    }
  }

  return {
    health: (requestId) => request('/health', { requestId, timeout: 2000 }),
  };
}
