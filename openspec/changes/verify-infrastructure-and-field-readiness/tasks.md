# Tasks

Kinds of work:

- **[A]** automated on this computer, with local evidence;
- **[C]** owner-operated CI on GitHub, read here;
- **[P]** physical devices, a bus or people;
- **[E]** external accounts or cloud.

Every [P] and [E] item needs the owner's approval and supervision. Hours are this window's working time. Nothing is
pushed, deployed, sent to a real person or changed in Atlas by this window.

## 0. Before implementation

- [x] 0.1 The owner approves this change, chooses the optional items and answers the open questions of `design.md`
- [x] 0.2 [A] Branch `enhance/infrastructure-verification` from `6283b81` in `.claude/worktrees/infra`; first commit: `docs/30` and this change (0.5 h)
      Note: the branch exists at `6283b81` (created 26 Dec, before the owner took over all Git); it has no commits. The commits are the owner's. Verified 26 Dec (final audit): `enhance/infrastructure-verification` from `6283b81` in `.claude/worktrees/infra`; one commit (`82fa5e6`) holds docs/30, this change and the work.
- [x] 0.3 [A] Interfaces for Window 1 (`design.md`, "Interfaces with Window 1") handed to the owner to pass on; answers recorded (0.5 h)

## 1. CI and containers (`container-verification`)

- [x] 1.1 [A] CI also on pushes to `ci/**`, `enhance/**`, `integration/**` (0.5 h). Accepted when: the workflow tests pass and `main`/`production` triggers are unchanged
- [x] 1.2 [A] Container test additions: non-root, image contents, outages, crash, resources, backup to a TLS MinIO bucket (2 h). Done except the MinIO bucket: it would need a new third-party image pinned by digest, and the S3 path stays covered by the fake bucket of the script tests (`backup-offsite.test.mjs`). Accepted when: `bash -n` and the extended deploy tests pass here; the real run is 1.4
- [x] 1.3 [A] Owner instructions: option A for the baseline, the enhancement branch, how to read and send back the results (0.5 h)
- [ ] 1.4 [C] Owner: run option A on `6283b81`, later push the enhancement branch; send the logs
- [ ] 1.5 [A] Correct what CI finds; repeat 1.4 until both workflows are green (depends on 1.4; time depends on the findings)
- [x] 1.6 [A] Only if approved with Window 1: readiness after the first success (DR-40), with unit and container checks (1 h)

## 2. Alert delivery (`alert-delivery-verification`)

- [x] 2.1 [A] FCM answer classification (DR-41) with unit tests for every row of `design.md` D4 (1.5 h)
- [x] 2.2 [A] Lifetime, tag, collapse key and channel in the FCM message (DR-42), with unit tests (0.5 h)
- [x] 2.3 [A] Guarded delivery-test sender: allow-list, simulation only, validate-only by default (1 h)
- [x] 2.4 [A] Device receipt from the service worker and its server address, with tests (1 h)
- [x] 2.5 [A] Four-stage delivery report (1 h)
- [x] 2.6 [A] Delivery test plan: cases, test accounts, devices, expected results and evidence (1 h)
- [x] 2.7 [A] Optional, after approval of the packages: Android push plugin with both channels, browser provider (2.5 h)
- [ ] 2.8 [E] Owner: Firebase project (free plan), server key, `google-services.json`, browser configuration, set only on the test deployment
- [ ] 2.9 [P][E] Delivery test session on the test devices, after approval of the session and Window 1's final emergency workflow

## 3. Android field verification (`android-field-verification`)

- [x] 3.1 [A] Field-test build type, its name and ID, and the test sending interval on simulated trips only (1 h)
- [x] 3.2 [A] GPS session evidence report with tests on generated trips (1.5 h)
- [x] 3.3 [A] Android test plan with exact instructions, the Android-versus-app table and record sheets (2 h)
- [x] 3.4 [A] Build the field-test APK, record its checksum and manifest (0.5 h)
- [x] 3.5 [A] Approved 25 Dec: native foreground location service with its own SQLite queue, sampling separate from sending, JUnit and on-device tests (replaces the plugin-callback fix of R-1)
- [ ] 3.6 [P] Owner: run the plan on two phones and send the evidence (2–3 days of field time)
- [ ] 3.7 [A] Record the results in `docs/25` section 6 from the evidence only (0.5 h)

## 4. Supervised pilot (`supervised-pilot`)

- [x] 4.1 [A] Staged pilot plan with gates, role instructions (English and Tamil drafts), forms and sheets (2.5 h)
- [ ] 4.2 [P][E] Stages 1 to 4, after deployment, each started with the owner's approval
- [ ] 4.3 [P][E] Written safety approval (owner and school) and the lawyer's confirmation of `docs/22`, then stage 5
- [ ] 4.4 [A] Pilot report from the records only (0.5 h after the data exists)

## 5. Database (`database-verification`)

