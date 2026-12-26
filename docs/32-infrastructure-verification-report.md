# ZOOP infrastructure and field verification: final report (Window 2)

Written on 26 December 2026 for the owner and management. Branch `enhance/infrastructure-verification`, from
`6283b81`, in `.claude/worktrees/infra`. **Everything here is uncommitted.** The owner makes all commits and every
change outside this computer.

Words used below:
- **Locally verified** means tested on this computer by the tests named. It does not mean built in CI, deployed, or
  tried on a phone or a bus.
- **Synthetic** means generated data. It is never field evidence.
- Nothing in this report was run on Docker, Railway, Atlas, Firebase, R2, a phone or a bus. Those rows say
  **pending**.

The plans this report points to:
- Owner steps in order: [field/owner-checklist.md](field/owner-checklist.md)
- Pilot: [field/pilot-plan.md](field/pilot-plan.md)
- Defects: [review/defect-register.md](review/defect-register.md), DR-39 to DR-55
- Window 1 interfaces, overlapping files and merge steps:
  [review/window1-integration-notes.md](review/window1-integration-notes.md)
- The independent release review (Codex, `release-review-20261226`, outside the repository): section 2.1 below

## 1. Per finding

### 1.1 Android background GPS (P0)

| | |
| --- | --- |
| Before | A community plugin ran the foreground location service, but positions entered the phone's queue (IndexedDB) only on a JavaScript timer in the WebView. |
| Problem | Risk R-1 (`docs/30` 3.1, no defect number): Android may slow WebView timers with the screen off, so positions could stop while the notice still showed. |
| Changes | A native foreground service of type location (`TrackingService`, not exported) runs while a trip runs. It writes fixes to its own SQLite queue (`zoop-positions.db`) and sends them in batches, so sampling and sending are separate. Each fix has an ID, and the server keeps one per trip and ID, so resends never double. The queue survives a closed app. No background-location permission is asked for. |
| Evidence | Android JUnit `TrackingLogicTest` 18 of 18; lint 0 errors; field-test and release APKs built (`docs/test-results/android-fieldtest-apk-2026-12-26.txt`); backend GPS replay of 11 synthetic network and GPS cases, 11 of 11 (`gps-replay.test.js`). |
| External | A deployed test site; 1–2 Android phones. |
| Physical | Cases F1–F23 ([field/android-test-plan.md](field/android-test-plan.md)) and `SqlitePositionQueueTest` on a phone. |
| Status | Implemented and locally verified. **Phone behaviour pending.** Android may still stop the service after a forced stop, on some makers' battery savers, or after a restart until the driver opens the app; the plan tests each. |
| Remaining | 2–3 days of field time, then 0.5 h to record. |

### 1.2 SOS and unaccounted-child alert delivery (P0)

| | |
| --- | --- |
| Before | FCM sending existed. Its answers were not classified (DR-41); alerts had no lifetime, tag or channel (DR-42). |
| Problem | DR-41, DR-42; and DR-46: simulated SOS alerts on a demo site would reach real phones. |
| Changes | FCM answers classified (invalid tokens removed; permanent and credential errors not retried; 429 and 5xx with back-off and `Retry-After`; no retry past the lifetime). Urgent alerts live at most 1 hour, others 24 hours. Tag and collapse key per notification; Android channels `urgent_alerts` and `updates`. A resolved incident sends nothing more, and alerts already shown are replaced by "Resolved: …". An unanswered incident keeps escalating after its alerts expire. Android and browser push clients. Signed display receipts. Email fallback through optional SMTP (off by default). Simulated alerts are recorded as skipped unless `SIMULATION_PHONE_ALERTS=true`, and then they say "Simulated". |
| Release review | Corrected (section 2.1): a phone's registration belongs to one account and one sign-in; who may receive an alert is checked again just before every delivery; provider acceptance never counts as reaching a person; no alert after a resolution. The lock screen shows only a fixed title and "Open ZOOP…". |
| Evidence | `push-delivery`, `channels`, `safety`, `push-receipts` (signature, any changed part, expiry, future dates, replay, user and environment isolation, no information returned, push only, rate limit), `notification-review` (36 regression tests) and frontend `push` tests. |
| External | A Firebase project (free plan) for the test deployment only. Optional: an SMTP account. **Both need approval.** |
| Physical | Cases N1–N15 ([field/alert-delivery-test-plan.md](field/alert-delivery-test-plan.md)), on test accounts and test phones only. |
| Status | Implemented and locally verified. Provider acceptance, device receipt and acknowledgement: **pending**. |
| Remaining | 30 minutes of Firebase setup, then a 2–3 hour session. |

