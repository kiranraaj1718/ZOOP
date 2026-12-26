# Independent deployment readiness and security review

Prepared 25 December 2026 on branch `review/deployment-readiness`. **Review and documentation only.** No
application code, database, Atlas setting, Railway project or other branch was changed. Nothing was pushed,
merged, deployed or bought. No live student data was opened. Nothing here is real-world evidence: every finding
comes from reading the code and documents and from the official provider documentation named in section 9.

Companion documents:

- [Defect register](defect-register.md): every finding with its severity, files, evidence, impact and correction.
- [Deployment runbook and checklists](deployment-runbook.md): step-by-step deployment, migration, backup check,
  rollback, smoke tests, Android device checklist and supervised bus pilot checklist.

## 1. What was reviewed

| Item | Value |
| --- | --- |
| Baseline commit | `9c529930cff4a8dcb1ca4351a1cb304936665975` (`enhance/safety-security`, 25 Dec 2026 17:45 +0530, "Record the final local regression, the branch integration plan and the final development report") |
| Review worktree | `.claude/worktrees/review`, branch `review/deployment-readiness`, created from the baseline |
| Left untouched | `main` at `398a941`, `enhance/pilot-readiness` at `cf6e3bc`, `enhance/safety-security` at `9c52993`, `integration/bell-final` at `f3fb85c` and its worktree `.claude/worktrees/safety`, `phase-10-13`, and all databases and running services |
| Integration branch delta | `integration/bell-final` (`f3fb85c`) differs from the baseline only by the merge of `cf6e3bc`: a refactor of `familyService.js` (parallel reads of a parent's own children, no change to access rules), test clean-up and documents. Every finding below applies to it too |
| Not reviewed | The **uncommitted** changes in the integration worktree (`backend/src/config/permissions.js`, `backend/src/validators/accountSchemas.js`, two new `scripts/lib/wrap-*.cjs`). Review them before they are deployed |

Read in full or in part: README; docs 02, 18, 21, 23, 25, 27 and 28; OpenSpec task lists of all 10 changes; the
backend's settings, application set-up, server start, access middleware, rate limits, sockets, authentication,
second factor, password recovery, trip closure, safety routing, health checks, logger, CSV export and database
connection; the AI service entry point and settings; the frontend build set-up and security policy; the Android
shell (Capacitor configuration, manifest, network security configuration, Gradle); the backup job; CI; `.gitignore`;
and the full Git history of every branch, searched for secrets.

## 2. Verdict

**Not deployable to Railway today.** The application code is in good shape for a supervised pilot. But no
deployment files exist, and several things block a Railway deployment as currently planned:

1. **Railway's health checks would be refused.** Railway sends them with the host name `healthcheck.railway.app`.
   The backend's host check (`ownClientsOnly`) refuses any host that is not in `CORS_ORIGINS`, so the deployment
   would never become active. ([DR-01](defect-register.md#dr-01))
2. **There are no Dockerfiles, service definitions or `.dockerignore`.** Railway's `railway.json`/`railway.toml` is
   now deprecated: existing files keep working only for legacy services until 2027-01-01. ([DR-02](defect-register.md#dr-02))
3. **Nothing serves the web pages.** docs/18 section 9 assumes the backend also serves `frontend/dist`, but it does
   not. ([DR-03](defect-register.md#dr-03))
4. **The services would be unreachable on Railway.** The backend and AI service listen on `127.0.0.1` by default,
   and `npm start -w backend` needs a `.env` file. ([DR-04](defect-register.md#dr-04))
5. **There is no Git remote,** so Railway cannot deploy from GitHub yet. ([DR-24](defect-register.md#dr-24))

Each of these is a day's work or less. Items 2 to 5 need only configuration and new deployment files. Item 1 needs
a three-line code change, or a health-command workaround that needs no code change.

**Owner actions needed now (could not be checked, because this review may not open Atlas):**

- **Check whether the temporary `0.0.0.0/0` entry is still in Atlas Network Access.** docs/18 section 8 still lists
  its removal as open. If it is there, the cluster accepts connections from anywhere, protected only by the password
  and TLS. ([DR-07](defect-register.md#dr-07))
- Decide whether more than one school, each with its own office staff, will share this deployment. If so, office
  users can read the children of every school in the city. ([DR-09](defect-register.md#dr-09))

### Can the 26 December target be met?

The **technical preparation** can be ready by 26 December: deployment files, the health-check fix, a staging
deployment on Railway and the smoke tests. That assumes the owner approves the code change, creates the GitHub
repository and Railway Pro account, and checks Atlas.

A **pilot with real children** should not start on 26 December. Several things only the real world can show are
still open: background GPS on drivers' phones (D1–D14), push alerts to parents (no client registration exists), the
client-address check on Railway, latency from Singapore to Atlas, and a Tamil review by a native speaker.

## 3. Findings summary

| Severity | Count | Items |
| --- | --- | --- |
| Critical | 3 | DR-01 health checks refused · DR-02 no deployment files · DR-03 no static web serving |
| High | 7 | DR-04 bind address and start command · DR-07 Atlas `0.0.0.0/0` (to check) · DR-08 push not deliverable · DR-09 school isolation is city-wide · DR-10 real-phone GPS unverified · DR-11 Android release config · DR-24 no Git remote |
| Medium | 12 | DR-05, DR-06, DR-12 to DR-17, DR-25, DR-26, DR-30, DR-31 |
| Low | 8 | DR-18 to DR-23, DR-28, DR-29 |
| Info | 1 | DR-27 uncommitted integration changes not reviewed |

### Strengths verified in code (keep them)

- **Sessions.** Refresh tokens rotate on use and are signed. A reused token ends the session (`authService.js`
  356-404). Account, role and session are re-read on every request and every socket handshake (`loadActor`). Office
  sessions are shorter (2 h idle, 12 h maximum). The refresh cookie is `HttpOnly`, `SameSite=Strict`, `Secure` in
  production and limited to `/api/v1/auth`.
- **Brute-force protection.** Login, second-factor, set-up, recovery and link attempts are counted in MongoDB, so a
  restart does not reset them. An attempt is counted before the check (`attemptLimiter.js`). Passwords use bcrypt
  (cost ≥ 12 in production), and unknown accounts take the same time (`secrets.js`). New passwords need at least 12
  characters and at least 5 different ones.
- **Second factor.** TOTP with replay protection (`mfa.lastStep`) and AES-256-GCM sealed secrets. Recovery codes are
  stored only as hashes and used once, atomically. Super Admin must use it in production. Turning it off is refused
  for required roles. Only another Super Admin can reset a Super Admin's factor.
- **Password recovery.** The same answer whatever the address, with the work done after the answer. Office accounts
  only, never Super Admin. 30-minute links. The token travels in the URL fragment, so it does not reach server logs.
- **Live tracking privacy.** Parents name a child, never a trip. The server works out the trip, re-checks ownership
  on every change and puts the parent into a reduced "leg" room (`sockets/family.js`). The child room carries no
  data: it only triggers a re-check. Office and driver rooms are checked against the database (`sockets/live.js`).
  Mock-location and source flags never reach families.
- **Trip closure.** Both closures need their own permission and a reason, and are audited. Children without a
  drop-off become urgent incidents, and open incidents stay open. "Trip completed" goes only to families whose child
  was accounted for. Notifications can be held back **only in the simulation database**: real trips always alert
  (`tripService.js` 537-700).
- **Production start-up checks.** The backend refuses to start without TLS to the database, without the MFA key or a
  proxy rule, with an `http` public address, with an administrative database user, or with
  `TRUST_PROXY=true` (`env.js`, `database.js`).
- **Responses.** Only fields described in a schema are sent (`routes/index.js` `handle`). A strict CSP is set on API
  answers. The app's CSP allows scripts from its own origin only. CSV cells that look like formulas are neutralised
  (`utils/csv.js`). The logger redacts credentials, contact details and locations.
- **Dependencies.** `npm audit` (re-run in this review on the lockfile, all and production-only) found **0
  vulnerabilities**. Python has one documented LightGBM exception, with mitigations and a review date of 2027-01-31.
- **Repository hygiene.** No secret was found in any tracked file or in the full history of every branch. Only
  documented placeholders appear (the AWS example key in a test). `.env*`, demo credentials, model files, datasets,
  maps and `.data/` are ignored.

## 4. Recommended Railway architecture

**Recommendation: Railway Pro, Southeast Asia (Singapore) region, one project, six services, the existing Atlas
cluster.** Pro is needed only for static outbound IPs: Atlas should not accept connections from anywhere. Hobby has
no static IPs. Railway has no India region; Singapore is its only Asian region.

```mermaid
flowchart TB
  U[Browsers, Android driver app] -->|HTTPS, WebSocket| W[web: Caddy\nstatic frontend/dist + CSP\npublic domain]
  W -->|private network\n/api and /socket.io| A[api: Node 24 backend\n1 replica, no public domain]
  A -->|TLS, static outbound IPs| M[(MongoDB Atlas\nexisting cluster, Mumbai)]
  A -.->|optional cache| R[(redis: Redis 8\nno volume)]
  A -->|X-Internal-Key| P[ai: FastAPI + OR-Tools + LightGBM\n1 worker]
  A --> O[osrm: OSRM 26.10\nCoimbatore map built into the image]
  B[backup: cron 30 20 * * * UTC\nNode + MongoDB tools] -->|TLS, static outbound IPs| M
  B -->|S3 API, encrypted| R2[(Cloudflare R2 bucket\nlifecycle + bucket lock)]
  A -.->|optional| X[FCM, SMTP, SMS, Open-Meteo, Nominatim, TomTom]
```

| Service | Built from | Network | Health check | Notes |
| --- | --- | --- | --- | --- |
| `web` | Multi-stage: `node:24` runs `npm ci && npm run build -w frontend`, then `caddy:2` serves `dist` | **Only public service.** Railway domain, or a custom domain (recommended, see DR-31) | HTTP `/healthz`, answered by Caddy itself | The Caddyfile of docs/18 section 7, with `reverse_proxy api.railway.internal:4100` for `/api/*` and `/socket.io/*`. Caddy keeps the original `Host` and passes `X-Real-IP` through. Same CSP as `shared/csp.js`. Fixes DR-03 with no application code change |
| `api` | `node:24-slim`, `npm ci --omit=dev -w backend`, `CMD ["node","src/server.js"]` in `backend/` | Private only | HTTP `/api/v1/health` **after the DR-01 fix**; until then a health command that calls `http://127.0.0.1:4100/api/v1/health` (host `127.0.0.1` is allowed) | `BACKEND_HOST=::`, `BACKEND_PORT=4100`. **Replicas = 1** (DR-19). Restart policy Always. Serverless off. Static outbound IPs on |
| `ai` | `python:3.13-slim` + uv, `uv sync --frozen --no-dev --no-group maps`, model `eta-lgbm-1.0.0` included (DR-06) | Private only | **TCP** on 8000: `/health` needs the internal key (DR-05) | `uvicorn api.main:app --host :: --port 8000 --workers 1 --no-access-log --no-server-header`. Retraining disabled in production (DR-16) |
| `osrm` | Multi-stage: download the pinned extract (checksum), clip it to Coimbatore (`scripts/map/clip_city.py`, osmium), `osrm-extract`/`partition`/`customize` with OSRM 26.10.0, then the runtime image | Private only | TCP on 5001 | Map built into the image, so **no volume**: redeploys stay zero-downtime, and the Hobby/Pro volume limits do not matter. Rebuild only when `config/cities.json` or the OSRM files change (watch paths). `--ip 0.0.0.0` works in environments created after 16 Oct 2025; verify that OSRM accepts `::` before relying on it |
| `redis` | Official `redis:8` | Private only | TCP | `--requirepass`, `--maxmemory 128mb --maxmemory-policy allkeys-lru --save "" --appendonly no`, no volume. Optional: `REDIS_ENABLED=false` works (tested) |
| `backup` | `node:24-slim` + MongoDB Database Tools + `mongod` (for the temporary restore check) | No inbound | n/a (cron) | Cron `30 20 * * *` UTC (02:00 IST). Start `node scripts/backup-job.mjs`. Restart policy Never. Static outbound IPs on: **its addresses differ from `api`'s** and must also be allowed in Atlas |

Why this shape:

- **One public origin, as the app expects.** It uses relative `/api` and `/socket.io` URLs, a same-origin cookie and
  `connect-src 'self'`. No CORS or cookie change is needed.
- **The backend gets no public address at all.** Only Caddy is exposed, which shrinks the attack surface.
- **No volumes anywhere.** Railway does not allow replicas with volumes, and redeploys of services with a volume
  have downtime. The map and the model are built into images, and Redis keeps no data.
- **One backend replica.** Rate limits are kept in process memory, Socket.IO has no shared adapter, and the
  watchers, dispatcher and safety sweep run inside the backend. The dispatcher claims each notification atomically,
  so the brief overlap of old and new instances during a redeploy does not send alerts twice.

Alternative considered: a single Linux VPS (docs/18 sections 7–8, about USD 24 a month in Mumbai). It has a
dedicated fixed IP and is in the same region as Atlas. It is still technically simpler and closer to Atlas, but the
owner chose Railway (docs/18 section 9). Railway is acceptable with the corrections in this review.

## 5. Deployment configuration review

| Area | State at the baseline | Needed |
| --- | --- | --- |
| Dockerfiles, `.dockerignore`, Railway service definitions | None exist | Create per service (section 4). Use Railway's Infrastructure-as-Code or the dashboard: config-as-code files are deprecated, legacy services only until 2027-01-01. Exclude `docs/screenshots` (33 MB), `.data`, `.tools`, `node_modules`, `test-results` and `.claude` from build contexts |
| Build commands | `npm ci`, `npm run build -w frontend`, `uv sync --frozen` | Python: add `--no-dev --no-group maps`. `uv sync --frozen` alone installs pytest and osmium, because `default-groups` includes them (DR-18) |
| Start commands | `npm start -w backend` runs `node --env-file=../.env`, which fails when the file is missing | `node src/server.js`. Railway injects the variables (DR-04) |
| Networking | Defaults bind to `127.0.0.1` | `BACKEND_HOST=::`, uvicorn `--host ::`. Private DNS names `<service>.railway.internal` |
| Health checks | `/api/v1/health` (live) and `/health/ready` (dependencies). Both are refused for the Railway host. AI `/health` needs the key | DR-01 fix (or health command), TCP for `ai`, `osrm` and `redis`, Caddy `/healthz`. Railway keeps checking after go-live and restarts failing replicas. The default deploy timeout is 300 s |
| Restart policy | Not set | `api`, `ai`, `osrm`, `redis`, `web`: Always (Pro). `backup`: Never |
| Environment variables | `.env.example` complete. Production rules in `env.js` | See the runbook, step 4. `MONGODB_URI` must still be set to a placeholder when `MONGODB_TARGET=atlas` (DR-20) |
| Secrets | Only `.env` locally, never committed | Railway variables per service, sealed. Share `AI_INTERNAL_KEY` with Railway reference variables, not by copying. Each service sees only what it needs: the backup user only on `backup`, the R2 keys only on `backup`, the FCM key only on `api` |
| CORS | `CORS_ORIGINS` exact. The Host/Origin check uses the same list | `https://<public domain>` only. Not the `*.railway.internal` names |
| Trusted proxy | `CLIENT_IP_HEADER=x-real-ip` (Railway) or `TRUST_PROXY` | Keep `x-real-ip`. Run `npm run check-client-address -- --url https://<domain>` after deploying (DR-12) |
| TLS | Railway edge: TLS 1.2/1.3, Let's Encrypt. Atlas: `mongodb+srv` enforced in production | HSTS from Caddy (as in docs/18). `PUBLIC_APP_URL=https://…` |
| Database pool | Mongoose defaults (pool of up to 100 per connection), `serverSelectionTimeoutMS` 5000 | Fine for one replica within M0/Flex's 500 connections. Watch the Atlas connection chart during the capacity run |
| Production resources | Measured locally: backend up to 598 MB after the F-54 fix under the full capacity load | Start with: `api` 1 GB limit, `ai` 1 GB, `osrm` 512 MB, `redis` 256 MB, `web` 256 MB, `backup` 1 GB. Lower them after a week of metrics |
| Persistent storage | None needed with this architecture | Do not put volumes on `api` or `ai`. Retraining output would be lost (DR-16) |
| CI/CD | GitHub Actions: lint, unit tests, frontend build and backend tests with a throwaway MongoDB. On push to `main` and on PRs | Add `npm run audit:python`, a Docker build of each image, and branch protection on `main`. Railway deploys only from the approved branch, with the setting that waits for CI turned on (check its current name in the Railway dashboard) (DR-23) |
| WebSockets | Socket.IO over the same origin | Railway exempts WebSockets from its 5-minute idle and 15-minute duration limits. Plain HTTP connections idle for 60 s are closed, so keep Socket.IO's default ping (25 s) |

## 6. Security review summary

Details, evidence and corrections are in the [defect register](defect-register.md).

| Area | Assessment |
| --- | --- |
| Authentication and authorisation | Strong. Permissions are checked server-side on every route, from the database, with self-management and escalation rules (`accessService.js`). Weakness: MFA is mandatory only for Super Admin (DR-14) |
| School-level data isolation | **Weak by design.** Only incidents and alerts follow `schoolIds`. Every other office read is city-wide (DR-09) |
| Seven account types | Super Admin, Transport Admin, Transport Staff (grants), Driver (`own.trips`), Attendant (`own.attendance`, no GPS), Parent (`own.children`), Student (`own.transport`). Roles are stored in the database, so on Atlas the existing Transport Admin role lacks `trips.close_exception` until it is added (docs/27 section 3.2) |
| Two-factor authentication | Correct, with replay protection. Risk: before a Super Admin enrols, anyone with the password can enrol their own authenticator (DR-14) |
| Session security | Strong (section 3) |
| Password recovery | Strong. Super Admin has no email recovery, so keep two Super Admins (DR-14) |
| GPS location privacy | Strong in code. Retention is 30 days, and access is logged. Map tiles come from the public OSM server, which sees each viewer's IP address and the map area around their child's bus (DR-22) |
| Student safety alerts | Correct server-side routing. **Push cannot reach a closed app** (DR-08). Email and SMS are for office accounts only |
| Administrative trip closure | Strong (section 3) |
| Notification suppression | Limited to the simulation database. Real trips cannot be silenced |
| Backup encryption | AES-256-GCM before upload, signed manifest, read-back check, R2 bucket lock and least-privilege Atlas role. Not yet run against a real bucket or on Railway (DR-30) |
| Credential exposure | None found in code or history. Android signing keys and `.claude/settings.local.json` are not ignored yet (DR-11, DR-29) |
| API abuse and rate limiting | 600/min per IP or per user, plus counters in MongoDB for logins. Depends on the client address being right on Railway (DR-12). Anyone can lock a known office email out of login for 15 minutes (DR-28) |
| Android WebView and native bridge | Navigation is limited to one host, and the plugin's service is not exported. WebView debugging and app backup are off in release. But the tracked network security configuration allows cleartext in every build, the release build is unsigned, and the native bridge is open to every page of the site (protected by the CSP) (DR-11) |
| Dependency vulnerabilities | npm 0. Python: one reviewed LightGBM exception, due for review by 31 Jan 2027 |

## 7. GitHub readiness

| Check | Result |
| --- | --- |
| Remote and ownership | **No remote is configured** (`git remote -v` is empty). Create a **private** repository under an organisation the owner controls, and add the developer as a collaborator. Never use a personal account that may leave (DR-24) |
| Branch strategy | `main` (398a941) is the rollback baseline. `enhance/pilot-readiness` (frozen), `enhance/safety-security`, `integration/bell-final` (being integrated by the other session), `phase-10-13` and `draft/other-session-phases-10-13` are historical. Proposed: push `main` and the integration branch. Merge the integration branch into `main` by PR after approval. Tag `baseline-2026-12-23` at `398a941` (docs/27). Railway deploys `main` only |
| Ignore rules | Good for `.env*`, credentials, data, models and tools. Add `.claude/`, `*.jks`, `*.keystore`, `keystore.properties` and `google-services.json` (decide whether to commit that one: it contains no secret, but it is project-specific) (DR-11, DR-29) |
| Accidental secrets | None in tracked files or in the history of any branch (patterns: Atlas URIs with passwords, private keys, AWS/Google/GitHub tokens, service-account JSON). Before the first push, also run a dedicated scanner such as gitleaks over all refs |
| Generated and large files | Largest tracked files are screenshots (up to 1 MB each, 148 files, 33 MB in all). Acceptable. No binaries, maps or models are tracked |
| Deployment triggers | CI runs on push to `main` and on PRs. Railway auto-deploys from the connected branch: connect `main` only, with the wait-for-CI setting on |
| GitHub Actions | Works without secrets. Uses throwaway credentials, `permissions: contents: read` and concurrency cancellation. Actions are pinned by major version, not by commit SHA (DR-23) |
| Safe push and PR procedure | Runbook section 1 |

## 8. Cost estimate (monthly, USD; check prices on the day of purchase)

Railway charges a plan fee that counts towards usage: Hobby USD 5, Pro USD 20. Usage is billed per minute: RAM
USD 10 per GB-month, CPU USD 20 per vCPU-month, volumes USD 0.15 per GB-month, egress USD 0.05 per GB. The usage
below is the expected **average**, not the limit, for 20 buses and up to 1,000 parents. Traffic to Atlas counts as
egress.

| Item | Expected usage | Monthly |
| --- | --- | --- |
| `api` | 0.4–0.6 GB, 0.05–0.15 vCPU | 5–9 |
| `ai` | 0.3–0.4 GB, ~0.02 vCPU | 3–5 |
| `osrm` | 0.15–0.3 GB | 2–3 |
| `web` (Caddy) | 0.05 GB | 0.5–1 |
| `redis` | 0.05 GB | 0.5 |
| `backup` | 0.5 GB for about 10 minutes a day | < 0.1 |
| Egress | 10–30 GB (live updates, pages, Atlas writes) | 0.5–1.5 |
| **Railway usage** | | **about 12–20** |
| **Railway Pro bill** | Plan fee includes USD 20 of usage | **20** (up to about 30 under heavy use) |
| MongoDB Atlas M0 | 512 MB, 100 operations/s, no backups | 0 (see DR-15) |
| Atlas Flex (recommended before real use) | 5 GB, 100 ops/s included, scaling to 500 | 8–30 |
| Cloudflare R2 | About 200 MB (14 daily + 8 weekly backups) | 0 (free tier 10 GB-month; a payment method may be required) |
| Firebase Cloud Messaging | | 0 (no-cost product) |
| Custom domain | Optional but recommended for the Android app (DR-31) | about 1 (10–15 a year) |
| Email (SMTP) | Office alerts and recovery only | Usually 0 on a provider's free tier (not verified in this review) |
| SMS (optional) | SOS and unaccounted children only. Needs TRAI DLT registration in India | Provider quote needed (not verified) |
| Google Play (optional) | One-time 25 | — |
| **Total** | | **about 21–31 with Atlas M0; about 29–61 with Atlas Flex** |

Hobby would cost about USD 12–20 but has no static outbound IPs. Atlas would then have to accept `0.0.0.0/0`,
which this review does not recommend for children's data.

**Updated 25 December 2026 for `enhance/deployment-readiness`.** The estimate above still holds for the six
services as built. Two additions:

- **Upper bounds.** `.railway/railway.ts` caps every service at 1 vCPU and 0.25 to 2 GB of memory (5.5 GB in all).
  Railway bills use, not the cap: at the expected use the bill stays at the Pro fee of USD 20. Only a fault that kept
  every service at its cap for a whole month could reach about USD 55 (memory) plus USD 120 (CPU), so the hard usage
  limit in Railway billing (runbook section 2: alert at USD 30, hard limit at USD 50) is the real protection.
- **GitHub Actions minutes.** A private repository uses the plan's included minutes. The Containers workflow builds
  six images and runs the integration test, estimated at 20 to 30 minutes a run; CI about 10 minutes. Check the
  allowance of the organisation's GitHub plan before relying on it (not verified in this review).

**Updated 25 December 2026, evening** (the repository goes to the owner's personal GitHub account):

- **GitHub Free:** USD 12 of Actions compute a month for private repositories (about 2,000 Linux minutes) and 500 MB of
  artifact storage, but **no branch protection or rulesets for a private repository** (DR-35). **GitHub Pro** (about
  USD 4 a month; price from older pages, confirm on github.com/pricing) adds them and USD 18 of compute. A change runs
  CI (about 10 to 15 minutes, estimate) and Containers (about 20 to 30 minutes, estimate) on its pull request, on
  `main` and on `production`: about 100 minutes, so about 20 changes a month fit in the Free allowance.
- **Email:** Railway allows outgoing SMTP only on Pro (Railway staff answers on its community forum); the planned Pro
  plan covers it.
- **Totals:** about USD 20 to 31 a month with Atlas M0 and GitHub Free; 28 to 65 with Atlas Flex and GitHub Pro. The
  step-by-step plan with these figures is [deployment-guide.md, section 15](deployment-guide.md#15-monthly-cost-usd-check-prices-on-the-day-of-purchase).

## 9. Sources (official documentation, read 25 December 2026)

- Railway: [pricing plans](https://docs.railway.com/pricing/plans) · [static outbound IPs](https://docs.railway.com/reference/static-outbound-ips) ·
  [regions](https://docs.railway.com/reference/deployment-regions) · [health checks](https://docs.railway.com/deployments/healthchecks) ·
  [private networking](https://docs.railway.com/private-networking) · [public networking limits](https://docs.railway.com/networking/public-networking/specs-and-limits) ·
  [volumes](https://docs.railway.com/reference/volumes) · [cron jobs](https://docs.railway.com/reference/cron-jobs) ·
  [restart policy](https://docs.railway.com/deployments/restart-policy) · [serverless](https://docs.railway.com/reference/app-sleeping) ·
  [config as code (deprecated)](https://docs.railway.com/reference/config-as-code)
- MongoDB Atlas: [pricing](https://www.mongodb.com/pricing) · [Flex limitations](https://www.mongodb.com/docs/atlas/reference/flex-limitations/) ·
  [Flex costs](https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/) · [service limits](https://www.mongodb.com/docs/atlas/reference/atlas-limits/)
- Cloudflare: [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- Firebase: [pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- GitHub (read 25 December 2026, evening): [about protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) ·
  [available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) ·
  [GitHub's plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) ·
  [product usage included](https://docs.github.com/en/billing/reference/product-usage-included) ·
  [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- Railway community (not official documentation): [outbound SMTP on Pro](https://station.railway.com/questions/outbound-smtp-port-465-still-blocked-a-580551e5)

Railway facts, as read:

- **Static outbound IPs:** Pro plan only, IPv4 only, and "may be shared with other customers". They change if the
  service moves region.
- **Regions:** four: US West, US East, EU West, and Southeast Asia (Singapore). No India region.
- **Health checks:** come from host `healthcheck.railway.app`, continue after go-live, and time out after 300 s by
  default. Railway injects `PORT`.
- **Private networking:** listen on `::`. Environments created after 16 Oct 2025 also resolve IPv4.
- **Volumes:** one per service, no replicas with a volume, and brief downtime on redeploy.
- **Cron jobs:** at least 5 minutes apart, in UTC. The process must exit, and a run is skipped while the previous
  one is still running.
- **Restart policy:** Always is unavailable on Free and Trial.
- **Edge headers:** the edge sets `X-Real-IP`, `X-Forwarded-Proto` and `X-Forwarded-Host`. The documentation does
  not say whether a client's own `X-Real-IP` is replaced.
- **Config as code:** deprecated, with legacy files honoured until 2027-01-01.

Railway's community forum adds that static IPs come as a small load-balanced set. That is not in the official page:
use whatever the Railway dashboard lists.
