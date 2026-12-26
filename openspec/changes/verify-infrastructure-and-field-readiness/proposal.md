# Change: Verify the infrastructure and prepare the field verification (ZOOP)

## Why

The management review of 25 December 2026 asks for production-readiness and real-world verification of the
platform, now called ZOOP. The analysis (`docs/30-infrastructure-and-field-verification-analysis.md`) found the code
largely built and tested locally, but nothing verified where it matters:

- **CI cannot start (DR-39).** The six container images have never been built, scanned or run together.
- **No device can receive a phone alert.** The server sends through FCM, but no client registers (DR-08). The sender
  misclassifies FCM errors and sends urgent alerts without a lifetime, tag or Android channel (DR-41, DR-42).
- **Railway checks health continuously.** Readiness answers 503 when the database is down, so an Atlas outage would
  restart the API in a loop (DR-40).
- **No phone, bus or battery evidence**, and no tools that turn a field test into server-side evidence.
- **No real-world ETA comparison is possible**: only the method in force is stored (DR-44), and the data expires
  after 30 days (DR-45).
- **Monitoring has health states but no rates, delays or alerts**, and no check that logs stay free of personal
  data.
- **No repeatable GPS and network-failure datasets**, and no replay of them.

## What Changes

- **CI and containers (automated here, run by the owner on GitHub):** CI starts on pushes to `ci/**`, `enhance/**` and
  `integration/**` branches, never touching `main`. The container test gains run-time checks for non-root users,
  image contents, dependency outages and recovery, crash restarts, resource use against the Railway limits, and a
  backup to an S3-compatible bucket in the test (MinIO). Owner-operated CI instructions cover the baseline (option A,
  no code change) and the new branch.
- **Health behaviour (DR-40, needs the owner's and Window 1's agreement):** after the database has been reached once,
  readiness reports an outage in its answer and in the health history instead of answering 503. Before that, it still
  answers 503, so a broken deployment never goes live.
- **Alert delivery (automated here; real sends only after approval):** FCM answers classified as FCM documents them
  (DR-41); a lifetime per kind, the notification ID as tag and collapse key, and an urgent-alert Android channel
  (DR-42). A guarded delivery-test sender sends only to allow-listed test accounts and uses FCM's validate-only mode
  unless a real send is explicitly approved. A four-stage delivery report (accepted, shown, seen, acknowledged), with
  device receipt reported by the service worker. Push clients (Android plugin, browser provider) only if the owner
  approves the packages and the Firebase project.
- **Android field verification:** a field-test APK variant that installs next to the release app; a GPS session
  evidence report per trip (positions per minute, gaps, delays, duplicates, late and rejected answers, mock flags,
  accuracy); test record sheets; complete manual instructions for every case. It distinguishes what the app supports
  from what Android or the phone's maker restricts. Optional, if approved: positions are queued from the plugin's
  callback as well as the timer (risk R-1).
- **Supervised pilot plan:** five stages with entry and exit gates, from a stationary vehicle to a limited student
  pilot after a safety approval. It covers equipment, instructions for each role, consent and permission forms, test
  accounts, GPS collection, independent emergency communication, manual attendance, escalation contacts, stop
  conditions, incident records, success criteria, and rollback and recovery.
- **Database verification:** a query-plan check of the busy queries on representative local data; a read-only Atlas
  check that writes nothing; a restore drill that reports the recovery point and recovery time; written procedures for
  transactions, concurrency, constraints, TTL, migrations, users, TLS, network, connection recovery, backups and limits.
  Destructive tests run only on isolated databases.
- **ETA field benchmark:** observation and result formats agreed with Window 1. A privacy-preserving export of pilot
  trips. A shadow replay that gives both methods' predictions on the same real trips (DR-44). A metrics module (MAE,
  median, P90, P95, bias, by route, stop, time of day and look-ahead, paired baseline-versus-model with confidence
  intervals). A report that keeps synthetic and real results apart.
- **Operational monitoring:** in-process metrics with no new package and no paid service: request rate, errors and
  latency per route, GPS ingestion delay and answer types, WebSocket connections, delivery failures and
  acknowledgement delays, restarts, memory and event-loop delay. A metrics snapshot in the health history. Alert rules
  that notify Super Admin with a cooldown. An automated log-privacy check. An outside uptime check as an option.
- **GPS datasets and replay:** a dataset format with a mandatory `synthetic` or `field` label; seeded generators for
  eleven scenarios; a replayer through the real API with a network model; a checker of the server's answers. Real
  recordings stay outside Git.
- **Battery and data measurement:** an `adb`-based collection script and its analysis, a sending-interval setting in
  the field-test build only, and a procedure comparing 5, 10, 15 and 30 seconds under equal conditions. Any change to
  real trips needs a safety review.
- **Not in this change:** renaming the product in user-visible texts (DR-43, a separate change after both windows'
  work is merged); Window 1's areas (security, spoofing rules, emergency workflow, optimisation, solver, backend
  refactoring); deployment; any Atlas change; resolving GitHub's README-only `main`.

## Impact

- **Affected capabilities (new):** `container-verification`, `alert-delivery-verification`,
  `android-field-verification`, `supervised-pilot`, `database-verification`, `eta-field-benchmark`,
  `operational-monitoring`, `gps-replay-datasets`, `mobile-resource-measurement`.
- **Code:**
  - `.github/workflows/` and `deploy/test/`;
  - `backend/src/services/fcmService.js` and `channelDelivery.js`;
  - `backend/src/services/healthService.js` (DR-40, if approved);
  - a new `backend/src/services/metrics*.js`, hooked in at service composition and in `middleware/requestContext.js`;
  - `frontend/public/sw.js` (device receipt);
  - `driver-app/` (field-test variant);
  - new `scripts/field/`, `scripts/replay/`, `scripts/db/`;
  - `ai-ml/evaluation/` (benchmark metrics).
- **Docs:** `docs/30` (analysis); new field plans for Android, alerts, the pilot, Atlas, ETA, battery and CI; the
  defect register (DR-39 to DR-45 appended at the end); the final report and checklists.
- **Depends on:**
  - the owner's GitHub pushes, for CI;
  - deployment, for mobile-data, alert and pilot tests;
  - the Firebase project, for any real alert;
  - Window 1's final emergency workflow and spoofing rules, for the alert tests and the replay expectations.
- **Continues:** `add-android-background-tracking` 0.1 and 3.3, `add-notification-channels` 1.1, 1.3 and 6.3,
  `verify-capacity-and-scale` 3 and 4, and `evaluate-ai-on-real-trips` 1 and 2. This change provides their tools and
  evidence records; their own decision rules stay as registered.
- **Cost:** none, apart from the owner's own phones and the free tiers named in `docs/30` section 6.
