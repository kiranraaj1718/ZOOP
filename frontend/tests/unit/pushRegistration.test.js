import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { capacitorPushProvider, createPushRegistration, webPushProvider } from '../../src/services/pushRegistration.js';

/**
 * Phone-alert registration (DR-08), independent of the push service: verified with fake providers. Real delivery
 * needs the owner's Firebase project and a real phone (add-notification-channels 6.2, 6.3).
 */
function fakeApi({ configured = true } = {}) {
  const devices = new Map();
  return {
    devices,
    pushStatus: vi.fn(async () => ({ configured, provider: configured ? 'fcm' : null })),
    registerDevice: vi.fn(async ({ token, platform }) => devices.set(token, platform)),
    removeDevice: vi.fn(async ({ token }) => devices.delete(token)),
  };
}
function fakeProvider({ permission = 'prompt', answer = 'granted', token = 'token-aaaaaaaaaaaaaaaaaaaa' } = {}) {
  const provider = {
    platform: 'web',
    asked: 0,
    current: permission,
    token: vi.fn(async () => provider.issued),
    issued: token,
    supported: () => true,
    permission: async () => provider.current,
    requestPermission: vi.fn(async () => {
      provider.asked += 1;
      provider.current = answer;
      return answer;
    }),
    forget: vi.fn(async () => {}),
    onTokenChange: (callback) => (provider.changed = callback),
  };
  return provider;
}
function memory() {
  let stored = null;
  return { get: () => stored, set: (token) => (stored = token) };
}

describe('Phone alert registration', () => {
  it('asks nothing and registers nothing while the server has no push service', async () => {
    const api = fakeApi({ configured: false });
    const provider = fakeProvider();
    const push = createPushRegistration({ api, provider, memory: memory() });
    expect(await push.state()).toBe('unconfigured');
    expect(await push.turnOn()).toBe('unconfigured');
    expect(await push.refresh()).toBe(false);
    expect([provider.asked, api.registerDevice.mock.calls.length]).toEqual([0, 0]);
  });

  it('says when this phone or browser cannot receive alerts', async () => {
    const push = createPushRegistration({ api: fakeApi(), provider: null, memory: memory() });
    expect(await push.state()).toBe('unsupported');
    expect(await push.turnOn()).toBe('unsupported');
  });

  it('asks for the permission only when the person turns alerts on, then registers the token', async () => {
    const api = fakeApi();
    const provider = fakeProvider();
    const push = createPushRegistration({ api, provider, memory: memory() });
    expect(await push.state()).toBe('off');
    expect(provider.asked).toBe(0);
    expect(await push.turnOn()).toBe('on');
    expect(provider.asked).toBe(1);
    expect([...api.devices]).toEqual([['token-aaaaaaaaaaaaaaaaaaaa', 'web']]);
    expect(await push.state()).toBe('on');
  });

  it('a refused permission is shown as blocked, and nothing is registered', async () => {
    const api = fakeApi();
    const push = createPushRegistration({ api, provider: fakeProvider({ answer: 'denied' }), memory: memory() });
    expect(await push.turnOn()).toBe('denied');
    expect(api.devices.size).toBe(0);
    expect(await push.state()).toBe('denied');
  });

  it('a failure of the push service leaves alerts off, to be tried again', async () => {
    const api = fakeApi();
    const provider = fakeProvider();
    provider.token.mockRejectedValueOnce(new Error('service down'));
    const push = createPushRegistration({ api, provider, memory: memory() });
    expect(await push.turnOn()).toBe('failed');
    expect(await push.state()).toBe('off');
    expect(await push.turnOn()).toBe('on');
  });

  it('keeps the token alive on each start, replaces a changed token, and never asks again', async () => {
    const api = fakeApi();
    const provider = fakeProvider({ permission: 'granted' });
    const stored = memory();
    const push = createPushRegistration({ api, provider, memory: stored });
    expect(await push.refresh()).toBe(false); // Not turned on here yet: nothing happens.
    await push.turnOn();
    const asked = provider.asked;
    provider.issued = 'token-bbbbbbbbbbbbbbbbbbbb';
    expect(await push.refresh()).toBe(true);
    expect([...api.devices.keys()]).toEqual(['token-bbbbbbbbbbbbbbbbbbbb']);
    provider.changed('token-cccccccccccccccccccc');
    await vi.waitFor(() => expect([...api.devices.keys()]).toEqual(['token-cccccccccccccccccccc']));
    expect(provider.asked).toBe(asked);
  });

  it('turning off, also at logout, removes the token from the server and the push service', async () => {
    const api = fakeApi();
    const provider = fakeProvider();
    const push = createPushRegistration({ api, provider, memory: memory() });
    await push.turnOn();
    expect(await push.turnOff()).toBe('off');
    expect(api.devices.size).toBe(0);
    expect(provider.forget).toHaveBeenCalledOnce();
    // The next person on this phone starts with alerts off.
    expect(await push.state()).toBe('off');
    // Without a registered token, logging out sends nothing.
    await push.turnOff();
    expect(api.removeDevice).toHaveBeenCalledOnce();
  });
});

