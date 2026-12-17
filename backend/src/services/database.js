import mongoose from 'mongoose';

// Query filters built from user input cannot contain MongoDB operators such as $gt or $where.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', 'throw');

const RETRY_DELAY_MS = 5000;

/**
 * Connects to MongoDB. Real and simulated data are separate databases that share one connection pool.
 * The server starts even if MongoDB is down and keeps trying, so health checks can report the problem.
 */
export function createDatabase(config, logger) {
  const live = mongoose.createConnection();
  // Queries fail at once while disconnected, instead of waiting in memory.
  live.set('bufferCommands', false);
  let closing = false;
  let retryTimer;

  live.on('connected', () => logger.info('MongoDB connected'));
  live.on('disconnected', () => !closing && logger.warn('MongoDB disconnected'));
  live.on('error', () => {}); // Reported by connect() and by the health check.

  async function connect() {
    try {
      await live.openUri(config.MONGODB_URI, {
        dbName: config.MONGODB_DB_LIVE,
        serverSelectionTimeoutMS: 5000,
        autoIndex: !config.isProduction,
      });
    } catch (error) {
      if (closing) return;
      logger.error({ reason: error.message }, 'MongoDB connection failed; trying again');
      retryTimer = setTimeout(connect, RETRY_DELAY_MS);
    }
  }

  return {
    connect,
    live,
    get simulation() {
      return live.useDb(config.MONGODB_DB_SIMULATION, { useCache: true });
    },
    async check() {
      if (live.readyState !== mongoose.ConnectionStates.connected) throw new Error('not connected');
      const hello = await live.db.admin().command({ hello: 1 }, { timeoutMS: 2000 });
      if (!hello.setName) throw new Error('not a replica set, so transactions are unavailable');
      return { replicaSet: hello.setName, transactions: true };
    },
    async close() {
      closing = true;
      clearTimeout(retryTimer);
      await live.close();
    },
  };
}
