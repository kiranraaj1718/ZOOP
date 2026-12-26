# Deploying Bell on Railway

This folder holds everything Bell needs to run on Railway: one Docker image per service, the settings template and
the container integration test. Railway's project layout is in [`.railway/railway.ts`](../.railway/railway.ts). The
step-by-step procedure with approvals, rollback and smoke tests is in
[docs/review/deployment-runbook.md](../docs/review/deployment-runbook.md).

Nothing here deploys anything by itself. Railway builds and deploys only commits of the branch `production`, and
only after the GitHub checks pass on that commit. The owner moves `production` by hand after approval.

## Services

Six services in Railway's Singapore region (`asia-southeast1-eqsg3a`; Railway has no region in India). Only `web`
has a public address. The others are reached on Railway's private network by their names.

| Service  | Image                      | Listens on        | Railway health check                  | Notes                                                                                                                                                                              |
| -------- | -------------------------- | ----------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`    | `deploy/web/Dockerfile`    | `$PORT` (8080)    | `/healthz` (answered by Caddy)        | Caddy 2.11.9 serves the built app with the shared security headers and forwards `/api/*` and `/socket.io/*` to `api`                                                               |
| `api`    | `deploy/api/Dockerfile`    | `::` port 4100    | `/api/v1/health/ready`                | Node.js 26 backend. One replica. Static outbound IPs (Atlas allows only those)                                                                                                     |
| `ai`     | `deploy/ai/Dockerfile`     | `::` port 8000    | `/livez` (no key needed)              | FastAPI, OR-Tools, LightGBM, one worker; the registered model `eta-lgbm-1.0.0` is in the image                                                                                     |
| `osrm`   | `deploy/osrm/Dockerfile`   | `::` port 5000    | `/nearest/v1/driving/76.9558,11.0168` | OSRM 26.10.0 with the Coimbatore road network built into the image (no volume)                                                                                                     |
| `redis`  | `deploy/redis/Dockerfile`  | `*` and `::` 6379 | none (the api's readiness reports it) | Redis 8.12.2, memory only, password, only the commands the backend uses                                                                                                            |
| `backup` | `deploy/backup/Dockerfile` | nothing           | none (cron)                           | Twice a day, 05:00 and 17:00 UTC (10:30 and 22:30 in India; `BACKUP_TIMES_UTC`, DR-47): encrypted backup to Cloudflare R2, retried once, weekly restore check. Static outbound IPs |

MongoDB stays on the existing Atlas cluster, outside Railway.

Every base image is pinned to a version and a digest. Every image runs as an ordinary user, never as root.

### How a request travels

```text
browser ──HTTPS──▶ Railway edge ──HTTP──▶ web (Caddy) ──private network──▶ api ──▶ ai, osrm, redis
                                                                           └──TLS──▶ MongoDB Atlas (static IPs)
```

- Railway's edge ends HTTPS. Caddy runs with automatic HTTPS off and sends `Strict-Transport-Security`.
- Caddy passes `Host`, `Origin` and `X-Real-IP` unchanged. The api compares `Host` and `Origin` with `CORS_ORIGINS`
  and takes the visitor's address only from `X-Real-IP` (`CLIENT_IP_HEADER=x-real-ip`); a forged `X-Forwarded-For`
  counts for nothing. Whether Railway's edge replaces a visitor's own `X-Real-IP` can only be seen on the deployed
  site: `npm run check-client-address -- --url https://<web address>` must print PASS (DR-12).
- Railway's health checker calls each service directly, with `Host: healthcheck.railway.app`. The api accepts that
  host only for `GET`/`HEAD` of `/api/v1/health` and `/api/v1/health/ready`, without an `Origin`
  (`HEALTHCHECK_HOSTS`); every other address still refuses it (DR-01).
- The api is ready only when its database is reachable and prepared. A deployment that cannot reach a prepared
  database never goes live, and the previous one keeps running. The cache, routing and AI are optional: without
  them the api reports `degraded` and keeps working.

## Files

| File                                | Purpose                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `../.dockerignore`                  | Allow-list of the build context: only what an image copies. Secrets, `.data`, `.tools`, datasets never go in |
| `web/Caddyfile`                     | Caddy settings; the content security policy is `shared/csp.js` `APP_POLICY` (kept equal by a test)           |
| `osrm/coimbatore.osm.pbf`           | The Coimbatore road map, 2 MB, identical to the one development uses ([SOURCE.md](osrm/SOURCE.md))           |
| `redis/start.sh`                    | Writes the Redis settings from `REDIS_PASSWORD` and starts Redis                                             |
| `production.env.example`            | Every setting of every service, without a single secret                                                      |
| `compose.yml`, `test/containers.sh` | The container integration test (CI only; not for production)                                                 |

## Settings

Copy each section of [`production.env.example`](production.env.example) into that service's Variables tab in Railway.
The file holds placeholders only. Generate each secret on the owner's computer, paste it into Railway, and keep it
in the password manager. Never put a value into Git, a ticket or a chat.

`.railway/railway.ts` does not manage variables (`variables: { managed: false }`), so `railway config apply` never
creates, changes or removes one.

## Railway set-up (owner, after approval)

1. Railway Pro plan; a usage alert and a hard limit in Billing (for example USD 30 and USD 50).
2. `.railway/railway.ts` names the private repository `kiranraaj1718/ZOOP` (see GitHub below). Check it, then:

   ```sh
   cd .railway
   npm ci
   railway login
   railway link            # the empty Bell project, environment production
   railway config plan     # check: six services, Singapore, branch production, health paths as above
   railway config apply
   ```

   The Railway CLI must be 5.42.1 or newer. If the IaC engine is not available, create the same six services in the
   dashboard with the values of `railway.ts`: service source the repository, branch `production`, "Wait for CI",
   Dockerfile path, health check path, restart policy, replicas 1, region Singapore, cron for `backup`.

3. In the dashboard, for each service:
   - `web`: Settings → Networking → Generate Domain (or a custom domain), target port 8080.
   - `api` and `backup`: Settings → Networking → Static Outbound IPs on. Allow every address shown in Atlas as a
     `/32` entry (Atlas → Network Access).
   - all: Serverless (sleeping) off, no public domain except `web`.
   - `api`, `web`, `ai`: `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15` is set by `railway.ts` (`drainingSeconds`).
4. Variables from `production.env.example`.
5. Prepare the database from the developer computer (runbook section 3), then deploy by moving `production`.

## Behaviour on Railway

- **Ports and addresses:** every service listens on `::`, which on Linux also accepts IPv4, so it works on old
  (IPv6 only) and new (dual-stack) private networks. The api takes its port from `PORT` (4100, fixed so that
  `API_UPSTREAM` stays right); an explicit `BACKEND_PORT` still wins on a development computer.
- **Start-up checks:** the api refuses to start with incomplete production settings (TLS to the database, the second
  factor key, the client address header, a strong password hash cost) and stops at once with a database user that
  has administrative roles. Error messages name the setting, never its value.
- **Stop and restart:** on SIGTERM the api finishes its workers and connections within 10 s, uvicorn and Caddy within
  10 s; Railway waits 15 s (`drainingSeconds`) before it kills a container. Restart policy Always on every
  long-running service, Never on the cron job (a failed run is recorded, alerted in the app, and retried the next
  day).
- **One replica:** the api keeps login limits, live connections and its workers in memory (DR-19). Do not scale it.
- **Memory and CPU limits** in `railway.ts` (`limitOverride`) cap each service at 1 vCPU and 0.25 to 2 GB, so a fault
  cannot run up the bill. Railway charges what is used, not the limit.
- **Disk:** no service keeps anything on its disk. The backup job's local copy goes to `/tmp` and is emptied after the
  run; the off-site copy in R2 is the backup.
- **Simulation (demo) mode** needs the generated `data/demo/<city>` files, which are not in Git and not in the image.
  Production runs with `SIMULATION_ENABLED=false`. Retraining the ETA model is not offered in production: the
  training data is not in the image (DR-16).

## GitHub

Railway deploys from GitHub. The repository is a **private repository under the owner's personal GitHub account**,
never a work account, organisation or credentials. The owner creates it and pushes by hand; no window adds a
remote, changes a credential or pushes. The exact commands are in
[docs/review/deployment-guide.md, section 4](../docs/review/deployment-guide.md#4-github-private-repository-under-the-personal-account-and-the-manual-push).
In short:

1. Freeze both windows once `integration/bell-final` holds the verified integration; `main` stays at `398a941`.
2. Make a publishing copy of `integration/bell-final` and `main` with no remote back to this repository, tag
   `baseline-2026-12-23` at `398a941` (no tag exists yet), and, if chosen, rewrite the commit identity: every commit
   today names the work account, from this repository's own `.git/config`.
3. Check the identity, the model and map checksums, then set `REPOSITORY` in `.railway/railway.ts`.
4. `git remote add origin https://<username>@github.com/<username>/bell.git`, then push `main`,
   `integration/bell-final` and the tag, and open a pull request into `main` without merging it: the workflows run
   on it. Never `--force`; no other branch.
5. Branch protection and rulesets on a private repository need **GitHub Pro**; with Pro, protect `main` (pull
   request with 0 approvals, the checks `javascript`, `python`, `secrets` and `images`, no force push) and
   `production` (the same checks, no force push).
6. Install Railway's GitHub app with access to this one repository only.

From the push on, the GitHub repository is the source of truth: new work starts from a clone of it. Deploy by moving
`production` to an approved `main` commit (`git push origin main:production`). Dependabot proposes updates weekly
as pull requests; none merges or deploys by itself.

## Continuous integration

- `.github/workflows/ci.yml`: lint, all unit and integration tests, the npm and Python package audits, and a secret
  scan of every commit (gitleaks; the few made-up test values it allows are listed one by one in `.gitleaks.toml`).
- `.github/workflows/containers.yml`: builds the six images, runs `deploy/test/containers.sh` (production mode, TLS
  to MongoDB, a readWrite-only user, health checks, headers, WebSocket through Caddy, private names, graceful stop,
  restart, one backup run with its restore check) and scans the images with Trivy. Nothing is pushed or deployed.
- Third-party actions and images are pinned by commit or digest. No workflow can deploy.

## Integration

`integration/bell-final` merged this branch's first commit `290378e` (merge `e7ea853`), keeping this branch's
`HEALTHCHECK_HOSTS` check and letting the configured health checker read readiness (DR-21). The commits of
25 December evening merge into it without a conflict (trial merge on `88a3169`: lint, script and backend unit tests
green); see [docs/review/deployment-guide.md](../docs/review/deployment-guide.md#1-where-things-stand).
