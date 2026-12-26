/**
 * Checks of the deployment files (deploy/, .railway/railway.ts, .dockerignore) that need no Docker: they keep the
 * files in step with the code they deploy. The images themselves are built and tested by deploy/test/containers.sh.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadConfig } from '../../backend/src/config/env.js';
import { HEALTH_PATHS } from '../../backend/src/middleware/access.js';
import { cronFor, DEFAULT_BACKUP_TIMES_UTC, parseBackupTimes } from '../../shared/backup-schedule.js';
import { APP_POLICY, toHeader } from '../../shared/csp.js';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const dockerfiles = readdirSync(new URL('deploy/', root), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(new URL(`deploy/${entry.name}/Dockerfile`, root)))
  .map((entry) => `deploy/${entry.name}/Dockerfile`);
const railway = read('.railway/railway.ts');

/** The sections of deploy/production.env.example, by service name. */
function templateSections() {
  const sections = {};
  let current = null;
  for (const line of read('deploy/production.env.example').split(/\r?\n/)) {
    const heading = /^# \[([a-z]+)\]/.exec(line);
    if (heading) sections[(current = heading[1])] = {};
    const setting = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (setting && current) sections[current][setting[1]] = setting[2];
  }
  return sections;
}

/** Docker's .dockerignore rule: the last matching pattern decides; "!" keeps. A match of a folder covers its files. */
function dockerIgnored(file) {
  const patterns = read('.dockerignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const GLOB = { '**/': '(.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' };
  const toRegex = (pattern) =>
    new RegExp(
      `^${pattern
        .replace(/\/$/, '')
        .split(/(\*\*\/|\*\*|\*|\?)/)
        .map((part) => GLOB[part] ?? part.replace(/[.+^${}()|[\]\\]/g, '\\$&'))
        .join('')}(/.*)?$`,
    );
  let ignored = false;
  for (const pattern of patterns) {
    const keep = pattern.startsWith('!');
    if (toRegex(keep ? pattern.slice(1) : pattern).test(file)) ignored = !keep;
  }
  return ignored;
}

test('the Caddy server sends the shared content security policy (DR-03)', () => {
  const header = /Content-Security-Policy "([^"]+)"/.exec(read('deploy/web/Caddyfile'))?.[1];
  assert.equal(header, toHeader(APP_POLICY));
});

test('the api settings of the template pass the backend settings check in production (DR-04, DR-20)', () => {
  const { api } = templateSections();
  const filled = Object.fromEntries(
    Object.entries(api).map(([name, value]) => [
      name,
      value.replace(/<generate>/g, 'x'.repeat(20) + Buffer.alloc(32, 7).toString('base64')).replace(/<[^>]+>/g, 'placeholder'),
    ]),
  );
  filled.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  const config = loadConfig(filled);
  assert.equal(config.isProduction, true);
  assert.equal(config.BACKEND_PORT, 4100);
  assert.equal(config.CLIENT_IP_HEADER, 'x-real-ip');
  assert.deepEqual(config.HEALTHCHECK_HOSTS, ['healthcheck.railway.app']);
  assert.equal(config.MONGODB_URI, filled.MONGODB_ATLAS_URI);
  assert.equal(config.SIMULATION_ENABLED, false);
  assert.equal(config.SESSION_LIMIT, 5);
  // Final audit P1-1 and P1-2: the push gate stays on (the template never lifts it) and manual notices stay off.
  assert.equal(Object.hasOwn(api, 'PUSH_REQUIRED'), false);
  assert.equal(config.PUSH_REQUIRED, true);
  assert.equal(config.NOTICES_ENABLED, false);
  assert.equal(loadConfig({ ...filled, NOTICES_ENABLED: '' }).NOTICES_ENABLED, false);
  for (const role of ['super_admin', 'transport_admin', 'transport_staff'])
    assert.ok(config.MFA_REQUIRED_ROLES.includes(role), role);
  // Every address of another service is a Railway private name.
  for (const name of ['REDIS_URL', 'AI_SERVICE_URL', 'OSRM_URL']) assert.match(api[name], /\.railway\.internal:\d+$/, name);
});

test('the template holds no secret: every secret is empty or a placeholder', () => {
  const secret = /(SECRET|PASSWORD|KEY|TOKEN|_URI|_URL|JSON)$/;
  for (const [service, settings] of Object.entries(templateSections()))
    for (const [name, value] of Object.entries(settings)) {
      if (!secret.test(name)) continue;
      const credentials = /:\/\/[^/@]*:([^@]*)@/.exec(value)?.[1];
      if (credentials !== undefined) assert.match(credentials, /^<[a-z-]+>$/, `${service} ${name}: password in the address`);
      else if (!/_(URI|URL)$/.test(name)) assert.match(value, /^(|<[a-z0-9-]+>)$/, `${service} ${name}`);
    }
});

test('the services agree on their private names and ports', () => {
  const { api, web, ai, osrm, redis } = templateSections();
  assert.equal(web.API_UPSTREAM, `api.railway.internal:${api.PORT}`);
  assert.equal(new URL(api.AI_SERVICE_URL).port, ai.PORT);
  assert.equal(new URL(api.OSRM_URL).port, osrm.PORT);
  assert.equal(new URL(api.REDIS_URL).port, redis.PORT);
});

