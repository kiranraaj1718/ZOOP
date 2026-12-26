import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { portOf, redisEnabled, selectedCity } from './env.mjs';
import { connectMongo, findMongod, MONGO_CONFIG, MONGO_PREPARED, writeMongoConfig } from './mongo.mjs';
import { backgroundPython, DATA, fromRoot, programs, readJson } from './paths.mjs';

const execFileAsync = promisify(execFile);

const httpOk = async (url, headers) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(2000) });
  await response.body?.cancel();
  return response.ok;
};

// A serving deployment may still return HTTP 200 after losing its database.
export async function backendReady(base) {
  try {
    const response = await fetch(`${base}/api/v1/health/ready`, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return false;
    }
    const report = await response.json();
    return (
      ['ready', 'degraded'].includes(report.status) &&
      report.deployment === 'serving' &&
      Array.isArray(report.services) &&
      report.services.some((service) => service.name === 'database' && service.status === 'up') &&
      report.services.every((service) => !service.required || service.status === 'up')
    );
  } catch {
    return false;
  }
}

function redisCli(env, ...args) {
  const { port, password } = new URL(env.REDIS_URL);
  return execFileAsync(path.join(programs.redisDir, 'memurai-cli.exe'), ['-h', '127.0.0.1', '-p', port, ...args], {
    // The password is passed through the environment so it does not show in the process list.
    env: { ...process.env, REDISCLI_AUTH: decodeURIComponent(password) },
    windowsHide: true,
  });
}

async function writeRedisConfig(env) {
  const { port, password } = new URL(env.REDIS_URL);
  const dir = path.join(DATA, 'redis');
  await mkdir(dir, { recursive: true });
  // Cache only: nothing is saved to disk, and old entries are dropped when the memory limit is reached.
  await writeFile(
    path.join(dir, 'memurai.conf'),
    `bind 127.0.0.1
protected-mode yes
port ${port}
requirepass ${decodeURIComponent(password)}
save ""
appendonly no
maxmemory 128mb
maxmemory-policy allkeys-lru
enable-debug-command no
enable-module-command no
logfile ../logs/redis.log
`,
  );
  return dir;
}

