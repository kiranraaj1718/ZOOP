import { serviceUnavailable } from './errors.js';

/**
 * Calls another local service and returns its JSON. A timeout, refused connection or error
 * status becomes SERVICE_UNAVAILABLE, so callers have one case to handle when falling back.
 */
export async function requestJson(service, url, { timeout, ...options }) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
    if (response.ok) return await response.json();
  } catch (error) {
    // A service that took too long is told apart from one that is down; both are SERVICE_UNAVAILABLE.
    throw Object.assign(serviceUnavailable(service, error), { timedOut: error.name === 'TimeoutError' });
  }
  await response.body?.cancel();
  const error = serviceUnavailable(service, new Error(`${service} answered with status ${response.status}`));
  error.upstreamStatus = response.status;
  throw error;
}
