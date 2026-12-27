# Tasks

## 0. Before building

- [x] 0.1 Owner approval of the analysis and this proposal, with decisions 1 to 14 (26 December 2026)
- [x] 0.2 Window 1 and Window 2 integrated, and the complete combined regression passing Verified 26 Dec (final audit): both windows integrated on `integration/zoop-final`; combined regression in `release-review-20261226/07`.
- [ ] 0.3 A separate branch from that verified baseline (owner), and the owner's explicit approval to implement Open: the branch exists (`enhance/manual-notifications`, merged in `04994b3`); the owner ticks this after confirming the approval record.
- [x] 0.4 Owner decided the waiting policy: wait until the pickup time at every scheduled pickup stop, exceptions only when authorised (26 December 2026)
- [x] 0.5 Reviewed the merged notification service, delivery checks and recipient access rules. The private notice and notification integration tests passed.
- [x] 0.6 Owner approved the final decisions of the second round; implementation still needs the separate approval of 0.3

## 1. Families and students get everything

- [x] 1.1 Parent settings: status card (in-app always on; phone by device permission); remove kinds, quiet hours and the channel box; keep the second contact and its save Verified 26 Dec (final audit): `ParentSettingsPage.svelte`, `parent.spec.js`.
- [x] 1.2 `SAVED_PUSH_CHOICES` (`honour` until the consent conditions, then `ignore`) for `mutedKinds`, `quietHours` and the `notifyBy` gate Verified 26 Dec (final audit): `SAVED_PUSH_CHOICES` in `env.js`, `notificationService.js`, `channelDelivery.js`.
- [x] 1.3 `parentBody` accepts the old fields and ignores them; nothing stored is changed Verified 26 Dec (final audit): `accountSchemas.js`.
- [x] 1.4 Students with an account receive family notifications and notices about themselves only Verified 26 Dec (final audit): `notificationService.js`; `notices.test.js`.
- [x] 1.5 Running-early episodes from the existing estimate, with hysteresis; pickup wording "the pickup time stays", drop-off wording with the new time Verified 26 Dec (final audit): hysteresis test in `tests/unit/pickup-waiting.test.js`.

## 1A. Pickup waiting

- [x] 1A.1 `WAIT_UNTIL` refusal of the depart action at pickup stops before the pickup time; none at drop-off stops; `PICKUP_WAITING` Verified 26 Dec (final audit): `tripService.js`; `pickup-waiting.test.js`.
- [x] 1A.2 Driver's stop card: pickup time, arrival time, remaining wait, "Wait until HH:MM" on the trip's clock Verified 26 Dec (final audit): `DriverTripPage.svelte` (shown only with `PICKUP_WAITING`).
- [x] 1A.3 Exceptions: "all accounted for" by rule; driver request and office approval or refusal with reason; office in advance; recorded and audited Verified 26 Dec (final audit): `departureExceptions`; `pickup-waiting.test.js`.
- [x] 1A.4 Early departures by GPS recorded (`departedEarly`); office kind `early_departure`; families of students not boarded told (since 6.10: not boarded and not absent) Verified 26 Dec (final audit): `departedEarly`, kind `early_departure`.
- [x] 1A.5 ETA schedule floor after baseline and model, `held` on stored points; no change to the model, the baseline formula or its vectors Verified 26 Dec (final audit): `etaHorizon.js`; ETA parity check passed.
- [x] 1A.6 `held` carried by the live accuracy and, with Window 2, by the field export Verified 26 Dec (final audit): `field-records.mjs`, `field-data.test.mjs`.
- [x] 1A.7 Simulator waits at pickup stops Verified 26 Dec (final audit): `pickupWaiting.js`, `trackService.js`.
- [ ] 1A.8 Outside the code (owner and schools): the policy adopted and announced to families and drivers; driver training on exceptions

## 2. Notice service

