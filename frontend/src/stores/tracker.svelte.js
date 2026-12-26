import { api } from '../services/api.js';
import { createGpsQueue, isoOf, QUEUE_LIMIT } from '../services/gpsQueue.js';

/** One queue for the whole tab, so a reloaded page finds what was not sent. */
export const gpsQueue = createGpsQueue();

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');

/** Answers after which a position need not be sent again. "rejected" ones would only be refused again. */
export const ANSWERED = ['accepted', 'late', 'inaccurate', 'duplicate', 'rejected'];

/**
 * Shares the phone's position during one running trip, and never outside it. Every "interval" seconds the
 * newest position is put into the queue and the queue is sent. Without a connection the positions wait,
 * with the time they were taken, and are sent when the connection is back.
 *
 * Browsers stop pages that are not visible, so the screen is kept on while sharing, if the browser allows it.
 * In the Android app ("background": its location service keeps running with the screen locked) that is not needed.
 */
export function createTracker({
  tripId,
  interval = 10,
  geolocation = globalThis.navigator?.geolocation,
  background = false,
  source = 'phone_web',
  onAnswer,
}) {
  let gps = $state('starting'); // starting, ok, denied, unavailable, inaccurate, waiting
  let connection = $state('online'); // online, offline
  let lastFix = $state.raw(null);
  let lastSent = $state.raw(null);
  let waiting = $state(0);
  let dropped = $state(0);
  let screen = $state('unknown'); // kept_on, not_supported, released, background_service
  let stopped = $state(false);
  let lastQueued = 0;
  let watchId = null;
  let timer = null;
  let wakeLock = null;
  let sending = false;

  async function keepScreenOn() {
    if (background) return (screen = 'background_service');
    if (!navigator.wakeLock) return (screen = 'not_supported');
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      screen = 'kept_on';
      wakeLock.addEventListener('release', () => (screen = 'released'));
    } catch {
      screen = 'not_supported';
    }
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !stopped) {
      keepScreenOn();
      tick();
    }
  };

  function onPosition(position) {
    const { latitude, longitude, accuracy, speed, heading } = position.coords;
    const timestamp = Number.isFinite(position.timestamp) ? position.timestamp : Date.now();
    lastFix = {
      location: [longitude, latitude],
      recordedAt: isoOf(timestamp),
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy * 10) / 10 : null,
      speed: Number.isFinite(speed) && speed >= 0 ? speed : null,
      heading: Number.isFinite(heading) && heading >= 0 ? heading : null,
      source,
      // Only the Android app can tell a mock location; a browser cannot.
      mock: typeof position.mocked === 'boolean' ? position.mocked : null,
    };
    gps = accuracy > 100 ? 'inaccurate' : 'ok';
  }
  function onError(error) {
    // 1: the person or the browser refused, 2: no position, 3: no position in time.
    gps = error.code === 1 ? 'denied' : error.code === 2 ? 'unavailable' : 'waiting';
  }

  /** Sends what is waiting, 100 at a time, oldest first. Stops at the first failure and tries again later. */
  async function flush() {
    if (sending) return;
    sending = true;
    try {
      for (;;) {
        const batch = await gpsQueue.take(tripId, 100);
        if (batch.length === 0) break;
        const answer = await api.sendPositions(tripId, batch);
        connection = 'online';
        const done = answer.results.filter((item) => ANSWERED.includes(item.result)).map((item) => item.eventId);
        await gpsQueue.remove(done);
        lastSent = Date.now();
        onAnswer?.(answer);
        if (done.length < batch.length) break;
      }
    } catch (error) {
      if (error.code === 'TRIP_NOT_ACTIVE' || error.code === 'NOT_FOUND') {
        // The trip is over or no longer this driver's: nothing more may be sent.
        await gpsQueue.clear(tripId).catch(() => {});
        await stop();
        return;
      }
      if (error.code === 'UNREACHABLE' || error.status >= 500) connection = 'offline';
    } finally {
      sending = false;
      waiting = await gpsQueue.count(tripId);
    }
  }

  async function queueFix(fix) {
    if (!fix || stopped) return false;
    const recordedMs = Date.parse(fix.recordedAt);
    if (!(recordedMs > lastQueued)) return false;
    lastQueued = recordedMs;
    dropped += await gpsQueue.add(tripId, { eventId: newId(), ...fix });
    waiting = await gpsQueue.count(tripId);
    await flush();
    return true;
  }

  async function tick() {
    if (stopped) return;
    const fix = lastFix;
    // A phone that does not move reports no new position by itself. Then it is asked, so a bus waiting at a
    // stop still sends a current position instead of looking as if its GPS were lost.
    if (geolocation && (!fix || Date.now() - Date.parse(fix.recordedAt) > interval * 1500))
      geolocation.getCurrentPosition(
        (position) => {
          if (stopped) return;
          onPosition(position);
          queueFix(lastFix);
        },
        onError,
        { enableHighAccuracy: true, maximumAge: 0, timeout: interval * 1000 },
      );
    if (await queueFix(fix)) return;
    if (waiting > 0) await flush();
    // Keep contact fresh even when stationary with a cached GPS timestamp or non-ok GPS state.
    if (waiting === 0 && !stopped) {
      try {
        await api.sendContact(tripId, gps === 'starting' ? 'waiting' : gps);
        connection = 'online';
      } catch (error) {
        if (error.code === 'TRIP_NOT_ACTIVE' || error.code === 'NOT_FOUND') {
          await gpsQueue.clear(tripId).catch(() => {});
          await stop();
        } else if (error.code === 'UNREACHABLE' || error.status >= 500) connection = 'offline';
      }
    }
  }

  function start() {
    stopped = false;
    if (!geolocation) {
      gps = 'unavailable';
    } else {
      watchId = geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 });
    }
    timer = setInterval(tick, interval * 1000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', tick);
    keepScreenOn();
    gpsQueue.take(tripId, QUEUE_LIMIT).then((queued) => {
      waiting = queued.length;
      const latest = queued.reduce((max, item) => Math.max(max, Date.parse(item.recordedAt) || 0), 0);
      if (latest > lastQueued) lastQueued = latest;
    });
    setTimeout(tick, 1500);
  }

  async function stop() {
    stopped = true;
    if (watchId !== null) geolocation?.clearWatch(watchId);
    watchId = null;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', tick);
    await wakeLock?.release().catch(() => {});
    wakeLock = null;
  }

  /** Before completing: send what is still waiting, so the history is complete. */
  async function finish() {
    await tick();
    await flush();
    return waiting;
  }

  return {
    get gps() {
      return gps;
    },
    get connection() {
      return connection;
    },
    get lastFix() {
      return lastFix;
    },
    get lastSent() {
      return lastSent;
    },
    get waiting() {
      return waiting;
    },
    get dropped() {
      return dropped;
    },
    get screen() {
      return screen;
    },
    get stopped() {
      return stopped;
    },
    start,
    stop,
    finish,
    flush,
    tick,
  };
}
