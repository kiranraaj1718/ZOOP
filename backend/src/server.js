import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadCity } from './config/city.js';
import { loadConfig } from './config/env.js';
import { createAiClient } from './services/aiClient.js';
import { createCache } from './services/cache.js';
import { createDatabase } from './services/database.js';
import { createHealthService } from './services/healthService.js';
import { createServices } from './services/index.js';
import { createOsrmClient } from './services/osrmClient.js';
import { createSocketServer } from './sockets/index.js';
import { createLogger } from './utils/logger.js';

const SHUTDOWN_LIMIT_MS = 10_000;

let config;
let city;
try {
  config = loadConfig();
  city = loadCity(config.CITY);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const logger = createLogger({ level: config.LOG_LEVEL });
const database = createDatabase(config, logger);
const cache = createCache(config, logger);
const osrmClient = createOsrmClient({ baseUrl: config.OSRM_URL });
const aiClient = createAiClient({ baseUrl: config.AI_SERVICE_URL, internalKey: config.AI_INTERNAL_KEY, logger });
const healthService = createHealthService({ database, cache, aiClient, osrmClient, city, logger });
const services = createServices({ config, city, database, osrmClient, aiClient, logger, cache });

const server = createServer(createApp({ config, logger, city, healthService, ...services }));
const environments = Object.values(database.environments).filter(({ name }) => name === 'live' || config.SIMULATION_ENABLED);
const io = createSocketServer(server, {
  config,
  auth: services.auth,
  tracking: services.tracking,
  family: services.family,
  environments,
  logger,
});

let stopping = false;
async function shutdown(reason, exitCode = 0) {
  if (stopping) return;
  stopping = true;
  logger.info({ reason }, 'backend stopping');
  setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
  await services.simulator.close();
  await io.stopWatching();
  await io.close(); // Also closes the HTTP server.
  await Promise.allSettled([database.close(), cache.close()]);
  process.exit(exitCode);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => shutdown(signal));
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, (error) => {
    logger.fatal({ err: error }, 'unexpected error');
    shutdown(event, 1);
  });
}

server.on('error', (error) => {
  logger.fatal({ err: error }, 'backend could not start');
  process.exit(1);
});
server.listen(config.BACKEND_PORT, config.BACKEND_HOST, () => {
  logger.info({ host: config.BACKEND_HOST, port: config.BACKEND_PORT, city: city.name }, 'backend started');
});
database.connect();
cache.connect();
