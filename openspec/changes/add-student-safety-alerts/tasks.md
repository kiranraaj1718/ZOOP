# Tasks

Rollback baseline: `4c6f185`. All tests run on the isolated MongoDB of this worktree.

## 1. Model, permission and settings

- [x] 1.1 Incident types `sos`, `unaccounted_student`, `wrong_bus`; optional `acknowledgedAt`, `acknowledgedById`, `acknowledgedByName`, `escalations[]`, `delivery`, `location`, `closure`
- [x] 1.2 `school.safety` (`gpsLostAfterSeconds` 120, `offlineAfterSeconds` 300, `escalateAfterSeconds` 120, `speedLimitKmh` null, `emergencySteps`), `school.responders`, `school.officials`
- [x] 1.3 Permission `trips.close_exception` for Transport Admin; generated permission tests

## 2. Detection

- [x] 2.1 Pure functions for speeding and prolonged stop with boundary tests
- [x] 2.2 Safety sweep every 30 s: gps_lost, offline, escalation, delivery check; idempotent; restart test
- [x] 2.3 Wrong-bus alert from a refused known card

## 3. SOS, urgent tier, delivery

- [x] 3.1 `POST /trips/:id/sos` (driver of the trip) with an idempotency key; offline queue in the driver app
- [x] 3.2 Urgent notifications to responders (fallback: all office users of the school); deliveries per recipient and channel
- [x] 3.3 `POST /incidents/:id/acknowledge`; escalation to officials then Super Admin; audit entries
- [x] 3.4 FCM service (HTTP v1, JWT, fake transport in tests), `deviceTokens` register/unregister (own user), removal of unregistered tokens
- [x] 3.5 Office urgent banner and alert list with delivery states; driver "Office not reached – call now"

## 4. Completion check and exception

- [x] 4.1 `UNACCOUNTED` refusal for driver and office; "still on bus" raises the urgent alert
- [x] 4.2 `POST /trips/:id/close-exception` with outcomes and reasons; audit; escalation
- [x] 4.3 Late offline marks for 24 h with `offline_late`; "Complete anyway" keeps the queue

## 5. Emergency screen and wording

- [x] 5.1 Driver Emergency screen (cached offline); school steps editor
- [x] 5.2 "Assists, does not guarantee" text

## 6. Tests and evidence

- [x] 6.1 Unit: thresholds, episodes, escalation timing, exception validation
- [x] 6.2 Integration: scoping per school and city; parents never receive attention kinds; exception refused without the permission or with a missing reason; FCM failures recorded; not-delivered fallback
- [x] 6.3 Browser: SOS hold on a phone; end-of-trip check; exception dialog; urgent banner
- [x] 6.4 Evidence labelled automated or simulated; real-device checks belong to the pilot

## Evidence (24 Dec 2026, isolated MongoDB on port 27038, all automated or simulated)

- Unit: `backend/tests/unit/safety-rules.test.js`: speeding boundaries and episodes, prolonged stop, FCM signing, sending and failures (fake transport).
- Integration: `backend/tests/integration/safety.test.js`, 15 tests: responders and fallback, acknowledgement and audit, escalation timing to the officials and then Super Admin, the not-delivered fallback, phone alerts and token removal, SOS idempotency and roles, the emergency screen, the UNACCOUNTED refusal, still-on-bus, the closure exception (403, 400, mismatch, success, audit, escalation), late offline marks, GPS-lost and offline episodes never sent to parents, speeding only with a limit, the wrong-bus scan.
- Browser: `frontend/tests/e2e/safety.spec.js` on mobile, tablet and desktop: the 2-second SOS hold (a short press sends nothing), the office banner and acknowledgement, the driver's end-of-trip check, the office exception dialog.
- Changed expectations in older tests, by design: a valid card of a child not on the trip now answers `WRONG_BUS` (was `NOT_ON_TRIP`), and analytics tests mark the drop-off before completing.

## Notes

- Only the newest reading of each position upload is judged for speeding: an alert is about what the bus does now, not about an old offline batch.
- Existing databases keep their Transport Admin role as it is (roles are created once); `trips.close_exception` must be granted on the Roles page, with approval.
- FCM sends nothing until `FCM_SERVICE_ACCOUNT_JSON` is set; every urgent notification then records `not_configured`. The web push client (Firebase JS SDK and service worker) is part of add-notification-channels.
- Real phones, locked screens and real alerts to real people belong to the supervised pilot.
