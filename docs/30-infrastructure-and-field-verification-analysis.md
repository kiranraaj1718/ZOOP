# 30. ZOOP: infrastructure, observability and field verification, analysis

Written for the owner and management. 25 December 2026. Window 2's share of the management review: infrastructure,
Android field testing, alert delivery, database reliability, monitoring and real-world measurement. Window 1 handles
application security, GPS spoofing, the emergency workflow, traffic-aware optimisation, solver correctness and the
backend refactoring.

**What this document is.** A read-only analysis of `integration/bell-final` at `6283b8150b80e48cafa4344fcabe921483281af6`
(the product is now called ZOOP; the code and documents still say "Bell"). Nothing was changed, built, run against a
database, sent, pushed or deployed. The proposal that follows from it is
`openspec/changes/verify-infrastructure-and-field-readiness/` and waits for the owner's approval.

**How it was checked.** By reading the code, configuration and documents at that commit. The tools on this computer
were checked: the project's JDK 21 and Android SDK (an APK can be built), `mongosh`, no Docker, no Android phone, and no
Atlas access from here (the IP access list). Facts about providers come from their public documentation, read on 25
December 2026: Railway (health checks, restart policy, log retention, outbound SMTP), Firebase Cloud Messaging (error
codes) and GitHub Actions (event triggers).

## 1. Summary

- **A lot is already built and tested locally**: background GPS in an Android app, an offline queue with event IDs,
  de-duplication and plausibility checks, an FCM sender, email and SMS adapters, SOS acknowledgement with escalation,
  six container images with a container test, encrypted off-site backups with a restore check, a health history,
  structured logs with request IDs, and an ETA accuracy view. None of this has been checked on a real phone, a bus,
  Docker, Railway, FCM or Atlas under load.
- **Two things block every later step:**
  1. **CI cannot start on GitHub at the moment (DR-39).** The workflows run only on pushes to `main` or `production`,
     or on a pull request. GitHub's `main` has its own README history, so no pull request from
     `integration/bell-final` can be opened against it. The six images have therefore never been built anywhere. There
     are two safe ways to start CI without touching `main`, described in section 3.4.
  2. **No device can receive a phone alert yet.** The server can send through FCM, but the Android push plugin, the
     browser push setup and the Firebase project do not exist (DR-08, known). Alerts reach only an open app.
- **New confirmed defects: DR-39 to DR-45** (section 4). Among them: Railway now checks health continuously, so an
  Atlas outage would restart the API in a loop (DR-40). The FCM sender retries errors that FCM says not to retry, and
  sends alerts without a lifetime, a de-duplication tag or an Android channel (DR-41, DR-42). The stored ETA
  predictions cannot compare the baseline with the model on the same real trips (DR-44).
- **Three things only the real world can settle:** whether Android keeps sending with the screen off for a long time
  (section 5, R-1), battery and data use, and the supervised pilot. The proposal specifies their plans and tools;
  they stay open until the real activity is done and recorded.
- **Estimate:** about **46 hours (5 to 6 working days)** of this window for everything that can be automated, plus
  3.5 hours for optional items and whatever the first CI runs find. The field work then takes about **4 to 6 weeks**
  of calendar time after deployment, most of it the staged pilot (section 8).

## 2. Status words

- **Verified locally:** an automated test or build on this computer proves it.
- **Not verified:** written and reviewed, never run where it matters (Docker, Railway, Atlas, a phone, a bus).
- **Confirmed defect:** wrong as written, shown by the code or configuration, with a file and line.
- **Risk:** may go wrong; only a phone, a bus or the provider can tell.

## 3. The nine findings

### 3.1 Android background GPS (P0, finding 1)