describe('Android push plugin adapter', () => {
  function fakePlugin({ receive = 'prompt' } = {}) {
    const handlers = {};
    return {
      handlers,
      addListener: vi.fn((event, handler) => (handlers[event] = handler)),
      checkPermissions: vi.fn(async () => ({ receive })),
      requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
      register: vi.fn(async () => {}),
      unregister: vi.fn(async () => {}),
    };
  }

  it('gets the token through the registration event, with one listener for every request', async () => {
    const plugin = fakePlugin();
    const provider = capacitorPushProvider(plugin);
    expect([provider.platform, await provider.permission(), await provider.requestPermission()]).toEqual([
      'android',
      'prompt',
      'granted',
    ]);
    for (const value of ['android-token-1', 'android-token-2']) {
      const token = provider.token();
      plugin.handlers.registration({ value });
      expect(await token).toBe(value);
    }
    expect(plugin.addListener).toHaveBeenCalledTimes(2);
  });

  it('passes on a registration error, and a later replaced token', async () => {
    const plugin = fakePlugin();
    const provider = capacitorPushProvider(plugin);
    const token = provider.token();
    plugin.handlers.registrationError({ error: 'no Google services' });
    await expect(token).rejects.toEqual({ error: 'no Google services' });
    const changed = vi.fn();
    provider.onTokenChange(changed);
    plugin.handlers.registration({ value: 'android-token-3' });
    expect(changed).toHaveBeenCalledWith('android-token-3');
    await provider.forget();
    expect(plugin.unregister).toHaveBeenCalledOnce();
  });
});

describe('Browser push adapter', () => {
  it('is supported only with notifications, the Push API and a token source', async () => {
    const notification = { permission: 'default', requestPermission: vi.fn(async () => 'granted') };
    const provider = webPushProvider({ getToken: async () => 'web-token', notification, push: function PushManager() {} });
    expect([provider.supported(), await provider.permission(), await provider.requestPermission()]).toEqual([
      true,
      'prompt',
      'granted',
    ]);
    expect(await provider.token()).toBe('web-token');
    expect(webPushProvider({ getToken: null, notification, push: {} }).supported()).toBe(false);
    expect(webPushProvider({ getToken: async () => 'x', notification: undefined, push: {} }).supported()).toBe(false);
  });
});

describe('Service worker', () => {
  function worker() {
    const handlers = {};
    const shown = [];
    const opened = [];
    const focused = [];
    const windows = [];
    const receipts = [];
    const self = {
      location: { origin: 'https://bell.example.com' },
      addEventListener: (type, handler) => (handlers[type] = handler),
      skipWaiting: () => {},
      registration: { showNotification: async (title, options) => shown.push({ title, options }) },
      clients: {
        claim: async () => {},
        matchAll: async () => windows,
        openWindow: async (url) => opened.push(url),
      },
    };
    // Module addresses are not files in the browser-like test environment.
    const code = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');
    const fetch = async (url, init) => receipts.push({ url, init });
    runInNewContext(code, { self, caches: {}, URL, Response, fetch });
    const run = async (type, event) => {
      const waits = [];
      handlers[type]({ ...event, waitUntil: (promise) => waits.push(promise) });
      await Promise.all(waits);
    };
    return { run, shown, opened, focused, windows, receipts };
  }

  it('shows an alert with the server text unchanged, once per alert', async () => {
    const sw = worker();
    const message = {
      notification: { title: 'The bus is late', body: 'Route 4 is about 12 minutes late.' },
      data: { notificationId: 'n-1', kind: 'delayed', tripId: 't-1' },
    };
    await sw.run('push', { data: { json: () => message } });
    expect(sw.shown).toEqual([
      {
        title: 'The bus is late',
        options: {
          body: 'Route 4 is about 12 minutes late.',
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          data: { kind: 'delayed' },
          requireInteraction: false,
          silent: false,
          tag: 'n-1',
          renotify: false,
        },
      },
    ]);
    // Without a receipt nothing is reported.
    expect(sw.receipts).toEqual([]);
  });

  it('keeps an urgent alert until it is closed, reports it as shown, and replaces it quietly once resolved', async () => {
    const sw = worker();
    const urgent = {
      notification: { title: 'SOS on bus 4', body: 'The driver pressed SOS.' },
      data: { notificationId: 'n-2', kind: 'sos', urgent: 'true', receipt: 'simulation~n-2:push:d-1~abcdef' },
    };
    await sw.run('push', { data: { json: () => urgent } });
    expect(sw.shown[0].options).toMatchObject({ tag: 'n-2', requireInteraction: true, renotify: true, silent: false });
    expect(sw.receipts).toHaveLength(1);
    expect(sw.receipts[0].url).toBe('/api/v1/push-receipts');
    expect(JSON.parse(sw.receipts[0].init.body)).toEqual({ receipt: 'simulation~n-2:push:d-1~abcdef' });
    expect(sw.receipts[0].init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(sw.receipts[0].init.headers['X-Requested-With']).toBe('bell');

    const resolved = {
      notification: { title: 'Resolved: SOS on bus 4', body: 'This alert has been resolved. Open ZOOP for the details.' },
      data: { notificationId: 'n-2', kind: 'sos', urgent: 'false', resolved: 'true' },
    };
    await sw.run('push', { data: { json: () => resolved } });
    expect(sw.shown[1].options).toMatchObject({ tag: 'n-2', requireInteraction: false, renotify: false, silent: true });
  });

  it('copes with a message that is not JSON, and opens only ZOOP when tapped', async () => {
    const sw = worker();
    await sw.run('push', { data: { json: () => JSON.parse('not json'), text: () => 'Plain text' } });
    expect(sw.shown[0]).toMatchObject({ title: 'ZOOP', options: { body: 'Plain text' } });
    const close = vi.fn();
    await sw.run('notificationclick', { notification: { close } });
    expect([close.mock.calls.length, sw.opened]).toEqual([1, ['/']]);
    // An open ZOOP window is brought forward instead of opening another; a window of another site is not.
    const focus = vi.fn();
    sw.windows.push({ url: 'https://other.example.org/', focus: vi.fn() }, { url: 'https://bell.example.com/parent', focus });
    await sw.run('notificationclick', { notification: { close } });
    expect([focus.mock.calls.length, sw.opened]).toEqual([1, ['/']]);
  });
});
