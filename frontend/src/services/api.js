const TIMEOUT_MS = 10_000;
const RENEW_RETRY_MS = 300;

import { serverText } from '../i18n/serverMessages.js';

/**
 * Every failed request becomes an ApiError with a message that can be shown to the user, in the chosen language:
 * the message is translated each time it is read (i18n/serverMessages.js), so it follows a change of language.
 * "english" keeps what the server sent.
 */
export class ApiError extends Error {
  constructor(message, { code, status, requestId, details } = {}) {
    super();
    this.english = message;
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.details = details;
  }

  get message() {
    return serverText(this.english, this.code);
  }
}

/** The access token stays in memory only, so a script injected into a page cannot find it in storage. */
let accessToken = null;
let selectedCity = null;
let renewing = null;
let onSessionEnded = () => {};

export const setAccessToken = (token) => (accessToken = token);
export const setSelectedCity = (cityKey) => (selectedCity = cityKey || null);
export const getSelectedCity = () => selectedCity;
/** For the live connection, which sends the same token when it connects. */
export const getAccessToken = () => accessToken;
let sameScope = () => true;
export function whenSessionEnds(callback, checkScope = () => true) {
  onSessionEnded = callback;
  sameScope = checkScope;
}

const unreachable = (response) =>
  new ApiError('The server cannot be reached. Check that it is running and try again.', {
    code: 'UNREACHABLE',
    status: response?.status,
  });

const failure = async (response) => {
  let answer = null;
  try {
    answer = await response.json();
  } catch {
    // A failed answer that is not JSON, for example from a proxy, keeps the general message.
  }
  return new ApiError(answer?.error?.message ?? 'The request failed. Please try again.', {
    ...answer?.error,
    status: response.status,
  });
};

const headersFor = (extra = {}) => ({
  'X-Requested-With': 'bell',
  ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
  ...(selectedCity && { 'X-Bell-City': selectedCity }),
  ...extra,
});

/** Sends a request to the backend. Statuses in acceptStatuses are returned like a normal answer. */
async function send(path, { method = 'GET', body, acceptStatuses = [] } = {}) {
  let response;
  let answer = null;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: headersFor(body ? { 'Content-Type': 'application/json' } : {}),
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 204) answer = await response.json();
  } catch {
    // Covers no connection, no answer in time, and an answer that did not come from the backend.
    throw unreachable(response);
  }
  if (response.ok || acceptStatuses.includes(response.status)) return answer;
  throw new ApiError(answer?.error?.message ?? 'The request failed. Please try again.', {
    ...answer?.error,
    status: response.status,
  });
}

/** A file download or upload has another body type, so it does not go through send(). */
async function sendRaw(path, { method = 'GET', body, contentType } = {}) {
  let response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: headersFor(contentType ? { 'Content-Type': contentType } : {}),
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw unreachable(response);
  }
  if (response.ok) return response;
  throw await failure(response);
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

/**
 * For the live connection: renews access, and ends the session here when the server no longer accepts it, so that
 * the last position does not stay on the screen of somebody who has lost access.
 */
export async function renewOrLeave() {
  try {
    const answer = await renew();
    // A different account may now own the shared cookie. Never replay this account's request with its token.
    if (!sameScope(answer.user)) throw new ApiError('Your session has ended. Please log in again.', { status: 401 });
    return answer;
  } catch (error) {
    if (error.status === 401) onSessionEnded();
    throw error;
  }
}

/** A request for a logged-in user. Expired access is renewed once without the user noticing. */
async function withRenew(work) {
  try {
    try {
      return await work();
    } catch (error) {
      if (error.code !== 'TOKEN_EXPIRED') throw error;
      await renewOrLeave();
      return await work();
    }
  } catch (error) {
    if (error.status === 401) onSessionEnded();
    throw error;
  }
}

const request = (path, options) => withRenew(() => send(path, options));
const raw = (path, options) => withRenew(() => sendRaw(path, options));

/** Returns the text and the file name of a CSV download. */
async function download(path) {
  const response = await raw(path);
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'download.csv';
  return { fileName, text: await response.text() };
}

const query = (values = {}) => {
  const filled = Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== '');
  return filled.length > 0 ? `?${new URLSearchParams(filled)}` : '';
};
const post = (path, body) => request(path, { method: 'POST', body });
const patch = (path, body) => request(path, { method: 'PATCH', body });
const put = (path, body) => request(path, { method: 'PUT', body });

