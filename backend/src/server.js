import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadCities, loadCity } from './config/city.js';
import { loadConfig } from './config/env.js';
import { createAiClient } from './services/aiClient.js';
import { configureAudit } from './services/auditService.js';
import { createCache } from './services/cache.js';
import { createDatabase } from './services/database.js';
import { startRecoveryWatch } from './services/recoveryService.js';
import { startComplianceSweep } from './services/complianceService.js';
import { startHealthSampler } from './services/healthHistory.js';
import { createHealthService } from './services/healthService.js';
import { createServices } from './services/index.js';
import { createOsrmClient, createOsrmRouter } from './services/osrmClient.js';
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
configureAudit({ retentionDays: config.AUDIT_RETENTION_DAYS });
// A database user with administrative roles stops the server (production only).
const database = createDatabase(config, logger, { onRefused: () => shutdown('database user refused', 1) });
const cache = createCache(config, logger);
const allCities = loadCities();
const clientsByCity = { [city.key]: createOsrmClient({ baseUrl: config.OSRM_URL }) };
for (const [cityKey, url] of Object.entries(config.OSRM_CITY_URLS ?? {})) {
  if (Object.hasOwn(allCities, cityKey) && cityKey !== city.key) {
    clientsByCity[cityKey] = createOsrmClient({ baseUrl: url });
  }
}
const osrmClient = createOsrmRouter({ cities: allCities, defaultCity: city.key, clientsByCity });
const aiClient = createAiClient({ baseUrl: config.AI_SERVICE_URL, internalKey: config.AI_INTERNAL_KEY, logger });
const healthService = createHealthService({ database, cache, aiClient, osrmClient, city, cities: allCities, logger });
const services = createServices({ config, city, database, osrmClient, aiClient, logger, cache });

const server = createServer(createApp({ config, logger, city, osrmClient, healthService, ...services }));
const environments = Object.values(database.environments).filter(({ name }) => name === 'live' || config.SIMULATION_ENABLED);
const io = createSocketServer(server, {
  config,
  auth: services.auth,
  tracking: services.tracking,
  family: services.family,
  environments,
  logger,
  fcm: services.fcm,
  channels: services.channels,
  timeZone: city.timeZone,
  safety: services.safety,
});

// Storage and backup alerts for Super Admin, every six hours (the first round a minute after start).
const recoveryWatch = startRecoveryWatch(services.recovery, logger);
// Document expiry reminders to the fleet office, every six hours (each threshold is told once).
const complianceSweep = startComplianceSweep(environments, services.compliance, logger);
// The service history: readiness, the dispatcher and the backup job, once a minute.
services.healthHistory.useReadiness(() => healthService.readiness());
services.healthHistory.addCheck('dispatcher', () => io.dispatcherState());
services.healthHistory.addCheck('backup', async () => {
  const runs = await services.recovery.backupRuns();
  if (runs.reason === 'backup_never') return 'off';
  return runs.level === 'ok' ? 'up' : 'down';
});
const healthSampler = startHealthSampler(services.healthHistory, logger);

let stopping = false;
async function shutdown(reason, exitCode = 0) {
  if (stopping) return;
  stopping = true;
  logger.info({ reason }, 'backend stopping');
  setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS).unref();
  recoveryWatch.stop();
  complianceSweep.stop();
  healthSampler.stop();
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