| | |
| --- | --- |
| Current implementation | Capacitor 9.2.1 app `driver-app/` around the deployed site. The plugin `@capacitor-community/background-geolocation` 2.0.1 runs a foreground location service with a visible notice. Positions go into an IndexedDB queue (`frontend/src/services/gpsQueue.js`, at most 2,000 positions, oldest dropped first and counted), each with its own event ID, and are sent 100 at a time. The server stores each event ID once (unique index) and answers accepted, late, duplicate, inaccurate or rejected. A stationary bus sends "still here" contacts. No `ACCESS_BACKGROUND_LOCATION`; no automatic restart after a phone restart (design decision). |
| Existing evidence | Verified locally: debug and unsigned release APKs built on 25 Dec (`docs/test-results/android-apk-2026-12-25.txt`), merged manifest read with aapt2, Gradle lint and unit test, 9 tracking tests and 5 native-provider tests in the shared web code, server tests for `source` and `mock`. |
| Missing verification | Everything on a phone: the D1–D14 cases (`docs/25` section 5) and A1–A8 (runbook section 8). Not yet planned at all: switching from Wi-Fi to mobile data, the system killing the app (as opposed to a swipe), a 4-hour session (morning and evening trips), battery saver's own location setting, maker battery managers per brand, and the server-side evidence for each case. |
| Confirmed defects | None in the code paths that can be read. One **risk** that only a phone can settle (R-1, section 5): positions enter the queue only on a JavaScript timer (`frontend/src/stores/tracker.svelte.js:160`), and Android's WebView may slow timers when the screen is off. One **limitation**: the plugin asks Android for a high-accuracy fix every second whatever the sending interval is (plugin source `BackgroundGeolocationService.java`, `setInterval(1000)`, `PRIORITY_HIGH_ACCURACY`), see 3.9. |
| External resources | Two Android phones (one Android 13 or newer, one of the drivers' actual budget models), SIM cards with data, a USB cable, the deployed HTTPS site for every mobile-data case. Before deployment a debug APK can only reach a laptop on the same Wi-Fi, so the mobile-data, Wi-Fi-to-mobile and dead-zone cases wait for deployment. |
| Owner approvals | Field-test APK variant (installable next to the release app); debug signing for testing only; the release signing key later (DR-11); dedicated test accounts on the deployed site; whether to queue positions from the plugin's own callback too (mitigation for R-1). |
| Estimate | Automated: about 5.5 hours (test APK, evidence report tool, record sheets, full instructions), 1 more for the optional R-1 change. Field: 2 to 3 days with two phones. |

**What Android allows, and what it restricts.** The plan tests each line; "expected" is what Android documents, and
the phone decides.

| Situation | What the app does | What Android or the maker may do |
| --- | --- | --- |
| Screen locked, app in the background | The foreground service keeps receiving positions; the notice stays | Timers in the WebView may be slowed (R-1). A foreground service normally keeps network access in Doze; the test shows it |
| App swiped away from recent apps | Sharing ends (documented D8) | Stock Android may keep a foreground service; several makers (Xiaomi, Oppo, Vivo, Realme) kill the whole process |
| The system kills the app (memory, battery manager) | Nothing more is sent; queued positions stay on the phone and go when the trip page is opened again | Makers' battery managers do this despite "Unrestricted"; only per-brand settings reduce it |
| Location permission revoked in settings | The driver sees the message on return | Android ends the app's process at once when a permission is revoked |
| Battery saver on | Nothing special | Some versions turn GPS off with the screen off while battery saver is on ("location mode" in battery saver) |
| Battery "Optimised" or "Restricted" | The setup card asks for "Unrestricted" | "Restricted" stops background work; "Optimised" may delay it |
| Phone restarted during a trip | No automatic restart (no "all the time" location, by design) | A foreground service cannot be started from the background; Android 14 needs the location type and while-in-use access when it starts |
| GPS signal lost (tunnel, depot) | The phone reports the GPS state; the office shows "GPS signal lost" after 2 minutes | — |
| Network lost or switched | Positions wait in the queue and are sent in order when the connection is back; duplicates are refused by event ID | A request cut off mid-way is sent again; the server's answer decides |
| Very long offline period | 2,000 positions fit (about 5.5 hours at 10 s); then the oldest go first, counted on the phone | Low storage may refuse IndexedDB writes (A3) |

### 3.2 Real SOS and unaccounted-child alert delivery (P0, finding 2)

| | |
| --- | --- |
| Current implementation | Server: FCM HTTP v1 sender with no Firebase library (`backend/src/services/fcmService.js`); per-channel deliveries with retries after 10 s, 1 min and 5 min, claimed atomically so two servers never send the same one (`channelDelivery.js`); dead tokens removed on `UNREGISTERED`; tokens expire after 60 unused days; email over SMTP for office roles; SMS adapter for SOS and unaccounted children, off. SOS and "no adult at the stop" are acknowledged by a person and escalate to school officials, then Super Admin; "not delivered" escalates at once. Phones: provider-independent registration (`frontend/src/services/pushRegistration.js`), the service worker shows pushes with the notification ID as tag. |
| Existing evidence | Verified locally: registration (12 tests), channel delivery, dispatcher races (F-43), safety escalation and scope tests. |
| Missing verification | Every real delivery. Today no phone or browser can register: `@capacitor/push-notifications` is not installed, no browser push provider is wired (`frontend/src/services/push.js` returns none), and there is no Firebase project (DR-08). Device receipt of a push to a closed app is not recorded anywhere: the records show "FCM accepted" and "a person read or acknowledged it", nothing in between. |
| Confirmed defects | **DR-41:** FCM answers are not classified as FCM documents them. **DR-42:** urgent pushes have no lifetime, no de-duplication tag and no Android channel. Both in section 4. |
| External resources | A Firebase project on the free plan (owner's personal Google account), a service-account key for the server, `google-services.json` for the Android app, the browser push configuration and its key, two test phones and one test computer, dedicated test accounts (never a real parent, student or staff member), optionally a free SMTP account for the email fallback. Railway allows outbound SMTP on Pro only. |
| Owner approvals | Creating the Firebase project and its keys; two new packages (`@capacitor/push-notifications`, and the Firebase web SDK for browsers); the lifetime of an urgent alert (proposed 1 hour for SOS and unaccounted child); the email fallback provider, or none; **each real delivery test session**. Window 1 must confirm the final emergency workflow first. |
| Estimate | Automated: about 6 hours (sender fixes, guarded test sender, device receipt, four-stage delivery report, test plan); 2.5 more if push clients are approved. Field: half a day with the test devices. |

The four stages that the report keeps apart:

| Stage | Meaning | Recorded today |
| --- | --- | --- |
| 1. Accepted | FCM took the message | Yes: `channelDeliveries.state = accepted`, `notifications.fcm` |
| 2. Shown on the device | The phone or browser displayed it | **No** for a closed app. Proposed: the service worker reports it; on Android the tester records it |
| 3. Seen | The person opened or read it | Yes: `readAt`; the open app's delivery (`notifications.delivery`) |
| 4. Acknowledged | A responder took charge of the SOS | Yes: the incident's acknowledgement, escalations with time and reason |

### 3.3 Supervised real-bus pilot in Coimbatore (P0, finding 3)

| | |
| --- | --- |
| Current implementation | `docs/29-supervised-pilot-checklist.md` (P1–P24, stop rules) and runbook section 9. Paper attendance as fallback; an office watcher on every trip; "no adult at the stop" keeps the child on the bus. |
| Existing evidence | None in the field. |
| Missing | The five stages management asks for, each with an entry gate and an exit gate. Also missing: an equipment list; written instructions for driver, attendant and office watcher in English and Tamil; consent and permission forms for the school and parents; a test-account plan; a GPS collection procedure with server-side evidence; independent emergency communication (phone tree, not the app); the escalation contact sheet; incident and near-miss recording; measurable success criteria; rollback and recovery. Stage 4 drills must be designed so that no child is ever put at risk: drills run with adults only, or with no children on board. |
| Confirmed defects | None (planning gap only). |
| External resources | The deployed site; a bus, a driver and an attendant; the school's written agreement; parents' written consent (stage 5 only); two phones and power banks; a second, independent phone line; the legal confirmations of `docs/22` by a lawyer before stage 5. |
| Owner approvals | Each stage's start, and a separate **safety approval** before stage 5 by the owner and the school. |
| Estimate | Automated: about 3 hours for the plan, forms and report. Field: stages 1–4 about 1 to 2 weeks; stage 5 at least 5 school days (12 service days for the ETA decision rule of `evaluate-ai-on-real-trips`). |

### 3.4 Docker images and CI (P1, finding 4)

| | |
| --- | --- |
| Current implementation | Six images in `deploy/` with pinned digests, locked dependencies (`npm ci`, `uv sync --frozen`), non-root users (node, uid 10001, redis, mongodb), a whitelist `.dockerignore`, a Caddy front end with the security headers, Redis with a password and a command list. `deploy/test/containers.sh` builds all six and checks health, the host check, headers, the SPA fallback, HTTP and WebSocket through Caddy, the private names, the AI key, graceful stop and restart, and one backup run with its restore check. The `Containers` workflow also scans each image with Trivy. |
| Existing evidence | Static checks of the files (`scripts/tests/deploy.test.mjs`), a local Caddy run. **Never built**: there is no Docker on this computer, and CI has never run (DR-39). |
| Missing verification | The builds themselves; non-root execution at run time (the test reads no user ID); a database, Redis, AI or OSRM outage and recovery while the API runs; a crash and its restart; memory and CPU against the Railway limits; image size; the S3 path of the backup job (the test uses `BACKUP_STORAGE='local'`, `containers.sh:90`); a check that no `.env`, `.git` or test data is inside an image. |
| Confirmed defects | **DR-39** (CI cannot start), **DR-40** (restart loop on a database outage). Section 4. |
| External resources | GitHub Actions on the owner's repository (free minutes; the container job takes about 20 to 45 minutes). |
| Owner approvals | Pushing a CI branch, or the trigger change below; reading the CI results together. |
| Estimate | Automated: about 4 hours, DR-40 included. First green CI run: half a day to two days, depending on fixes (each fix needs another push by the owner). |

**How to start CI safely** without touching `main`, merging unrelated histories or rewriting anything:

| Option | What the owner does | Change in the code | Effect |
| --- | --- | --- | --- |
| A (now, for the baseline) | Push a new branch `ci/base` pointing at `398a941` (an ancestor of `integration/bell-final`, already contained in it), then open a pull request `integration/bell-final` → `ci/base` and never merge it | None | Both workflows run on the pull request (`pull_request:` has no branch filter, `ci.yml:7`, `containers.yml:9`). `main` and its README stay as they are |
| B (for new branches) | Push the enhancement branch | Add `push: branches: ['ci/**', 'enhance/**', 'integration/**']` to both workflows | Every push to such a branch runs CI. Railway still deploys only from `production` |
| Not possible | "Run workflow" button | — | GitHub runs `workflow_dispatch` and `schedule` only for workflow files on the default branch, which has only a README |

The README-only `main` must eventually be resolved by the owner. The safest way is to rename it on GitHub (for example
to `readme-original`), then push `398a941` as the new `main`. That needs no force push and no merge of unrelated
histories. This is an owner decision and not part of this proposal.

**Commit identity.** The publishing copy `C:\bell-publish` was not rewritten: its commits are identical to this
repository's, and its `origin` points at the ZOOP repository. If the push came from there, the GitHub commits show the
machine's work-account name and address (DR-36, option B). They will on every new commit from this repository too,
because the identity is set in this repository's own Git settings, which the windows do not change.

### 3.5 MongoDB Atlas (P1, finding 5)

| | |
| --- | --- |
| Current implementation | Transactions through the connection's `transaction()` helper (15 places; the start refuses a database that is not a replica set); unique indexes such as event IDs and delivery IDs; TTL indexes on GPS points, ETA predictions, notifications, deliveries, device tokens, sessions, audit, health history, backups and imports; `prepare-database` adds only what is missing and was tested as repeatable on copies of the Atlas snapshot; production refuses a database without TLS and an app user with administrator roles; least-privilege users and the `bellBackupJob` role are documented (`docs/23`, runbook 3.6); the backup is encrypted, copied to S3-compatible storage with verification, and restore-checked into a temporary `mongod` against its manifest (counts, ID hash, index names) with the time taken. |
| Existing evidence | Verified locally: concurrency, retention, recovery, database and migration tests; the backup job against a TLS database with a least-privilege user. Not verified: anything on Atlas since 23 Dec, M0 under pilot load (DR-15), a real bucket (DR-30). |
| Missing verification | Query plans of the busy queries (no `explain` check exists, so an index that is never used would go unnoticed); a read-only Atlas check that writes nothing (`npm run check-atlas` creates and removes a scratch database `bell_connection_check`, `scripts/check-atlas.mjs:17`, which counts as a change to the live cluster); a restore drill with stated recovery point and recovery time; connection recovery after a dropped connection; that the network list no longer holds `0.0.0.0/0` (DR-07). |
| Confirmed defects | None new in the database code. |
| External resources | An allowed IP address (the owner's, temporarily); a read-only Atlas user for the checks; a bucket (Cloudflare R2 or similar) for the off-site copy; local isolated databases for every destructive test. |
| Owner approvals | Creating the read-only user; each Atlas session; any Atlas change (users, network list, indexes) separately. Restores only into a local or a separate scratch database, **never over a live database**. |
| Estimate | Automated: about 4 hours. Owner sessions: about half a day. |

Proposed objectives, to be confirmed by the owner: **recovery point 24 hours** (one backup a day at 02:00 India time;
the free cluster has no snapshots), **recovery time 2 hours** to a usable database, measured in a drill.

### 3.6 Real-world ETA benchmarking (P1, finding 6)

| | |
| --- | --- |
| Current implementation | Each live estimate is stored in `etaPredictions` (time made, position time, method, versions, per-stop estimates), and trips record each stop's arrival, its source (GPS or the driver's button) and the planned time. The AI Performance page shows MAE and RMSE per method for completed trips of the last 14 days (`backend/src/services/etaModelService.js`). The registered decision rule for switching to the model is in `openspec/changes/evaluate-ai-on-real-trips/`. |
| Existing evidence | Simulated Coimbatore data only (`eta-lgbm 1.0.0` 3.2 % better than the baseline, not statistically certain). |
| Missing | Median, P90, P95, bias, and errors by route, stop, time of day and look-ahead; morning and evening traffic, network and GPS quality, speed and waiting time per observation; an observation record that does not depend on the app's own arrival detection; a comparison of both methods on the same trips. |
| Confirmed defects | **DR-44:** only the method in force is stored, so the baseline and the model cannot be compared on the same real trips (`trackService.js:324-334`). The `evaluate-ai-on-real-trips` proposal assumed both are stored. **DR-45:** predictions and positions expire after 30 days (`settingsService.js:31`), shorter than a 12-service-day pilot with weekends and holidays. |
| External resources | The pilot's real trips; an observer's arrival log at selected stops. |
| Owner approvals | The observation form; where exported field data is kept (outside Git, encrypted). |
| Estimate | Automated: about 5.5 hours. Data: the pilot itself. |

Proposed fix for DR-44 without touching the live tracking code: replay each recorded real trip's positions into the
simulation environment once per method, and compare both sets of predictions with the observed arrivals. Synthetic and
real results are reported separately; simulated data is never presented as field evidence.

### 3.7 Observability and error reporting (P2, finding 7)

| | |
| --- | --- |
| Current implementation | JSON logs (pino) with a redaction list; a request ID on every request, its answer, its log lines and calls to the AI service; method, path without query, status and duration per request; health checks only at debug level; a once-a-minute health history of database, cache, routing, AI, dispatcher and backups for 7 days, with gaps shown; in-app alerts for failed backups and storage; the AI service logs each request in JSON; Caddy logs in JSON without access logs. Railway keeps logs 30 days on Pro, and checks health continuously. |
| Missing | Request rate, error rate and latency per route over time; GPS ingestion delay (`receivedAt - recordedAt`), positions per answer type, queue sizes reported by phones; WebSocket connections; delivery failures and acknowledgement delays as numbers; process restarts, memory and event-loop delay; alerts to administrators when a service stays down, deliveries fail or GPS ingestion slows; a check from outside when the whole app is down; an automated check that logs contain no addresses, phone numbers, tokens or precise positions (redaction is by field name, up to two levels deep, `logger.js:31`). |
| Confirmed defects | **DR-40** affects monitoring too: a database outage restarts the API instead of reporting it. No other defect; the rest are missing parts. |
| External resources | None paid. Optional: a free uptime service account, or a scheduled GitHub workflow once `main` is resolved. |
| Owner approvals | The alert thresholds; who receives system alerts (Super Admin by default); the outside uptime check. |
| Estimate | Automated: about 6 hours. |

### 3.8 Real-world GPS and network-failure datasets (P2, finding 8)

| | |
| --- | --- |
| Current implementation | `npm run gps-sender` drives simulated trips through the real API: buses, interval, a slow bus and one offline window. The simulator of Phase 7 and the capacity test (3,600 positions, 20 buses) run on generated data. |
| Missing | A dataset format; labelled synthetic scenarios for congestion, weak GPS, delayed updates, intermittent and long offline periods, out-of-order and duplicate messages, a phone restart, drift and reconnection; replay of a recorded trip; a checker that compares the server's answers with what each scenario expects; a privacy-preserving export of real trips. |
| Confirmed defects | None. |
| External resources | None for synthetic data; real trips from the pilot. |
| Owner approvals | Where real recordings are kept, and for how long. Real recordings are never committed to GitHub. |
| Estimate | Automated: about 5 hours. |

What a scenario expects about drift and mock locations comes from Window 1's plausibility and spoofing rules. The
replay tool reports the answers and checks only what both windows agree on (section 7).

### 3.9 Battery and mobile data (P2, finding 9)

| | |
| --- | --- |
| Current implementation | Sending every 10 seconds; the phone setup card; D10 and D11 record battery use (target under 8 % an hour). |
| Missing | A repeatable measurement: battery per hour, data per hour and per trip, GPS update and request frequency, queue storage, CPU and memory in the background, temperature, reconnection overhead; the same route and conditions for 5, 10, 15 and 30 seconds. |
| Confirmed limitation | The plugin samples GPS every second at high accuracy whatever the sending interval is. A longer interval reduces network wake-ups and data, not the GPS radio's use. A lower GPS rate needs a plugin option that does not exist in 2.0.1 (a patch or another plugin, a separate decision). |
| External resources | Two phones, a computer with `adb` (already in `.tools/android-sdk/platform-tools`), the same route several times. |
| Owner approvals | A sending-interval setting in the field-test build only; never lowering the interval of real trips without a safety review. |
| Estimate | Automated: about 3 hours. Field: about 2 days (four intervals, two phones, one hour each, recharging in between). |

## 4. New confirmed defects (to add to `docs/review/defect-register.md`)

| ID | Severity | Defect | Evidence | Proposed correction | Owner decision |
| --- | --- | --- | --- | --- | --- |
| DR-39 | High | CI cannot start, so the six images have never been built | Triggers: `ci.yml:6-7`, `containers.yml:8-10`. GitHub's `main` has an unrelated README history, so GitHub's compare page offers no pull request to it (GitHub's documentation does not say so; the owner confirms it on the page). `workflow_dispatch` runs only for a workflow file on the default branch (GitHub documentation) | Option A now (no code change); option B in the new branch | Which option; the push |
| DR-40 | Medium | Railway checks health continuously and restarts an unresponsive replica. The API's check is readiness, which answers 503 when the database is down (`healthController.js:5`, `railway.ts:58-60`). An Atlas outage, a slow Atlas or the IP list would restart the API in a loop, dropping every live connection, and a restart cannot fix the database | Railway documentation, 25 Dec 2026: "Railway keeps checking each replica after the deployment goes live" | Readiness answers 503 only until the database has been reached once; afterwards an outage is reported in the answer and in the health history, not by a restart. The deployment gate stays as it is | Approve the behaviour; Window 1 agrees, because the health code is shared |
| DR-41 | Medium | FCM answers are not classified as FCM documents: `INVALID_ARGUMENT` (400), `SENDER_ID_MISMATCH` (403) and `THIRD_PARTY_AUTH_ERROR` (401) are retried three times; an invalid or foreign token is kept and fails again on every alert; `QUOTA_EXCEEDED` (429) is retried after 10 s although FCM asks for at least 1 minute; `Retry-After` is ignored; a broken server key is not reported to administrators | `fcmService.js:88-91` sets only `unregistered`; `channelDelivery.js:119` reads `answer.permanent`, which the FCM adapter never sets; `RETRY_SECONDS = [10, 60, 300]` (`:15`) | Classify each code: remove the token, give up, or retry after the provider's delay; one system alert when the key is refused | — |
| DR-42 | Medium | Phone alerts have no lifetime (FCM keeps them up to 4 weeks for a phone that is off), no tag or collapse key (a retry after a timeout can show the same SOS twice on Android, where the system shows the notification without the app's service worker), and no Android channel (on Android 8 and newer FCM then uses its default channel, which may not sound or show on the lock screen; to be confirmed on the test phones) | `fcmService.js:67-74` | Lifetime per kind (proposed 1 hour for urgent alerts); the notification ID as tag and collapse key; an "urgent alerts" channel created by the app | The lifetime |
| DR-43 | Low | The product is named ZOOP, but every user-visible name says Bell: app name "Bell Driver", the tracking notice "Bell: trip running", push, email and SMS titles. Parents and drivers will see these on their lock screens during the pilot | `driver-app/android/app/src/main/res/values/strings.xml`, `frontend/src/services/nativeLocation.js:38`, `backend/src/services/channelDelivery.js` (email subject, SMS text), `frontend/public/sw.js` (default title), `frontend/src/i18n/ta.js` (26 places) | One separate renaming change after both windows' work is merged, so the two windows do not conflict; Tamil wording checked by a native speaker | Approve the name in English and Tamil, and the timing |
| DR-44 | Medium | The baseline and the model cannot be compared on the same real trips: `etaPredictions` stores only the method in force | `trackService.js:324-334` | Offline replay of each recorded trip, once per method, in the simulation environment | — |
| DR-45 | Low | ETA predictions and positions expire after 30 days, shorter than a pilot of 12 service days plus weekends and holidays | `settingsService.js:31`, TTL indexes in `tracking.js` | A weekly privacy-preserving export of pilot trips for the evaluation, kept outside Git and encrypted; or a longer retention for the pilot school, decided under the privacy rules of `docs/22` | Which one |

## 5. Risks that only a phone, a bus or the provider can settle

| ID | Risk | How it is tested | If it happens |
| --- | --- | --- | --- |
| R-1 | With the screen off for more than a few minutes, Android's WebView slows JavaScript timers, so positions are queued and sent less often than every 10 s | D1 (20 minutes locked) with the evidence report: gaps between stored positions | Queue positions also from the plugin's own callback (proposed as an approved option) |
| R-2 | A maker's battery manager stops the service despite "Unrestricted" | D10, D11 and the 4-hour session on the drivers' actual phone brand | Per-brand setup steps; a dedicated GPS device later (the design allows `vehicle_device`) |
| R-3 | Battery use above 8 % an hour | Battery measurement (3.9) | A longer interval only after a safety review |
| R-4 | FCM delivery to a phone in Doze or with data saver is late | Delivery tests with the phone locked for 30 minutes | High priority for urgent alerts is already set; measured, not assumed |
| R-5 | Atlas M0 limits or Singapore–Mumbai latency under pilot load | DR-15, DR-17 after deployment | Flex or M10 tier (cost, approval) |

## 6. External resources and owner approvals

| Item | Needed for | Cost |
| --- | --- | --- |
| Implementation approval, then the branch `enhance/infrastructure-verification` from `6283b81` | Everything in Phase 3 | — |
| CI: push `ci/base` and open the pull request (option A); later the enhancement branch | Image builds, scans, container test | Free minutes |
| Firebase project, server key, `google-services.json`, browser push key | Any real phone alert | Free plan |
| Two new packages: `@capacitor/push-notifications`, Firebase web SDK | Push clients | — |
| Email provider account (optional) | Email fallback for office roles | Free tiers exist; Railway Pro allows SMTP |
| Railway deployment (separate approval, not part of this work) | Mobile-data tests, pilot, real ETA data | Already estimated (`docs/28` section 5) |
| Two Android phones with SIM data, power banks, a USB cable | Android, battery and alert tests | Owner's equipment |
| Dedicated test accounts on the deployed site | All field tests | — |
| Read-only Atlas user and a temporary IP entry | Atlas checks | — |
| Bucket for off-site backups | Backup verification (DR-30) | Free tier |
| School agreement, parents' consent, lawyer's confirmation of `docs/22` | Pilot stage 5 | Legal fees, if any |
| Free uptime service account (optional) | Outside check when the whole app is down | Free tier |

**Never without a separate, explicit approval:** a real alert to anyone, any Atlas change, any deployment, any
purchase, any push.

## 7. Interfaces with Window 1

| Interface | Window 1 owns | Window 2 needs | Agreement needed before |
| --- | --- | --- | --- |
| Emergency workflow | SOS, unaccounted child, acknowledgement and escalation rules | Notification kinds, the `urgent` flag, the incident's acknowledgement fields, the delivery states | The alert delivery tests |
| Positions API answers | Plausibility and spoofing rules (`trackService.js`) | Answer types and reasons, `source`, `mock` | Fixing what each replay scenario expects |
| Health code | Backend refactoring | DR-40's readiness behaviour; the metrics hooks at service composition | Any change to `healthService` or `server.js` |
| ETA and optimisation | Traffic-aware optimisation, solver correctness | Method and version names in predictions; the observation and result formats (`eta-observation` and `eta-benchmark-result`, defined in the proposal) | The benchmark report |
| Defect register and runbook | Its own lines | New findings appended at the end only | Every commit that touches them |

Before every change to a shared file, a trial merge with Window 1's latest branch
(`git merge-tree --write-tree <their branch> HEAD`) shows conflicts early.

## 8. Estimates

| Part | This window, automated | Owner and field (after deployment where needed) |
| --- | --- | --- |
| P0: Android, alerts, pilot plan | about 14.5 hours (+3.5 for the optional items) | Android 2–3 days; alerts 0.5 day; pilot stages 1–4 about 1–2 weeks; stage 5 at least 5 school days |
| P1: containers and CI, Atlas, ETA | about 13.5 hours, plus the CI corrections | First green CI 0.5–2 days; Atlas 0.5 day; ETA data from the pilot (at least 12 service days) |
| P2: monitoring, datasets and replay, battery | about 14 hours, in parallel with field work | Battery and data about 2 days |
| Start, regression, review, final report and checklists | about 4.5 hours | — |
| **Total** | **about 46 hours (5–6 working days)** | **about 4–6 weeks of calendar time after deployment** |

The automated part can be done in the order P0, P1, P2, with a report after each.

## 9. Not changed, not claimed

- Nothing was committed, pushed, deployed, sent or bought; `main`, `integration/bell-final` and Window 1's worktree
  are untouched; Atlas was not contacted.
- No Docker, cloud, phone, notification or real-world verification is claimed. Every such item above is "not verified".
