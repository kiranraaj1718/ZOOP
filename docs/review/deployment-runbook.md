# Deployment runbook and checklists (Railway + existing Atlas)

Prepared 25 December 2026 by the independent review; updated the same day for the deployment files of
`enhance/deployment-readiness` ([deploy/README.md](../../deploy/README.md)). **Nothing in this document has been
carried out.** Every step
marked **[approval]** needs the owner's explicit approval at that moment; an approval for one step does not cover
the next. Secrets are typed only into Railway's variables or the owner's password manager, never into Git, chat,
tickets or logs. The architecture is the one in [the review, section 4](deployment-readiness-review.md#4-recommended-railway-architecture);
defect IDs refer to the [defect register](defect-register.md).

Roles used below: **Owner** (accounts, payments, Atlas, approvals), **Developer** (code, builds, checks).

**The step-by-step order with exact commands, times and the work of each window is
[deployment-guide.md](deployment-guide.md) (25 December evening); where the two differ, the guide is newer, except
its section 4 (GitHub), which section 1 below replaces (27 December 2026).** This
runbook keeps the checklists it refers to.

## 0. Preconditions (must all be true before step 1)

- [ ] Release candidate green on GitHub: both workflows (CI and Containers) passed on the exact commit to deploy. On 27 December 2026 that is the merge of the independently verified Task 6.6 into `9144e16` on `integration/zoop-release` (after its approved push), or `9144e16` itself on `ci/zoop-freeze-20261226` **[approval: push]**.
- [ ] DR-11 Android configuration (done: release https only, signing from an ignored `keystore.properties`); the owner's signing key made (guide section 13) **[approval]**.
- [ ] Owner has checked Atlas Network Access and removed `0.0.0.0/0` (DR-07).
- [ ] Owner decisions recorded: demo or real mode (`SIMULATION_ENABLED`), custom domain or `*.up.railway.app` (DR-31), single operator or per-school isolation (DR-09), Atlas tier (DR-15).
- [ ] Two people available for the deployment window (one operates, one checks); 3–4 hours; not during school travel times (avoid 06:30–09:30 and 14:30–18:00 IST).

## 1. GitHub: repository, branches and the deployment push

The repository is the **public** `kiranraaj1718/ZOOP` under the owner's personal account (the owner's decision of
26 December 2026), never a work account, organisation or credentials. Branch protection and the Railway connection are
in [deploy/README.md, GitHub](../../deploy/README.md#github). The earlier plan (a private repository, a merge into
`main`, the `baseline-2026-12-23` tag, GitHub Pro) is superseded: GitHub's `main` has an unrelated, README-only
history and is not used for releases. In short:

1. Only the owner pushes, and each push needs approval. Never `--force`.
2. Before a push: `git status` clean; `gitleaks git . --config .gitleaks.toml --redact` prints "no leaks found".
3. Work goes on its own branch (`enhance/**`, `ci/**` or `integration/**`). Both workflows run on every push there;
   nothing deploys from these branches. A release is built by merge commits, so every verified commit keeps its ID.
4. Protect `production` with a ruleset (free on a public repository): required checks `javascript`, `python`,
   `secrets` and `images`, no force push, no deletion.
5. **Deploying is a separate, approved step:** `git push origin <green commit>:refs/heads/production`, only for a
   commit on which both workflows passed. Railway builds only `production`, and only after the checks pass on that
   commit.

## 2. Accounts and services (Owner)

1. **[approval: purchase]** Railway **Pro** (USD 20/month, includes USD 20 usage). Set a usage alert/limit in Railway billing (e.g. alert at USD 30, hard limit USD 50).
2. **[approval]** Cloudflare R2 bucket per docs/18 section 9 (private, Asia-Pacific hint, bucket-scoped *Object Read & Write* token, lifecycle `bell/daily/` 15 d and `bell/weekly/` 57 d, bucket lock 7 d on `bell/`).
3. **[approval]** Firebase project (only if DR-08 client work is approved; otherwise leave FCM unset).
4. **[approval]** SMTP provider for office email and recovery (optional); SMS provider only after TRAI DLT registration (optional).
5. **[approval: purchase]** Custom domain if chosen (DR-31).

