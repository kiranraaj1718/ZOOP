import { Server } from 'socket.io';

/**
 * Real-time channel. Until login exists (Phase 2) every connection is refused, so live data
 * cannot be exposed by accident. The check stays the first step for every connection.
 */
export function createSocketServer(httpServer, { config, authenticate = async () => null }) {
  const io = new Server(httpServer, {
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    serveClient: false,
    maxHttpBufferSize: 100_000,
  });
  io.use(async (socket, next) => {
    const user = await authenticate(socket.handshake).catch(() => null);
    if (!user) {
      next(Object.assign(new Error('Please log in.'), { data: { code: 'UNAUTHENTICATED' } }));
      return;
    }
    socket.data.user = user;
    next();
  });
  return io;
}
