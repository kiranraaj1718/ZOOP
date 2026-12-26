# Design: verify the infrastructure and prepare the field verification

## Context

The analysis is `docs/30-infrastructure-and-field-verification-analysis.md`. Window 1 changes application security,
the spoofing rules, the emergency workflow, optimisation, the solver and the backend's structure, in parallel. This
change therefore touches as few shared files as it can. It adds new files, hooks in at the service composition, and
leaves the tracking, safety and optimisation logic as it is.

Four kinds of work are kept apart in `tasks.md`:

1. **Automated here:** code, tests and tools that run on this computer, with local evidence.
2. **Owner-operated CI:** GitHub Actions runs started by the owner's push; this window reads the results.
3. **Physical devices:** phones, a bus, people; the evidence comes from the server's records and the tester's sheet.
4. **External accounts and cloud:** Firebase, Railway, Atlas, a bucket, an email provider; each needs approval.

Human supervision applies to every item of kinds 3 and 4.

## Goals and non-goals

- Goals: start CI safely and widen the container test; make the alert path correct and testable without reaching a
  real person; turn every field test into server-side evidence; make the real-world ETA comparison possible; monitor
  what matters for children's safety; build repeatable failure datasets; measure battery and data properly.
- Non-goals: deploying; changing Atlas; renaming the product (DR-43); Window 1's areas; claiming any real-world result
  before it exists.

## Decisions

### D1. CI triggers (DR-39)

- Both workflows also run on `push` to `ci/**`, `enhance/**` and `integration/**`. Their existing `concurrency` per ref
  cancels superseded runs.
- Nothing deploys from these branches: Railway deploys only from `production` (`.railway/railway.ts`).
- For the baseline, before this change exists on GitHub, the owner pushes `ci/base` at `398a941` and opens a pull
  request `integration/bell-final` → `ci/base` (option A in `docs/30` section 3.4). This needs no code change.
- `main` is never touched; resolving its README history stays the owner's decision.

### D2. Container test additions

All additions live in `deploy/test/containers.sh` and `deploy/compose.yml`; production images do not change.

- **Non-root:** `id -u` in each running service is not 0, and the image's configured user is not empty or root.
- **Image contents:** no `.env`, `.git`, `node_modules/.cache`, `frontend/tests`, `docs/` or `*.pem` in any image.
  Trivy's secret scan stays.
- **Outages:** while the API runs, stop and start in turn MongoDB, Redis, AI and OSRM. Each time readiness reports the
  part down, then up again within 60 seconds of its return, **without the API process restarting** (its container
  start time is unchanged).
- **Crash:** `SIGKILL` to the API, start it again; ready within 120 seconds; the dispatcher's queued work is still
  delivered once.
- **Resources:** `docker stats` after warm-up and after a short load (the read-only k6 check of `scripts/load` plus a
  burst of synthetic positions). The report shows memory and CPU per service against its Railway limit
  (`.railway/railway.ts`) and the image sizes. Above 80 % of a limit is a warning; above 100 % fails.
- **Backup to a bucket:** a MinIO service (pinned digest, test profile only) with a certificate from the test's
  throwaway CA, because the backup client requires https. The backup container trusts the CA through
  `NODE_EXTRA_CA_CERTS`. The job runs with `BACKUP_STORAGE=s3`, then the restore check downloads the backup from the
  bucket into a temporary `mongod`.
- Because Docker does not run here, every addition is first checked statically (`bash -n`, the existing deploy tests
  extended). Its first real run is in CI.

### D3. Readiness after the first success (DR-40, needs agreement)

- Before the database has been reached once since the process started, readiness answers 503 as today. A deployment
  with a wrong address or password therefore never goes live.
- Afterwards it answers 200 with `status: "unavailable"` and the database marked down in the body. It records the
  outage in the health history, and the alert rule of D9 notifies Super Admin.
- Railway's continuous check then no longer restarts a process that cannot fix the database.
- The setting `HEALTH_READY_AFTER_FIRST_SUCCESS` (default on once approved) restores today's behaviour when off.
- A separate liveness path is not used: Railway has one health path per service, and it must keep gating deployments.

