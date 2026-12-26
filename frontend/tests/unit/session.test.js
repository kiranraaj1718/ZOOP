import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const user = { id: 'u1', name: 'Asha', permissions: ['users.read'], environment: 'live' };
const fail = (status, code) => [status, { error: { code, message: code } }];

let api;
let session;
let calls;

/** Answers requests from a list per address. The last answer repeats. */
function server(answers) {
  calls = [];
  vi.stubGlobal('fetch', async (url, options) => {
    const path = url.replace('/api/v1', '');
    calls.push({ path, token: options.headers.Authorization });
    const list = answers[path];
    const [status, body] = list.length > 1 ? list.shift() : list[0];
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  });
}
const count = (path) => calls.filter((call) => call.path === path).length;

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  vi.stubGlobal('BroadcastChannel', undefined); // Otherwise the tests would reach each other as tabs.
  ({ api } = await import('../../src/services/api.js'));
  ({ session } = await import('../../src/stores/session.svelte.js'));
});
afterEach(() => vi.unstubAllGlobals());

const login = [[200, { accessToken: 'first', user }]];
const renewed = [200, { accessToken: 'second', user }];

describe('session in the browser', () => {
  it('does not ask the server when nobody has logged in here', async () => {
    server({});
    await session.start();
    expect([session.status, calls.length]).toEqual(['guest', 0]);
  });

  it('renews expired access once for several requests, and repeats them', async () => {
    const expired = fail(401, 'TOKEN_EXPIRED');
    server({ '/auth/login': login, '/city': [expired, expired, [200, { name: 'Coimbatore' }]], '/auth/refresh': [renewed] });
    await session.login({});
    const answers = await Promise.all([api.city(), api.city()]);
    expect(answers.map((city) => city.name)).toEqual(['Coimbatore', 'Coimbatore']);
    expect(count('/auth/refresh')).toBe(1);
    expect(calls.at(-1).token).toBe('Bearer second');
  });

  it('tries again when another tab is renewing at the same moment', async () => {
    localStorage.setItem('bell.logged-in', 'yes');
    server({ '/auth/refresh': [fail(409, 'REFRESH_IN_PROGRESS'), renewed] });
    await session.start();
    expect([session.status, count('/auth/refresh')]).toEqual(['user', 2]);
  });

  it('returns to the login page with a reason when the session has ended', async () => {
    server({ '/auth/login': login, '/city': [fail(401, 'SESSION_ENDED')] });
    await session.login({});
    await expect(api.city()).rejects.toMatchObject({ status: 401 });
    expect(session.status).toBe('guest');
    expect(session.user).toBeNull();
    expect(session.notice).toContain('session has ended');
  });

  it('keeps the login when the server is only unreachable for a while', async () => {
    localStorage.setItem('bell.logged-in', 'yes');
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    await session.start();
    expect(session.status).toBe('unreachable');
    server({ '/auth/refresh': [renewed] });
    await session.start();
    expect(session.status).toBe('user');
  });

  it('never claims a logout that the server did not receive', async () => {
    server({ '/auth/login': login });
    await session.login({});
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    await expect(session.logout()).rejects.toMatchObject({ code: 'UNREACHABLE' });
    expect(session.status).toBe('user');
  });

  it.each([{ id: 'other' }, { schoolIds: ['new-school'] }, { environment: 'simulation' }])(
    'does not replay a request after a change of scope %o',
    async (change) => {
      server({
        '/auth/login': login,
        '/city': [fail(401, 'TOKEN_EXPIRED')],
        '/auth/refresh': [[200, { accessToken: 'other', user: { ...user, ...change } }]],
      });
      await session.login({});
      await expect(api.city()).rejects.toMatchObject({ status: 401 });
      expect(count('/city')).toBe(1);
      expect(session.status).toBe('guest');
    },
  );

  it('never writes a token to storage', async () => {
    server({ '/auth/login': login });
    await session.login({});
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('first');
  });
});