test('every base image is pinned by digest, and no image runs as root', () => {
  for (const file of dockerfiles) {
    const text = read(file);
    for (const [, image] of text.matchAll(/^FROM\s+(\S+)/gm))
      if (!/^\$\{|^[a-z]+$/.test(image)) assert.match(image, /@sha256:[0-9a-f]{64}$/, `${file}: ${image}`);
    const users = [...text.matchAll(/^USER\s+(\S+)/gm)].map((match) => match[1]);
    assert.ok(users.length > 0 && !['root', '0'].includes(users.at(-1)), `${file} must end as an ordinary user`);
  }
});

test('every file an image copies is in the repository and in the build context', () => {
  for (const file of dockerfiles)
    for (const [, args] of read(file).matchAll(/^COPY\s+(?!--from)(.+)$/gm)) {
      const parts = args.split(/\s+/).filter((part) => !part.startsWith('--'));
      for (const source of parts.slice(0, -1)) {
        assert.ok(existsSync(new URL(source, root)), `${file}: ${source} does not exist`);
        assert.equal(dockerIgnored(source.replace(/\/$/, '')), false, `${file}: ${source} is left out by .dockerignore`);
      }
    }
});

test('the build context leaves out secrets, local data and tools', () => {
  for (const file of [
    '.env',
    'backend/.env',
    'deploy/.env.production',
    '.data/backups/x',
    '.tools/uv/uv.exe',
    '.claude/settings.local.json',
    '.git/config',
    'ai-ml/datasets/a.csv',
    'ai-ml/.venv/lib/x',
    'ai-ml/artifacts/eta-lgbm-weather-1.0.0/model.txt',
    'node_modules/x/index.js',
    'frontend/node_modules/x/index.js',
    'docs/18-deployment-plan.md',
    'driver-app/android/app/release.keystore',
    'ai-ml/api/__pycache__/main.cpython-313.pyc',
  ])
    assert.equal(dockerIgnored(file), true, file);
  for (const file of ['backend/src/server.js', 'ai-ml/artifacts/eta-lgbm-1.0.0/model.txt', 'deploy/osrm/coimbatore.osm.pbf'])
    assert.equal(dockerIgnored(file), false, file);
});

test('the backup job may write where the MongoDB tools keep their login file', () => {
  // scripts/lib/mongo-tools.mjs writes a short-lived login file to <root>/.data before every mongodump/mongorestore.
  assert.match(read('scripts/lib/mongo-tools.mjs'), /fromRoot\('\.data', `tools-/);
  const backup = read('deploy/backup/Dockerfile');
  const user = backup.match(/^USER\s+(\S+)/m)?.[1];
  assert.match(backup, /^WORKDIR \/app$/m);
  assert.match(backup, new RegExp(`install -d -o ${user} -g ${user} -m 0700 /app/\\.data`));
  assert.ok(backup.indexOf('/app/.data') < backup.indexOf(`USER ${user}`), 'the folder is made before the user changes');
});

test('Railway checks the addresses that answer without a login, one replica each', () => {
  const healthPaths = [...railway.matchAll(/healthcheckPath: '([^']+)'/g)].map((match) => match[1]);
  assert.ok(HEALTH_PATHS.includes('/api/v1/health/ready') && healthPaths.includes('/api/v1/health/ready'));
  assert.ok(healthPaths.includes('/livez') && read('ai-ml/api/main.py').includes('LIVENESS_PATH = "/livez"'));
  assert.ok(healthPaths.includes('/healthz') && read('deploy/web/Caddyfile').includes('handle /healthz'));
  const { cities } = JSON.parse(read('config/cities.json'));
  assert.ok(healthPaths.includes(`/nearest/v1/driving/${cities.coimbatore.center.join(',')}`));
  for (const [, path] of railway.matchAll(/dockerfile\('([^']+)'/g)) assert.ok(dockerfiles.includes(path), path);
  assert.equal(new Set([...railway.matchAll(/dockerfile\('([^']+)'/g)].map((match) => match[1])).size, dockerfiles.length);
  for (const [, count] of railway.matchAll(/replicas: \{ \[SINGAPORE\]: (\d+) \}/g)) assert.equal(count, '1');
  assert.match(railway, /variables: \{ managed: false \}/);
  assert.match(railway, /branch: 'production'/);
});

test('Redis allows every command the backend cache sends', () => {
  const allowed = /^user default .*$/m.exec(read('deploy/redis/start.sh'))[0];
  const used = new Set([...read('backend/src/services/cache.js').matchAll(/client\.(\w+)\(/g)].map((match) => match[1]));
  for (const local of ['on', 'connect', 'close', 'destroy']) used.delete(local);
  if (used.has('multi')) used.add('exec');
  for (const command of used) assert.match(allowed, new RegExp(`\\+${command.toLowerCase()}\\b`), command);
});

test('the map in the image is the one development uses', () => {
  const dockerfile = read('deploy/osrm/Dockerfile');
  const sha = /MAP_SHA256=([0-9a-f]{64})/.exec(dockerfile)[1];
  assert.ok(read('deploy/osrm/SOURCE.md').includes(sha));
  assert.match(dockerfile, /--algorithm mld/);
  assert.match(read('scripts/lib/service-list.mjs'), /'--max-table-size', '400'/);
  assert.match(dockerfile, /--max-table-size 400/);
});

test('the model in the image matches its checksums byte for byte (no line ending conversion)', () => {
  const folder = 'ai-ml/artifacts/eta-lgbm-1.0.0/';
  const meta = JSON.parse(read(`${folder}metadata.json`));
  const sha = (file) =>
    createHash('sha256')
      .update(readFileSync(new URL(`${folder}${file}`, root)))
      .digest('hex');
  assert.equal(sha('model.txt'), meta.modelSha256);
  assert.equal(sha('history.json'), meta.historySha256);
  assert.match(read('.gitattributes'), /^ai-ml\/artifacts\/\*\* -text$/m);
});

test('the api settings of this branch reach the backend as intended (DR-40, monitoring, simulated alerts)', () => {
  const { api } = templateSections();
  for (const name of [
    'HEALTH_READY_AFTER_FIRST_SUCCESS',
    'MEMORY_LIMIT_MB',
    'WEB_HEALTH_URL',
    'SIMULATION_PHONE_ALERTS',
    'ALERT_COOLDOWN_MINUTES',
  ])
    assert.ok(Object.hasOwn(api, name), `${name} is in the api section`);
  assert.equal(api.SIMULATION_PHONE_ALERTS, 'false');
  assert.equal(api.HEALTH_READY_AFTER_FIRST_SUCCESS, 'true');
  assert.match(api.WEB_HEALTH_URL, /^http:\/\/web\.railway\.internal:8080\/healthz$/);
  // The memory alert's limit is the api's limit in railway.ts.
  const apiBlock = railway.slice(railway.indexOf("service('api'"), railway.indexOf("service('ai'"));
  assert.match(apiBlock, new RegExp(`memoryBytes: ${Number(api.MEMORY_LIMIT_MB)} \\* MB`));
});

test("CI starts on the owner's branches without main, and no workflow can deploy or write (DR-39)", () => {
  for (const file of ['ci.yml', 'containers.yml']) {
    const text = read(`.github/workflows/${file}`);
    assert.match(text, /branches: \[main, production, 'ci\/\*\*', 'enhance\/\*\*', 'integration\/\*\*'\]/, file);
  }
  for (const file of readdirSync(new URL('.github/workflows/', root))) {
    const text = read(`.github/workflows/${file}`);
    assert.match(text, /permissions:\s*\n\s*contents: read/, `${file} reads only`);
    for (const [, action] of text.matchAll(/uses: ([^\s#]+)/g))
      assert.match(action, /@[0-9a-f]{40}$/, `${file}: ${action} pinned by commit`);
    assert.doesNotMatch(text, /railway (up|deploy)|git push/, `${file} cannot deploy`);
  }
  assert.match(read('.github/workflows/uptime.yml'), /if: \$\{\{ vars\.ZOOP_SITE_URL != '' \}\}/);
  assert.match(railway, /const REPOSITORY = 'kiranraaj1718\/ZOOP';/);
});

test('the container test covers non-root users, outages without restarts, a crash, resources and log privacy', () => {
  const script = read('deploy/test/containers.sh');
  for (const part of ['id -u', 'RestartCount', 'kill -s KILL', 'docker stats', 'check-log-privacy.mjs', 'google-services.json'])
    assert.ok(script.includes(part), part);
  assert.ok(script.includes('for pair in mongo:database redis:cache ai:ai osrm:routing; do'), 'an outage of each dependency');
});

test('DR-47: the backup cron line, both services and the backup image follow one schedule, twice a day', () => {
  const { api, backup } = templateSections();
  const times = parseBackupTimes(DEFAULT_BACKUP_TIMES_UTC);
  assert.equal(times.length, 2);
  assert.equal(api.BACKUP_TIMES_UTC, DEFAULT_BACKUP_TIMES_UTC);
  assert.equal(backup.BACKUP_TIMES_UTC, DEFAULT_BACKUP_TIMES_UTC);
  const backupBlock = railway.slice(railway.indexOf("service('backup'"));
  assert.equal(/cronSchedule: '([^']+)'/.exec(backupBlock)?.[1], cronFor(times));
  assert.match(backupBlock, /restartPolicyType: 'NEVER'/);
  assert.ok(backupBlock.includes("'shared/backup-schedule.js'"), 'a schedule change rebuilds the backup image');
  const dockerfile = read('deploy/backup/Dockerfile');
  assert.match(dockerfile, /^COPY shared\/backup-schedule\.js shared\/backup-schedule\.js$/m);
  assert.ok(!dockerIgnored('shared/backup-schedule.js'), 'the schedule is in the build context');
  // The job never runs without encryption, and the api accepts the template's value.
  assert.match(backup.BACKUP_ENCRYPTION_KEY, /<generate>/);
  assert.equal(backup.BACKUP_ATTEMPTS, '2');
});
