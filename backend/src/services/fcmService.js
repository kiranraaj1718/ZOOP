import { createSign } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;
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

/**
 * Phone alerts through the FCM HTTP v1 API. "send" never throws: it answers whether the alert was accepted and
 * whether the token is no longer registered, so the caller can record the delivery and remove dead tokens.
 */
export function createFcmService({
  serviceAccount = null,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  logger = null,
} = {}) {
  let cached = null;

  async function accessToken() {
    if (cached && cached.expiresAt - 60_000 > now()) return cached.token;
    const assertion = signedAssertion(serviceAccount, Math.floor(now() / 1000));
    const response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`token request answered ${response.status}`);
    const body = await response.json();
    cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  }

  async function send(token, { title, text, data = {}, urgent = false }) {
    if (!serviceAccount) return { ok: false, notConfigured: true, error: 'not configured' };
    try {
      const bearer = await accessToken();
      const message = {
        token,
        notification: { title, body: text },
        // FCM data values must be strings.
        data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value ?? '')])),
        android: { priority: urgent ? 'HIGH' : 'NORMAL' },
        webpush: { headers: { Urgency: urgent ? 'high' : 'normal' } },
      };
      const response = await fetchImpl(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.projectId)}/messages:send`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (response.ok) return { ok: true };
      const body = await response.json().catch(() => ({}));
      const code = body?.error?.details?.find((detail) => detail.errorCode)?.errorCode ?? body?.error?.status ?? null;
      if (response.status === 401) cached = null;
      return {
        ok: false,
        unregistered: response.status === 404 || code === 'UNREGISTERED',
        error: `FCM ${response.status}${code ? ` ${code}` : ''}`,
      };
    } catch (error) {
      logger?.warn({ reason: error.message }, 'phone alert not sent');
      return { ok: false, error: error.name === 'TimeoutError' ? 'FCM timed out' : 'FCM unreachable' };
    }
  }

  return { configured: Boolean(serviceAccount), send };
}