- [x] 2.1 `Notice` model, indexes, optional `source` and `noticeId` on `Notification` Verified 26 Dec (final audit): `models/operations.js`.
- [x] 2.2 Recipient resolution for trip, bus, route, students and all, within the sender's schools Verified 26 Dec (final audit): `noticeService.js`; `notices.test.js`.
- [x] 2.3 Texts in English and Tamil; the message as plain text, 300 characters, links refused Verified 26 Dec (final audit): `MAX_MESSAGE_LENGTH`, `hasLink` in `noticeService.js`.
- [x] 2.4 `requestId` idempotency; the timeliness duplicate rule shared with automatic notifications; rate limits, SOS exempt Verified 26 Dec (final audit): `requestId` unique index, `recentTimelinessMap`, rate limits; `notices.test.js`.
- [x] 2.5 Fan-out through `publish`/`toUsers` with Window 2's `audience`; delivery counts on the notice Verified 26 Dec (final audit): `noticeService.js`; delivery counts in the history.
- [x] 2.6 Audit `notice.sent` and `notice.refused`; `NOTICES_ENABLED` Verified 26 Dec (final audit): audit entries in `noticeService.js`; production default off (`env.js`, `env.test.js`).

## 3. Driver

- [x] 3.1 `POST /trips/:id/notices` and its preview (recipient count), own running trip only Verified 26 Dec (final audit): `noticeEndpoints.js`; `driver-notices.test.js`.
- [x] 3.2 Stationary rule: two fresh fixes, accuracy, mock and trust checks, 2 km/h and 15 m, stored-track cross-check Verified 26 Dec (final audit): `stationary.js` (negative accuracy refused); `stationary.test.js`.
- [x] 3.3 Arrived through the existing arrival action; emergency through the existing SOS; breakdown and traffic record the incident Verified 26 Dec (final audit): `noticeService.js`; `driver-notices.test.js`.
- [x] 3.4 Send sheet on the driver's trip page: kinds, minutes, message, preview, count, confirmation, SOS apart; 390 px first Verified 26 Dec (final audit): `DriverNoticeSheet.svelte`; `notices.spec.js` at 390, 820 and 1440 px.

## 4. Office

- [x] 4.1 Permission `notifications.send`: Transport Admin by default, grantable to Transport Staff, Super Admin through all permissions Verified 26 Dec (final audit): `permissions.js`.
- [x] 4.2 `POST /notices` and `POST /notices/preview`; typed confirmation for bulk; trip cancelled through the cancel action Verified 26 Dec (final audit): `noticeEndpoints.js`, `CONFIRM_ALL_PHRASE`; `notices.test.js`.
- [x] 4.3 "Send notification" page and menu entry; notice history with delivery counts, by school (city for Super Admin) Verified 26 Dec (final audit): `SendNotificationPage.svelte`, `routes.js`; `notices.spec.js`.

## 5. Consent before ignoring saved choices

- [ ] 5.1 Owner and schools confirm the privacy notices cover transport phone alerts
- [ ] 5.2 One in-app notification to parents with saved choices before the switch
- [ ] 5.3 Read-only count of parents with saved choices on Atlas, with approval; then the owner switches `SAVED_PUSH_CHOICES`

## 6. Verification