let schoolsCache = null;
export const clearApiCache = () => {
  schoolsCache = null;
};

function cachedSchools() {
  const now = Date.now();
  const cityKey = selectedCity ?? '';
  if (schoolsCache && schoolsCache.city === cityKey && now - schoolsCache.at < 15_000) return schoolsCache.promise;
  const promise = request('/schools').catch((error) => {
    if (schoolsCache?.city === cityKey) schoolsCache = null;
    throw error;
  });
  schoolsCache = { at: now, city: cityKey, promise };
  return promise;
}

export const api = {
  // Status 503 still carries the full report of what is down.
  readiness: () => send('/health/ready', { acceptStatuses: [503] }),
  cities: () => request('/cities'),
  city: () => request('/city'),
  dashboard: (values) => request(`/dashboard${query(values)}`),

  login: (body) => send('/auth/login', { method: 'POST', body }),
  logout: () => send('/auth/logout', { method: 'POST' }),
  setPassword: (body) => send('/auth/set-password', { method: 'POST', body }),
  forgotPasswordState: () => send('/auth/forgot-password'),
  forgotPassword: (body) => send('/auth/forgot-password', { method: 'POST', body }),
  changePassword: (body) => post('/auth/change-password', body),
  // Second factor (harden-security-and-recovery)
  completeMfa: (body) => send('/auth/mfa', { method: 'POST', body }),
  mfaStatus: () => request('/me/mfa'),
  mfaSetup: (body) => post('/me/mfa/setup', body),
  mfaConfirm: (body) => post('/me/mfa/confirm', body),
  mfaRecoveryCodes: (body) => post('/me/mfa/recovery-codes', body),
  mfaDisable: (body) => request('/me/mfa', { method: 'DELETE', body }),
  resetMfa: (userId, body) => post(`/users/${userId}/mfa/reset`, body),
  recovery: () => request('/system/recovery'),
  healthHistory: (hours = 24) => request(`/system/health-history?hours=${hours}`),
  systemMetrics: (hours = 6) => request(`/system/metrics?hours=${hours}`),

  updateMe: (body) => patch('/me', body),
  updateParent: (body) => patch('/me/parent', body),
  mySessions: () => request('/me/sessions'),
  endMySession: (id) => request(`/me/sessions/${id}`, { method: 'DELETE' }),
  myActivity: (values) => request(`/me/activity${query(values)}`),

  users: (values) => request(`/users${query(values)}`),
  userSummary: () => request('/users/summary'),
  user: (id) => request(`/users/${id}`),
  userActivity: (id, values) => request(`/users/${id}/activity${query(values)}`),
  createUser: (body) => post('/users', body),
  updateUser: (id, body) => patch(`/users/${id}`, body),
  setRole: (id, body) => put(`/users/${id}/role`, body),
  setChildren: (id, children) => put(`/users/${id}/children`, { children }),
  deactivate: (id, reason) => post(`/users/${id}/deactivate`, { reason }),
  reactivate: (id) => post(`/users/${id}/reactivate`),
  resetPassword: (id) => post(`/users/${id}/reset-password`),
  endSessions: (id) => post(`/users/${id}/end-sessions`),

  permissions: () => request('/permissions'),
  roles: () => request('/roles'),
  createRole: (body) => post('/roles', body),
  updateRole: (key, body) => patch(`/roles/${key}`, body),
  deleteRole: (key) => request(`/roles/${key}`, { method: 'DELETE' }),

  auditLogs: (values) => request(`/audit-logs${query(values)}`),
  exportAuditLogs: (values) => download(`/audit-logs/export${query(values)}`),
  sessions: (values) => request(`/sessions${query(values)}`),
  endSession: (id) => request(`/sessions/${id}`, { method: 'DELETE' }),

  schools: cachedSchools,
  school: (id) => request(`/schools/${id}`),
  createSchool: async (body) => {
    const result = await post('/schools', body);
    clearApiCache();
    return result;
  },
  updateSchool: async (id, body) => {
    const result = await patch(`/schools/${id}`, body);
    clearApiCache();
    return result;
  },

  buses: (values) => request(`/buses${query(values)}`),
  bus: (id) => request(`/buses/${id}`),
  createBus: (body) => post('/buses', body),
  updateBus: (id, body) => patch(`/buses/${id}`, body),
  setBusState: (id, body) => put(`/buses/${id}/state`, body),
  setBusDriver: (id, body) => put(`/buses/${id}/driver`, body),
  exportBuses: (values) => download(`/buses/export${query(values)}`),

  maintenance: (values) => request(`/maintenance${query(values)}`),
  createMaintenance: (body) => post('/maintenance', body),
  updateMaintenance: (id, body) => patch(`/maintenance/${id}`, body),
  exportMaintenance: (values) => download(`/maintenance/export${query(values)}`),

  drivers: (values) => request(`/drivers${query(values)}`),
  driver: (id) => request(`/drivers/${id}`),
  driverAccounts: () => request('/drivers/accounts'),
  createDriver: (body) => post('/drivers', body),
  updateDriver: (id, body) => patch(`/drivers/${id}`, body),
  exportDrivers: (values) => download(`/drivers/export${query(values)}`),

  students: (values) => request(`/students${query(values)}`),
  student: (id) => request(`/students/${id}`),
  createStudent: (body) => post('/students', body),
  updateStudent: (id, body) => patch(`/students/${id}`, body),
  bulkStudents: (body) => post('/students/bulk', body),
  setStudentGuardians: (id, guardians) => put(`/students/${id}/guardians`, { guardians }),
  exportStudents: (values) => download(`/students/export${query(values)}`),

  parents: (values) => request(`/parents${query(values)}`),
  exportParents: (values) => download(`/parents/export${query(values)}`),

  stops: (values) => request(`/stops${query(values)}`),
  stop: (id) => request(`/stops/${id}`),
  stopsMap: () => request('/stops/map'),
  duplicateStops: () => request('/stops/duplicates'),
  createStop: (body) => post('/stops', body),
  updateStop: (id, body) => patch(`/stops/${id}`, body),
  bulkStops: (body) => post('/stops/bulk', body),
  stopRoadDistance: (id) => request(`/stops/${id}/road-distance`),
  exportStops: (values) => download(`/stops/export${query(values)}`),

  routes: (values) => request(`/routes${query(values)}`),
  route: (id) => request(`/routes/${id}`),
  createRoute: (body) => post('/routes', body),
  renameRoute: (id, body) => patch(`/routes/${id}`, body),
  duplicateRoute: (id, body) => post(`/routes/${id}/duplicate`, body),
  setRouteStatus: (id, body) => put(`/routes/${id}/status`, body),
  routeStops: (values) => request(`/routes/stops${query(values)}`),
  previewRoute: (body) => post('/routes/preview', body),
  saveDraft: (id, body) => put(`/routes/${id}/draft`, body),
  discardDraft: (id, version) => request(`/routes/${id}/draft`, { method: 'DELETE', body: { version } }),
  calculateDraft: (id, version) => post(`/routes/${id}/draft/calculate`, { version }),
  checkDraft: (id) => request(`/routes/${id}/draft/check`),
  publishDraft: (id, body) => post(`/routes/${id}/draft/publish`, body),
  compareVersions: (id, values) => request(`/routes/${id}/compare${query(values)}`),
  routeVersion: (id, number) => request(`/routes/${id}/versions/${number}`),
  restoreVersion: (id, number, reason) => post(`/routes/${id}/versions/${number}/restore`, { reason }),
  routeVersions: (values) => request(`/route-versions${query(values)}`),
  exportRoutes: (values) => download(`/routes/export${query(values)}`),
  schedules: (values) => request(`/schedules${query(values)}`),

  seatSummary: (values) => request(`/allocations/summary${query(values)}`),
  seatStudents: (values) => request(`/allocations/students${query(values)}`),
  seatSuggestions: (values) => request(`/allocations/suggestions${query(values)}`),
  planSeats: (body) => post('/allocations/plan', body),
  allocate: (body) => post('/allocations', body),
  cancelSeat: (id, body) => post(`/allocations/${id}/cancel`, body),
  suspendSeat: (id, body) => post(`/allocations/${id}/suspend`, body),
  resumeSeat: (id, version) => post(`/allocations/${id}/resume`, { version }),
  studentSeats: (id) => request(`/students/${id}/seats`),
  exportSeats: (values) => download(`/allocations/export${query(values)}`),

  waitingList: (values) => request(`/waiting-list${query(values)}`),
  addWaiting: (body) => post('/waiting-list', body),
  cancelWaiting: (id, body) => post(`/waiting-list/${id}/cancel`, body),
  setPriority: (id, body) => put(`/waiting-list/${id}/priority`, body),
  allocateWaiting: (id, body) => post(`/waiting-list/${id}/allocate`, body),
  exportWaiting: (values) => download(`/waiting-list/export${query(values)}`),

  imports: (values) => request(`/student-imports${query(values)}`),
  checkImport: (schoolId, bytes) =>
    raw(`/student-imports${query({ schoolId })}`, {
      method: 'POST',
      body: bytes,
      contentType: 'text/csv',
    }).then((response) => response.json()),
  importJob: (id) => request(`/student-imports/${id}`),
  confirmImport: (id) => post(`/student-imports/${id}/confirm`),
  cancelImport: (id) => post(`/student-imports/${id}/cancel`),
  importTemplate: () => download('/student-imports/template'),
  importExample: () => download('/student-imports/example'),
  importProblems: (id) => download(`/student-imports/${id}/problems`),

  trips: (values) => request(`/trips${query(values)}`),
  dayCancellations: (values) => request(`/trip-days/cancellations${query(values)}`),
  cancelDay: (body) => post('/trip-days/cancellations', body),
  undoDayCancellation: (id) => post(`/trip-days/cancellations/${id}/undo`),
  tripSummary: (values) => request(`/trips/summary${query(values)}`),
  driverTrips: () => request('/driver/trips'),
  attendantTrips: () => request('/attendant/trips'),
  attendants: () => request('/attendants'),
  setBusAttendant: (id, body) => put(`/buses/${id}/attendant`, body),
  setTripAttendant: (id, body) => put(`/trips/${id}/attendant`, body),
  trip: (id) => request(`/trips/${id}`),
  tripShape: (id) => request(`/trips/${id}/shape`),
  tripPositions: (id) => request(`/trips/${id}/positions`),
  tripAction: (id, action, body) => post(`/trips/${id}/${action}`, body),
  pointAction: (id, index, action, body) => post(`/trips/${id}/points/${index}/${action}`, body),
  requestDepartureException: (id, body) => post(`/trips/${id}/departure-exceptions`, body),
  decideDepartureException: (id, body) => post(`/trips/${id}/departure-exceptions/decide`, body),
  grantDepartureException: (id, body) => post(`/trips/${id}/departure-exceptions/grant`, body),
  sendPositions: (id, points) => post(`/trips/${id}/positions`, { points }),
  sendContact: (id, gpsState) => post(`/trips/${id}/contact`, { gpsState }),
  reassignTrip: (id, body) => put(`/trips/${id}/assignment`, body),
  correctTrip: (id, body) => post(`/trips/${id}/corrections`, body),
  liveTrips: (values) => request(`/tracking/live${query(values)}`),
  ownChildren: () => request('/parent/children'),
  childSchedule: (id, values) => request(`/parent/children/${id}/schedule${query(values)}`),
  childHistory: (id, values) => request(`/parent/children/${id}/history${query(values)}`),
  ownStudentTransport: () => request('/student-portal/transport'),
  ownStudentLive: () => request('/student-portal/live'),
  ownStudentSchedule: (values) => request(`/student-portal/schedule${query(values)}`),
  ownStudentAttendance: () => request('/student-portal/attendance'),
  optimisationOptions: (values) => request(`/optimisation/options${query(values)}`),
  optimisations: (values) => request(`/optimisations${query(values)}`),
  optimisation: (id) => request(`/optimisations/${id}`),
  startOptimisation: (body) => post('/optimisations', body),
  approveOptimisation: (id, body) => post(`/optimisations/${id}/approve`, body),
  rejectOptimisation: (id, body) => post(`/optimisations/${id}/reject`, body),
  notifications: (values) => request(`/notifications${query(values)}`),
  readNotifications: (body) => post('/notifications/read', body),
  previewDriverNotice: (tripId, body) => post(`/trips/${tripId}/notices/preview`, body),
  sendDriverNotice: (tripId, body) => post(`/trips/${tripId}/notices`, body),
  previewNotice: (body) => post('/notices/preview', body),
  sendNotice: (body) => post('/notices', body),
  notices: (values) => request(`/notices${query(values)}`),
  tripAttendance: (id) => request(`/trips/${id}/attendance`),
  recordAttendance: (id, body) => post(`/trips/${id}/attendance`, body),
  noAdult: (id, body) => post(`/trips/${id}/attendance/no-adult`, body),
  fuel: (busId) => request(`/buses/${busId}/fuel`),
  addFuel: (busId, body) => post(`/buses/${busId}/fuel`, body),
  dayAttendance: (values) => request(`/attendance${query(values)}`),
  childAttendance: (id) => request(`/parent/children/${id}/attendance`),
  childAbsences: (id) => request(`/parent/children/${id}/absences`),
  reportAbsence: (id, body) => post(`/parent/children/${id}/absences`, body),
  cancelAbsence: (id, noticeId, direction) =>
    request(`/parent/children/${id}/absences/${noticeId}${query({ direction })}`, { method: 'DELETE' }),
  confirmNotices: (tripId) => post(`/trips/${tripId}/attendance/confirm-notices`),
  parentContacts: () => request('/parent/contacts'),
  studentContacts: () => request('/student-portal/contacts'),
  requestDeletion: (id, body) => post(`/parent/children/${id}/deletion-request`, body),
  pendingPrivacyNotices: () => request('/me/privacy-notices'),
  acknowledgePrivacyNotice: (body) => post('/me/privacy-notices/acknowledgements', body),
  privacyNotices: (schoolId) => request(`/schools/${schoolId}/privacy-notices`),
  publishPrivacyNotice: (schoolId, body) => post(`/schools/${schoolId}/privacy-notices`, body),
  ownDeletionRequests: () => request('/parent/deletion-requests'),
  deletionRequests: (values) => request(`/privacy/requests${query(values)}`),
  decideDeletion: (id, body) => post(`/privacy/requests/${id}/decision`, body),
  raiseConcern: (id, body) => post(`/parent/children/${id}/concerns`, body),
  ownConcerns: () => request('/parent/concerns'),
  addToConcern: (id, body) => post(`/parent/concerns/${id}/messages`, body),
  concerns: (values) => request(`/concerns${query(values)}`),
  scanCard: (id, body) => post(`/trips/${id}/attendance/scan`, body),
  studentCard: (id) => request(`/students/${id}/card`),
  replyToConcern: (id, body) => post(`/concerns/${id}/reply`, body),
  analytics: (values) => request(`/analytics${query(values)}`),
  aiModels: () => request('/ai/models'),
  training: () => request('/ai/training'),
  startTraining: () => post('/ai/training'),
  aiPerformance: () => request('/ai/performance'),
  weather: () => request('/weather'),
  traffic: () => request('/traffic'),
  searchPlaces: (q) => request(`/places/search${query({ q })}`),
  placeAt: (latitude, longitude) => request(`/places/reverse${query({ latitude, longitude })}`),
  activateModel: (version) => post(`/ai/models/${encodeURIComponent(version)}/activate`),
  deactivateModel: (version) => post(`/ai/models/${encodeURIComponent(version)}/deactivate`),
  simulations: (values) => request(`/simulations${query(values)}`),
  simulation: (id) => request(`/simulations/${id}`),
  startSimulation: (body) => post('/simulations', body),
  controlSimulation: (id, action) => post(`/simulations/${id}/${action}`),
  simulationSpeed: (id, speed) => put(`/simulations/${id}/speed`, { speed }),
  triggerSimulationScenario: (id, body) => post(`/simulations/${id}/scenario`, body),
  createDataset: (body) => post('/simulations/datasets', body),
  incidents: (values) => request(`/incidents${query(values)}`),
  resolveIncident: (id, body) => post(`/incidents/${id}/resolve`, body),
  // Student safety alerts (add-student-safety-alerts).
  sos: (tripId, body) => post(`/trips/${tripId}/sos`, body),
  stillOnBus: (tripId, body) => post(`/trips/${tripId}/unaccounted`, body),
  closeException: (tripId, body) => post(`/trips/${tripId}/close-exception`, body),
  closeAdmin: (tripId, body) => post(`/trips/${tripId}/close-admin`, body),
  acknowledgeIncident: (id) => post(`/incidents/${id}/acknowledge`),
  tellFamilies: (id) => post(`/incidents/${id}/tell-families`),
  driverEmergency: () => request('/driver/emergency'),
  // Phone alerts (DR-08): whether they are set up, and this phone's or browser's token.
  pushStatus: () => request('/devices/push'),
  registerDevice: (body) => post('/devices', body),
  removeDevice: (body) => request('/devices', { method: 'DELETE', body }),

  settings: () => request('/settings'),
  updateSettings: (body) => patch('/settings', body),
};