## 3. Database migration checklist (Atlas, existing cluster)

| # | Step | Check |
| --- | --- | --- |
| 3.1 | From the development machine, add its **current** IP to Atlas Network Access (temporary, with a comment and expiry) | Atlas shows the entry; `0.0.0.0/0` absent |
| 3.2 | **Backup first:** `npm run backup -- --target atlas` (encrypted) and keep it off the laptop too | Backup folder has manifest + archives; `npm run restore-check` passes |
| 3.3 | `npm run check-atlas` | TLS, transactions, change streams OK; only hostname printed |
| 3.4 | `npm run storage-report -- --target atlas` | Below 70 % of the tier |
| 3.5 | **[approval: Atlas change]** `npm run prepare-database` (dry run), review the list (9 new collections, new indexes, `attendant` role, Super Admin gains new permissions — docs/27 section 3.1), then `npm run prepare-database -- --apply` with an administrative user that is **not** given to the server | Dry run afterwards reports nothing missing |
| 3.6 | **[approval]** Atlas → Database Access: app user `readWrite` on `bell` and `bell_sim` only; custom role `bellBackupJob` and its user (docs/18 section 9); long random passwords | Backend's production check refuses admin roles (docs/23) |
| 3.7 | **[approval]** Role decision of docs/27 section 3.2 (Transport Admin and `trips.close_exception`), done in the Roles page as Super Admin (audited) | Audit log entry |
| 3.8 | Remove the development machine's IP when done (or keep it only while needed) | Network Access shows Railway IPs only (after step 4.7) |

Rollback for this section: the new collections and indexes are harmless to the older code (docs/27 section 3.1); restoring the 3.2 backup into **new** database names is the last resort (section 6).

## 4. Railway deployment runbook

### 4.1 Project

1. New project `bell`, environment `production`, region **Southeast Asia (Singapore)** (`asia-southeast1-eqsg3a`). Optional second environment `staging` (same services, `SIMULATION_ENABLED=true`, only `bell_sim`); recommended for the first deployment, deleted or slept afterwards to save cost.
2. Replace `OWNER/bell` in `.railway/railway.ts`, then `cd .railway && npm ci && railway link && railway config plan`. Check the plan: six services, Singapore, source branch `production` with "wait for CI", the Dockerfile paths and health paths of 4.2, replicas 1, cron on `backup`, and **no variables**. Then `railway config apply`. (Without the IaC engine: create the same in the dashboard.)

### 4.2 Services (as defined in `.railway/railway.ts`)

| Service | Dockerfile | Health check | Settings |
| --- | --- | --- | --- |
| `redis` | `deploy/redis/Dockerfile` | none (api readiness reports it) | Memory only, password, command list; restart Always; no domain |
| `osrm` | `deploy/osrm/Dockerfile` | `/nearest/v1/driving/76.9558,11.0168` | Map built into the image (2 MB source in Git, no download); port 5000; restart Always; no domain |
| `ai` | `deploy/ai/Dockerfile` | `/livez` (no key) | 1 worker; model `eta-lgbm-1.0.0` in the image; port 8000; restart Always; no domain |
| `api` | `deploy/api/Dockerfile` | `/api/v1/health/ready` (ready only with a prepared database) | **Replicas 1**; port 4100; draining 15 s; restart Always; serverless off; **static outbound IPs on** (dashboard); no domain |
| `web` | `deploy/web/Dockerfile` | `/healthz` (Caddy) | **Public domain** (dashboard: generate `*.up.railway.app` or attach the custom domain, target port 8080); restart Always |
| `backup` | `deploy/backup/Dockerfile` | none | Cron `0 5,17 * * *` (UTC; equal to `BACKUP_TIMES_UTC`, DR-47); restart Never; **static outbound IPs on** (dashboard); no domain |

### 4.3 Variables (values only in Railway)