- [x] 6.1 Unit and integration tests of the design's testing strategy Verified 26 Dec (final audit): `notices.test.js`, `driver-notices.test.js`, `pickup-waiting.test.js`, `stationary.test.js`; backend 2,606 passed.
- [x] 6.2 Browser tests at 390, 768 and 1366 px, English and Tamil. On 26 Dec, all 12 Chrome cases in `notice-visibility.spec.js` passed on the production build with CSP. They cover office and driver controls, switch visibility, warnings, layout and accessibility with simulated responses. Delivery is a separate field check.
- [ ] 6.3 Full regression, lint, OpenSpec strict, Tamil review, secret scan, test-records report Open: regression, lint, Tamil review and test-records report pass (26 Dec); gitleaks runs in CI only after the owner's push.
- [x] 6.4 The consolidated regression and development freeze reports record the changes, results, open work and release gates.
- [ ] 6.5 Field check of the two-reading stationary rule on real Android and iOS phones before the pilot; adjust the thresholds (provisional approval)
- [x] 6.6 Codex's independent verification of the ETA schedule floor and the waiting rule. On 26 Dec 2026 not yet done by an independent reviewer. The implementing sessions' own checks and `pickup-waiting.test.js` do not count as independent verification. 27 Dec: a separate review (`C:\project\zoop-deployment-prep-20261227\01-task-6.6-verification.md`) found D1 (the ETA floor counted the wait twice while the bus stood at the stop, with false `delayed` alerts), D2 (a later point's action ended a wait unchecked) and no office alert for a driver's request; fixed on `enhance/pickup-waiting-6.6` (tasks 6.7 to 6.9). Done 27 Dec 2026: verified independently by a reviewer session that did not implement the change, on exactly `43a566d81bebc6e507d85539183c1a89f1e56a6b` (6.7 to 6.11). Acceptance criteria A1 to A12 pass; 19 reviewer tests pass on it, and fail on `0a6abe0` for D1 and D2; full backend on the merged tree with `9144e16` 2,650 passed, 2 skipped, 0 failed; rollback to `9144e16` and `PICKUP_WAITING=false` parity reproduced. No blocking defect; the known limits of the handover stand. Evidence: `C:\project\zoop-deployment-prep-20261227\independent-review-43a566d`. Integrated by merge commit on `integration/zoop-release`.
- [x] 6.7 D1: the schedule floor takes the position time and, at a stop the bus stands at, adds only the wait still to come. Verified 27 Dec: `pickupWaiting.js`, `trackService.js`; `tests/unit/pickup-waiting.test.js` (6 and 8 minutes early, before, during and after the wait, no delay event).
- [x] 6.8 D2: an action at a later point that would leave a waiting pickup stop needs the same authorisation as its departure, and then records and reports it. Verified 27 Dec: `tripService.js`; `tests/integration/pickup-waiting.test.js` (direct API: arrive, depart and skip; exception; all accounted for; after the pickup time; switch off).
- [x] 6.9 Office kind `departure_exception_requested` to `trips.manage` of the trip's school, once per request, one open request per stop. Verified 27 Dec: `tripService.js`, `notificationAccess.js`; `tests/integration/pickup-waiting.test.js`.
- [x] 6.10 Review findings RV-1 to RV-3 of the 27 Dec review (`C:\project\zoop-deployment-prep-20261227\04-review-of-e590c76.md`). RV-1: with `PICKUP_WAITING=false` a request is stored and audited as before and alerts nobody. RV-2: `notice_early_departure` goes only to families of students not boarded, not marked absent and not announced absent (shared `accountedAt`). RV-3: the request alert carries `actionableUntil` (the pickup time), its phone lifetime ends there, and it is not sent live or by phone after it, after an answer, or after the bus left the stop; normal priority, no email or text. The ETA retraining risk is recorded in design.md (model unchanged). Verified 27 Dec by the implementing session only: `tripService.js`, `notificationAccess.js`, `notificationService.js`, `channelDelivery.js`, `pushPolicy.js`, `simClock.js`, `models/operations.js`; `tests/unit/pickup-waiting.test.js`, `tests/integration/pickup-waiting.test.js`. Does not replace 6.6.
- [x] 6.11 Integration checks of 27 Dec: the request alert's Tamil moved to `wordsTa.js` (same words) and `docs/26-tamil-review.md` regenerated with it and the new label; rollback to `9144e16` checked by running that release over a database written by this change: no functional failure, a data step for pending request alerts, and cosmetic limits (design.md "Rollback"); `PICKUP_WAITING=false` gives the same API answers, trip, notifications, audit and estimates as `9144e16`. Evidence: `C:\project\zoop-deployment-prep-20261227\rollback-9144e16`. Implementing session only; does not replace 6.6.