### 1.3 Supervised real-bus pilot (P0)

| | |
| --- | --- |
| Changes | Five-stage plan: stationary, empty bus, simulated boarding, drills, then a limited student pilot. It covers gates, equipment, permissions, test accounts, independent emergency contact, paper attendance, stop conditions, incident records, success criteria, rollback and a record sheet. Tamil texts are drafts for a native speaker's review. |
| Status | **Plan only. No stage has been run.** |
| Needs | The bus, driver, attendant and observer; the owner's approval at each gate; for stage 5, written safety approval, school and parent consent and the lawyer's confirmation of `docs/22`. |
| Remaining | About 4–6 weeks of calendar time after deployment, mostly stage 5. |

### 1.4 Docker images and CI (P1)

| | |
| --- | --- |
| Problem | DR-39: CI could not start, because it ran only on `main` or `production`, and GitHub's `main` has an unrelated history. DR-40: Railway restarts replicas that fail their check, and the API's check failed while Atlas was down. |
| Changes | The workflows also run on `ci/**`, `enhance/**` and `integration/**`; `ci.yml` can be started by hand. `deploy/test/containers.sh` checks the six services (Caddy, backend, AI, Redis, OSRM, backup): non-root users, no secrets in images, health, private networking, outages of MongoDB, Redis, AI and OSRM with recovery, restart count, a forced crash, resources, sizes and log privacy. DR-40: liveness `/api/v1/health` for Railway; readiness `/health/ready` answers 503 only until the database is first reached; dependency health is reported separately. An hourly outside uptime check (`uptime.yml`) runs only once `ZOOP_SITE_URL` is set. |
| Evidence | `deploy.test.mjs` (triggers, health paths, Railway settings); `app.test.js` (DR-40 cases); Railway's behaviour read in its documentation on 26 December (owner checklist 8.1). |
| Status | Configuration locally verified. **No image has been built or scanned here (no Docker).** Builds, Trivy scans and `containers.sh` run in GitHub Actions after the owner's push. |
| Remaining | 15 minutes for the owner, 30–90 minutes of CI, then whatever CI finds. |

### 1.5 MongoDB Atlas (P1)

