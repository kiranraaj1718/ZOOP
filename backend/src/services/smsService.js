const TIMEOUT_MS = 10_000;

/**
 * SMS through a provider's HTTP API (add-notification-channels 4.2). Provider-independent: a JSON POST of
 * { to, text, reference } to SMS_API_URL with the key in the Authorization header; a small adapter at the provider
 * side, or a provider that accepts this shape, is needed. Off unless enabled. "send" never throws.
 *
 * Indian providers need the sender ID and every message template registered on DLT first; that is not done.
 */
export function createSmsService({ enabled = false, url = null, apiKey = null, fetchImpl = globalThis.fetch } = {}) {
  const configured = Boolean(enabled && url && apiKey);

  async function send(to, { text, reference }) {
    if (!configured) return { ok: false, notConfigured: true, error: 'not configured' };
    if (!/^\+?\d{8,15}$/.test(String(to).replace(/[\s-]/g, ''))) return { ok: false, permanent: true, error: 'invalid number' };
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: String(to).replace(/[\s-]/g, ''), text: String(text).slice(0, 300), reference }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) return { ok: true, id: body.id ? String(body.id).slice(0, 100) : null };
      return {
        ok: false,
        permanent: response.status >= 400 && response.status < 500 && response.status !== 429,
        error: `SMS ${response.status}`,
      };
    } catch (error) {
      return { ok: false, error: `SMS request failed: ${error.message}`.slice(0, 200) };
    }
  }

  return { name: 'sms', configured, send };
}
