# Integration notes for Window 1 (from Window 2, 26 December 2026)

This lists what Window 2 changed in shared code on `enhance/infrastructure-verification` (local, uncommitted, from
`6283b81`), so that the two branches merge cleanly. No file in Window 1's worktree was touched.

## 1. Contracts that changed

1. **Health (DR-40, as agreed).**
   - `GET /api/v1/health` is liveness.
   - `GET /api/v1/health/ready` answers 503 only until the database has answered once, then 200. Its body has the
     new field `deployment: 'starting' | 'serving'` next to `status`, and each part's state.
   - The setting `HEALTH_READY_AFTER_FIRST_SUCCESS` (default true; false gives a 503 on every database outage).
   - Files: `healthService.js`, `healthController.js`, `validators/schemas.js` (`readinessResponse`),
     `config/openapi.js`, `config/env.js`, `server.js`.
2. **Notifications.**
   - New kind `system_alert`, appended at the end of `NOTIFICATION_KINDS` (`models/operations.js`), for the
     monitoring alerts to people with the new permission `system.monitor`.
   - `planDeliveries` and `deliverNow` (`channelDelivery.js`) take the options `environment` and
     `simulationPhoneAlerts`. Simulated data sends no phone, e-mail or text alert unless `SIMULATION_PHONE_ALERTS=true`,
     and then the title starts "Simulated:" (DR-46).
   - Phase 2, still valid: alert delivery reads `tripIncidents.status` and `resolvedAt`, so a resolved incident sends
     no late alert and replaces the one already on the phone.
3. **ETA estimates (DR-44).**
   - `etaPredictions` has the new field `role` (`in_force`, the default, or `shadow`).
   - When the model answers, `trackService.js` stores the model's estimate and the baseline's estimate from the same
     position (`insertMany` of one or two records).
   - `estimateFor` returns an extra `shadow` property, which is taken off before the estimate is stored on the
     latest position.
   - `etaModelService.performance()` groups by method, so the baseline's figures now include its shadow estimates
     on trips where the model was in force, which is the comparison wanted.
4. **Permissions.** New `system.monitor`, held by Super Admin by default, for `GET /api/v1/system/metrics` and the
   system alerts. `system.read` is unchanged.
5. **Public endpoints.**
   - `POST /api/v1/push-receipts` (phase 2): signed, expiring receipts with a rate limit.
   - `POST /api/v1/client-errors`: only `{kind, page}`, rate limited.
   - Both are in the public list of `access.test.js`.
6. **Tracking.** `services/index.js` wraps `tracking.receive` with `withGpsMetrics` (counting only; the answers do
   not change). `app.js` adds the request metrics middleware after `requestContext`.

7. **Release review corrections (26 Dec, findings 1, 2, 4, 5, 7 and Codex's acceptance H2; DR-48 to DR-55).**
   - `Notification.delivery.state` adds `withdrawn` (not sent: the incident was resolved or the person may no longer
     see it; the reason is in `delivery.lastError`).
   - `Notification.audience` {`permission`, `anyPermission[]`, `role`, `schoolIds[]`}, after `incidentId`. Set by
     `notificationService.toUsers(models, userIds, { ..., audience })`, and checked again before every socket emit,
     push, e-mail, text and "Resolved" replacement by `notificationAccess.withdrawnReason`.
   - `afterWatch` stores `tripId` and audience `{ permission: 'tracking.view_all', schoolIds: [trip.schoolId] }` for
     every watch kind, so Window 1's `location_untrusted` and `location_trusted` are covered when they go through it.
   - `safetyService`: `recipientsOf(models, schoolId, level)` still returns an array, which now also carries
     (non-enumerable) the `audience` it was chosen by. `toUsers` stores that audience whenever the caller gives
     none. So Window 1's `escalateTracking`, which passes `recipientsOf`'s list straight to `toUsers`, has every
     `tracking_unreliable` notification rechecked before delivery after the merge, with no change to Window 1's
     code: staff lose it when their staff permission goes, designated people when their school changes, and the
     Super Admin step when the role changes. `tracking_unreliable` is also an office-only kind (never to a parent or
     a non-office portal). New sibling `recipientsWithAudience` returns `{ users, audience }` explicitly; Window 2's
     `raise` and `escalate` use it.
   - "Reached" for escalation means a socket delivery, a read or a signed display receipt; FCM `sent` no longer
     counts. `escalate` claims only incidents still open and unacknowledged, except the decided reasons
     `closure_exception` and `administrative_closure`. `sweepIncidents` pages through all incidents
     (`sweepIncident`); `sweepSignals` is untouched.
   - Sockets join `user:<environment>:<id>`, and the dispatcher emits there (was `user:<id>`).
   - `DeviceToken.sessionId`; signing in as another account on a phone deletes the old registration and expires its
     queued deliveries; logout and every end of a session delete that session's registrations (`authService.js`,
     `userService.js`). `ChannelDelivery` adds `retractClaimedAt`, `retractAttempts` and `retractError`.
   - Phone alerts show only `lockScreenWords` (a fixed title, a general text); e-mail and SMS keep the full text.
   - `SIMULATION_PHONE_ALERTS` is checked again at dispatch, not only when planning.
