import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/api.js', () => ({ api: { pushStatus: vi.fn(async () => ({ configured: false, web: null })) } }));
const { ANDROID_CHANNELS, browserProvider, createAndroidChannels, sendReceipt } = await import('../../src/services/push.js');

/** The phone-alert clients (infrastructure verification D5, D6): Android channels, browsers, receipts. */
afterEach(() => {
  delete globalThis.PushManager;
  delete globalThis.Notification;
});

describe('Android channels', () => {
  it('creates the two channels the server names, urgent with high importance, both private on the lock screen', async () => {
    const created = [];
    await createAndroidChannels({ createChannel: async (channel) => created.push(channel) });
    expect(created.map((channel) => channel.id)).toEqual(['urgent_alerts', 'updates']);
    expect(created[0]).toMatchObject({ importance: 4, visibility: 0, vibration: true, name: 'Urgent alerts' });
    expect(created[1]).toMatchObject({ importance: 3, visibility: 0, name: 'Updates' });
    expect(ANDROID_CHANNELS.map((channel) => channel.id)).toEqual(['urgent_alerts', 'updates']);
  });

  it('goes on when a channel cannot be created', async () => {
    await expect(createAndroidChannels({ createChannel: async () => Promise.reject(new Error('no')) })).resolves.toBeUndefined();
  });
});

describe('Receipts', () => {
  it('sends the alert’s own signed receipt, without the login cookie, and never throws', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true }));
    expect(await sendReceipt('live~n:push:d~mac', fetchImpl)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0];
    expect([url, init.method, init.credentials, JSON.parse(init.body)]).toEqual([
      '/api/v1/push-receipts',
      'POST',
      'omit',
      { receipt: 'live~n:push:d~mac' },
    ]);
    expect(await sendReceipt('', fetchImpl)).toBe(false);
    expect(await sendReceipt('x', async () => Promise.reject(new Error('offline')))).toBe(false);
  });
});

describe('Browser provider', () => {
  const web = {
    config: { apiKey: 'k'.repeat(20), projectId: 'zoop-test', messagingSenderId: '123456', appId: '1:2:web:3' },
    vapidKey: 'v',
  };
  const firebase = () => {
    const calls = { init: [], token: [], deleted: 0 };
    return {
      calls,
      load: async () => ({
        isSupported: async () => true,
        initializeApp: (config, name) => (calls.init.push([config, name]), { name }),
        getMessaging: (app) => ({ app }),
        getToken: async (_messaging, options) => (calls.token.push(options), 'browser-token'),
        deleteToken: async () => (calls.deleted += 1),
      }),
    };
  };

  it('is offered only when the server gives the web configuration and the browser has push', async () => {
    const serviceWorker = { ready: Promise.resolve({ scope: '/' }) };
    expect(await browserProvider(null, { serviceWorker })).toBeNull();
    expect(await browserProvider(web, { serviceWorker })).toBeNull();
    globalThis.PushManager = function PushManager() {};
    globalThis.Notification = { permission: 'default', requestPermission: async () => 'granted' };
    expect(await browserProvider(web, { serviceWorker: undefined })).toBeNull();
    expect((await browserProvider(web, { serviceWorker, load: firebase().load }))?.platform).toBe('web');
  });

  it('loads Firebase only when a token is needed, and uses this app’s own service worker and the public key', async () => {
    globalThis.PushManager = function PushManager() {};
    globalThis.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
    const registration = { scope: '/' };
    const fake = firebase();
    const provider = await browserProvider(web, { serviceWorker: { ready: Promise.resolve(registration) }, load: fake.load });
    expect(fake.calls.init).toEqual([]);
    await provider.forget();
    expect(fake.calls.deleted).toBe(0);
    expect(await provider.token()).toBe('browser-token');
    expect(fake.calls.init).toEqual([[web.config, 'zoop-push']]);
    expect(fake.calls.token).toEqual([{ vapidKey: 'v', serviceWorkerRegistration: registration }]);
    await provider.forget();
    expect(fake.calls.deleted).toBe(1);
  });
});
