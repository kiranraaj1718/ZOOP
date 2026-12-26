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

## 7. Follow-up of 24 Dec (owner requests 1–8)

- [x] 7.1 School duties for office users (`schoolIds`); routing and access limited to the school; Super Admin fallback
- [x] 7.2 Direct API tests for other-school and other-city access (404)
- [x] 7.3 SOS stages: on the phone, received, reached N of M, acknowledged; offline SOS says nobody contacted
- [x] 7.4 Escalation retry, concurrent sweeps, restart re-raise, failed delivery tests
- [x] 7.5 Closure by exception: attendance unchanged, no false completion notice, incident active until resolved with a written resolution
- [x] 7.6 Reviewed grant of `trips.close_exception` on the Roles page, with reason and audit; live roles not changed
- Evidence: `backend/tests/integration/safety-scope.test.js` (15 tests), `frontend/tests/e2e/safety.spec.js`

## 8. Administrative closure of abandoned trips (owner request of 24 Dec)

- [x] 8.1 Status `closed` (not completed); `trips.close_admin` for Super Admin by default, grant with a reason
- [x] 8.2 Abandoned only (earlier day, or no activity for an hour, real time); refused while its simulation runs
- [x] 8.3 Safety rules reused from the closure by exception: outcomes per child, urgent incidents raised and escalated, open incidents confirmed and left open
- [x] 8.4 Notifications held back only in the simulation data (incidents recorded with `notificationsSuppressed`, skipped by the sweep and refused by raise/escalate)
- [x] 8.5 Attendance, positions and history kept; bus and driver released; late offline marks still accepted for 24 h
- [x] 8.6 Shown as "Closed by the office" in the trip page, trips dashboard, analytics (`closedAdministratively`, daily `closed`), parent history and the driver's screen; left out of on-time figures and the ETA model
- Evidence: `backend/tests/integration/admin-closure.test.js` (13 tests), `frontend/tests/e2e/safety.spec.js` (button only with the permission, reason, refusal of a trip still in use)
