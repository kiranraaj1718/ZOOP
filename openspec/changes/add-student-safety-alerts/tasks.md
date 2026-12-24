# Tasks

Rollback baseline: `4c6f185`. All tests run on the isolated MongoDB of this worktree.

## 1. Model, permission and settings

- [ ] 1.1 Incident types `sos`, `unaccounted_student`, `wrong_bus`; optional `acknowledgedAt`, `acknowledgedById`, `acknowledgedByName`, `escalations[]`, `delivery`, `location`, `closure`
- [ ] 1.2 `school.safety` (`gpsLostAfterSeconds` 120, `offlineAfterSeconds` 300, `escalateAfterSeconds` 120, `speedLimitKmh` null, `emergencySteps`), `school.responders`, `school.officials`
- [ ] 1.3 Permission `trips.close_exception` for Transport Admin; generated permission tests

## 2. Detection

- [ ] 2.1 Pure functions for speeding and prolonged stop with boundary tests
- [ ] 2.2 Safety sweep every 30 s: gps_lost, offline, escalation, delivery check; idempotent; restart test
- [ ] 2.3 Wrong-bus alert from a refused known card

## 3. SOS, urgent tier, delivery

- [ ] 3.1 `POST /trips/:id/sos` (driver of the trip) with an idempotency key; offline queue in the driver app
- [ ] 3.2 Urgent notifications to responders (fallback: all office users of the school); deliveries per recipient and channel
- [ ] 3.3 `POST /incidents/:id/acknowledge`; escalation to officials then Super Admin; audit entries
- [ ] 3.4 FCM service (HTTP v1, JWT, fake transport in tests), `deviceTokens` register/unregister (own user), removal of unregistered tokens
- [ ] 3.5 Office urgent banner and alert list with delivery states; driver "Office not reached – call now"

## 4. Completion check and exception

- [ ] 4.1 `UNACCOUNTED` refusal for driver and office; "still on bus" raises the urgent alert
- [ ] 4.2 `POST /trips/:id/close-exception` with outcomes and reasons; audit; escalation
- [ ] 4.3 Late offline marks for 24 h with `offline_late`; "Complete anyway" keeps the queue

## 5. Emergency screen and wording

- [ ] 5.1 Driver Emergency screen (cached offline); school steps editor
- [ ] 5.2 "Assists, does not guarantee" text

## 6. Tests and evidence

- [ ] 6.1 Unit: thresholds, episodes, escalation timing, exception validation
- [ ] 6.2 Integration: scoping per school and city; parents never receive attention kinds; exception refused without the permission or with a missing reason; FCM failures recorded; not-delivered fallback
- [ ] 6.3 Browser: SOS hold on a phone; end-of-trip check; exception dialog; urgent banner
- [ ] 6.4 Evidence labelled automated or simulated; real-device checks belong to the pilot