### D4. FCM answers (DR-41)

| FCM answer                                                        | Delivery                                                                  | Token   |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- | ------- |
| 200                                                               | `accepted`                                                                | kept    |
| 404 or `UNREGISTERED`                                             | `expired`                                                                 | removed |
| 400 `INVALID_ARGUMENT` about `message.token`                      | `expired`                                                                 | removed |
| 400 `INVALID_ARGUMENT` otherwise                                  | `failed`, not retried; the message problem is logged without its content  | kept    |
| 403 `SENDER_ID_MISMATCH`                                          | `expired` (the token belongs to another Firebase project)                 | removed |
| 401 `THIRD_PARTY_AUTH_ERROR`, 403 `THIRD_PARTY_PERMISSION_DENIED` | `failed`, not retried; one system alert "phone-alert credentials refused" | kept    |
| 401 otherwise (access token expired)                              | retried once at once with a new access token, then as below               | kept    |
| Token request refused (for example a revoked key)                 | `failed`; system alert                                                    | kept    |
| 429 `QUOTA_EXCEEDED`                                              | retried after `max(Retry-After, 60 s)`, then doubling                     | kept    |
| 500 `INTERNAL`, 503 `UNAVAILABLE`, time-out, network              | retried after `max(Retry-After, schedule)`                                | kept    |

The number of attempts stays at four. The delivery keeps the FCM code for the report.

### D5. FCM message (DR-42)

- **Lifetime per kind:** urgent kinds (`sos`, `unaccounted_student` and their escalations) 1 hour; others 24 hours.
  Both are settings, and the owner confirms the values. The lifetime is set on Android (`android.ttl`) and for
  browsers (`webpush.headers.TTL`). The notification itself stays in the app as today.
- **De-duplication:** the notification ID is the Android `collapse_key` and `notification.tag`, and stays the
  service worker's tag. A second copy after a time-out then replaces the first instead of appearing twice.
- **Android channel:** `urgent_alerts` (high importance) for urgent kinds, `updates` for the rest. The app creates
  both channels at start, once the push plugin is installed. A missing channel falls back to FCM's default; the
  device test checks sound and lock-screen display on the real phones.
- **Lock-screen text:** unchanged rule: the in-app title and text, never more.

### D6. Delivery tests without reaching a real person

- All delivery tests run in the **simulation environment**: synthetic drivers, attendants, parents and responders,
  logged in on the owner's test phones and computer ("Use simulated data"). An SOS or an unaccounted child is raised
  on a simulated trip through the real API, so the real emergency workflow runs end to end.
- The test sender `scripts/field/alert-delivery-test.mjs`:
  - refuses any account that is not on an allow-list file kept outside Git;
  - refuses any account in the live environment, and any parent linked to a real student;
  - uses FCM's validate-only mode by default (FCM checks the message and the token but delivers nothing);
  - sends for real only with `--send`, and only during a session the owner approved.
- **Device receipt:** the service worker reports each push it displays (`POST` to a new receipt address, same origin,
  with the session cookie). The server stores the first `shownAt` on the delivery. On Android, the system displays
  pushes for a closed app without app code, so the tester records the display time on the sheet.
- **The report** `scripts/field/alert-delivery-report.mjs` gives, per alert: queued, accepted (time and FCM code),
  shown, seen, acknowledged and escalated, with the time from the event to each stage. A missing stage is shown as
  missing, never filled in.

### D7. Field-test APK and evidence

- **Variant:** a debug-signed `fieldtest` build type, application ID `transport.bell.driver.fieldtest`, name
  "ZOOP Driver (field test)". It installs next to the release app and has WebView debugging on, so a USB computer can
  read the page's state. It is never given to drivers for real trips. The release build is unchanged.
- **Address:**
  - before deployment, a debug build to the development computer on the same Wi-Fi (http, local network only);
  - afterwards, the deployed https site.
    Mobile-data cases need the deployed site.
