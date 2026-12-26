import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/services/api.js';

const reply = (body, status = 200) =>
  vi.stubGlobal('fetch', async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
  it('returns the answer', async () => {
    reply({ name: 'Coimbatore' });
    expect(await api.city()).toEqual({ name: 'Coimbatore' });
  });

  it('shows the message sent by the backend', async () => {
    reply({ error: { code: 'TOO_MANY_REQUESTS', message: 'Please wait.', requestId: 'r-1' } }, 429);
    await expect(api.city()).rejects.toMatchObject({
      message: 'Please wait.',
      code: 'TOO_MANY_REQUESTS',
      status: 429,
      requestId: 'r-1',
    });
  });

  it('returns the status report even when the platform is unavailable', async () => {
    reply({ status: 'unavailable', services: [] }, 503);
    expect((await api.readiness()).status).toBe('unavailable');
  });

  it('explains when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    await expect(api.city()).rejects.toMatchObject({ code: 'UNREACHABLE' });
    reply('<html>Bad gateway</html>', 502);
    await expect(api.city()).rejects.toMatchObject({ code: 'UNREACHABLE', status: 502 });
  });
});
