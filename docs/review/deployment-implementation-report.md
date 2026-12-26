# Deployment readiness: implementation report

Branch `enhance/deployment-readiness`, based on `review/deployment-readiness` (`2a05e01`) =
`enhance/safety-security` (`9c52993`) plus the review documents. 25 December 2026. Approved by the owner the same
day ("deployment-related implementation"). Committed locally only: nothing was pushed, merged, deployed or bought,
Atlas was not touched, and no live or student data was used.

## 1. Result

The technical preparation for Railway is complete in the repository: six images, the Railway project definition,
the production settings template, CI with image builds, scans and an integration test, and the runbook. Every part
that can run on Windows without Docker was run and checked, using the real Caddy, Node.js, Python, Redis, OSRM and
MongoDB programs on my own ports.

**Blockers and limits, in order of urgency:**

1. **The images have never been built.** This computer has no Docker (and none was installed). The first build and
   the container integration test run in GitHub Actions (`Containers`), which needs the private repository. Push to
   GitHub (with approval) and get that workflow green **before** deployment day; budget an hour for fixes.
2. **Owner actions before anything can deploy:** private GitHub repository (DR-24), Railway Pro, static outbound IPs
   allowed in Atlas and `0.0.0.0/0` removed (DR-07), `prepare-database` against Atlas (runbook 3.5), secrets, R2
   bucket.
3. **The client address on Railway (DR-12)** can only be proven on the deployed site: smoke test S3 must print PASS
   before real users. Locally, with no Railway edge in front, it correctly prints FAIL (section 4).
4. **New: DR-32.** Geofabrik removed the map extract pinned in `config/cities.json`. The deployment does not need it
   (the map image uses the committed Coimbatore map), but `npm run setup` fails on a new computer. Not changed:
   coordinate.
5. Integration: this branch touches a few files that the integration may also change (section 7).

## 2. Approved work and what was done

