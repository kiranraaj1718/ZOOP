import { createSign } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;
/** FCM's own upper limit for a message's lifetime: 4 weeks. */
const FCM_MAX_TTL_SECONDS = 2_419_200;
const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Reads the service account key from FCM_SERVICE_ACCOUNT_JSON (base64 of the JSON file Firebase gives).
 * Returns null when it is not set. Throws with a message that never contains the key.
 */
export function readServiceAccount(encoded) {
  if (!encoded) return null;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  } catch {
    throw new Error('FCM_SERVICE_ACCOUNT_JSON is not base64 of a JSON service account key');
  }
  const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = parsed;
  if (!projectId || !clientEmail || !privateKey)
    throw new Error('FCM_SERVICE_ACCOUNT_JSON lacks project_id, client_email or private_key');
  return { projectId, clientEmail, privateKey };
}

/** The signed request for an access token (RFC 7523), built with Node's crypto: no Firebase library is needed. */
export function signedAssertion({ clientEmail, privateKey }, nowSeconds) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(privateKey, 'base64url')}`;
}

/** A Retry-After header in seconds or as an HTTP date, as seconds from now; null when absent or unreadable. */
export function retryAfterSeconds(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  if (/^\d+$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

/**
 * What an FCM HTTP v1 answer means for the delivery and the token (infrastructure verification D4, DR-41), from FCM's
 * documented error codes:
 *
 *   accepted        200: FCM took the message. Not proof that a phone showed it.
 *   token_invalid   404 or UNREGISTERED, SENDER_ID_MISMATCH, INVALID_ARGUMENT about message.token: the token is
 *                   removed and the delivery expires.
 *   permanent       other INVALID_ARGUMENT and unknown 4xx: not retried, token kept (a fault in the message).
 *   credentials     THIRD_PARTY_AUTH_ERROR, THIRD_PARTY_PERMISSION_DENIED, other 403, a refused token request: not
 *                   retried, token kept, and the owner must fix the configuration.
 *   auth_expired    401 otherwise: the access token expired; retried at once with a new one.
 *   retry           429 (at least 60 s, then doubling), 500, 503, time-outs and network faults, after Retry-After.
 */
export function classifyFcmAnswer(status, body = {}, headers = null, now = Date.now()) {
  if (status >= 200 && status < 300) return { outcome: 'accepted', code: null };
  const error = body?.error ?? {};
  const details = Array.isArray(error.details) ? error.details : [];
  const code = details.find((detail) => detail?.errorCode)?.errorCode ?? error.status ?? null;
  const wait = retryAfterSeconds(headers?.get?.('retry-after') ?? null, now);
  const aboutToken =
    details.some((detail) => (detail?.fieldViolations ?? []).some((violation) => violation?.field === 'message.token')) ||
    /registration token/i.test(error.message ?? '');
  if (status === 404 || code === 'UNREGISTERED') return { outcome: 'token_invalid', code: code ?? 'UNREGISTERED' };
  if (code === 'SENDER_ID_MISMATCH') return { outcome: 'token_invalid', code };
  if (code === 'THIRD_PARTY_AUTH_ERROR' || code === 'THIRD_PARTY_PERMISSION_DENIED') return { outcome: 'credentials', code };
  if (status === 400 || code === 'INVALID_ARGUMENT')
    return aboutToken
      ? { outcome: 'token_invalid', code: 'INVALID_ARGUMENT' }
      : { outcome: 'permanent', code: code ?? 'INVALID_ARGUMENT' };
  if (status === 401) return { outcome: 'auth_expired', code: code ?? 'UNAUTHENTICATED' };
  if (status === 403) return { outcome: 'credentials', code: code ?? 'PERMISSION_DENIED' };
  if (status === 429 || code === 'QUOTA_EXCEEDED' || code === 'RESOURCE_EXHAUSTED')
    return { outcome: 'retry', code: code ?? 'QUOTA_EXCEEDED', retryAfterSeconds: wait, minDelaySeconds: 60, doubling: true };
  if (status >= 500)
    return { outcome: 'retry', code: code ?? (status === 503 ? 'UNAVAILABLE' : 'INTERNAL'), retryAfterSeconds: wait };
  return { outcome: 'permanent', code: code ?? `HTTP_${status}` };
}

/**
 * The FCM message (D5, DR-42). The lock-screen text is the in-app title and text, never more. The notification ID is
 * the Android tag and collapse key, so a copy sent again after a lost answer replaces the first instead of appearing
 * twice; the service worker uses the same ID as its tag. The lifetime is set for Android and for browsers.
 */
export function fcmMessage(token, { title, text, data = {}, urgent = false, tag = null, ttlSeconds = null, channelId = null }) {
  const ttl =
    ttlSeconds === null || ttlSeconds === undefined ? null : Math.max(0, Math.min(FCM_MAX_TTL_SECONDS, Math.floor(ttlSeconds)));
  return {
    token,
    notification: { title, body: text },
    // FCM data values must be strings.
    data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value ?? '')])),
    android: {
      priority: urgent ? 'HIGH' : 'NORMAL',
      ...(ttl !== null && { ttl: `${ttl}s` }),
      ...(tag && { collapse_key: tag }),
      notification: {
        ...(channelId && { channel_id: channelId }),
        ...(tag && { tag }),
        // The phone's own lock-screen setting decides whether the text is shown on a locked screen.
        visibility: 'PRIVATE',
      },
    },
    webpush: { headers: { Urgency: urgent ? 'high' : 'normal', ...(ttl !== null && { TTL: String(ttl) }) } },
  };
}

/**
 * Phone alerts through the FCM HTTP v1 API. "send" never throws: it answers the classified outcome (see
 * classifyFcmAnswer), so the caller records the delivery, retries as FCM asks and removes dead tokens. With
 * validateOnly, FCM checks the message and the token but delivers nothing (the guarded delivery tests, D6).
 */
export function createFcmService({
  serviceAccount = null,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  logger = null,
} = {}) {
  let cached = null;
  // For the monitoring page: when FCM last accepted a message, and the last configuration problem.
  const health = { lastAcceptedAt: null, lastProblem: null };

  async function accessToken() {
    if (cached && cached.expiresAt - 60_000 > now()) return cached.token;
    const assertion = signedAssertion(serviceAccount, Math.floor(now() / 1000));
    const response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const refused = new Error(`token request answered ${response.status}`);
      // 400 to 403: the key is wrong or revoked, which a retry cannot fix. Others may pass.
      refused.refused = response.status >= 400 && response.status <= 403;
      throw refused;
    }
    const body = await response.json();
    cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  }

  async function post(message, validateOnly) {
    const bearer = await accessToken();
    return fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.projectId)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(validateOnly && { validate_only: true }), message }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  const problem = (code) => {
    health.lastProblem = { code, at: new Date(now()) };
    logger?.error({ code }, 'phone-alert credentials refused: check the Firebase settings');
  };

  async function send(token, content, { validateOnly = false } = {}) {
    if (!serviceAccount) return { ok: false, notConfigured: true, outcome: 'permanent', code: null, error: 'not configured' };
    const message = fcmMessage(token, content);
    try {
      let response = await post(message, validateOnly);
      let body = await response.json().catch(() => ({}));
      let answer = classifyFcmAnswer(response.status, body, response.headers, now());
      if (answer.outcome === 'auth_expired') {
        // Once, at once, with a new access token.
        cached = null;
        response = await post(message, validateOnly);
        body = await response.json().catch(() => ({}));
        answer = classifyFcmAnswer(response.status, body, response.headers, now());
        if (answer.outcome === 'auth_expired') answer = { outcome: 'retry', code: answer.code, retryAfterSeconds: null };
      }
      if (answer.outcome === 'accepted') {
        health.lastAcceptedAt = new Date(now());
        return { ok: true, outcome: 'accepted', code: null, id: typeof body?.name === 'string' ? body.name.slice(0, 200) : null };
      }
      if (answer.outcome === 'credentials') problem(answer.code);
      return {
        ok: false,
        ...answer,
        unregistered: answer.outcome === 'token_invalid',
        permanent: answer.outcome === 'permanent' || answer.outcome === 'credentials',
        error: `FCM ${response.status}${answer.code ? ` ${answer.code}` : ''}`,
      };
    } catch (error) {
      if (error.refused) {
        problem('TOKEN_REQUEST_REFUSED');
        return {
          ok: false,
          outcome: 'credentials',
          code: 'TOKEN_REQUEST_REFUSED',
          permanent: true,
          error: 'FCM credentials refused',
        };
      }
      logger?.warn({ reason: error.message }, 'phone alert not sent');
      const timedOut = error.name === 'TimeoutError';
      return {
        ok: false,
        outcome: 'retry',
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        retryAfterSeconds: null,
        error: timedOut ? 'FCM timed out' : 'FCM unreachable',
      };
    }
  }

  return { configured: Boolean(serviceAccount), send, health: () => ({ ...health }) };
}