8. **ETA field benchmark (finding 6, agreed with Window 1).** The export reads the method per stop from
   `points[i].method` (`'model' | 'baseline'`). Only a legacy record, where no point carries the field, falls back
   to the record's `method` (the horizon did not exist before; Window 1, 26 Dec). In a record annotated only in part,
   a point without the field is unknown: left out and counted (`unknownMethod`), never given the record's method
   (Codex's acceptance, 26 Dec). The benchmark keeps an estimate only when `madeAt` and
   `positionTime` are both before the arrival, measures look-ahead from `madeAt`, and reports `estimates` and
   `leftOut` (unpaired, after arrival, time missing, method unknown, training day). Window 2's shadow points carry
   `method: 'baseline'` after the merge; no Window 2 test asserts otherwise.
9. **Backups twice a day (DR-47).** `shared/backup-schedule.js` (new); `BACKUP_TIMES_UTC` in `config/env.js`; the
   backup run records gain `slot`, `attempts` and the API `schedule`, `dueAt` (`recoveryService.js`,
   `validators/accountSchemas.js`). Railway cron `0 5,17 * * *`.

## 2. What Window 2's tests rely on

`backend/tests/integration/gps-replay.test.js` replays eleven synthetic scenarios through `POST /trips/:id/positions`.
It relies on:
- the per-point answers `accepted`, `late`, `duplicate`, `inaccurate` and `rejected` (with a reason);
- a request with the same event ID twice being refused as a whole (400);
- out-of-order points being answered `late`, and points over the accuracy limit `inaccurate`.

Drift and jumps are counted, not judged. If the spoofing rules change those answers, the expectations in that file
need the same change.

## 3. Files both windows may change (merge with care)

- **Backend:**
  - `services/trackService.js`, `services/channelDelivery.js`, `services/notificationService.js`,
    `services/index.js`;
  - `server.js`, `app.js`, `config/env.js`, `config/permissions.js`;
  - `models/tracking.js`, `models/operations.js`, `models/index.js`;
  - `routes/endpoints.js`, `routes/tripEndpoints.js` (the push route moved to the new `pushEndpoints.js`);
  - `validators/schemas.js`, `validators/tripSchemas.js`;
  - `sockets/index.js`, `services/fcmService.js`.
- **Frontend:**
  - `i18n/ta.js`: about 70 new Tamil entries, and "Bell" and "School Transport" replaced by "ZOOP" in keys and
    values. Merge by keeping both sides' entries; the Tamil coverage test shows anything missing or unused.
  - `pages/DriverTripPage.svelte`, `pages/StatusPage.svelte`, `stores/tracker.svelte.js`, `services/api.js`, and
    the branding lines of `SosButton.svelte`, `UrgentBanner.svelte`, `PhoneAlerts.svelte` and `SchoolForm.svelte`.
- `shared/csp.js` (phase 2: the Firebase origins).

## 4. What Window 2 needs from Window 1

1. The service days used to train each ETA model (for `--training-days` of the field benchmark).
2. If wanted: a shadow mode that asks the model on every position while the baseline is in force, storing its
   answer with `role: shadow`.
3. The final emergency workflow before the alert delivery test session (alert-delivery-test-plan.md).
4. Notice of changes to the position answers or the `etaPredictions` fields.

## 5. Exact overlap with Window 1's worktree (checked 26 Dec, late)

Both sides compared with `6283b81` (Window 1: `integration/bell-final`, 56 files changed or new; Window 2: 230). Ten
files are changed by both. A three-way trial merge of each (`git merge-file` into a scratch folder; no repository
touched) gave:

| File | Trial merge | What to keep |
| --- | --- | --- |
| `backend/src/models/tracking.js` | **1 conflict** in `etaPredictionSchema` | Window 2's `role` line, then Window 1's `points` line with `method: String` |
| `backend/src/models/operations.js` | clean | Both: Window 1's `location_untrusted`, `location_trusted`, `tracking_unreliable` kinds; Window 2's `withdrawn` state, `audience`, `ChannelDelivery` and `DeviceToken` fields |
| `backend/src/services/safetyService.js` | clean, parses | Both; `escalateTracking(...)` stays at the end of the `sweepSignals` loop |
| `backend/src/services/trackService.js` | clean | Both |
| `backend/src/models/index.js` | clean | Both |
| `backend/src/validators/tripSchemas.js` | clean | Both |
| `frontend/src/i18n/ta.js` | clean | Both (Window 1's new entries are in `taAdditions.js`) |
| `frontend/src/components/SchoolForm.svelte` | clean | Both |
| `frontend/src/pages/OptimisationPage.svelte` | clean | Both |
| `frontend/src/utils/labels.js` | clean | Both |

Window 2 did not touch Window 1's `gpsTrust.js`, `etaModelService.js`, `taAdditions.js` or `docs/33`.

## 6. Merge steps (the owner runs every Git command)

1. Commit each branch with your own identity (Window 2's suggested commits are in its final report).
2. On a new integration branch from `integration/bell-final` with Window 1's commits, merge
   `enhance/infrastructure-verification`.
3. Resolve `backend/src/models/tracking.js` as in section 5; nothing else should conflict.
4. Run, in this order: `npm run lint`; `npm run test:scripts`; `npm run test:backend` (expect about 2,400 tests,
   including `notification-review.test.js` and Window 1's GPS trust tests); `npm run test:frontend`;
   `npm run test:ai`; `npm run build -w frontend`; then the production-build browser suite with `E2E_CSP=true`.
5. Check by hand after the merge:
   - `tracking_unreliable` and the `location_*` kinds appear in `NOTIFICATION_KINDS` once each;
   - a `tracking_unreliable` notification in the merged database has an `audience` (staff:
     `anyPermission`; designated people: `schoolIds`; last step: `role`), and
     `notification-review.test.js` ("a list from recipientsOf …") passes;
   - `gps-replay.test.js` still passes with Window 1's trust rules (section 2);
   - Codex's acceptance suite in candidate mode (`release-review-20261226/acceptance`, 63 checks) on the merged
     tree, which adds Window 1's two location kinds to the permission tests.
6. No change to `escalateTracking` is needed: the audience travels with `recipientsOf`'s list (section 1.7).