| # | Approved item | Done |
| --- | --- | --- |
| 1 | DR-01 health checks, host check kept | `HEALTHCHECK_HOSTS`: the hosting's checker host may `GET`/`HEAD` only `/api/v1/health` and `/api/v1/health/ready`, without an Origin; empty by default (no exception). Host and CORS checks unchanged otherwise |
| 2 | DR-02 Dockerfiles, `.dockerignore`, Railway configuration | Six Dockerfiles in `deploy/`, digest-pinned bases, non-root users, build-time self-checks; allow-list `.dockerignore`; `.railway/railway.ts` (Railway infrastructure as code; `railway.json` is deprecated and stops being read on 2027-01-01) |
| 3 | DR-03 Caddy frontend | `deploy/web`: Caddy 2.11.9 serves `frontend/dist` with `shared/csp.js`, HSTS, nosniff, no-referrer, caching rules, SPA fallback; proxies `/api` and `/socket.io` (WebSocket) with Host preserved; `/healthz` |
| 4 | DR-04 binding, PORT, environment loading, private networking | Every service listens on `::`; backend falls back to `PORT`; `prepare-database` and `storage-report` read the process environment when there is no `.env`; private names in the template |
| 5 | Configurations for all services | web, api, ai, osrm (map built into the image), redis (password, memory only, command list), backup (MongoDB image plus Node.js, cron) |
| 6 | GitHub Actions | `ci.yml`: actions pinned by commit, Python audit, gitleaks over all commits, `production` branch; new `containers.yml` (build, integration test, Trivy); `dependabot.yml`. No deploy workflow |
| 7 | Other deployment drawbacks | DR-05, DR-06, DR-16, DR-18, DR-19, DR-20, DR-23, DR-25, DR-29; plus DR-33 and the model line endings (section 5) |
| 8 | Health checks, proxy, TLS, startup, shutdown, restart | Verified natively (section 4); SIGTERM only in CI (Windows has no SIGTERM for these programs) |
| 9 | Docker builds and container tests | Written (`deploy/compose.yml`, `deploy/test/containers.sh`); **not run here** (no Docker) |
| 10 | GitHub instructions | [deploy/README.md, "GitHub"](../../deploy/README.md#github) and runbook section 1 |
| 11 | Runbook and costs | Runbook sections 0, 1, 4, 6, 7, 10 updated; cost note added to the review, section 8 |
| 12 | Environment template | `deploy/production.env.example`: every setting of every service, no secret; a test proves the api section passes the backend's production check |

## 3. Architecture as built

```text
browser ──HTTPS──▶ Railway edge ──▶ web (Caddy, public) ──▶ api:4100 ──▶ ai:8000, osrm:5000, redis:6379
                                                              └──TLS──▶ MongoDB Atlas (static outbound IPs)
backup (cron 20:30 UTC) ──TLS──▶ Atlas (read + insert backupRuns only) ──▶ Cloudflare R2 (encrypted)
```

Singapore (`asia-southeast1-eqsg3a`), one replica each, deployments only from branch `production` after the GitHub
checks pass, variables only in the Railway dashboard (`variables: { managed: false }`). Details:
[deploy/README.md](../../deploy/README.md).

## 4. Verification (25 December 2026, Windows 11, no Docker)

All programs below ran on my own ports (MongoDB 27068 and 27069, Redis 6590, OSRM 5590, AI 8510, backend 4510,
Caddy 8590), never on the ports or databases of the integration session, and were stopped afterwards.

### Automated suites

| Suite | Command | Result |
| --- | --- | --- |
| Lint and format | `npm run lint` | Pass |
| Backend unit | `npx vitest run tests/unit` (in `backend/`) | 174 passed, 1 skipped |
| Backend full (unit and integration) | `npm run test:backend`, own replica-set MongoDB and Redis, no `.env` (as on CI) | 67 files; 2,258 passed, 2 skipped (after DR-33, section 4.4) |
| Scripts (includes the new deployment checks) | `npm run test:scripts` | 77 passed, 4 skipped |
| Frontend | `npm run test:frontend` | 86 passed |
| AI | `python -m pytest` (in `ai-ml/`) | 77 passed, 2 skipped (need the training dataset) |
| Railway file | `npm run check` (in `.railway/`, TypeScript against `railway@3.26.0`) | Pass; evaluated: Singapore becomes `multiRegionConfig`, no variables |
| npm audit | `npm audit` (all, production only) | 0 vulnerabilities |
| Secret scan | gitleaks 8.30.1 (checksum-verified) over 101 commits and the working tree | 6 hits, all made-up test values, 1 of them RFC 6455's sample key; allowed one by one in `.gitleaks.toml`; then "no leaks found" |
| Caddy | `caddy validate`, `caddy fmt --diff` (2.11.9) | Valid; formatted |

### Health checks and host validation (backend in production mode, TLS MongoDB, readWrite-only user)

| Request | Answer |
| --- | --- |
| `GET /api/v1/health/ready`, Host `healthcheck.railway.app` | 200 `ready`: database, cache, routing, ai all up |
| `GET`/`HEAD /api/v1/health`, checker host | 200 / 200 |
| Checker host on `/api/v1/city`, `/api/v1/health/`, `POST /auth/login`, with an Origin; `evil.healthcheck.railway.app`; foreign host | 403 each |
| `/api/v1/docs/` in production | 404 |
| Database stopped | readiness 503, liveness 200; after restart ready again without restarting the backend |
| AI stopped / Redis stopped | readiness 200 `degraded`; back to `ready` when they return |
| Database user with `root` | backend refuses it and exits 1 ("give it readWrite on the Bell databases only") |
| Production settings missing TLS, MFA key, client address header | refuses to start, names the settings, shows no value |

### Through Caddy (the `web` image's Caddyfile, built app)

| Check | Result |
| --- | --- |
| `/healthz` | 200 `ok` |
| `/` headers | CSP exactly `shared/csp.js` `APP_POLICY`, HSTS, nosniff, `Referrer-Policy: no-referrer`, `Cache-Control: no-cache`, no `Server` |
| `/assets/*.js` | `public, max-age=31536000, immutable`; gzip |
| `/sw.js`, unknown page, `/.env` | 200 no-cache; app page; app page (nothing else is served) |
| `/api/v1/health` | 200 with the API's own policy (`default-src 'none'`) |
| Foreign Host or Origin through Caddy | 403 from the api (Host and Origin preserved) |
| Socket.IO polling handshake; WebSocket upgrade | `0{"sid":…}`; `101 Switching Protocols` |
| `check-client-address --url http://localhost:8590` | FAIL, as expected without Railway's edge: Caddy passes the visitor's `X-Real-IP` unchanged, so the result depends on the edge replacing it (DR-12, smoke test S3) |

### Other services

| Check | Result |
| --- | --- |
| AI from a folder with only the image's files | Found a defect before it shipped: the code reads `../shared/eta-baseline.json`. The image now keeps the repository layout (`/app/ai-ml`, `/app/shared`). Then `/livez` 200 without a key, `POST /livez` 405, `/health` and `/training` 401 without the key, 200 with it, model `eta-lgbm 1.0.0` available, no `Server` header |
| OSRM with the image's options (`--ip ::`, MLD, 400) | Answers on IPv4 and IPv6 |
| Redis through `deploy/redis/start.sh` | No password: NOAUTH; wrong: WRONGPASS; PING, GET, MGET, SET EX, DEL, MULTI/EXEC allowed; FLUSHALL, FLUSHDB, CONFIG, KEYS, SCAN, DEBUG, CLIENT LIST/KILL, SHUTDOWN, ACL, EVAL, SAVE, INFO refused; weak, missing or unsafe passwords stop the start |
| Backup job (`node scripts/backup-job.mjs`, no `.env`, backup role over TLS) | `backup ok … 28 documents`; `restore check ok (overdue)` in a temporary mongod; exit 0 |
| `prepare-database` | Dry run as the app user lists what is missing and changes nothing; `--apply` as administrator prepares `bell` |
| uvicorn `--host ::` | IPv6 only on Windows and on Linux: asyncio sets `IPV6_V6ONLY`. Corrected 26 Dec 2026, when the first CI container test was refused over Docker's IPv4 network: the image now starts uvicorn with `--host ''`, which listens on IPv4 and IPv6 (checked with uvicorn 0.58.0 on 127.0.0.1 and ::1) |

### 4.4 Full backend suite

On a checkout without `.env`, the first run had 1 failure: `retention.test.js`, "storage report … never prints the
connection string" ("The project is not set up yet"). That is DR-33: on GitHub's runner the CI job would have failed
the same way. After the correction the whole suite passes: 67 files, 2,258 tests passed, 2 skipped.

### Not verified (needs Docker, GitHub or Railway)

- Building the six images, the container test (graceful stop on SIGTERM, restart, the backup job in its image, the
  OSRM map built on Linux with the image's car profile, which must match development's by sha256), and the Trivy scan.
- Anything on Railway: health checks, private DNS, static IPs, the edge's `X-Real-IP` (DR-12), cron, draining.
- R2, Firebase, email, SMS; real phones and buses.

## 5. Findings

Status of all 33 findings: [defect-register.md](defect-register.md) (new status column).

**Resolved here:** DR-01, DR-02 (pending the first CI build), DR-03, DR-04, DR-05, DR-06, DR-18, DR-19, DR-20 (by
placeholder), DR-23, DR-25, DR-29, DR-33. **Mitigated:** DR-16. **Partly:** DR-11 (key files ignored), DR-14
(setting in the template), DR-30 (job verified; bucket and cron after deployment).

**Open, for others:** DR-07, DR-13, DR-22, DR-24, DR-28, DR-31 (owner); DR-10, DR-12, DR-15, DR-17 (after
deployment or in the field); DR-08, DR-09, DR-11 rest, DR-21, DR-26, DR-27, DR-32 (application work: coordinate).

Also corrected before anything shipped:

- **Model line endings:** `model.txt` contains two Windows line endings; Git's `* text=auto eol=lf` would have
  changed them on commit, the checksum would no longer match, and the AI image and service would refuse the model.
  `.gitattributes` now keeps `ai-ml/artifacts/**` byte for byte, and a test checks the checksums.
- **AI image layout** (above), **Redis on Windows** (local only: `TMPDIR` honoured), and `uvPrograms` on Linux
  (`scripts/audit-python.mjs` built Windows paths for a Linux runner).

## 6. Changed files

Application code (small, each with tests):

| File | Change |
| --- | --- |
| `backend/src/config/env.js` | `HEALTHCHECK_HOSTS`; `PORT` fallback for `BACKEND_PORT`; error text mentions the hosting's variables |
| `backend/src/middleware/access.js` | `HEALTH_PATHS`, `healthProbe`; `ownClientsOnly` accepts the probe |
| `backend/tests/unit/app.test.js`, `backend/tests/unit/env.test.js` | 7 new tests (probe scope, PORT, host names, Railway settings) |
| `ai-ml/api/main.py`, `ai-ml/tests/test_api.py` | `/livez` without the key (GET only); every other address still needs it; 7 new tests |
| `scripts/prepare-database.mjs`, `scripts/storage-report.mjs` | Process environment when there is no `.env` |
| `scripts/audit-python.mjs`, `scripts/tests/audit-python.test.mjs` | `BELL_UV`/`BELL_UVX` for CI; test |

Deployment and repository files: `.dockerignore`, `.gitattributes`, `.gitignore`, `.gitleaks.toml`,
`.github/workflows/ci.yml`, `.github/workflows/containers.yml`, `.github/dependabot.yml`, `.railway/railway.ts`,
`.railway/package.json`, `.railway/package-lock.json`, `.railway/tsconfig.json`, `deploy/README.md`,
`deploy/production.env.example`, `deploy/compose.yml`, `deploy/test/containers.sh`, `deploy/web/Dockerfile`,
`deploy/web/Caddyfile`, `deploy/api/Dockerfile`, `deploy/ai/Dockerfile`, `deploy/osrm/Dockerfile`,
`deploy/osrm/SOURCE.md`, `deploy/osrm/coimbatore.osm.pbf` (2 MB, sha256 `dd4b2249…1123`), `deploy/redis/Dockerfile`,
`deploy/redis/start.sh`, `deploy/backup/Dockerfile`, `scripts/tests/deploy.test.mjs` (11 checks that keep the
deployment files in step with the code).

Model: `ai-ml/artifacts/eta-lgbm-1.0.0/{model.txt,metadata.json,history.json}` (copied unchanged from the main
checkout; trained on simulated data only).

Documents: `docs/18-deployment-plan.md` (section 9), `docs/review/defect-register.md`,
`docs/review/deployment-readiness-review.md` (costs), `docs/review/deployment-runbook.md`, this report.

## 7. Integration instructions

Order: the integration session finishes `integration/bell-final` and it is merged into `main` (docs/27). Then, with
approval:

```sh
git switch main
git merge --no-ff enhance/deployment-readiness
```

Files that may meet the integration changes, and how to resolve them:

| File | Expected overlap | Resolution |
| --- | --- | --- |
| `backend/src/config/env.js` | Both branches add settings | Keep both; keep `HEALTHCHECK_HOSTS` and the `PORT` lines in `loadConfig` |
| `backend/src/middleware/access.js` | School access work may change guards | Keep `healthProbe` and its use in `ownClientsOnly` |
| `backend/tests/unit/app.test.js`, `env.test.js` | New tests on both sides | Keep both |
| `.gitignore` | Android and FCM work may add rules | Keep both. `google-services.json` was deliberately not ignored here: the notification work decides |
| `.github/workflows/ci.yml` | Unlikely | Keep the pinned commits |
| `ai-ml/api/main.py` | Unlikely | Keep `/livez` |

After merging, run everything again: `npm run lint`, `npm run test:scripts` (includes `deploy.test.mjs`),
`npm run test:frontend`, `npm run test:backend`, `pytest` in `ai-ml`, and `npm run check` in `.railway`.

`deploy.test.mjs` fails on purpose when the deployment files fall behind the code. The integration should know
these rules:

- A new Redis command in `backend/src/services/cache.js` must be added to the list in `deploy/redis/start.sh`.
- A new setting must go into `deploy/production.env.example` (the api section must still pass `loadConfig`).
- A new file that the backend or AI reads at runtime must be copied by its Dockerfile and allowed in `.dockerignore`.
- A change to `shared/csp.js` must be copied into `deploy/web/Caddyfile` (and docs/18).
- FCM: `FCM_SERVICE_ACCOUNT_JSON` is already in the template (api section, empty).

Requests for the integration session (through the owner): DR-21 (readiness details for office users only; the
Status page uses it), DR-32 (map source for `npm run setup`), DR-11 rest (Android cleartext and signing),
`google-services.json` in `.gitignore`.

## 8. Deployment day (after the blockers of section 1)

1. Morning: Containers and CI workflows green on the merged `main` in GitHub (fix forward if not).
2. Owner: Railway Pro, usage limits, `railway config apply` (plan checked), domain for `web`, static IPs on `api` and
   `backup`, Atlas entries, variables from the template (runbook 2, 4.1 to 4.3).
3. Atlas: backup, `prepare-database --apply`, least-privilege users (runbook 3).
4. `git push origin <approved commit>:refs/heads/production`, then watch the six services become Active.
5. Smoke tests S1 to S20, with S3 (client address) PASS before any real user; first R2 backup and restore check.

## 9. Cost

Unchanged from the review: about USD 20 a month on Railway Pro at the expected use (plan fee includes USD 20 of
usage), Atlas M0 free or Flex USD 8 to 30, R2 and FCM free within their free tiers. The limits in `railway.ts` (1 vCPU
and 0.25 to 2 GB per service) and Railway's hard usage limit bound a fault. GitHub Actions minutes for a private
repository depend on the organisation's plan (check). See the review, section 8.

## 10. Addendum: 25 December 2026, evening

Accepted for integration review at `290378e`; `integration/bell-final` merged it (`e7ea853`), keeping
`HEALTHCHECK_HOSTS` and letting the configured health checker read readiness with DR-21 in place (Window 1). The
second round of approved preparation, on this branch:

| Item | Result |
| --- | --- |
| Docker on this computer (checked without installing anything) | Not available: no Docker, Podman or WSL distribution. GitHub CI stays the place where the images are built and tested |
| DR-34, found by reading the backup image against the code | Every backup on Railway would have failed ("permission denied" on `/app/.data`). Fixed in `deploy/backup/Dockerfile` (`10e021c`) with a deployment check |
| Container test after the merge | `deploy/test/containers.sh` checks only what holds both on this branch and on `integration/bell-final`; the non-route `/api/v1/city` replaced by `/api/v1/cities`; HEAD on readiness added |
| The six services re-read | Base images pinned; every image ends as an ordinary user; private names and ports agree; health paths; startup commands; no production package outside the copied `node_modules`; the backup job imports nothing outside its image; the api writes to disk only in dataset generation, which on Railway answers "no demonstration data" |
| Trial merge into `integration/bell-final` (`88a3169`), in a throwaway worktree (removed) | No conflict. Lint clean; script tests 86 passed, 4 skipped; backend unit tests 182 passed, 1 skipped; deployment checks 12 of 12; the container test's DR-01 requests in memory 10 of 10 |
| Secret scan of all 114 commits on every branch | gitleaks 8.30.1: no leaks. Largest file in history: the 2 MB map; no APK, key or `.env` |
| GitHub, verified in GitHub Docs | No branch protection for a private repository on GitHub Free (DR-35); Actions allowance; the commit identity (DR-36) and the missing tag (DR-37) |
| Post-deployment performance check | `scripts/load/deployed-site.js` (k6, read-only); syntax and options checked by `k6 inspect`, then run for 8 s against a local Caddy on the test port 8590 (stopped): the five page checks pass; the API checks need the deployed backend (DR-38) |
| Instructions | [deployment-guide.md](deployment-guide.md): secrets, the personal GitHub repository and push, CI, Atlas, R2, Firebase, email and recovery, Railway, the deployment, post-deployment tests, Android, the time plan, the windows' work, costs and blockers |

Changed in this round: `deploy/backup/Dockerfile`, `deploy/test/containers.sh`, `scripts/tests/deploy.test.mjs`
(`10e021c`); `deploy/README.md` (GitHub and Integration), `deploy/production.env.example` (two comments),
`scripts/load/deployed-site.js` (new), `docs/review/deployment-guide.md` (new), `docs/review/deployment-runbook.md`
(lines away from Window 1's edits), `docs/review/defect-register.md` (DR-34 to DR-38, appended),
`docs/review/deployment-readiness-review.md` (cost update and sources), this section.

Not verified, unchanged: the images and the container test (GitHub), everything on Railway, Atlas, R2, Firebase,
email, and real phones. To integrate: `git merge --no-ff enhance/deployment-readiness` in `integration/bell-final`
(Window 1).
