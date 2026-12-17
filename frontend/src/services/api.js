const TIMEOUT_MS = 10_000;

/** Every failed request becomes an ApiError with a message that can be shown to the user. */
export class ApiError extends Error {
  constructor(message, { code, status, requestId } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

/** Sends a request to the backend. Statuses in acceptStatuses are returned like a normal answer. */
async function request(path, { acceptStatuses = [] } = {}) {
  let response;
  let body;
  try {
    response = await fetch(`/api/v1${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = await response.json();
  } catch {
    // Covers no connection, no answer in time, and an answer that did not come from the backend.
    throw new ApiError('The server cannot be reached. Check that it is running and try again.', {
      code: 'UNREACHABLE',
      status: response?.status,
    });
  }
  if (response.ok || acceptStatuses.includes(response.status)) return body;
  throw new ApiError(body.error?.message ?? 'The request failed. Please try again.', {
    ...body.error,
    status: response.status,
  });
}

export const api = {
  // Status 503 still carries the full report of what is down.
  readiness: () => request('/health/ready', { acceptStatuses: [503] }),
  city: () => request('/city'),
  mapPreview: () => request('/demo/map-preview'),
};
