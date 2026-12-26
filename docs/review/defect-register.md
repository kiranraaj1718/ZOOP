# Defect register: deployment readiness and security review

Baseline `9c52993` (`enhance/safety-security`). The findings also apply to `integration/bell-final` at `f3fb85c`. 25
December 2026. Findings come from reading the code and documentation, not from real-world tests. **No correction
has been made:** each one that changes application code needs the owner's approval first.

**Update, 25 December 2026, evening:** the owner approved the deployment work. The status column shows the result
on `enhance/deployment-readiness`; the evidence is in
[deployment-implementation-report.md](deployment-implementation-report.md). DR-32 and DR-33 were found during that
work.

Severity:

- **Critical:** blocks deployment, or exposes children's data now.
- **High:** must be fixed or explicitly accepted before real children use the system.
- **Medium:** fix before or during the pilot.
- **Low:** hardening.

Effort: S under 2 hours, M under 1 day, L more.

| ID | Severity | Title | Type | Effort | Status (25 Dec, deployment branch) |
| --- | --- | --- | --- | --- | --- |
| [DR-01](#dr-01) | Critical | Railway health checks are refused by the host check | Code (3 lines) or configuration | S | Resolved on `enhance/deployment-readiness` |
| [DR-02](#dr-02) | Critical | No Dockerfiles, `.dockerignore` or Railway service definitions | New deployment files | M | Resolved (first image build runs in CI) |
| [DR-03](#dr-03) | Critical | Nothing serves the built frontend on Railway | New deployment files | S | Resolved |
| [DR-04](#dr-04) | High | Loopback bind addresses and a start command that needs `.env` | Configuration | S | Resolved |
| [DR-07](#dr-07) | High | Atlas `0.0.0.0/0` entry may still be present | Owner check in Atlas | S | Open: owner check in Atlas |
| [DR-08](#dr-08) | High | Push alerts cannot reach a closed app | Code (blocked on Firebase project) | L | Partly on `integration/bell-final`: provider-independent registration, status endpoint, alerts in the service worker, all tested; the native push plugin, `google-services.json` and the Firebase project wait for owner approval |
| [DR-09](#dr-09) | High | School-level isolation covers incidents only; other office reads are city-wide | Code or owner acceptance | M–L | Resolved on `integration/bell-final`: assigned schools limit lists, searches, exports, dashboards, changes and live updates (`school-scope.test.js`) |
| [DR-10](#dr-10) | High | Background GPS on real phones not verified | Field test | M | Open: field test |
| [DR-11](#dr-11) | High | Android release: cleartext allowed, unsigned, keys not ignored | Configuration | S | Resolved on `integration/bell-final`: release https only, cleartext in debug builds only, release signing from an ignored `keystore.properties`; no production key created |
| [DR-24](#dr-24) | High | No Git remote; repository ownership not set up | Owner action | S | Open: owner action; instructions in deploy/README.md |
| [DR-05](#dr-05) | Medium | AI `/health` needs the internal key, so an HTTP health check fails | Configuration | S | Resolved |
| [DR-06](#dr-06) | Medium | ETA model files are gitignored, so a build from GitHub has no model | Approval and file change | S | Resolved |
| [DR-12](#dr-12) | Medium | Trust in `X-Real-IP` on Railway is not verified | Post-deployment check | S | Open: check after deployment (S3) |
| [DR-13](#dr-13) | Medium | Railway static outbound IPs may be shared with other customers | Owner acceptance; Atlas user hygiene | S | Open: owner acceptance |
| [DR-14](#dr-14) | Medium | Second factor optional for Transport Admin and Staff; enrolment window; one Super Admin | Configuration and procedure | S | Partly: setting in the template; two Super Admins is procedure |
| [DR-15](#dr-15) | Medium | Atlas M0 limits (100 ops/s, no backups) are untested under pilot load | Capacity test, maybe a paid tier | M | Open: capacity test after deployment |
| [DR-16](#dr-16) | Medium | Retraining writes models to a disposable container disk | Configuration or code | S | Resolved: production does not retrain (409 `TRAINING_NOT_OFFERED`, `integration/bell-final`); no training data in the image |
| [DR-17](#dr-17) | Medium | Compute in Singapore, database in Mumbai: latency and data transfer | Measurement and legal check | S | Open: measurement after deployment |
| [DR-25](#dr-25) | Medium | First production start needs `prepare-database` with an administrator, from a machine Atlas allows | Procedure | S | Resolved: procedure, and prepare-database runs without `.env` |
| [DR-26](#dr-26) | Medium | Server messages stay English for Tamil users, including safety refusals | Code | L | Resolved on `integration/bell-final`: screens show server error and field messages in Tamil, by code and template (draft Tamil); a message without a translation stays English; a coverage test fails on a new untranslated message |
| [DR-30](#dr-30) | Medium | Off-site backup never run against a real bucket or on Railway | Test after deployment | S | Partly: job verified on TLS with least privilege; bucket and cron after deployment |
| [DR-31](#dr-31) | Medium | The app address is built into the Android app | Owner decision (domain) | S | Open: owner decision |
| [DR-18](#dr-18) | Low | `uv sync --frozen` installs test and map tools in production | Configuration | S | Resolved |
| [DR-19](#dr-19) | Low | Backend must run as exactly one replica | Configuration and documentation | S | Resolved |
| [DR-20](#dr-20) | Low | `MONGODB_URI` is required even when the target is Atlas | Configuration (placeholder) | S | Resolved in code on `integration/bell-final`: `MONGODB_URI` is needed only with `MONGODB_TARGET=local`; the placeholder is still accepted |
| [DR-21](#dr-21) | Low | Public readiness endpoint lists internal services | Code | S | Resolved on `integration/bell-final`: readiness for the private network, the configured health checker or `system.read`; `/health` stays public |
| [DR-22](#dr-22) | Low | Map tiles from the public OpenStreetMap server | Owner decision | S–M | Open: owner decision |
| [DR-23](#dr-23) | Low | CI gaps: Python audit, image builds, pinning, branch protection | CI | S | Resolved; branch protection is an owner step |
| [DR-28](#dr-28) | Low | A known office email can be locked out of login for 15 minutes | Accept or tune | S | Open: accept for the pilot |
| [DR-29](#dr-29) | Low | `.claude/` (including `settings.local.json`) is not gitignored | `.gitignore` | S | Resolved |
| [DR-32](#dr-32) | Medium | The pinned map extract was removed by Geofabrik: `npm run setup` fails on a new computer | Configuration (coordinate) | S | Resolved on `integration/bell-final`: setup builds Coimbatore from the kept map; same routes as the original build (F-57) |
| [DR-33](#dr-33) | Low | `storage-report` needed `.env`, so the backend suite failed on a CI runner | Script | S | Resolved |
| [DR-27](#dr-27) | Info | Uncommitted integration changes were not reviewed | Re-review | S | Open: the integration changes are committed on `integration/bell-final`, ready for re-review |

---

## Critical

### DR-01

**Railway health checks are refused by the host check.**

- **Files:** `backend/src/app.js:57` (`app.use(ownClientsOnly(config))` runs before the router) and
  `backend/src/middleware/access.js:48-62` (`ownClient` allows only loopback names, `BACKEND_HOST` and the host
  names in `CORS_ORIGINS`).
- **Evidence:** Railway's documentation says health checks use the host name `healthcheck.railway.app`, and that
  apps which filter by host must allow it. That host is not in the allowed set, so `/api/v1/health` answers
  `403 FOREIGN_REQUEST`. The health routes (`routes/index.js:43-44`) sit behind this middleware.
- **Impact:** With an HTTP health check configured, the first deployment never becomes active: it times out after
  300 s by default. After go-live, Railway keeps checking and restarts replicas that fail.
- **Correction (needs approval):** Answer `GET /api/v1/health` and `GET /api/v1/health/ready` before
  `ownClientsOnly` in `app.js`. They need no login and return no personal data. Alternatively, add
  `healthcheck.railway.app` to the allowed hosts **for these two paths only**. Add a test that the health paths
  answer for that host and every other path still refuses it.
- **Workaround without a code change:** a Railway health command in the `api` service that calls
  `http://127.0.0.1:4100/api/v1/health` (host `127.0.0.1` is allowed). Alternatively, let only the Caddy `web`
  service have an HTTP check and give `api` a TCP check. A TCP check does not prove MongoDB is up.

### DR-02

**No Dockerfiles, `.dockerignore` or Railway service definitions.**

- **Files:** none exist (`find . -name 'Dockerfile*' -o -name 'railway*'` finds nothing). docs/18 section 1 says so.
- **Impact:** Railway's default builder would try to build the npm workspace root. It would not build the AI
  service, OSRM, the backup image with MongoDB tools, or the Caddy web service. Without a `.dockerignore`, 33 MB of
  screenshots and any local `.data`, `.tools` or `.env` in the build directory go into the build context.
- **Correction:** six Dockerfiles (`deploy/web`, `deploy/api`, `deploy/ai`, `deploy/osrm`, `deploy/backup`, plus
  Redis from the official image), a root `.dockerignore`, and the service settings of section 4 of the review.
- **Service settings:** Railway marks `railway.json`/`railway.toml` as deprecated, with existing files honoured only
  for legacy services until 2027-01-01. Configure new services in the dashboard or with Railway's Infrastructure as
  Code, and record the chosen settings in docs/18.
- **Base images:** pin each one by digest. Build each image in CI (DR-23).

### DR-03

**Nothing serves the built frontend on Railway.**

- **Files:** `backend/src/app.js` mounts only `/api/v1` (no `express.static` and no `sendFile` anywhere in
  `backend/src`). docs/18 section 9's table says the `web` service is "Node backend, also serving `frontend/dist`".
- **Impact:** Following docs/18 section 9 gives a site whose pages return `404 NOT_FOUND`.
- **Correction (recommended, no application code change):** a `web` service with Caddy, as in section 4. It serves
  `dist` with the same headers as the docs/18 Caddyfile (CSP from `shared/csp.js`, HSTS, nosniff, `no-referrer`)
  and proxies `/api/*` and `/socket.io/*` to `api.railway.internal:4100`. It keeps the original `Host` header, which
  is Caddy's default, so `ownClientsOnly` and `CORS_ORIGINS` work unchanged. The backend then needs no public
  domain.
- **Alternative (code change, needs approval):** static serving in Express, with the app CSP on HTML and
  `index.html` for unknown non-API paths.
- **Update docs/18 section 9 either way.**

## High

### DR-04

**Loopback bind addresses and a start command that needs `.env`.**

- **Files:**
  - `backend/src/config/env.js:22` (`BACKEND_HOST` defaults to `127.0.0.1`)
  - `backend/package.json:6` (`node --env-file=../.env src/server.js`)
  - docs/18 lines 93 and 176 (uvicorn `--host 127.0.0.1`)
- **Evidence:** Railway's private network needs services to listen on `::`. On a missing file, Node's `--env-file`
  stops at start-up.
- **Impact:** The services are unreachable from the other services, or the backend does not start at all.
- **Correction (configuration):**
  - Set `BACKEND_HOST=::` and `BACKEND_PORT=4100`.
  - Start command `node src/server.js` with the working directory `backend`.
  - uvicorn `--host :: --port 8000`.
  - OSRM `--ip 0.0.0.0` (works in environments created after 16 Oct 2025; check that OSRM accepts `::` before using
    it).

### DR-07

**The Atlas `0.0.0.0/0` entry may still be present.**

- **Files:** docs/18 line 249 ("the temporary `0.0.0.0/0` entry must be removed afterwards"), line 253 (open
  checkbox: "Remove the temporary `0.0.0.0/0` entry"), and line 338.
- **Evidence:** documents only. This review is not allowed to open Atlas and has not checked the current list.
- **Impact:** If the entry is still there, the Atlas cluster holding `bell` (live) and `bell_sim` accepts
  connections from any address, protected only by the password and TLS. The free tier has no database auditing to
  show attempts (docs/23).
- **Correction (owner, now):** open Atlas → Network Access. Remove `0.0.0.0/0` and keep only the current working
  address. After deploying, add the Railway static IPs of `api` and `backup`. If the entry was there for days,
  consider rotating the app user's password.

### DR-08

**Push alerts cannot reach a closed app.**

- **Files:**
  - Server side exists: `backend/src/services/fcmService.js`, `POST /devices` in
    `backend/src/routes/tripEndpoints.js:170`.
  - No client code: `frontend/src` has no token registration. There is no Firebase web configuration, no push
    plugin in `driver-app/package.json`, and no `google-services.json`. The Gradle file skips the Google services
    plugin when it is missing (`driver-app/android/app/build.gradle:47-54`).
  - The OpenSpec tasks are open: `openspec/changes/add-notification-channels/tasks.md` 1.1 ("**blocked**, needs the
    owner's Firebase project"), 1.3, 6.2 and 6.3.
- **Impact:** SOS, unaccounted-child and delay alerts reach parents only while the app is open. Email and SMS are
  for office accounts only (`env.js:117-137`). Configuring `FCM_SERVICE_ACCOUNT_JSON` on Railway changes nothing
  until clients register.
- **Correction:** the owner creates a Firebase project. Then build the PWA service-worker registration, plus
  optionally `@capacitor/push-notifications` with `google-services.json` for the Android app, and run tasks 1.1,
  1.3 and 6.2.
- **Until then:** the pilot procedure must not rely on parents being alerted outside the app. The supervised pilot
  checklist covers this with phone calls by the office.

### DR-09

**School-level isolation covers incidents only; other office reads are city-wide.**

- **Files:**
  - `backend/src/services/records.js:45-60`: `schoolIdsOfCity` and `citySchoolFilter` limit by **city**.
  - `backend/src/services/studentService.js:107-113`: the student list uses every school of the city when no
    `schoolId` is given.
  - `backend/src/services/tripService.js:899` and `safetyService.js:25-29`: `schoolIds` limits incidents only.
  - The same city-wide pattern appears in the parent, driver, maintenance, import and privacy services
    (`grep schoolIdsOfCity`).
  - docs/21 line 399 confirms that a user with no school duties can open their whole city's incidents.
- **Impact:** If two schools with separate office staff share one deployment, a Transport Admin or Staff member of
  school A can list and open school B's students: names, classes, home stops, parents, live buses, attendance and
  reports. Super Admin sees all by design. For a single transport operator that serves every school, this is
  acceptable.
- **Correction:** either (a) the owner records that one operator runs all schools in a deployment and that office
  users are that operator's staff, or (b) code change: when `actor.user.schoolIds` is non-empty, intersect every
  office read filter with it. Do this in `records.js` so all services inherit it. Add tests per service for
  "assigned to A cannot read B", and give office users without schools no school access in production.
- **Decide before a second school is onboarded.**

### DR-10

**Background GPS on real phones not verified.**

- **Files:** docs/25 sections 4–6 ("Recorded device results: None yet"). OpenSpec
  `add-android-background-tracking` has 3 tasks open.
- **Impact:** The core safety feature, office and parents seeing the bus, can stop silently when the screen locks,
  under battery savers, or after the app is swiped away. The office would see "GPS signal lost" or "Offline", which
  is designed, but the risk is real.
- **Correction:** the Android checklist in the runbook (D1–D14 plus additions) on at least two phones, one of them
  the drivers' actual budget model, before any real child is tracked.

### DR-11

**Android release: cleartext allowed, unsigned, keys not ignored.**

- **Files:**
  - `driver-app/android/app/src/main/res/xml/network_security_config.xml:3-4` sets
    `<base-config cleartextTrafficPermitted="true" />` with the comment "capacitor:cleartext created ref". It was
    generated by a debug `http` sync, and it is tracked, so it applies to release builds.
  - `driver-app/android/app/build.gradle:26-29`: the release build type has no `signingConfig`, so
    `build.mjs release` produces an unsigned APK.
  - Not ignored (checked with `git check-ignore`): `*.jks`, `*.keystore`, `keystore.properties` and
    `google-services.json`.
- **Impact:** A release APK may talk plain HTTP if navigation ever reaches an `http` address. The release cannot be
  installed until it is signed by hand. A signing key could be committed by accident, and losing or leaking it
  breaks updates for every driver.
- **Correction:**
  - Set `cleartextTrafficPermitted="false"` for release, using a debug-only override in `src/debug/res/xml`.
  - Add a `signingConfig` that reads `keystore.properties` (ignored), with the keystore kept outside the repository
    and backed up in the owner's password manager.
  - Add the ignore rules.
  - Verify the release manifest with `aapt dump xmltree`, or Android Studio's APK analyser.
- **Also note:** the Capacitor bridge is exposed to every page of the allowed host. The strict CSP
  (`script-src 'self'`) is what keeps injected script away from the native location plugin. Never relax the CSP
  for the driver pages.

### DR-24

**No Git remote; repository ownership not set up.**

- **Evidence:** `git remote -v` prints nothing.
- **Impact:** Railway cannot deploy from GitHub, there is no off-machine copy of the code, and CI has never run
  on GitHub.
- **Correction (owner):** create a **private** repository under an organisation the owner controls, with two-factor
  login required for members. Push only after approval, as in runbook section 1. Protect `main`: PRs only, CI must
  pass, no force-push.

## Medium

### DR-05

**AI `/health` needs the internal key, so an HTTP health check fails.**

- **Files:** `ai-ml/api/main.py:89-99`. The key check is an app-wide dependency, so `/health` needs `X-Internal-Key`
  as well.
- **Impact:** An HTTP health check on `ai` gets 401, and the deployment never becomes active.
- **Correction:** a TCP health check on port 8000 (configuration). Keeping `/health` behind the key is right: it
  reveals model versions.

### DR-06

**ETA model files are gitignored, so a build from GitHub has no model.**

- **Files:** `.gitignore:28-29` (`ai-ml/artifacts/*`); `ai-ml/prediction/eta_model.py:18`. The registered
  `eta-lgbm-1.0.0` is 348 KB in the main checkout (`model.txt`, `metadata.json`, `history.json`).
- **Impact:** The AI service starts without a model, and ETAs fall back to the baseline. The fallback is designed
  and safe, but it is not the evaluated behaviour, and `/health/ready` reports `etaMethod: baseline`.
- **Correction (needs approval):** commit only `ai-ml/artifacts/eta-lgbm-1.0.0/` with a `.gitignore` exception. It
  is small, its SHA-256 is checked before loading, and it contains no personal data (trained on simulated
  Coimbatore data). Alternative: download it during the image build from the private R2 bucket and check its
  checksum.

### DR-12

**Trust in `X-Real-IP` on Railway is not verified.**

- **Files:** `backend/src/app.js:16-26, 35-38`; `scripts/check-client-address.mjs`.
- **Evidence:** Railway's documentation lists `X-Real-IP` as set by the edge, but does not say whether a value sent
  by the client is replaced. Caddy in front passes the header through unchanged.
- **Impact:** If a client can choose its own `X-Real-IP`, it can rotate it. That bypasses the per-IP limits on
  logins (100 per 15 min from one address), recovery, links and the general 600-per-minute limit, and it falsifies
  the network recorded in the audit log. The limits per account (5 per account and address, 50 per account) still
  hold.
- **Correction:** run `npm run check-client-address -- --url https://<domain>` right after the first deployment. It
  must print PASS. If it fails, stop and fix before real users. For example, have Caddy set
  `header_up X-Real-IP {http.request.header.X-Real-IP}` only from the edge, or move to `TRUST_PROXY` with Railway's
  documented hop count.

### DR-13

**Railway static outbound IPs may be shared with other customers.**

- **Evidence:** Railway's documentation says the addresses "may be shared with other customers". Each service gets
  its own, and they change if the service moves region.
- **Impact:** Allowing these IPs in Atlas narrows access to a shared Railway pool, not to Bell alone. The database
  credentials remain the real protection.
- **Correction:**
  - Use the separate least-privilege users already designed: app `readWrite` on `bell` and `bell_sim` only; backup
    `bellBackupJob` (docs/18 section 9).
  - Use long random passwords, stored only as Railway variables.
  - Allow exactly the IPs listed for `api` and `backup`, as `/32` entries.
  - Re-check the list after any region change.
  - Consider Atlas M10 or higher with private networking only if real data grows (docs/23).

### DR-14

**Second factor optional for Transport Admin and Staff; enrolment window; one Super Admin.**

- **Files:** `backend/src/config/env.js:44-54, 234` (production adds only `super_admin`);
  `backend/src/services/authService.js:195` (no factor gives an `mfa_setup` session, which can enrol);
  `authService.js:524` (no email recovery for Super Admin); `mfaService.js:167-168` (another Super Admin is needed).
- **Impact:**
  - Transport Admin can read every child in the city, decide privacy requests and close trips by exception, with a
    password alone.
  - Between creating a Super Admin and its first enrolment, anyone who has the password can enrol their own
    authenticator.
  - With only one Super Admin, a lost phone plus lost recovery codes leaves no one who can reset the factor.
- **Correction (configuration and procedure):**
  - Set `MFA_REQUIRED_ROLES=transport_admin,transport_staff`.
  - Create each Super Admin only when its owner is present, and enrol at once.
  - Create two Super Admins, and keep their recovery codes offline.

### DR-15

**Atlas M0 limits are untested under pilot load.**

- **Evidence:** Atlas M0 is limited to 512 MB, up to 100 operations a second and 500 connections, with no automatic
  backups. MongoDB does not recommend free clusters for production. The capacity run (docs/test-results
  capacity-2026-12-25) was local only.
- **Impact:** At peak, 20 buses posting GPS every 10 s (each point writes history and the latest position, then
  ETA and watch state), plus parents opening the app, plus the sweeps, could reach the operations limit. Requests
  would then slow or fail.
- **Correction:** run `verify-capacity-and-scale` task 3 against the deployed setup. Use the simulation data only,
  and never put load records on the live database. If the Atlas metrics approach 100 ops/s or 70 % of storage,
  move to Flex (USD 8–30 a month, 5 GB) or M10 before real children are tracked.

### DR-16

**Retraining writes models to a disposable container disk.**

- **Files:** `ai-ml/api/main.py:135-150` (`/training`), `ai-ml/training/retraining.py:13` (a dataset under
  `ai-ml/datasets`, which is gitignored).
- **Impact:** On Railway the dataset is absent, so retraining fails. If it ever ran, the new model would vanish at
  the next deploy while the backend's model registry still names it. ETAs would then fall back to the baseline.
- **Correction:** do not offer retraining in production for the pilot. Leave the dataset out, and train on the
  development machine, then ship the model as in DR-06. Later, store models in R2 or a volume.

### DR-17

**Compute in Singapore, database in Mumbai.**

- **Evidence:**
  - Railway's only Asian region is Singapore. Atlas is in AWS `ap-south-1` (docs/18 section 7).
  - Some pages make about 20 database round trips in a row (docs/18 section 7). The integration branch cut some of
    them (`familyService.js`).
- **Impact:**
  - Page and GPS handling times are unknown until measured.
  - Children's locations and personal data are processed in Singapore, though stored in India.
- **Correction:** measure in staging: the browser suite with `E2E_ON_ATLAS=true` on simulation data, with page times
  recorded. Confirm the cross-border processing against docs/22 (legal verification) and the data processing
  agreement template (docs/24) before real data.

### DR-25

**First production start needs `prepare-database` with an administrator, from a machine Atlas allows.**

- **Evidence:**
  - docs/18 line 101: in production the backend refuses to start if collections, validators, indexes or roles are
    missing.
  - docs/27 section 3.1: nine new collections and new indexes come with this branch.
  - `scripts/lib/env.mjs:9-15`: the scripts read `.env` and stop without it.
  - The app user is limited to `readWrite`, which cannot change validators.
- **Impact:** The first Railway deployment of the new code fails its start-up checks.
- **Correction:** runbook steps 3.3–3.5. Back up first, then from the development machine, with its current address
  temporarily allowed in Atlas, run `npm run prepare-database` (dry run) and then `-- --apply`, using an
  administrative user that the server never gets.

### DR-26

**Server messages stay English for Tamil users.**

- **Evidence:** docs/28 section 4. 1,983 Tamil texts cover the screens. Server refusals, errors and office
  notifications stay in English. The Tamil texts are a draft, not yet reviewed by a native speaker.
- **Impact:** A Tamil-only driver or attendant may misread a refusal at a safety-relevant moment, such as "cannot
  complete: a child is still on the bus".
- **Correction:** have a native speaker review the safety texts before the pilot. Translate the server's
  safety-relevant error codes on the client, keyed by code. Train drivers on the English messages that remain.

### DR-30

**Off-site backup never run against a real bucket or on Railway.**

- **Evidence:** docs/18 line 386 ("Not verified yet: a real R2 bucket, the lifecycle and lock rules in practice, the
  Railway cron start with the MongoDB tools in its image").
- **Impact:** The first real backup of Atlas, which has no automatic backups on M0, is still unproven.
- **Correction:** the backup verification procedure in the runbook (section 5), before go-live and again weekly.

### DR-31

**The app address is built into the Android app.**

- **Files:** `driver-app/build.mjs:20-43` (the `BELL_APP_URL` origin becomes `server.url` and `allowNavigation`).
- **Impact:** A release APK built for `https://<name>.up.railway.app` must be rebuilt and reinstalled on every
  driver's phone if the service is renamed, moved to another project or given a custom domain later.
- **Correction:** decide the final address before building the release APK. A custom domain (about USD 10–15 a
  year) keeps the APK valid if the hosting changes.

## Low

### DR-18

**`uv sync --frozen` installs test and map tools in production.**

- **Files:** `ai-ml/pyproject.toml:26` (`default-groups = ["dev", "maps"]`); docs/18 line 210.
- **Correction:** `uv sync --frozen --no-dev --no-group maps` in the `ai` image. Line 93 of docs/18 already omits
  `maps` but not `dev`.

### DR-19

**Backend must run as exactly one replica.**

- **Evidence:**
  - `express-rate-limit` uses its default in-memory store (`middleware/rateLimit.js`).
  - Socket.IO has no shared adapter. `sockets/family.js` says "Other servers look after their own".
  - The watchers, sweeps and samplers run inside the process (`server.js:62-74`).
- **Correction:** set replicas to 1 and document it in docs/18. Scaling out needs a Redis store for the limits, the
  Socket.IO Redis adapter and leader election for the sweeps.

### DR-20

**`MONGODB_URI` is required even when the target is Atlas.**

- **Files:** `backend/src/config/env.js:73`.
- **Correction:** on Railway set a placeholder, for example `mongodb://unused.invalid:27018/`. It is never used with
  `MONGODB_TARGET=atlas`. Later, make it optional when the target is `atlas`.

### DR-21

**Public readiness endpoint lists internal services.**

- **Files:** `backend/src/controllers/healthController.js:3-6`, `services/healthService.js:88-102`.
- **Evidence:** It needs no login and shows the dependency names, latencies, whether the optimiser is ready and
  whether ETA uses the model.
- **Correction:** keep `/health` public, and limit `/health/ready` to private network callers or `system.read`.
  Railway can use `/health`.

### DR-22

**Map tiles from the public OpenStreetMap server.**

- **Files:** `shared/csp.js:10` (`https://tile.openstreetmap.org`).
- **Impact:** Every parent's phone fetches tiles of the area around their child's bus directly from the
  OpenStreetMap Foundation. That reveals the phone's IP address and the area being viewed (`Referrer-Policy` is
  `no-referrer`, which helps). OSMF's tile usage policy also limits heavy use by apps.
- **Correction:** acceptable for a 20-bus pilot. Name OSMF as a recipient in the privacy notice. For scale, use a
  commercial tile provider or self-hosted tiles.

### DR-23

**CI gaps.**

- **Files:** `.github/workflows/ci.yml`.
- **Correction:**
  - Add `npm run audit:python`.
  - Add a Docker build of each image (no push).
  - Pin third-party actions by commit SHA.
  - Run on PRs into `main` and on pushes to `main`, as now.
  - Protect `main` with required checks.

### DR-28

**A known office email can be locked out of login for 15 minutes.**

- **Files:** `backend/src/services/authService.js:157-161` (`login:<identifier>` allows 50 attempts in 15 minutes,
  from any address).
- **Impact:** Anyone who knows an office email can block that person's logins for 15 minutes, repeatedly.
  Sessions already open keep working.
- **Correction:** accept for the pilot and watch for "too many attempts" entries in the audit log. Later, exempt
  logins that pass the second factor from the per-account counter.

### DR-29

**`.claude/` is not gitignored.**

- **Evidence:** `.claude/worktrees/` is excluded only in the local `.git/info/exclude`.
  `.claude/settings.local.json` is not ignored (checked with `git check-ignore`).
- **Correction:** add `.claude/` to `.gitignore` before the first push.

## Info

### DR-27

**Uncommitted integration changes were not reviewed.**

The integration worktree had uncommitted edits to `backend/src/config/permissions.js` and
`backend/src/validators/accountSchemas.js`, plus two new `scripts/lib/wrap-*.cjs` files, while this review ran.
Permissions are security-critical. Review them, and the final integration commit, before deployment.

## Found during the deployment work (25 December 2026)

### DR-32

**The pinned map extract was removed by Geofabrik.**

- **Files:** `config/cities.json:7-9` (`southern-zone-261215.osm.pbf`, md5 `08d23d8f8001c4c1a0de063d733c0124`).
- **Evidence:** the address answers 404 (checked 25 December 2026). Geofabrik keeps the first extract of recent months
  (`southern-zone-261201.osm.pbf`, md5 `15b2b9d2a811a9c5fa7deef268fe7fbc`, 560,715,161 bytes) and the 1 January
  extract of each year.
- **Impact:** `npm run setup` stops at the map download on any computer that does not already have the file, for
  example a new developer's. Existing computers and the deployment are not affected: the `osrm` image uses
  `deploy/osrm/coimbatore.osm.pbf`, the clipped map development built on 16 December (sha256 checked at build).
- **Correction (not made: it changes every developer's map and the regression baseline, so coordinate first):** let
  `scripts/setup-map.mjs` use `deploy/osrm/coimbatore.osm.pbf` when its checksum matches, so the large extract is
  only needed for a new city; or move `config/cities.json` to the 1 December extract and rebuild everywhere.

### DR-33

**`storage-report` needed `.env`, so the backend suite failed on a CI runner.**

- **Files:** `scripts/storage-report.mjs:33`; `backend/tests/integration/retention.test.js:55` runs it.
- **Evidence:** in a checkout without `.env` (as on GitHub's runner) the test failed: "The project is not set up yet".
- **Correction (made):** without `.env` the script reads the process environment, as `prepare-database` and the
  backup job do. The full backend suite then passes on a checkout without `.env` (2,258 passed, 2 skipped).

## Found on 25 December 2026, evening

Not in the summary table above, which `integration/bell-final` keeps up to date; listed here so the two branches merge
without a conflict.

| ID | Severity | Title | Status |
| --- | --- | --- | --- |
| [DR-34](#dr-34) | High | Every backup on Railway would fail: the job could not write its tool login file | Resolved (`deploy/backup/Dockerfile`, test in `scripts/tests/deploy.test.mjs`) |
| [DR-35](#dr-35) | Medium | GitHub Free offers no branch protection for a private repository | Open: owner decision (GitHub Pro, about USD 4 a month) |
| [DR-36](#dr-36) | Medium | Every commit names the work account as author and committer | Open: owner decision before the first push; commands in the guide |
| [DR-37](#dr-37) | Low | The documented tag `baseline-2026-12-23` does not exist | Open: created in the publishing copy (guide section 4.3) |
| [DR-38](#dr-38) | Low | Smoke test S16 ran the browser suite "against the domain", which it cannot | Resolved: read-only `scripts/load/deployed-site.js` |

### DR-34

**Every backup on Railway would have failed: the backup job could not write its tool login file.**

- **Files:** `scripts/lib/mongo-tools.mjs:47-48` and `:78-79` write `<root>/.data/tools-<random>.yml` before every
  `mongodump` and `mongorestore`; `deploy/backup/Dockerfile` (as of `290378e`) runs the job as `mongodb` in `/app`,
  which belongs to root.
- **Evidence:** read from the image definition against the code. The native test of 25 December ran in the repository,
  where `.data` is writable, so it did not show it; the container test on GitHub would have.
- **Impact:** `mkdir /app/.data` fails with "permission denied", so no backup is made and the off-site copy never
  starts (the app would show a failed run).
- **Correction (made, `10e021c`):** the image creates `/app/.data` for the `mongodb` user with mode 0700. A deployment
  check fails if the folder is missing or made after the user changes; it fails on the previous Dockerfile.

### DR-35

**GitHub Free offers no branch protection or rulesets for a private repository.**

- **Evidence:** GitHub Docs, "About protected branches" and "About rulesets": available for public repositories on
  GitHub Free, and for private repositories on GitHub Pro, Team and Enterprise (read 25 December 2026).
- **Impact:** on GitHub Free nothing stops a direct or forced push to `main` or `production`. Railway still deploys a
  `production` commit only after its checks pass ("wait for CI").
- **Correction (owner):** GitHub Pro on the personal account, then the rules of guide section 4.5; or accept the risk
  and follow the pull-request rule by hand.

### DR-36

**Every commit names the work account.**

- **Evidence:** all 116 commits on the branches (25 December) have the same author and committer, from
  `C:\project\bell\.git\config` (repository settings, not global). No file names the address; the message of
  `783242f` and that commit's version of four documents named the organisation, and the current documents no longer
  do (integration, 25 Dec; the guide's rewrite also cleans the message).
- **Impact:** pushed as it is, the name and address are visible to everyone with access to the private repository and
  are not linked to the owner's personal account.
- **Correction (owner):** rewrite the identity in a fresh publishing copy before the first push (guide section 4.3).
  Every commit ID changes; `C:\bell-commit-map.txt` maps old to new IDs for the documents. Afterwards the GitHub
  repository is the source of truth (guide section 4.6).

### DR-37

**The tag `baseline-2026-12-23`, which the runbook and `deploy/README.md` (as of `290378e`) said to push, does not
exist.**

- **Evidence:** `git tag` lists no tag (25 December 2026); `398a941` is an ancestor of `integration/bell-final`.
- **Correction:** created in the publishing copy before the identity rewrite (guide section 4.3), so the tag moves with
  it.

### DR-38

**Smoke test S16 ran the browser suite "against the domain", which the suite cannot do.**

- **Evidence:** `playwright.config.js` sets `baseURL` to `http://127.0.0.1:<FRONTEND_PORT>`; `E2E_ON_ATLAS=true` only
  lets the local setup use Atlas.
- **Correction (made):** `scripts/load/deployed-site.js`, a read-only k6 check of the deployed site (page, one built
  script, service worker, liveness, readiness hidden without a login), with response-time thresholds; run against a
  local Caddy on 25 December (page checks pass; the API checks need the deployed backend). Runbook S16 and guide
  section 12.2 use it.

## Infrastructure verification (Window 2, from 26 December 2026)

Found in `docs/30-infrastructure-and-field-verification-analysis.md` section 4; corrected under the OpenSpec change
`verify-infrastructure-and-field-readiness`. "Fixed locally" means tested on this computer and not yet committed,
built in CI or deployed.

| ID | Severity | Title | Status |
| --- | --- | --- | --- |
| [DR-39](#dr-39) | High | CI cannot start on GitHub, so the six images have never been built | Open: phase 3 (trigger change and owner instructions) |
| [DR-40](#dr-40) | Medium | An Atlas outage would restart the API in a loop on Railway | Open: health contract waiting for Window 1 |
| [DR-41](#dr-41) | Medium | FCM answers are not classified as FCM documents them | Fixed locally (`fcmService.js`, `channelDelivery.js`) |
| [DR-42](#dr-42) | Medium | Phone alerts have no lifetime, no de-duplication tag and no Android channel | Fixed locally (`fcmService.js`, `pushPolicy.js`, `push.js`) |
| [DR-43](#dr-43) | Low | Every user-visible name says Bell, not ZOOP | Partly fixed: lock-screen and alert texts; page texts in phase 6 |
| [DR-44](#dr-44) | Medium | The baseline and the model cannot be compared on the same real trips | Open: phase 4, after Window 1's answer |
| [DR-45](#dr-45) | Low | ETA predictions and positions expire before a pilot evaluation can use them | Open: phase 5 (separate encrypted field dataset, at most 90 days) |

### DR-39

**CI cannot start.** The workflows run only on pushes to `main` or `production` (`ci.yml`, `containers.yml`), and
GitHub's `main` has an unrelated history. Correction in phase 3: also run on `ci/**`, `enhance/**` and
`integration/**`, with owner-operated push instructions. No push by Claude.

### DR-40

**Railway restarts an unresponsive replica, and the API's check is readiness, which fails while the database is
down.** Correction in phase 3, after Window 1 agrees the health contract: liveness for the platform check,
readiness and dependency health reported separately.

### DR-41

**FCM answers were not classified.** `INVALID_ARGUMENT`, `SENDER_ID_MISMATCH` and `THIRD_PARTY_AUTH_ERROR` were
retried, invalid tokens were kept, `QUOTA_EXCEEDED` was retried after 10 s, and `Retry-After` was ignored.

- **Correction (made):** `classifyFcmAnswer` (design D4): invalid tokens removed; permanent and credential errors
  not retried, credential errors reported in `health()` and the log; 401 retried once with a new access token;
  429 at least 60 s, doubling; 5xx and timeouts with `Retry-After`; no retry past the alert's lifetime.
- **Tests:** `backend/tests/unit/push-delivery.test.js` (every row of D4), `backend/tests/integration/channels.test.js`.

### DR-42

**Phone alerts had no lifetime, tag or channel.**

- **Correction (made):** urgent alerts live at most 1 hour and others 24 hours (`PUSH_URGENT_TTL_SECONDS`,
  `PUSH_NORMAL_TTL_SECONDS`, capped). The tag and collapse key are the notification ID. Android channels
  `urgent_alerts` and `updates`. Deliveries for a resolved incident are not sent, and alerts already shown are
  replaced by "Resolved: …". An unanswered incident keeps escalating after its alerts expire.
- **Tests:** `push-delivery.test.js`, `channels.test.js` ("stale alerts, replacements and receipts"),
  `safety.test.js` ("keeps an unanswered SOS visible and escalating after its phone alerts expired"),
  `frontend/tests/unit/push.test.js`, `pushRegistration.test.js`.

### DR-43

**User-visible names said Bell.** Fixed so far: app name "ZOOP Driver", tracking notice, alert, email and SMS
titles, service worker title. Remaining page texts: phase 6. Package, database and folder names stay.

### DR-44

**Only the ETA method in force is stored** (`trackService.js`). Correction in phase 4: offline replay of recorded
trips once per method, coordinated with Window 1.

### DR-45

**Predictions and positions expire after 30 days.** Correction in phase 5: a separate encrypted field dataset with
at most 90 days' retention; the operational retention stays as it is.

### Status on 26 December 2026, evening (Window 2)

This updates the table above, which stays as it was written. "Fixed locally" again means tested on this computer and
not yet committed, built in CI or deployed.

| ID | Status now | Evidence |
| --- | --- | --- |
| DR-39 | Fixed locally; a green CI run is pending the owner's push | Triggers in `ci.yml`, `containers.yml`; `deploy.test.mjs`; instructions in `docs/field/owner-checklist.md` section 2 |
| DR-40 | Fixed locally, as agreed with Window 1; the container outage checks need Docker CI | `healthService.js`, `healthController.js`, `HEALTH_READY_AFTER_FIRST_SUCCESS`; `app.test.js` (DR-40 cases); `containers.sh` outages; Railway behaviour in `owner-checklist.md` 8.1 |
| DR-41 | Fixed locally (phase 2) | `channels.test.js`, `push-delivery` cases |
| DR-42 | Fixed locally (phase 2) | as above |
| DR-43 | Fixed locally: the web app's name, page titles, alert, e-mail and authenticator texts, the API and AI service titles say ZOOP; the folder, databases, internal headers and the Android package stay as they are | Frontend and Tamil coverage tests; `mfa.test.js`, `totp.test.js`, `password-recovery.test.js`, `safety.spec.js` |
| DR-44 | Fixed locally: the baseline's estimate from the identical position is stored next to the model's (`role: shadow`) | `eta-models.test.js` |
| DR-45 | Fixed locally: an encrypted field dataset with at most 90 days, an audit log and expiry; the operational retention is unchanged | `scripts/tests/field-data.test.mjs`, `docs/field/field-data.md` |
| DR-46 | Fixed locally (below) | `channels.test.js` ("alerts from the simulated data") |
| DR-47 | Open: owner decision (below) | `docs/field/database-verification.md` 4.2 |

### DR-46

**A simulated SOS on a demo site would reach real phones and mailboxes.** With `SIMULATION_ENABLED=true`, the
simulated data planned phone, e-mail and text alerts like the real data, so anyone signed in to a demo account on
their own phone would get a "real" emergency alert. Medium. Fixed locally: `SIMULATION_PHONE_ALERTS` (default
false) records them as skipped and sends nothing. When the owner switches it on for test phones, every such alert
says "Simulated".

### DR-47

**One backup a day can lose a whole school day of safety records.** RPO 24 h covers attendance, handovers, incidents
and acknowledgements too. Medium. Proposed (database-verification.md 4.2): paper as the record of truth during the
pilot; a second daily backup run at 13:00 in India (no cost); Atlas continuous backup (paid) before the pilot grows.
The owner decides.

### Status on 26 December 2026, late (Window 2): DR-47 and the release review

"Fixed locally" means tested on this computer and not yet committed, built in CI or deployed. The release review is
Codex's independent review (`release-review-20261226/01-review.md`, outside the repository); its findings 3 and 6
(Window 1's part) are in Window 1's `docs/33` section 8.

| ID | Review | Severity | Status now | Evidence |
| --- | --- | --- | --- | --- |
| DR-47 | | Medium | Fixed locally: encrypted backups twice a day by default; the residual risk is below | `scripts/tests/backup-schedule.test.mjs` 13, `backup-schedule-drill.test.mjs` (real tools), `recovery.test.js` 10; `docs/test-results/backup-schedule-drill-2026-12-26.json` |
| DR-48 | 1 | High | Fixed locally | `notification-review.test.js` (finding 1 cases) |
| DR-49 | 2 | High | Fixed locally | `notification-review.test.js` (finding 2 cases) |
| DR-50 | 4 | High | Fixed locally | `notification-review.test.js` (finding 4 cases) |
| DR-51 | 5 | High | Fixed locally | `notification-review.test.js` (finding 5 cases) |
| DR-52 | 7 | Medium | Fixed locally | `notification-review.test.js` (finding 7 cases) |
| DR-53 | 6, Window 2's side | Medium | Fixed locally, with Window 1's per-stop method | `test_field_benchmark.py`, `field-data.test.mjs`, `field-schemas.test.mjs`; the review's `benchmark.py` gives 0 |
| DR-54 | | Low | Fixed locally | `foundation.spec.js` (Super Admin status page, three sizes) |
| DR-55 | Acceptance H2 | High | Fixed locally; passed Codex's acceptance run (60 of 61) | `notification-review.test.js`, "acceptance" block, 17 tests |
| DR-56 | Acceptance ETA; integration | Medium | Fixed locally; ready for Codex's verification | `field-data.test.mjs` (partly annotated record); `notification-review.test.js` ("a list from recipientsOf …") |

Each DR-48 to DR-52 test was checked by putting the original defect back: the matching tests failed, and the files
were restored byte for byte.

### DR-47 (fixed locally)

The backup job runs at the times in `BACKUP_TIMES_UTC`, by default `05:00,17:00` UTC (10:30 and 22:30 in India);
Railway's cron is `0 5,17 * * *`, and a test keeps the two equal. Each run is encrypted (AES-256-GCM), signed,
uploaded and read back as before. A failed dump or upload is retried (`BACKUP_ATTEMPTS`, default 2, after
`BACKUP_RETRY_SECONDS`, default 300); missing settings are not retried. Every run is recorded with its scheduled
time and attempts. The restore check runs once a week and again the next run if it failed. The Status page shows
the schedule and the next run. Alerts: one per failed run; one per scheduled time missed by more than 2 hours
(warning); no good backup for 26 hours (critical).

Drill with the real tools (synthetic data): a restore after a loss at 21:00 loses the 400 records written after the
17:00 run, against 20,400 with one run a day. Tampered archives, manifests and keys are refused; a bucket outage is
retried, recorded and alerted, and the newest backup still restores.

**Residual risk:** up to about 12 hours of records (plus the 2-hour grace before an alert) can still be lost, and a
restore needs about 2 hours. During the supervised pilot the paper attendance, handover and incident records stay
the record of truth; after a restore, the office re-enters what the paper shows since the backup's time
(`docs/field/database-verification.md` 4.2). Atlas continuous backup (paid) stays an owner decision before the
pilot grows.

### DR-48

**A delayed push could reach the wrong account on a shared phone** (review finding 1). Signing in on a phone moved
the token's document to the new account without a new ID, and queued deliveries looked the device up by ID alone,
so the second account's phone showed the first account's alert. Fixed: a token is owned by one account and one
session; signing in as another account deletes the old token and expires its queued deliveries; signing out or
ending a session deletes the session's tokens; every lookup and deletion checks the owner. The phone's lock screen
shows only "New message from ZOOP" and a prompt to open the app, never names or places; email and text keep the
full text for office contacts.

### DR-49

**Queued notifications were delivered after access ended** (review finding 2). Fixed: before every socket emit and
every push, email or text attempt, the delivery checks again that the account is active, has the role, still has
the child linked, the permission for the kind and the school. Otherwise it is recorded as withdrawn, with the
reason, and nothing is sent.

### DR-50

**Provider acceptance counted as delivery for escalation** (review finding 4). Fixed: only a socket delivery, a read
or a signed display receipt counts as reaching a person; FCM acceptance (`sent`) does not. Unreached incidents take
the 30-second escalation path, and escalation claims only incidents still open and unacknowledged.

### DR-51

**Alerts could be sent after the incident was resolved** (review finding 5). Fixed: the socket dispatcher and all
channel retries check the incident before sending; escalation rechecks it when claiming; replacements ("Resolved: …")
are claimed one at a time with a takeover after 2 minutes, retried up to 3 times, and found by resolved incident,
not from the oldest 500 rows. Tested with retries, delays, concurrent resolution and a restarted dispatcher.

### DR-52

**The simulated-alert switch was checked only when planning** (review finding 7). Fixed: switching
`SIMULATION_PHONE_ALERTS` off now also stops queued retries and replacements; they are recorded as skipped.

### DR-53

**The field ETA comparison counted fallback and late estimates** (review finding 6). Window 2's part: the export
takes the method per stop (`points[i].method`, from Window 1), falling back to the record's method for older
records; the benchmark keeps only estimates made and positioned before the arrival, measures look-ahead from when
the estimate was made, and reports what it left out and why.

### DR-54

**The Status page's history table could not be scrolled with the keyboard on a phone** (axe
`scrollable-region-focusable`, found by the new Super Admin browser test). Fixed: the scrolling area is focusable and
named. The table's "Daily backup" row is now "Backups".

### DR-55

**A reassigned or demoted office account still received queued office alerts** (Codex's acceptance check of the
corrections, `release-review-20261226/acceptance/results.md`, 26 Dec, two H2 failures). DR-49's check left two gaps.
First, watch alerts (route deviation, GPS loss and the rest) were stored without their trip, so the school check
found no school. Second, the permission rule was a list of kinds that left out `gps_lost`, `gps_recovered`,
`offline`, `back_online`, `stop_missed`, `early_arrival` and `no_adult`. High. Fixed: every office notification now
stores its audience when it is created: the permission, role or schools for which its people were chosen. The same
check runs again just before every socket, push, email, text and "Resolved" replacement. The categories:

| Notification | Audience checked before delivery |
| --- | --- |
| Trip watch alerts (deviation, stops, speed, GPS, phone signal) and "no adult at the stop" | `tracking.view_all` and the trip's school |
| Urgent incidents and escalations to designated people | the incident's school |
| The same when the school's staff were chosen | the school and `trips.manage` or `tracking.view_all` |
| The last escalation step | still Super Admin |
| System alerts / storage and backup alerts | `system.monitor` / `system.recovery` |
| Document expiry reminders | `fleet.manage` and one of the bus's schools |
| Family notifications | unchanged: the child still linked (DR-49) |

Notifications stored before this change are checked by a complete kind list and their trip's or incident's
school. The "Resolved" replacement path was found to skip the check altogether during this review; it now checks too.
Tested through the real admin API (school reassignment, role change, grants) with the alert waiting in the queue;
putting the old behaviour back makes 14 to 16 of the 17 tests fail.

### DR-56

**Two gaps left after DR-53 and DR-55** (Codex's acceptance run, 60 of 61, 26 Dec). First, in an ETA record whose
points carry the per-stop method only in part, a stop without it was exported with the record's method ("model").
It is now unknown, left out and counted; only a legacy record, where no point carries the field, keeps the
record's method. Second, Window 1's `tracking_unreliable` escalation is stored without an audience, so after the
merge a responder who lost the staff permission, or a demoted Super Admin, could still receive it while queued.
`recipientsOf` now returns its list with the audience it was chosen by, and `toUsers` stores it when the caller
gives none, so the notification is rechecked before delivery with no change to Window 1's code;
`tracking_unreliable` is also office-only. Medium. Both tests fail when the old behaviour is put back.