| | |
| --- | --- |
| Changes | Query plan check (14 busy queries; fails on a full scan or a poor index). Read-only Atlas check (TLS, replica set, version, write privileges, storage against the free tier's 512 MB, missing indexes). Restore drill on isolated data. Procedures for transactions, concurrent writes, unique and TTL indexes, migrations, least-privilege users, network, recovery and encrypted backups ([field/database-verification.md](field/database-verification.md)). |
| Evidence | Query plans 14 of 14 on generated data (`docs/test-results/query-plans-2026-12-26.json`). Restore drill: 230,150 documents backed up, encrypted, restored into a temporary database and compared with no differences, in 3 seconds (`restore-drill-2026-12-26.json`, synthetic). The read-only check was rehearsed locally, where it correctly failed on a user that can write. |
| Problem | DR-47: one backup a day could lose a whole school day of attendance, handover and incident records. |
| DR-47 | Fixed locally: encrypted backups twice a day, 10:30 and 22:30 in India (`BACKUP_TIMES_UTC`, Railway cron `0 5,17 * * *`, kept equal by a test). A failed dump or upload is retried once after 5 minutes; every run is recorded with its scheduled time; Super Admin is alerted to a failed run, to a run missing 2 hours after its time, and urgently after 26 hours without a good backup. The Status page shows the schedule and the next run. Drill with the real tools (synthetic, `backup-schedule-drill-2026-12-26.json`): a loss at 21:00 loses 400 records instead of 20,400; tampered archives, manifests and keys are refused; a bucket outage is retried, recorded and alerted, and the newest backup still restores. |
| Remaining risk | RPO about 12 hours (plus up to 2 hours before a missed run alerts); RTO about 2 hours. **During the supervised pilot the paper sheets are the record of truth,** kept until a later backup has succeeded, and used to re-enter what a restore lost ([field/database-verification.md](field/database-verification.md) 4.2). Atlas continuous backup (paid) stays the owner's decision. |
| Status | Frameworks and the twice-daily schedule locally verified. **Atlas, R2 and Railway's cron not checked; nothing on Atlas was changed.** |
| Needs | A read-only Atlas user and a temporary IP entry; the R2 bucket; `BACKUP_TIMES_UTC` on `api` and `backup`. |
| Remaining | About 2 hours for the owner, once approved. |

### 1.6 Real-world ETA benchmarking (P1)

| | |
| --- | --- |
| Problem | DR-44: only the ETA method in force was stored. DR-45: predictions and positions expire after 30 days. |
| Changes | When the model answers, the baseline's estimate from the identical position is stored next to it (`role: shadow`). Field export into an encrypted dataset; observer arrival sheet; benchmark (MAE, median, P90, P95, bias; by route, stop, time band and lead time; baseline against model with a bootstrap by day; late estimates and training days left out). Formats in `datasets/schemas`. |
| Release review | Finding 6 corrected with Window 1: the method is taken per stop (`points[i].method`); only estimates made and positioned before the arrival count, with look-ahead from when they were made; what was left out is reported by reason. The review's own `benchmark.py` now keeps 0 late estimates. Codex's later acceptance run (60 of 61) found one more case, corrected (DR-56): in a record annotated only in part, a stop without a method was given the record's "model"; it is now unknown and left out, while legacy records with no per-stop method keep the record's method. |
| Evidence | `eta-models.test.js`; Python `test_field_benchmark.py` 7 of 7; `field-data` 6 of 6; schema tests 3 of 3. |
| Status | Implemented and locally verified. **No real observation exists.** A field result needs at least 12 service days of the pilot. |

### 1.7 Observability (P2)

| | |
| --- | --- |
| Changes | Super Admin monitoring page (permission `system.monitor`), updated every 30 seconds. It shows: availability of the site, API, MongoDB, Redis, OSRM and AI; API latency and errors; process CPU and memory; active trips and buses; GPS received, refused, duplicate and late, and phone queue sizes; sessions and sign-ins; alert failures; emergency acknowledgement delays; database storage; backups; uptime and restarts; trends. Alert rules have thresholds, are not repeated while open, and send a recovery notice. Browser errors are reported without personal data. Logs are checked for credentials, tokens and precise positions. A figure with no source says "not measured". |
| PostHog | Not integrated. Recommendation in [31-posthog-evaluation.md](31-posthog-evaluation.md): optional, product analytics only, no session recordings, no autocapture on sensitive pages, never for health. **Not activated.** |
| Evidence | `monitoring.test.js` (measurements, alert rules, series and restarts; 403 for a Transport Admin), log privacy 3 of 3, frontend tests. |
| Status | Implemented and locally verified, also in the browser: the Super Admin status page with monitoring, active alerts and the backup schedule at three screen sizes, with no accessibility finding (`foundation.spec.js`; it found and fixed DR-54). Railway's resource view and an alert reaching Super Admin in production: **pending**. |

### 1.8 GPS and network-failure datasets (P2)

| | |
| --- | --- |
| Changes | Eleven labelled synthetic traces (`datasets/gps/*.jsonl`) on a Coimbatore route: normal, congestion, weak GPS, delays, intermittent network, long offline, out of order, duplicates, restart, drift and reconnection. A replay tool sends them to the simulated data only. Field traces are kept encrypted, pseudonymised and outside Git, for at most 90 days, with an audit log and expiry. |
| Evidence | `gps-trace` 5 of 5, `gps-replay` 11 of 11, `field-data` 4 of 4. |
| Status | Implemented and locally verified with synthetic data. |

### 1.9 Battery and mobile data (P2)

| | |
| --- | --- |
| Changes | Measurement procedure and tool (`scripts/field/android-measure.mjs`: battery, data, CPU, memory, temperature and queue size through `adb`). Synthetic comparison of 5, 10, 15 and 30 second intervals: how old the shown position is, and how late an arrival is seen. |
| Synthetic result | At 30 s the shown position is up to 29 s old and an arrival is seen up to 20 s later than at 5 s (`docs/test-results/interval-thinning-synthetic-2026-12-26.json`). This is not a measurement. |
| Status | **Measurements pending: 8 one-hour runs per phone.** The interval is not changed. Any change needs the owner's safety review. |

### 1.10 Branding (DR-43)

The web app, page titles, the installed app's name, alert, email and authenticator texts, and the API and AI
service titles say ZOOP. The folder, database names, internal headers (`x-bell-*`), the Android package
(`transport.bell.driver`) and the branch names stay as they are. Checked in the production build: page titles say
ZOOP (`foundation.spec.js`, `safety.spec.js`).

## 2. Defects

| ID | Status |
| --- | --- |
| DR-39 CI cannot start | Fixed locally; a green run needs the owner's push |
| DR-40 Health checks and restarts | Fixed locally, as agreed with Window 1; outage checks run in CI |
| DR-41 FCM answers | Fixed locally |
| DR-42 Alert lifetime, tag, channel | Fixed locally |
| DR-43 Bell branding | Fixed locally |
| DR-44 Baseline against model | Fixed locally |
| DR-45 Data expiring before the evaluation | Fixed locally |
| DR-46 Simulated alerts reaching real phones | Fixed locally |
| DR-47 RPO for safety records | Fixed locally (twice a day); continuous backup is the owner's decision |
| DR-48 to DR-52 Release review notifications | Fixed locally (section 2.1) |
| DR-53 ETA comparison (finding 6, Window 2's side) | Fixed locally |
| DR-54 Status page table and the keyboard | Fixed locally |
| DR-55 Reassigned or demoted office accounts (Codex acceptance H2) | Fixed locally; passed Codex's acceptance run (60 of 61) |
| DR-56 Partly annotated ETA records; `tracking_unreliable` after the merge | Fixed locally; **ready for Codex's verification** |

Not done: a local MinIO rehearsal of the R2 upload (OpenSpec 1.2). The restore drill uses a local folder for the
upload instead; R2 itself is tested after deployment.

### 2.1 The independent release review (Codex, 26 December)

The review (`release-review-20261226/01-review.md`) found five defects in Window 2's code; its acceptance check of
the corrections (`acceptance/results.md`, 58 of 61) then found two more failures, both of the same kind (DR-55).
Each defect was reproduced in a regression test first; putting the old code back makes those tests fail.

| Finding | What was wrong | Corrected |
| --- | --- | --- |
| 1 (High), DR-48 | On a shared phone, a delayed push could reach the next account signed in; lock screens showed names | A registration belongs to one account and one sign-in; switching account, logout and ending a session remove it and its queued deliveries; every lookup checks the owner; the lock screen shows only a fixed title and "Open ZOOP…" |
| 2 (High), DR-49 | A queued notification went out after access ended | The account, role, linked child, permission and school are checked again before every delivery; otherwise it is recorded as withdrawn |
| 4 (High), DR-50 | FCM acceptance counted as delivery, delaying escalation | Only an open-app delivery, a read or a signed display receipt counts; unreached incidents escalate after 30 seconds; escalation claims only open, unacknowledged incidents |
| 5 (High), DR-51 | Alerts could be sent after the resolution | The dispatcher and every retry check the incident; "Resolved" replacements are claimed, retried up to 3 times and found by incident; tested with retries, delays, concurrent resolution and a restart |
| 7 (Medium), DR-52 | The simulated-alert switch was checked only when planning | Checked again at dispatch |
| 6 (Medium), DR-53 | Late and fallback estimates counted in the ETA comparison | With Window 1 (section 1.6) |
| Acceptance H2 (High), DR-55 | A reassigned office account still got queued route-deviation alerts; one without the tracking permission still got GPS-loss alerts | Each office notification stores why its people were chosen (permission, role, schools) and that is checked again before every delivery, for every category: trip watch alerts, urgent alerts and escalations, system, storage and backup alerts, document reminders, and "Resolved" replacements |

| Acceptance ETA (Medium), DR-56 | A stop without a method in a record annotated only in part was exported as the model | Unknown and left out; legacy records unchanged |
| Integration, DR-56 | Window 1's `tracking_unreliable` is stored without an audience | `recipientsOf`'s list carries its audience into `toUsers`, so after the merge it is rechecked like every other office alert, with no change to Window 1's code |

Codex's acceptance run after these corrections: 60 of 61, all five high-severity groups passed; the one failure is
DR-56. Findings 3 and 6 (Window 1's part) are in Window 1's `docs/33`. Codex's own acceptance suite was not run here (it
writes its evidence into Codex's folder); it is ready for Codex to run again.

## 3. Test results on this computer, 26 December 2026

| Suite | Result |
| --- | --- |
| Backend, full suite | 2,396 passed, 3 skipped, 0 failed (77 files, 864 s), after the last change |
| Release review regressions | `notification-review.test.js` 37 of 37; affected suites 175 of 175, 59 of 59 and, after DR-56, 80 of 80 |
| Frontend unit | 129 of 129, including Tamil coverage; production build succeeds |
| Scripts | 154 of 154, including the twice-daily backup drill with the real tools; after DR-56 the field tests again, 9 of 9 |
| Python | 84 passed, 2 skipped; `test_field_benchmark.py` 7 of 7 |
| Android | JUnit 18 of 18; lint 0 errors (earlier today; not changed since) |
| Browser (Playwright), production build, CSP on | 321 passed, 12 skipped (desktop- or phone-only cases), 0 failed, three screen sizes, 8.3 min; the notification, safety, status, operations, usability and parent specs again after the last backend change: 104 passed, 4 skipped |
| ESLint, Prettier | Clean |
| npm audit | 0 vulnerabilities (all and production); Python: only the accepted lightgbm finding |
| OpenSpec --all --strict | 11 of 11 valid |
| Secret scan | Pattern scan of 951 tracked and new files: only CI test values and placeholders; local `.env` files are ignored by Git. gitleaks is not installed here and runs in CI |

The first browser run of the day had 6 failures. Three were one outdated test: closing a trip by exception now needs
the `trips.close_exception` grant (owner decision of 25 Dec), so the test gives its own account that grant. The other
three were "too many requests" for the shared demo account under load; they passed on rerun and did not recur in
the full run above.

## 4. Production-readiness checklist

The owner's order. Details: [field/owner-checklist.md](field/owner-checklist.md).

- [ ] Commit this branch with your own identity (section 1)
- [ ] Push a `ci/` or `enhance/` branch to GitHub; both workflows green, images scanned (section 2) **[approval]**
- [ ] Secrets generated and stored outside Git (section 3)
- [ ] Atlas: least-privilege users, network entry, `npm run prepare-database -- --apply` for the new index, read-only check run (section 4) **[approval]**
- [ ] R2 bucket and backup key; first encrypted backup and a restore drill into a new database (section 5) **[approval]**
- [ ] Codex verifies DR-56 (and reruns its acceptance suite on the merged tree, candidate mode, 63 checks)
- [ ] `BACKUP_TIMES_UTC=05:00,17:00` on `api` and `backup`; the backup cron `0 5,17 * * *`; later, decide on Atlas continuous backup **[approval]**
- [ ] Firebase test project and its four settings (section 6) **[approval]**
- [ ] Optional SMTP (section 7)
- [ ] Railway services, private network, health check on `/api/v1/health`, cost limits (section 8) **[approval]**
- [ ] Deploy; `SIMULATION_PHONE_ALERTS` stays off; demo access off where the pilot runs (section 9)
- [ ] After deploying: health, monitoring page, a deliberate alert reaching Super Admin, uptime check on (section 10)
- [ ] Android: field-test build for the test site; signed release build (section 11)
- [ ] Physical tests F1–F23, N1–N15, battery and data runs (section 12)

## 5. Supervised pilot checklist

Details: [field/pilot-plan.md](field/pilot-plan.md). Every stage starts only after the owner signs its gate.

- [ ] Gate 1 signed. Stage 1: stationary bus and phones; GPS, alerts, paper fallback checked
- [ ] Gate 2 signed. Stage 2: empty-bus test drive on the route; GPS sessions recorded
- [ ] Gate 3 signed. Stage 3: boarding and handover with adult test accounts only
- [ ] Gate 4 signed. Stage 4: SOS, unaccounted-child and network-failure drills with test accounts; independent phone tree works without ZOOP
- [ ] Written safety approval, school and parent consent, lawyer's confirmation of `docs/22`
- [ ] Gate 5 signed. Stage 5: limited student pilot, paper attendance kept as the record of truth
- [ ] Each trip's record sheet and incident notes kept; stop conditions applied at once
- [ ] Pilot report and field ETA benchmark from the records only (at least 12 service days)

## 6. Remaining time

| Who | Work | Time |
| --- | --- | --- |
| Codex | Verify DR-56; acceptance suite on the merged tree | under 1 hour |
| Owner | Merge with Window 1 (integration notes, section 6: one conflict) | about 1 hour |
| Owner | Commit, push for CI, secrets, Atlas, R2, Firebase, Railway, deploy | about 1 working day, after the approvals |
| Window 2 | Corrections from the first CI run | depends on the findings; usually 1–4 hours |
| Owner with phones | F1–F23, N1–N15, battery and data | 4–5 days of field time |
| Window 2 | Recording results, recommendation on the interval | about 2 hours |
| Pilot team | Stages 1–5 | 4–6 weeks after deployment |
