import mongoose from 'mongoose';
import { createModels } from '../models/index.js';
import { missingParts, prepareDatabase } from '../models/prepare.js';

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
  const simulation = live.useDb(config.MONGODB_DB_SIMULATION, { useCache: true });
  // Both databases share one connection, so one function serves both.
  const transaction = (work) => live.transaction(work);
  /** Everything that belongs to one set of data. A session belongs to exactly one of them. */
  const environments = {
    live: { name: 'live', models: createModels(live), transaction },
    simulation: { name: 'simulation', models: createModels(simulation), transaction },
  };
  const used = config.SIMULATION_ENABLED ? Object.values(environments) : [environments.live];
  let prepared = false;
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
        // Done once, in a fixed order, by prepareDatabase.
        autoIndex: false,
        autoCreate: false,
      });
      for (const { name, models } of used) {
        // A production database is never changed automatically. Somebody prepares it on purpose.
        if (!config.isProduction) await prepareDatabase(models);
        else {
          const missing = await missingParts(models);
          if (missing.length > 0) throw new Error(`the ${name} database is not prepared: ${missing.slice(0, 5).join(', ')}`);
        }
      }
      prepared = true;
    } catch (error) {
      if (closing) return;
      logger.error({ reason: error.message }, 'MongoDB connection failed; trying again');
      // After a failure half way, start again from a closed connection.
      await live.close().catch(() => {});
      if (!closing) retryTimer = setTimeout(connect, RETRY_DELAY_MS);
    }
  }

  return {
    connect,
    live,
    simulation,
    environments,
    async check() {
      if (live.readyState !== mongoose.ConnectionStates.connected) throw new Error('not connected');
      if (!prepared) throw new Error('collections are not prepared yet');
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