- [x] 5.1 [A] Query-plan check of the busy queries on an isolated local database, with a test (1.5 h)
- [x] 5.2 [A] Read-only Atlas check that writes nothing (0.5 h)
- [x] 5.3 [A] Restore drill with recovery point and recovery time, temporary `mongod` only (1 h)
- [x] 5.4 [A] Atlas verification procedures: transactions, concurrency, constraints, TTL, migrations, users, TLS, network, recovery, backups, limits (1 h)
- [ ] 5.5 [E] Owner: read-only Atlas user and a temporary IP entry; run 5.1 and 5.2 on Atlas; send the outputs
- [x] 5.6 [A] DR-47: encrypted backups twice a day (`BACKUP_TIMES_UTC`, Railway cron `0 5,17 * * *`), retries,
      per-run records, missed-run and failure alerts, the schedule on the Status page; a drill with the real tools;
      the remaining risk and the paper fallback in `docs/field/database-verification.md` 4.2 (added 26 Dec)

## 6. ETA field benchmark (`eta-field-benchmark`)

- [x] 6.1 [A] Observation, prediction and result formats as JSON schemas; Window 1 confirms (0.5 h)
- [x] 6.2 [A] Benchmark metrics module with known-answer tests (2 h)
- [x] 6.3 [A] Privacy-preserving export of pilot observations and predictions (DR-45) (1 h)
- [x] 6.4 [A] Shadow replay for the method not in force (DR-44) (1.5 h). Changed in implementation: the server stores the baseline's estimate from the identical position next to the model's (`role: shadow`) instead of a later replay, so both rest on identical inputs (design D11). A shadow model while the baseline is in force needs a shadow mode from Window 1.
- [x] 6.5 [A] Observer's arrival form and procedure (0.5 h)
- [x] 6.7 [A] Release review finding 6 (with Window 1): method per stop (`points[i].method`); only estimates made
      and positioned before the arrival; look-ahead from `madeAt`; what was left out reported (added 26 Dec)
- [ ] 6.6 [P] Pilot data collected; benchmark report labelled `field` (after at least 12 service days)

## 7. Monitoring (`operational-monitoring`)

- [x] 7.1 [A] Metrics module and its hooks (requests, GPS, sockets, process, database reads), with tests (2 h)
- [x] 7.2 [A] Snapshot in the health history, `GET /api/v1/system/metrics`, Status page section, with tests (1.5 h)
- [x] 7.3 [A] Alert rules with cooldown and "resolved", with tests (1.5 h)
- [x] 7.4 [A] Log-privacy check, its CI step, redaction tests (0.5 h)
- [x] 7.5 [A] Outside uptime workflow, scheduled hourly (0.5 h)
- [ ] 7.6 [E] After deployment: an alert rule triggered on purpose reaches Super Admin; Railway's resource view read

## 8. GPS datasets and replay (`gps-replay-datasets`)

- [x] 8.1 [A] Trace format, schema and the "synthetic only in Git" test (0.5 h)
- [x] 8.2 [A] Seeded generators for the eleven scenarios (2 h)
- [x] 8.3 [A] Replayer and checker, run against the local backend and simulation database (2 h). Run through the real positions API on the isolated test databases (`gps-replay.test.js`, 11 of 11); the command against a running simulation backend is ready but was not run here.
- [x] 8.4 [A] Encrypted export of real trips outside Git (0.5 h)

## 9. Battery and data (`mobile-resource-measurement`)

- [x] 9.1 [A] `adb` collection and analysis, tested on recorded command outputs (1.5 h)
- [x] 9.2 [A] Measurement procedure (0.5 h)
- [x] 9.3 [A] Safety cost of longer intervals by thinning recorded traces (0.5 h)
- [ ] 9.4 [P] Owner: measurement runs on two phones (about 2 days of field time)
- [ ] 9.5 [A] Recommendation from the measurements, for the owner's safety review (0.5 h)

## 10. Regression and report

- [ ] 10.1 [A] Full regression (1.5 h). Accepted when every suite passes, with no test removed or weakened:
      backend, frontend, scripts, Python, browser, lint, `openspec validate --all --strict`, gitleaks and `npm audit`
      Run on 26 Dec: every suite passes (report section 3); gitleaks is replaced here by a pattern scan and runs in
      CI after the owner's push, so this stays open until that run.
- [x] 10.2 [A] DR-39 to DR-45 appended to the defect register; runbook pointers (0.5 h)
- [x] 10.3 [A] Final report per finding, production-readiness checklist, supervised pilot checklist (1.5 h)
      Done in `docs/32-infrastructure-verification-report.md`.
- [x] 10.4 [A] Release review of 26 Dec (findings 1, 2, 4, 5, 7) and Codex's acceptance check (H2): corrections with
      regression tests that fail when each defect is put back; DR-48 to DR-55 in the defect register (added 26 Dec)

**Total [A]:** about 46 hours (5 to 6 working days), plus 3.5 hours for the optional items 2.7 and 3.5, plus the CI
corrections of 1.5.