/** Every service the project runs, in start order. They are stopped in reverse order. */
export function serviceList(env, { includeDisabled = false } = {}) {
  const city = selectedCity(env);
  const { cities: allCities } = readJson('config', 'cities.json');
  const mapDir = path.join(DATA, 'maps', city.key);
  const backend = `http://${env.BACKEND_HOST}:${env.BACKEND_PORT}`;
  const osrmPort = portOf(env.OSRM_URL);
  const aiPort = portOf(env.AI_SERVICE_URL);
  const extraOsrm = Object.entries(allCities)
    .filter(([key]) => key !== city.key && existsSync(path.join(DATA, 'maps', key, 'build.json')))
    .map(([key, entry], index) => {
      const explicit = env[`OSRM_${key.toUpperCase()}_URL`];
      const url = explicit || `http://127.0.0.1:${osrmPort + index + 1}`;
      return { key, entry, url, port: portOf(url), mapDir: path.join(DATA, 'maps', key) };
    });
  const osrmCityUrls = {
    [city.key]: env.OSRM_URL,
    ...Object.fromEntries(extraOsrm.map(({ key, url }) => [key, url])),
  };
  const appEnv = {
    ...Object.fromEntries(Object.entries(env).filter(([key]) => key !== 'FRONTEND_PORT')),
    OSRM_CITY_URLS: JSON.stringify(osrmCityUrls),
  };

  return [
    {
      name: 'mongo',
      // With MONGODB_TARGET=atlas the platform uses MongoDB Atlas, and the local server is not started.
      enabled: env.MONGODB_TARGET !== 'atlas',
      label: 'MongoDB',
      writesOwnLog: true,
      port: portOf(env.MONGODB_URI),
      missing: () => !existsSync(MONGO_PREPARED) && 'The database is not prepared',
      prepare: async () => {
        await writeMongoConfig(portOf(env.MONGODB_URI));
        return { command: findMongod(), args: ['--config', MONGO_CONFIG] };
      },
      ready: async () => {
        const client = await connectMongo(env, { timeout: 1000 });
        try {
          const hello = await client.db('admin').command({ hello: 1 });
          // Before first-time setup there is no replica set yet, and the server is ready to be prepared.
          return hello.isWritablePrimary || !hello.setName;
        } finally {
          await client.close();
        }
      },
      stop: async () => {
        const client = await connectMongo(env, { asAdmin: true });
        try {
          await client.db('admin').command({ shutdown: 1, force: true, timeoutSecs: 10 });
        } catch (error) {
          // The connection drops because the server has stopped, which is the expected result.
          if (!/network|closed|ECONNRESET/i.test(`${error.name} ${error.message}`)) throw error;
        } finally {
          await client.close();
        }
      },
    },
    {
      name: 'redis',
      enabled: redisEnabled(env),
      label: 'Redis (Memurai)',
      writesOwnLog: true,
      port: portOf(env.REDIS_URL),
      missing: () =>
        !existsSync(path.join(programs.redisDir, 'memurai.exe')) && 'The Redis-compatible Memurai program is not installed',
      prepare: async () => ({
        command: path.join(programs.redisDir, 'memurai.exe'),
        args: ['memurai.conf'],
        cwd: await writeRedisConfig(env),
      }),
      ready: async () => (await redisCli(env, 'ping')).stdout.trim() === 'PONG',
      stop: () => redisCli(env, 'shutdown', 'nosave'),
    },
    {
      name: 'osrm',
      label: `OSRM (${city.name})`,
      port: osrmPort,
      missing: () => !existsSync(path.join(mapDir, 'build.json')) && `The ${city.name} map is not built`,
      prepare: async () => {
        return {
          command: path.join(programs.osrmDir, 'osrm-routed.exe'),
          args: ['--algorithm', 'mld', '--ip', '127.0.0.1', '--port', osrmPort, '--max-table-size', '400', 'map.osrm'],
          cwd: mapDir,
        };
      },
      ready: () => httpOk(`${env.OSRM_URL}/nearest/v1/driving/${city.center.join(',')}`),
    },
    ...extraOsrm.map(({ key, entry, url, port, mapDir: extraMapDir }) => ({
      name: `osrm-${key}`,
      label: `OSRM (${entry.name})`,
      port,
      missing: () => !existsSync(path.join(extraMapDir, 'build.json')) && `The ${entry.name} map is not built`,
      prepare: async () => ({
        command: path.join(programs.osrmDir, 'osrm-routed.exe'),
        args: ['--algorithm', 'mld', '--ip', '127.0.0.1', '--port', port, '--max-table-size', '400', 'map.osrm'],
        cwd: extraMapDir,
      }),
      ready: () => httpOk(`${url}/nearest/v1/driving/${entry.center.join(',')}`),
    })),
    {
      name: 'ai',
      label: 'AI service',
      port: aiPort,
      prepare: async () => ({
        command: backgroundPython().command,
        args: ['-m', 'uvicorn', 'api.main:app', '--host', '127.0.0.1', '--port', aiPort, '--no-access-log', '--no-server-header'],
        cwd: fromRoot('ai-ml'),
        env: { ...backgroundPython().env, AI_INTERNAL_KEY: env.AI_INTERNAL_KEY, LOG_LEVEL: env.LOG_LEVEL },
      }),
      ready: () => httpOk(`${env.AI_SERVICE_URL}/health`, { 'X-Internal-Key': env.AI_INTERNAL_KEY }),
      timeout: 60_000,
    },
    {
      name: 'backend',
      label: 'Backend',
      port: Number(env.BACKEND_PORT),
      url: `${backend}/api/v1/docs`,
      prepare: async () => ({
        command: process.execPath,
        args: ['src/server.js'],
        cwd: fromRoot('backend'),
        env: appEnv,
      }),
      // Dependency outages should block startup without making the watchdog restart a live process.
      alive: () => httpOk(`${backend}/api/v1/health`),
      ready: () => backendReady(backend),
      readinessHint: 'Check MONGODB_TARGET, database connectivity and /api/v1/health/ready.',
    },
    {
      name: 'frontend',
      label: 'Frontend',
      port: Number(env.FRONTEND_PORT),
      url: `http://127.0.0.1:${env.FRONTEND_PORT}`,
      prepare: async () => ({
        command: process.execPath,
        args: [
          fromRoot('node_modules', 'vite', 'bin', 'vite.js'),
          '--host',
          '127.0.0.1',
          '--port',
          env.FRONTEND_PORT,
          '--strictPort',
        ],
        cwd: fromRoot('frontend'),
        env: { BACKEND_URL: backend },
      }),
      ready: () => httpOk(`http://127.0.0.1:${env.FRONTEND_PORT}/`),
    },
  ]
    .filter((service) => includeDisabled || service.enabled !== false)
    .map((service) => ({ timeout: 30_000, ...service }));
}