- **Test sending interval:** the field-test app adds `ZOOPFieldTest` to its user agent. The web app then honours a
  test interval (5, 10, 15 or 30 s) chosen on the trip page, **only on simulated trips**. Real trips always use the
  server's interval.
- **Evidence:** `scripts/field/gps-session-report.mjs --trip <id>` reads the stored positions and contacts of one trip.
  It writes intervals between positions (median, P95, maximum), gaps over 30 s and 60 s, ingestion delay
  (`receivedAt - recordedAt`), answer types, out-of-order arrivals, mock and source flags, accuracy, and requests per
  minute. It also gives a pass or fail per test case against the expected values of the plan. It prints no
  coordinates and no names. It is read-only and can use a read-only database user.
- **Optional (R-1):** queue positions also from the plugin's callback, at most once per interval, so a slowed timer
  cannot slow sending. It is built only with approval, because it changes the shared tracking code.

### D8. Supervised pilot

Five stages, each with an entry gate (what must be true and who approves) and an exit gate (measured criteria):

1. Stationary vehicle and phone checks.
2. Empty-bus test drives, morning and evening.
3. Simulated boarding and handover with adult volunteers only.
4. Emergency and network-failure drills with adults only.
5. Supervised limited student pilot, after the owner's and the school's written safety approval and the lawyer's
   confirmation of `docs/22`.

Children are never part of a drill and never used to create an unsafe situation. The plan's documents are listed in
the `supervised-pilot` spec.

### D9. Monitoring in the process, without new packages

- **Metrics** (`backend/src/services/metrics.js`): counters and fixed-bucket histograms in memory, rolled up per
  minute.
  - Requests by Express route template (never the raw path, so no IDs) and status class.
  - GPS answers by type and ingestion delay, through a wrapper around the tracking service at composition. The
    tracking code does not change.
  - WebSocket connections (`io.engine.clientsCount`).
  - Process: start time (a change means a restart), memory, event-loop delay (`perf_hooks`).
  - Read from the database each minute: delivery states of the last 15 minutes, open urgent incidents, acknowledgement
    delays of the last hour, backup age.
- **Storage:** the minute's snapshot goes into the existing health-history record, so the same 7-day expiry applies.
  `GET /api/v1/system/metrics` needs `system.read` (Super Admin by default). The Status page gets a "Measurements"
  section.
- **Alert rules** (settings, defaults to be confirmed):
  - a service down for 5 minutes;
  - API 5xx above 5 % over 5 minutes with at least 20 requests;
  - GPS ingestion P95 delay above 60 s over 5 minutes while trips run;
  - 3 failed phone alerts within 15 minutes;
  - phone-alert credentials refused;
  - a restart;
  - memory above 80 % of `MEMORY_LIMIT_MB`.
    Each rule sends one `system_alert` notification to Super Admin through the normal notification path, then waits
    30 minutes before repeating, and sends "resolved" when the condition ends. Urgent-incident escalation stays Window
    1's and is not duplicated.
- **Log privacy:** `scripts/check-log-privacy.mjs` scans JSON log lines for e-mail addresses, Indian phone numbers,
  JWTs and bearer tokens, database addresses with passwords, private keys and precise coordinates. CI runs it over
  the container test's logs. A unit test covers the logger's redaction at depths 1 to 3.
- **Outside check:** `.github/workflows/uptime.yml` (hourly, about 720 minutes a month, within the free allowance)
  runs `scripts/load/deployed-site.js`. GitHub runs schedules only from the default branch, so until `main` is
  resolved the owner may use a free uptime service instead.
- **Retention and access:** Railway logs 30 days (Pro); metrics 7 days; audit 365 days. Railway logs are visible to
  project members only; metrics need `system.read`.

### D10. Datasets and replay