Copy each section of [`deploy/production.env.example`](../../deploy/production.env.example) into that service's Variables tab and replace every `<placeholder>`. A test (`scripts/tests/deploy.test.mjs`) proves the `api` section passes the backend's production settings check. Points to watch:

- `api`: `PORT=4100` (not `BACKEND_PORT`), `HEALTHCHECK_HOSTS=healthcheck.railway.app`, `CLIENT_IP_HEADER=x-real-ip`, `MONGODB_URI=mongodb://unused.invalid:27018/` (placeholder, DR-20; since the integration no longer needed with `MONGODB_TARGET=atlas`, and still accepted), `OSRM_URL=http://osrm.railway.internal:5000`, `MFA_REQUIRED_ROLES=transport_admin,transport_staff` (DR-14), `SIMULATION_ENABLED=false`.
- `web`: only `API_UPSTREAM=api.railway.internal:4100` (`PORT` is Railway's).
- `ai` and `api` share `AI_INTERNAL_KEY`; `redis` and `api` share the Redis password (`REDIS_PASSWORD`, in `REDIS_URL`). A Railway reference variable (`${{ai.AI_INTERNAL_KEY}}`, `${{redis.REDIS_PASSWORD}}`) keeps them equal.
- `backup`: the backup user's address, the encryption key and the R2 settings.

Generate secrets on the owner's machine (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`; for the Redis password `randomBytes(24).toString('hex')`), paste into Railway, store in the password manager. Keep `BACKUP_ENCRYPTION_KEY` and `MFA_ENCRYPTION_KEY` in the password manager: losing them loses the backups / every second factor.

### 4.4 to 4.10 Sequence

4.4 **[approval: deploy]** `git push origin <approved commit>:refs/heads/production`. Railway builds all six images once the GitHub checks pass. `redis`, `osrm` and `ai` become Active first (the map is built during the image build, about a minute).
4.5 `api` becomes Active only when `/api/v1/health/ready` answers 200. If 3.5 was skipped, or the static IPs are not yet allowed in Atlas, the health check keeps failing and Railway gives up after the timeout: nothing was replaced. Do 3.5 / 4.7, then redeploy.
4.6 Deploy `web`; open `https://<domain>/` — login page loads; `https://<domain>/api/v1/health` returns `{"status":"ok"}`.
4.7 **[approval: Atlas change]** Before 4.4: turn on static outbound IPs for `api` and `backup` (dashboard), then copy the static outbound IPs shown for `api` and for `backup` into Atlas Network Access as `/32` entries with comments; remove the development machine's entry when no longer needed.
4.8 Run the smoke tests (section 7). Any failure of S1–S6: stop and roll back (section 6).
4.9 Trigger `backup` once manually; perform the backup verification (section 5).
4.10 Record in docs/18: deployment id per service, commit, time, who, smoke-test results, page times.

## 5. Backup verification procedure

Before go-live, then weekly (Monday morning), and after any change to the backup service:

1. Railway → `backup` → last run: exited 0; log line `backup ok: <stamp>, <n> documents, off-site verified`.
2. Bell → Status page (Super Admin): last backup run shown as successful, no backup alert.
3. R2 dashboard: objects under `bell/daily/<stamp>/` (archives + **manifest last**); first run of an ISO week also under `bell/weekly/`; object sizes plausible (~8 MB expected for Atlas data; record the real figure).
4. Confirm the bucket lock rule (7 days) and lifecycle rules are listed on the bucket.
5. Restore proof, from the development machine with the key: `npm run restore-check -- --from s3` — passes (counts, ID checksums, indexes match the manifest; temporary server removed).
6. Sunday runs: the job's own restore check passes (`backupRuns` entry with restore result); a missed week raises the Super Admin alert — confirm the alert once by reading the Status page on day 8 if a check is skipped.
7. Quarterly drill **[approval]**: `npm run restore -- --suffix restored_<date> --from s3` into new databases on the local MongoDB (never over the running ones), compare, then delete the drill copies.
8. Key check: the owner confirms `BACKUP_ENCRYPTION_KEY` is in the password manager and **not** in the bucket.

## 6. Rollback procedure

Decide quickly; rollback is cheaper than debugging in production while buses run.

| Situation | Action |
| --- | --- |
| A new deployment of one service misbehaves | Railway → service → Deployments → previous successful deployment → *Redeploy*. Services are independent; roll back only the one that changed |
| Frontend broken, backend fine | Roll back `web` only |
| Backend broken after a code change | Roll back `api`; if the change added collections/indexes they are harmless to the older code (docs/27 section 3.1) |
| Whole Railway deployment unusable during school hours | Announce to the office (phone); drivers use the fallback procedure of the pilot checklist; run the previous release locally (`9144e16`, branch `ci/zoop-freeze-20261226`, until a later release is green) with `MONGODB_TARGET=atlas` (needs the laptop IP in Atlas) or `local` |
| Data damaged | Stop writes (scale `api` to 0); **[approval]** restore the last verified backup into **new** databases (`npm run restore -- --suffix restored_<date> --from s3`, target `RESTORE_MONGODB_URI`), verify, then point `MONGODB_DB_LIVE`/`MONGODB_DB_SIMULATION` at them and redeploy `api`. Never restore over the running databases. Check Atlas storage first (two copies need twice the space) |
| Secret leaked | Rotate in this order: Atlas user password → `MONGODB_ATLAS_URI`; `JWT_SECRET` (ends every session); `AI_INTERNAL_KEY`; R2 token; redeploy. `MFA_ENCRYPTION_KEY` cannot be rotated without re-enrolling every factor |
| Git | Do not move `production` backwards (its ruleset forbids force-push). Redeploy the previous Railway deployment first, then move `production` forward to a commit with the previous release's files, as in "Rolling back a merged release" below |

### Rolling back a merged release

For example from the Task 6.6 release (`integration/zoop-release`) back to `9144e16`. Nothing is force-pushed and no
verified commit is rewritten.

1. **Service, at once:** Railway → each changed service → Deployments → the last deployment of the previous release →
   *Redeploy*.
2. **Git, so that `production` matches**, in a new worktree:

   ```sh
   git fetch origin
   git worktree add -b rollback/to-<previous> ../zoop-rollback origin/production
   cd ../zoop-rollback
   git restore --source=<previous> --staged --worktree :/     # every file as in the previous release
   git commit -m "Roll back to <previous>"
   [ "$(git rev-parse HEAD^{tree})" = "$(git rev-parse <previous>^{tree})" ] && echo same-files   # must print same-files
   git push origin rollback/to-<previous>                  # [approval]; wait for both workflows to pass on it
   git push origin HEAD:refs/heads/production             # [approval: deploy]; a fast-forward
   ```

3. **Data:** what the release wrote stays, and the older code reads it. Task 6.6 only: if `PICKUP_WAITING` was ever
   on, run the data step in `openspec/changes/add-manual-notifications/design.md` ("Rollback") so that no pending
   request alert is delivered after the rollback. A restore is only for damaged data (the row "Data damaged" above).
4. Record the incident, and the commit `production` now points to.

## 7. Post-deployment smoke tests

Use simulation data and demo accounts only; never create test records in `bell` (live). Record pass/fail, time and the person.

| # | Test | Pass when |
| --- | --- | --- |
| S1 | `GET https://<domain>/api/v1/health` | 200 `status: ok` |
| S2 | Signed in as Super Admin, System Status page (or `GET /api/v1/health/ready` with that login) | `database`, `cache`, `routing`, `ai` all `up`; `etaMethod: model` (DR-06). From outside without a login the address answers 401 and names nothing (DR-21); Railway's checker reads it through `HEALTHCHECK_HOSTS` |
| S3 | `npm run check-client-address -- --url https://<domain>` | **PASS** (DR-12) — if FAIL, stop before real users |
| S4 | Response headers of `/` | CSP equal to `shared/csp.js`, HSTS, `nosniff`, `Referrer-Policy: no-referrer`; `/api/*` has the API policy and `Cache-Control: no-store` |
| S5 | Cookie | `bell_refresh` is `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` |
| S6 | Login per role (simulation): Super Admin (second factor asked), Transport Admin (second factor if required), Staff, Driver, Attendant, Parent, Student | Each reaches its own portal; Super Admin sees Audit log and Sessions, Transport Admin does not |
| S7 | Live tracking | Start a simulated trip; office live map moves; parent of a child on that bus sees it; parent of another child does not; tracking ends at drop-off |
| S8 | WebSocket | Socket stays connected > 10 minutes idle (Railway HTTP idle limit is 60 s; WebSockets exempt) |
| S9 | Optimisation | One optimisation run completes (OSRM + AI); proposal visible; nothing approved |
| S10 | ETA | Parent view shows ETA; `/health/ready` says model |
| S11 | Redis fallback | Temporarily stop `redis` (staging only): app keeps working, readiness `degraded` |
| S12 | Safety alert | Simulated SOS: office alert appears; escalation timer behaves; parent in-app notification arrives (no push to a closed phone until the native plugin of DR-08 is in) |
| S13 | Administrative closure | On a simulated abandoned trip: refused without reason; closes with reason; audit entry |
| S14 | Rate limit | 6th wrong login for a made-up account from one address within 15 minutes refused (covered by S3) |
| S15 | Not exposed | `api`, `ai`, `osrm`, `redis` have no public domain; `/api/v1/docs` and `/openapi.json` return 404 in production |
| S16 | Performance | `k6 run --env SITE_URL=https://<domain> scripts/load/deployed-site.js` (read-only) passes; page times of the live map and a trip recorded (DR-17). The browser suite runs only against the local setup |
| S17 | Logs | No `error`/`fatal` lines in `api`, `ai` after 30 minutes; no secret or e-mail address visible in logs |
| S18 | Capacity | `verify-capacity-and-scale` task 3 on staging (simulation data only); Atlas ops/s and connections recorded (DR-15) |
| S19 | Railway health | All six services Active; `api` log shows `backend started` on `::` port 4100, `Redis connected`, `MongoDB connected`; no `MongoDB connection refused` |
| S20 | Health checker scope | From outside, `curl -H 'Host: healthcheck.railway.app' https://<domain>/api/v1/city` is not answered with data (Railway routes by host; the api would refuse it with 403 anyway) |

## 8. Physical Android device testing checklist

Prerequisites: release APK **signed** and built for the final address (DR-11, DR-31); two phones — one Android 13+, one of the drivers' actual budget models (record maker, model, Android version, app version); simulation environment; office live map open on a computer; a stopwatch.

**Installation and permissions**

- [ ] I1 Install APK from the owner's copy; "Install unknown apps" allowed for that source only, then revoked.
- [ ] I2 First start: location "while using the app" + precise; notifications allowed; battery Unrestricted; maker-specific autostart/background settings (Xiaomi/Redmi/Poco, Oppo/Realme/Vivo) per docs/25 section 3.
- [ ] I3 Login with a driver account; logout; login again; wrong password shows the normal refusal.
- [ ] I4 App shows only the Bell site; an external link opens in the phone's browser, not inside the app.
- [ ] I5 Release build: `chrome://inspect` on a computer cannot attach to the WebView (debugging off).

**Tracking cases** (docs/25 D1–D14, each with the server's positions as evidence)

- [ ] D1 locked 20 min · [ ] D2 other app 10 min · [ ] D3 flight mode 5 min while moving · [ ] D4 location refused · [ ] D5 approximate only · [ ] D6 location revoked mid-trip · [ ] D7 GPS off mid-trip · [ ] D8 app swiped away · [ ] D9 trip completed · [ ] D10 battery over 1 h locked (< 8 %/h target) · [ ] D11 battery saver / Optimised · [ ] D12 mock location · [ ] D13 phone restart · [ ] D14 logout mid-trip

**Additional cases from this review**

- [ ] A1 Weak network (one bar / 2G-only setting) for 15 min: positions arrive late but in order; office shows Delayed, not Live.
- [ ] A2 Phone call during a trip (cellular data paused on some networks): queue drains afterwards.
- [ ] A3 Low storage (< 500 MB free): app still queues and sends.
- [ ] A4 Time zone/clock wrong by 10 minutes on the phone: server accepts or rejects as designed; office sees it.
- [ ] A5 Attendant on a second phone (browser): attendance and handover work; attendant cannot send GPS (403).
- [ ] A6 SOS hold button on the driver phone: office alert within seconds; no double alert on repeated taps.
- [ ] A7 Tamil interface on the driver phone: all trip, SOS and completion texts understandable to a native speaker.
- [ ] A8 After 8 h with the app installed and no trip, no location notice and no battery use by Bell.

Record results in docs/25 section 6 (date, phone, Android, app version, result, evidence). A case is passed only with server-side evidence.

## 9. Supervised real-bus pilot checklist

**Before the day**

- [ ] All of section 8 passed on the phone that will be used; failures accepted in writing by the owner.
- [ ] Parents' consent and privacy notice per docs/22 and docs/24; parents told that alerts arrive **only in the app** (DR-08) and that the office will phone them in an emergency.
- [ ] One route, one bus, one driver, one attendant, a small number of children; school, driver and attendant briefed; responders named on the school page (docs/21 line 399) so safety alerts reach a person, not only Super Admin.
- [ ] Office supervisor with the live map and the incident page open for the whole trip; the supervisor's phone numbers of driver, attendant and school written on paper.
- [ ] Paper attendance list as the authoritative fallback; driver knows the trip still runs if the app fails.
- [ ] Backup verified in the last 7 days (section 5); rollback contact list ready.
- [ ] Real mode (`SIMULATION_ENABLED=false`) or a clearly separated live school; no demo accounts in live data; Super Admins enrolled in second factor; Transport Admin second factor required (DR-14).

**During the trip**

- [ ] Driver starts the trip only at the planned time; office confirms "Live" within 30 s.
- [ ] Supervisor notes every gap in tracking (time, place, office status) and every wrong ETA larger than 5 minutes.
- [ ] Attendance marked per stop; evening handover choices used as designed (parent, named adult, or child stays on the bus).
- [ ] No test SOS on a real trip unless announced to the school beforehand.
- [ ] Trip completed by the driver; the app refuses completion while a child is marked on board.

**After the trip**

- [ ] Compare paper attendance with the app; every difference explained.
- [ ] Positions per minute and gaps read from the server; battery used on the phone recorded.
- [ ] ETA error per stop recorded (feeds `evaluate-ai-on-real-trips`).
- [ ] Driver's, attendant's and two parents' feedback recorded (Tamil wording issues listed).
- [ ] Owner decides: repeat, widen to more buses, or stop. Real-world results written to docs/25 section 6 and the final report; nothing is claimed beyond what was observed.

## 10. Final deployment checklist (one page)

- [ ] Preconditions of section 0 complete
- [ ] GitHub private repo under the personal account, identity decided, secret scan clean, pushed by the owner; `main` protected if on GitHub Pro (section 1, guide section 4)
- [ ] Railway Pro, Singapore, usage limit set (section 2)
- [ ] Atlas: `0.0.0.0/0` removed; backup taken; `prepare-database --apply` done; least-privilege users (section 3)
- [ ] `.railway/railway.ts` applied (plan checked); variables from `deploy/production.env.example`; `api` single replica, no public domain; static outbound IPs on `api` and `backup` allowed in Atlas (section 4)
- [ ] Containers workflow green on the deployed commit (the container test never ran on the developer computer: no Docker there)
- [ ] Smoke tests S1–S20 recorded; S3 PASS (section 7)
- [ ] First R2 backup verified and restore-checked (section 5)
- [ ] Rollback tested once on staging: redeploy previous `web` and `api` deployments (section 6)
- [ ] Android release signed, built for the final domain, D1–D14 + A1–A8 recorded (section 8)
- [ ] Supervised pilot checklist prepared and briefed (section 9)
- [ ] docs/18 updated with what was really done; no real-world claim without evidence
