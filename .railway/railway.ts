/**
 * Bell on Railway (deploy/README.md): six services in Singapore. Applied by hand only, never by CI:
 *
 *   cd .railway && npm ci && railway link && railway config plan     (check the plan)
 *   railway config apply
 *
 * - Variables are NOT managed here (variables.managed = false): they are set in the Railway dashboard from
 *   deploy/production.env.example, so no secret is ever in Git, and an apply never changes or removes one.
 * - Dashboard-only settings: static outbound IPs (api, backup), the public domain of web, Serverless off.
 * - Deployments come only from the branch `production`, which the owner moves after approval
 *   (git push origin main:production). Nothing deploys from main or from a pull request.
 * - One replica each: the api keeps login limits, Socket.IO and its workers in memory.
 */
import { defineRailway, github, project, service } from 'railway/iac';

/** The owner's private GitHub repository (deploy/README.md, "GitHub"). Check with "railway config plan". */
const REPOSITORY = 'kiranraaj1718/ZOOP';
/** Railway's Singapore region (docs.railway.com/reference/deployment-regions); there is no region in India. */
const SINGAPORE = 'asia-southeast1-eqsg3a';
const MB = 1024 * 1024;

/** The repository root is the build context of every image; a Dockerfile in deploy/ chooses what goes in. */
const source = github(REPOSITORY, { branch: 'production', checkSuites: true });
const dockerfile = (path: string, watchPatterns: string[]) => ({
  builder: 'DOCKERFILE' as const,
  dockerfilePath: path,
  watchPatterns: [path, ...watchPatterns],
});

export default defineRailway(() => {
  const web = service('web', {
    source,
    build: dockerfile('deploy/web/Dockerfile', ['deploy/web/**', 'frontend/**', 'shared/**', 'package-lock.json']),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      healthcheckPath: '/healthz',
      healthcheckTimeout: 60,
      restartPolicyType: 'ALWAYS',
      sleepApplication: false,
      drainingSeconds: 15,
      limitOverride: { containers: { cpu: 1, memoryBytes: 256 * MB } },
    },
  });

  const api = service('api', {
    source,
    build: dockerfile('deploy/api/Dockerfile', [
      'backend/src/**',
      'backend/package.json',
      'shared/**',
      'config/cities.json',
      'package-lock.json',
    ]),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      // Ready only with a prepared database: a deployment against a broken database never replaces a working one.
      // Railway's checker sends Host healthcheck.railway.app, allowed by HEALTHCHECK_HOSTS for this path only (DR-01).
      healthcheckPath: '/api/v1/health/ready',
      healthcheckTimeout: 120,
      restartPolicyType: 'ALWAYS',
      sleepApplication: false,
      // The backend stops its workers and connections within 10 s of SIGTERM (backend/src/server.js).
      drainingSeconds: 15,
      overlapSeconds: 0,
      limitOverride: { containers: { cpu: 1, memoryBytes: 1024 * MB } },
    },
  });

  const ai = service('ai', {
    source,
    build: dockerfile('deploy/ai/Dockerfile', [
      'ai-ml/api/**',
      'ai-ml/optimization/**',
      'ai-ml/prediction/**',
      'ai-ml/preprocessing/**',
      'ai-ml/artifacts/eta-lgbm-1.0.0/**',
      'ai-ml/pyproject.toml',
      'ai-ml/uv.lock',
    ]),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      healthcheckPath: '/livez',
      healthcheckTimeout: 120,
      restartPolicyType: 'ALWAYS',
      sleepApplication: false,
      drainingSeconds: 15,
      limitOverride: { containers: { cpu: 1, memoryBytes: 2048 * MB } },
    },
  });

  const osrm = service('osrm', {
    source,
    build: dockerfile('deploy/osrm/Dockerfile', ['deploy/osrm/**']),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      healthcheckPath: '/nearest/v1/driving/76.9558,11.0168',
      healthcheckTimeout: 120,
      restartPolicyType: 'ALWAYS',
      sleepApplication: false,
      limitOverride: { containers: { cpu: 1, memoryBytes: 1024 * MB } },
    },
  });

  const redis = service('redis', {
    source,
    build: dockerfile('deploy/redis/Dockerfile', ['deploy/redis/**']),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      // No HTTP: Railway checks only that it runs. The api's readiness reports the cache.
      restartPolicyType: 'ALWAYS',
      sleepApplication: false,
      limitOverride: { containers: { cpu: 1, memoryBytes: 256 * MB } },
    },
  });

  const backup = service('backup', {
    source,
    build: dockerfile('deploy/backup/Dockerfile', [
      'scripts/backup-job.mjs',
      'scripts/backup.mjs',
      'scripts/restore-check.mjs',
      'scripts/lib/**',
      'shared/backup-schedule.js',
      'config/tools.json',
      'package-lock.json',
    ]),
    replicas: { [SINGAPORE]: 1 },
    deploy: {
      // DR-47: twice a day, 10:30 and 22:30 in India (cron runs in UTC), after the morning and the evening trips.
      // Must match BACKUP_TIMES_UTC (05:00,17:00) of the api and backup services; deploy.test.mjs checks the default.
      // The job exits when done; a failed or missing run is recorded and alerted in the app.
      cronSchedule: '0 5,17 * * *',
      restartPolicyType: 'NEVER',
      limitOverride: { containers: { cpu: 1, memoryBytes: 1024 * MB } },
    },
  });

  return project('bell', {
    resources: [web, api, ai, osrm, redis, backup],
    variables: { managed: false },
  });
});