- **Format** `zoop-gps-trace` v1, JSON Lines. The header line has `label` (`synthetic` or `field`, mandatory),
  `scenario`, `city`, `route`, `seed`, `generator` and `createdAt`. Each following line is an event:
  - `fix`: time offset, latitude, longitude, accuracy, speed, heading, mock;
  - `network`: online, offline, or slow with a delay;
  - `restart`: the queue kept or lost.
- **Scenarios** (seeded, reproducible): normal urban, congested, weak GPS, delayed updates, intermittent network,
  long offline, out-of-order, duplicates, phone restart, GPS drift, reconnection burst. All are generated along a
  Coimbatore demo route from OSRM.
- **Replayer** `scripts/replay/replay.mjs`: sends through the real API as a simulated driver, with the app's queue
  rules (event IDs, batches of 100, oldest first) and the network events applied. It runs at a chosen speed against
  the simulation environment only.
- **Checker:** compares the server's answers and stored positions with the scenario's expectations: each event ID
  stored once, duplicates answered as such, the latest position only moving forward, no unexplained gap. Expectations
  about drift and mock locations come from Window 1's rules and are recorded, not invented.
- **Real recordings:** `scripts/replay/export-trip.mjs` writes relative times and no IDs or names. Files are encrypted
  with the backup encryption method and stored in `.data/field/` (ignored by Git). They are deleted after 90 days
  unless the owner decides otherwise. A test fails if any file under `datasets/gps/` is not labelled `synthetic`.

### D11. ETA benchmark formats (agreed with Window 1)

- **`zoop-eta-observation` v1**, one line per stop visit:
  - label;
  - pseudonymous trip reference, route code, stop index and code, direction, service date;
  - planned and actual arrival, and the actual arrival's source (observer, GPS or driver);
  - departure, dwell and waiting time;
  - time-of-day band;
  - share of the last 10 minutes with network contact;
  - median GPS accuracy, longest GPS gap, mean speed on the segment.
- **`zoop-eta-prediction` v1:** trip reference, stop reference, method and version, time made, position time,
  predicted arrival, look-ahead, and `live` or `shadow-replay`.
- **`zoop-eta-benchmark-result` v1:**
  - per method: count, MAE, median absolute error, P90, P95, bias, RMSE;
  - the same by route, stop, time of day and look-ahead band (0–5, 5–10, 10–15, 15–30, over 30 minutes);
  - a paired comparison on identical trip, stop and time, with a 95 % bootstrap interval resampled by service day.
- **Module** `ai-ml/evaluation/field_benchmark.py`, tested with fixtures whose answers are known.
- **Shadow predictions (DR-44):** when the model is in force, the server stores the baseline's estimate from the
  identical position and trip state next to the model's (`role: shadow`, source `shadow`), so the paired comparison
  rests on identical inputs. (Changed in implementation from a replay in the simulation environment, which could not
  reproduce the real trip state exactly.) A model in shadow while the baseline is in force needs a shadow mode from
  Window 1; `shadow-replay` stays reserved for replays.
- **Expiry (DR-45):** the weekly export of D10 keeps pilot trips beyond 30 days, unless the owner prefers a longer
  retention for the pilot school.
- **Separation:** synthetic and field results are never merged, and the result carries its label.

### D12. Battery and data

- **Collection** `scripts/field/android-measure.mjs` (adb):
  - before and after each run: battery level and temperature (`dumpsys battery`), discharge per app
    (`dumpsys batterystats`, reset first), data per app (`dumpsys netstats`), location requests (`dumpsys location`),
    memory (`dumpsys meminfo`), CPU (`top`), and the IndexedDB size (`run-as`, the debuggable field-test build only);
  - battery runs have **no cable** (USB charges the phone): collection happens before and after only, and resource
    sampling is a separate run with the cable.
- **Protocol:** same phone, route or replay, brightness, screen off, network and starting charge; random order of
  5, 10, 15 and 30 s; two repeats; temperature recorded.
- **Safety evaluation offline:** a 5-second recording is thinned to 10, 15 and 30 s in the replay framework to measure
  position staleness, ETA error and alert-detection delay. This shows the safety cost of each interval.
