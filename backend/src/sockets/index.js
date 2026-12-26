import { Server } from 'socket.io';
import { ownClient } from '../middleware/access.js';
import { startDispatcher } from '../services/notificationService.js';
import { pushSettingsOf } from '../services/pushPolicy.js';
import { startSafetySweep } from '../services/safetyService.js';
import { handleSubscriptions, watchChanges } from './live.js';

const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * Real-time channel. A connection needs a valid access token and ends when the token expires or the
 * session ends. The client then connects again with a new token, which repeats every check.
 */
export function createSocketServer(
  httpServer,
  {
    config,
    auth,
    tracking,
    family,
    environments = [],
    logger,
    fcm = null,
    channels = null,
    timeZone = 'Asia/Kolkata',
    safety = null,
  },
) {
  const isOwn = ownClient(config);
  const io = new Server(httpServer, {
    allowRequest: (req, done) => done(null, isOwn(req)),
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    serveClient: false,
    maxHttpBufferSize: 100_000,
  });
  const authenticate = (socket) => auth.authenticate(socket.handshake.auth?.token);

  io.use(async (socket, next) => {
    try {
      socket.data.actor = await authenticate(socket);
      next();
    } catch (error) {
      const code = error.status === 401 ? error.code : 'SERVICE_UNAVAILABLE';
      next(Object.assign(new Error('Please log in.'), { data: { code } }));
    }
  });

  io.on('connection', async (socket) => {
    const { actor } = socket.data;
    const timer = setTimeout(() => socket.disconnect(true), Math.min(actor.tokenExpiresAt - Date.now(), LONGEST_TIMER_MS));
    socket.on('disconnect', () => clearTimeout(timer));
    // Notifications go to `user:<environment>:<id>`: an account of the simulated data never hears a live account
    // that happens to have the same ID, and the reverse (release review finding 2).
    socket.join([`user:${actor.id}`, `user:${actor.environment.name}:${actor.id}`, `session:${actor.sessionId}`]);
    if (tracking) handleSubscriptions(socket, { tracking, family });
    try {
      // The session may have ended after the first check but before this connection was in its room.
      await authenticate(socket);
      socket.emit('ready');
    } catch {
      socket.disconnect(true);
    }
  });

  const onAccessEnded = ({ userId, sessionId, exceptSessionId }) => {
    const room = io.in(sessionId ? `session:${sessionId}` : `user:${userId}`);
    (exceptSessionId ? room.except(`session:${exceptSessionId}`) : room).disconnectSockets(true);
  };
  auth.events.on('access-ended', onAccessEnded);
  // Live tracking: changes in the database reach the rooms that may hear them.
  const watcher = tracking && environments.length > 0 ? watchChanges(io, environments, logger, family) : null;
  // Notifications from the outbox reach the person's open apps (Phase 10).
  const dispatcher =
    environments.length > 0
      ? startDispatcher(io, environments, logger, {
          ...{ fcm, channels: channels ?? { push: fcm } },
          ...{ timeZone, appUrl: config?.PUBLIC_APP_URL ?? null },
          ...pushSettingsOf(config ?? {}),
          savedPushChoices: config?.SAVED_PUSH_CHOICES ?? 'honour',
        })
      : null;
  io.dispatchNotifications = () => dispatcher?.round();
  io.dispatcherState = () => (dispatcher ? dispatcher.state() : 'off');
  // GPS loss, offline phones and unanswered urgent alerts (add-student-safety-alerts).
  const sweeper =
    safety && environments.length > 0
      ? startSafetySweep(environments, safety, logger, { everyMs: (config?.SAFETY_SWEEP_SECONDS ?? 30) * 1000 })
      : null;
  io.sweepSafety = () => sweeper?.round();
  io.stopWatching = async () => {
    dispatcher?.stop();
    sweeper?.stop();
    await watcher?.close();
  };
  return io;
}
