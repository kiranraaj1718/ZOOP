const TIMEOUT_MS = 10_000;
const RENEW_RETRY_MS = 300;

/** Every failed request becomes an ApiError with a message that can be shown to the user. */
export class ApiError extends Error {
  constructor(message, { code, status, requestId, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.details = details;
  }
}

/** The access token stays in memory only, so a script injected into a page cannot find it in storage. */
let accessToken = null;
let renewing = null;
let onSessionEnded = () => {};

export const setAccessToken = (token) => (accessToken = token);
export const whenSessionEnds = (callback) => (onSessionEnded = callback);

/** Sends a request to the backend. Statuses in acceptStatuses are returned like a normal answer. */
async function send(path, { method = 'GET', body, acceptStatuses = [] } = {}) {
  let response;
  let answer = null;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        'X-Requested-With': 'bell',
        ...(body && { 'Content-Type': 'application/json' }),
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 204) answer = await response.json();
  } catch {
    // Covers no connection, no answer in time, and an answer that did not come from the backend.
    throw new ApiError('The server cannot be reached. Check that it is running and try again.', {
      code: 'UNREACHABLE',
      status: response?.status,
    });
  }
  if (response.ok || acceptStatuses.includes(response.status)) return answer;
  throw new ApiError(answer.error?.message ?? 'The request failed. Please try again.', {
    ...answer.error,
    status: response.status,
  });
}

async function renewOnce() {
  try {
    return await send('/auth/refresh', { method: 'POST' });
  } catch (error) {
    if (error.code !== 'REFRESH_IN_PROGRESS') throw error;
    // Another tab was faster. By now the browser has the cookie which that tab received.
    await new Promise((resolve) => setTimeout(resolve, RENEW_RETRY_MS));
    return send('/auth/refresh', { method: 'POST' });
  }
}

/** Renews access with the login cookie. Requests that expire together share one renewal, also across tabs. */
export function renew() {
  const work = () => (navigator.locks ? navigator.locks.request('bell-renew', renewOnce) : renewOnce());
  renewing ??= work()
    .then((answer) => {
      setAccessToken(answer.accessToken);
      return answer;
    })
    .finally(() => (renewing = null));
  return renewing;
}

/** A request for a logged-in user. Expired access is renewed once without the user noticing. */
async function request(path, options) {
  try {
    try {
      return await send(path, options);
    } catch (error) {
      if (error.code !== 'TOKEN_EXPIRED') throw error;
      await renew();
      return await send(path, options);
    }
  } catch (error) {
    if (error.status === 401) onSessionEnded();
    throw error;
  }
}

const query = (values = {}) => {
  const filled = Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== '');
  return filled.length > 0 ? `?${new URLSearchParams(filled)}` : '';
};
const post = (path, body) => request(path, { method: 'POST', body });

export const api = {
  // Status 503 still carries the full report of what is down.
  readiness: () => send('/health/ready', { acceptStatuses: [503] }),
  city: () => request('/city'),
  mapPreview: () => request('/demo/map-preview'),

  login: (body) => send('/auth/login', { method: 'POST', body }),
  logout: () => send('/auth/logout', { method: 'POST' }),
  setPassword: (body) => send('/auth/set-password', { method: 'POST', body }),
  changePassword: (body) => post('/auth/change-password', body),

  updateMe: (body) => request('/me', { method: 'PATCH', body }),
  mySessions: () => request('/me/sessions'),
  endMySession: (id) => request(`/me/sessions/${id}`, { method: 'DELETE' }),
  myActivity: (values) => request(`/me/activity${query(values)}`),

  users: (values) => request(`/users${query(values)}`),
  userSummary: () => request('/users/summary'),
  user: (id) => request(`/users/${id}`),
  userActivity: (id, values) => request(`/users/${id}/activity${query(values)}`),
  createUser: (body) => post('/users', body),
  updateUser: (id, body) => request(`/users/${id}`, { method: 'PATCH', body }),
  setRole: (id, body) => request(`/users/${id}/role`, { method: 'PUT', body }),
  setChildren: (id, children) => request(`/users/${id}/children`, { method: 'PUT', body: { children } }),
  deactivate: (id, reason) => post(`/users/${id}/deactivate`, { reason }),
  reactivate: (id) => post(`/users/${id}/reactivate`),
  resetPassword: (id) => post(`/users/${id}/reset-password`),
  endSessions: (id) => post(`/users/${id}/end-sessions`),

  permissions: () => request('/permissions'),
  roles: () => request('/roles'),
  createRole: (body) => post('/roles', body),
  updateRole: (key, body) => request(`/roles/${key}`, { method: 'PATCH', body }),
  deleteRole: (key) => request(`/roles/${key}`, { method: 'DELETE' }),

  auditLogs: (values) => request(`/audit-logs${query(values)}`),
  students: (values) => request(`/students${query(values)}`),
};