- **Recommendation:** the shortest interval that meets the battery target, unless a longer one is shown to keep the
  office's position under 30 seconds old and the ETA and alert delays within the agreed limits. The interval of real
  trips changes only after a safety review by the owner.

### D13. Database verification

- `scripts/db/query-plans.mjs` runs `explain("executionStats")` on a fixed list of the busy queries from the code. By
  default it targets an isolated local database with the seed and synthetic load. It fails on a collection scan or on
  more than 10 documents examined per document returned. It is read-only and can run on Atlas with the read-only user
  after approval. It feeds `verify-capacity-and-scale` task 4.
- `scripts/db/atlas-readonly-check.mjs` checks TLS, the replica set and the version. It checks that the user cannot
  write (`connectionStatus` with privileges), sizes against 512 MB, indexes and TTL against the code's definitions
  (read-only `missingParts`), and the document counts. It writes nothing, unlike `check-atlas`.
- `scripts/db/restore-drill.mjs` takes a backup, restores it into a temporary `mongod` only, and reports the recovery
  point (age of the newest good backup) and the recovery time (download, decrypt, restore, verify). It refuses any
  target that is not the temporary `mongod`.
- Destructive procedures (transaction rollback, concurrent writes, constraint violations, TTL expiry, migration
  repeatability, connection loss) run on isolated local databases or a separate scratch cluster, never on `bell` or
  `bell_sim`.

## Interfaces with Window 1

| Shared point                                               | Rule                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `backend/src/services/index.js`, `server.js` (composition) | Only the wrappers and the sampler are added; trial merge before each commit |
| `healthService.js` (D3)                                    | Changed only after Window 1 agrees                                          |
| `fcmService.js`, `channelDelivery.js` (D4, D5)             | Window 2's; Window 1 is told of the new states and settings                 |
| Notification kinds (`system_alert`)                        | Added at the end of the list; Window 1 is told                              |
| Positions API answers                                      | Read only; expectations follow Window 1's rules                             |
| ETA formats (D11)                                          | Proposed here; Window 1 confirms before the benchmark is built              |
| `docs/review/defect-register.md`, runbook                  | Appended at the end; Window 1's lines untouched                             |

## Risks and trade-offs

- **The container additions can only be proven in CI:** each fix costs a push by the owner. They are kept
  independent, so one failure does not hide the others.
- **The readiness change (D3)** trades an automatic restart, which cannot help a database outage, for an alert to a
  person.
- **Shadow replay (D11)** depends on the simulation environment reproducing real trips well enough. Differences are
  reported, and replay results are labelled `shadow-replay`.
- **The test sending interval (D7)** could be misused. It is limited to simulated trips and the field-test app, and
  real trips ignore it.
- **Metrics in memory** are lost at a restart. The minute snapshot in the health history is the durable record.

## Migration and rollback

- Nothing is migrated:
  - the new fields (`metrics` in the health history, `shownAt` on deliveries) are optional;
  - the new notification kind expires by its existing TTL;
  - older code ignores all of them.
- Rollback is the previous commit. `HEALTH_READY_AFTER_FIRST_SUCCESS=false`, `METRICS_ENABLED=false` and
  `ALERT_RULES_ENABLED=false` turn the new behaviour off without a deployment of older code.
- The CI trigger change is reverted by one commit. The field-test variant does not affect the release build.

## Open questions for the owner

1. D3: approve readiness after the first success (with Window 1).
2. D5: lifetimes of 1 hour (urgent) and 24 hours (others).
3. D6: push clients now (two packages and the Firebase project) or later; email fallback provider, or none.
4. D7: the optional R-1 change now, or only if D1 on a phone shows gaps.
5. D7, D12: simulation enabled on the deployed site during field testing.
6. D13: recovery point 24 hours and recovery time 2 hours as targets.
7. D10, D11: field data kept encrypted outside Git for at most 90 days; export (DR-45) or longer retention.
8. D9: alert thresholds, and the outside uptime check (GitHub schedule after `main` is resolved, or a free service).
