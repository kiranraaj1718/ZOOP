# Design: automatic and manual notifications

## Where it is built (decision 1)

Window 2's work changes the same notification files. This change is built only after:

1. Window 1 and Window 2 are integrated;
2. the complete combined regression passes on that baseline;
3. the owner gives this change its own branch from that verified baseline and approves the implementation.

Until then only this OpenSpec folder exists. The first step on the new branch is to read the merged
`notificationService.js`, `channelDelivery.js` and `notificationAccess.js` again, and to adjust this design if they
differ from what is assumed here.

## Delivery: one path (decision 14)

```text
automatic trigger ─┐
driver notice ─────┼─> noticeService / notificationService.publish|toUsers ─> Notification (outbox, per person, with audience)
office notice ─────┘                                                        ─> dispatcher: open apps, retries
                                                                            ─> channelDelivery: phone, email, SMS, once per device
```

- **No second sender.** A notice becomes ordinary `Notification` records. The dispatcher's claim and retry rules and
  `channelDelivery`'s per-notification-and-device delivery IDs handle failures and retries.
- **Recipients checked again on every channel:**
  - Every notice notification carries Window 2's `audience`. Window 2's `withdrawnReason` checks it again just before
    each socket message, phone alert, email, SMS and "Resolved" replacement.
  - A recipient who lost the link to the student, the account or the school meanwhile receives nothing on any
    channel.
  - Tests prove this for the socket and phone paths.
- **The notice's own record** only reads those delivery states for its counts. It never delivers.

## Recipients

| Sender | Scope                                  | Check, on the server                                                                                                                 |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Driver | Own trip                               | `trip.driverId` is the driver's record; status `in_progress` or `interrupted`; the trip's own students only                          |
| Office | Bus, route, trip, chosen students, all | `notifications.send`; every resolved student belongs to one of the sender's schools (their `schoolIds`, or the city for Super Admin) |

- **Who a scope reaches:**
  - a trip: its `studentIds`;
  - a route or a bus: the students with a seat on its trips of that day (`travellersOn`).
- **Chosen students:** one ID outside the sender's scope fails the whole request with 403. Nothing is sent, and the
  answer reveals nothing about other schools.
- **Students (decision 3):**
  - A student with an account receives a notification only when they are themselves in the resolved set.
  - Their stored `studentIds` hold only their own ID, and `ownFilter` shows a student only notifications naming
    exactly them.
  - A text never names another child.
  - The automatic notifications reach the student of the stop or of the attendance event, never the whole trip's
    students. Only trip-wide events (started, ended, cancelled) reach every student of the trip.

## Kinds

| Notice                | Kind stored           | Driver | Office | How                                                                                                                    |
| --------------------- | --------------------- | :----: | :----: | ---------------------------------------------------------------------------------------------------------------------- |
| Running late (N min)  | `notice_delayed`      |   ✓    |   ✓    | N ∈ {5, 10, 15, 20, 30}                                                                                                |
| Running early (N min) | `notice_early`        |   ✓    |   ✓    | Wording: "Early arrival" below                                                                                         |
| Back on time          | `notice_on_time`      |   ✓    |   ✓    |                                                                                                                        |
| Heavy traffic         | `notice_traffic`      |   ✓    |   ✓    | Driver: also an incident of type `traffic` for the office                                                              |
| Vehicle breakdown     | `notice_breakdown`    |   ✓    |   ✓    | Driver: also an incident of type `breakdown`                                                                           |
| Announcement          | `announcement`        |   ✓    |   ✓    | Text required (10 to 300 characters)                                                                                   |
| Arrived               | `arrived` (existing)  |   ✓    |   –    | The existing "arrived at this stop" action; its `arrived:trip:index` is told once (decision 13)                        |
| Trip cancelled        | `trip_cancelled`      |   –    |   ✓    | The existing cancel action (also needs `trips.manage`), which tells the families (decision 13)                         |
| Emergency             | existing SOS incident |   ✓    |   –    | The existing SOS: urgent, to the responders, escalating. Families are told by the office (`tellFamilies`) (decision 4) |

- New kinds join `NOTIFICATION_KINDS`. They are normal, not urgent, on the "updates" Android channel (`pushPolicy`).
- They carry Tamil texts.
- An optional message follows the fixed text as "Message from the driver: …" or "Message from the school: …".
- The driver's sheet shows the SOS button apart from the notice kinds, as on the trip page today. It is never behind
  the notice limits or the stationary check (decision 5).

## Pickup waiting (final decisions 1 to 5, 26 December 2026)

**Today:**

- No rule makes a bus wait at a pickup stop.
- A departure is recorded by the driver's "depart" action or by GPS when the bus leaves the stop's area (`trackService`).
- The estimate does not assume waiting.
- The pickup time parents see is the stop's `plannedArrival`, fixed on the trip when it is created (`tripPlanner`).

**Rule:**

- At every scheduled pickup stop (the stops of a morning trip), the bus does not normally leave before the stop's
  planned arrival, the pickup time.
- Drop-off stops (the stops of an evening trip, and the school in the morning) have no waiting. The start of a trip
  keeps its existing rules.

**Driver's stop card (decision 2):**

- It shows the scheduled pickup time, the actual arrival time and the remaining waiting time.
- When the bus arrived early it shows a clear "Wait until 07:42", counting down on the trip's clock (the simulated
  clock for simulated trips).
- The "depart" action before that time is refused with 409 `WAIT_UNTIL` unless an authorised exception exists.

**Early departure exceptions (decision 3).** A simple confirmation is not enough. An exception is one of:

1. **All accounted for:** every student of that stop on the trip has boarded or is announced absent. Nobody is left to
   wait for, so the exception is granted by this rule and recorded with that reason. This rule is proposed; the owner
   may remove it.
2. **Authorised by the office:**
   - The driver asks from the stop card with a reason: road closure or hazard, the office's instruction, or other with
     text.
   - The request reaches the trip's office (`trips.manage`, same school) on the trip page and live tracking.
   - An office user approves or refuses it with a reason, and the driver's app shows the answer at once.
   - The office may also authorise a stop, or the rest of a trip, in advance (for example a known road closure).
   - Requests, approvals and refusals are recorded on the trip (`departureExceptions[]`) and audited.

**Early departures detected by GPS (decision 3):**

- The system cannot stop a bus.
- A departure detected by GPS before the pickup time without an exception is still recorded as it happened:
  `departedAt`, and `departedEarly` with the seconds and the exception or none.
- The office is told by a new office kind `early_departure`, once per stop. The families of that stop's students who
  have not boarded are told as well, as for `stop_missed`: "The bus left Gandhi Park at 07:38, before the pickup time.
  Please contact the transport office."
- With an authorised exception, the families of students not yet boarded are told the same, with the reason.

## Early arrival notices (decision 2 of the first round, final decisions 1 and 4)

**Automatic:**

- A stop predicted more than 5 minutes (300 s) early starts an episode.
- It is back on time at 4 minutes (240 s) early or less. A new episode gives a new event ID.
- The early state is stored next to the delay state.

**Wording:**

- **Pickup stop:** "The bus is about N min ahead of schedule. The pickup time stays 07:42; the bus waits until then."
  The waiting rule makes this true.
- **Drop-off stop:** "The bus is expected at Gandhi Park about N min early, at 16:05. Please be there to receive your
  child." Updated estimates of drop-off stops are told by the same early and late episodes.
- **School:** no family notice.

**Manual:** the driver or the office chooses the minutes, with the same wording.

## ETA compatibility (final decision 5)

**Effect of waiting on the estimates:**

- An early bus that waits leaves at the pickup time. The baseline (and the model, trained on simulated trips without
  waiting) would still predict the later stops early, because they assume the bus leaves as soon as its dwell ends.
- So the later estimates would be too early. Early episodes and "close" messages would fire too soon, and live
  accuracy would suffer.

**Change, outside the model:**

- A schedule floor is applied after both methods, in the JavaScript that combines them (next to `withinHorizon`). At
  each pending pickup stop the estimated departure is at least its pickup time. Every later stop is shifted by the time
  the floor added.
- The estimated arrival at a stop itself is not floored: the bus may arrive early and wait.
- Points whose time the floor changed are marked `held: true` on the stored estimate. Their `method` stays as it is, so
  the live accuracy and Window 2's field benchmark can still compare the methods, and also separate held points.
- **Not changed:**
  - the AI/ML model, its features and its training;
  - the baseline formula, its Python twin (`ai-ml/prediction/eta_baseline.py`) and the shared vectors
    (`shared/eta-baseline-vectors.json`);
  - the horizon rule.
- **Delays:** the floor can only make an estimate later, never earlier. A bus waiting until the pickup time keeps to
  the plan, which already includes the dwell and the buffer, so it causes no new "late". Tests prove both.

**Simulator:**

- The simulated driver waits at pickup stops until the pickup time, so demonstrations, tests and future training data
  follow the policy.
- Trips generated before this change stay as they are. Retraining is not part of this change; whether to retrain on
  data with waiting is decided later from the live accuracy.

**Retraining risk (task 6.6 review, 27 Dec 2026; recorded, nothing changed):**

- The floor is correct only while the model, like the baseline, predicts departures without the waiting: it adds the
  wait still to come at each pickup stop on top of the prediction.
- Trips with waiting (simulated trips since this change, live trips with `PICKUP_WAITING` on) carry the wait in their
  travel times. A model retrained on them would already predict the later stops after the pickup time, and the floor
  would add the same wait again: later stops estimated too late, possibly with false `delayed` alerts (the same double
  count as defect D1, but inside the model).
- Before any retraining on such data, one of these SHALL be decided and tested with an early bus (6 and 8 minutes):
  - leave the waiting out of the training labels (time from the departure, not the arrival, at pickup stops);
  - give the model the waiting as a feature and stop flooring model points (the baseline keeps the floor);
  - train only on trips without waiting.
- The live accuracy keeps held points apart (`heldEstimates` in the AI performance report); compare them before and
  after any retraining.

**Route timing:**

- Plans already carry each stop's dwell and the route's buffer, and the planned times are the commitment. Waiting
  uses the slack of an early bus and does not change the optimisation, the route plans or the school's arrival
  deadline.
- Actual trip durations may be longer when buses run early. Analytics show that as waiting time, not as delay.

## Dependencies introduced by the waiting rule

1. **Planned times as commitments:** `plannedArrival` of each pickup stop, fixed at trip creation. A route change
   applies to trips created afterwards, never to a running trip.
2. **The trip's clock:** the simulated clock for simulated trips (`simClock`), the school's time zone for live ones.
3. **Attendance and announced absences:** for the "all accounted for" exception (`attendanceService`, `absenceService`).
4. **Departure detection:** the "depart" action gains the `WAIT_UNTIL` refusal. GPS departure stays as it is and
   feeds `early_departure`.
5. **Office workflow:** exception requests and answers in real time (the existing sockets), a new office kind
   `early_departure`, and its audit.
6. **ETA:**
   - the schedule floor and the `held` flag;
   - the live accuracy (`etaModelService.performance`) and Window 2's field export (`scripts/lib/field-records.mjs`)
     must carry `held`. That is coordinated with Window 2 on the integrated branch.
7. **Simulator:** waiting at pickup stops (`simulation/engine.js`).
8. **Driver interface:** the stop card with the countdown, and the exception request.
9. **Tamil:** every new text.
10. **Outside the code:**
    - the schools adopt and announce the policy to families and drivers ("the bus waits until the pickup time");
    - drivers are trained on exceptions;
    - the field check on real phones.
11. **Verification:** Codex's independent check of the ETA floor, as for the earlier ETA findings.

## Driver safety (decision 7; final decision 6)

**Review of 5 km/h:**

- It is walking pace. A bus creeping in a jam at 3 to 5 km/h would count as stationary.
- The driver app sends positions only after 5 m of movement, so a parked bus has no fresh stored position. A check on
  stored positions alone would let stale or missing GPS through, which the owner ruled out.

**Rule:** a driver notice is accepted only with fresh evidence that the bus is stationary:

1. **Two fixes from the phone.** The app takes one fix when the sheet opens and one at confirmation (`maximumAge: 0`,
   15 s timeout). They must be at least 10 s apart, and both are sent with the request.
2. **Each fix:**
   - recorded at most 15 s before the request;
   - accuracy 50 m or better;
   - not a mock location;
   - plausible against the trip's last trusted position (`gpsTrust`).
3. **Standstill:**
   - the reported speed is at most 2 km/h (0.56 m/s) where the phone reports one;
   - the two fixes are at most 15 m apart. That is 1.5 m/s or less over 10 s, which allows normal GPS jitter but not a
     moving bus.
4. **Cross-check:** the trip is not in an untrusted GPS episode, and its last stored trusted position, if younger than
   30 s, shows 2 km/h or less.

Anything missing, stale, inaccurate or untrusted refuses the notice with 409 `NOT_STATIONARY` and the reason. The
sheet then says "Stop the bus in a safe place and try again. If the phone has no GPS, call the office."

**Status: approved provisionally (final decision 6).**

- The thresholds (2 km/h, 15 m, 10 s, 15 s, 50 m) are constants with unit tests.
- They are verified on real Android and iOS phones before the pilot (task 6.5), and adjusted there if needed. That is
  not done here.
- The check only limits when the app accepts a notice. It is not a guarantee that the vehicle is operated safely, and
  the sheet and the documentation say so.
- SOS is available whatever the GPS state: no fix, a stale fix, an untrusted episode or a moving bus.

## Duplicates (decision 12; final decision 8)

- **Same press twice, or a network retry:**
  - The client sends `requestId` (a UUID made when the sheet opens).
  - `Notice` has a unique index on `{ senderId, requestId }`. A repeat answers the first notice and sends nothing.
  - Notification `_id`s are `notice:<noticeId>:<userId>`, so a retried fan-out adds nothing.
- **Automatic and manual together:**
  - "Late", "early" and "on time" are one timeliness state per trip and recipient.
  - A new message is skipped for a recipient only when the last timeliness message they got about this trip, automatic
    or manual:
    1. was less than 10 minutes ago;
    2. said the same state;
    3. gave minutes within 5 of the new ones.
  - Any change of state is always told: late → on time → late again is three messages. So is a delay that grows by
    more than 5 minutes.
  - The last message is read from the recipient's notifications for the trip, so nothing new is stored.
  - Skipped recipients are counted on the notice ("already told: 12"), and their history keeps the first message.
- **GPS fluctuation:** the existing hysteresis stays: late above 300 s, on time at 240 s or less; "close" and "arrived"
  once per trip and stop. Early uses the same pattern.

## Rate limits (decision 5)

Counted in `Notice`, so they hold across servers:

- a driver: 3 notices per trip in 10 minutes, and 10 per trip;
- an office user: 20 an hour;
- a school: 10 "everyone" notices a day.

Over a limit the answer is 429, with when sending is possible again, and `notice.refused` is audited. Requests answered
from an existing `requestId` do not count. SOS (the incident endpoint) is not counted and never limited.

## Message text (decision 6)

- Plain text only, trimmed, control characters removed.
- At most 300 characters, which fits the 400-character notification text together with the fixed text.
- Links (`http://`, `https://`, `www.`, and the scheme-less form `name.tld/path`) are refused with a field error. A
  phone number is allowed.
- Shown as text (Svelte escapes it). The lock-screen text is the in-app text, never more.
- The message is stored on the notice and audited (`notice.sent` keeps the text for the office of that school).

## Permissions (decision 8)

- `notifications.send` ("Send notifications to families") is new in `config/permissions.js`.
- **Transport Admin:** has it by default.
- **Transport Staff:** in `STAFF_GRANTABLE`, so only an explicit grant gives it.
- **Super Admin:** has every non-own permission, so it can send and sees every notice of the city in the notice
  history and the audit log. Transport Admin and Staff see only their own schools' notices.
- **Drivers:** need no new permission. `own.trips` plus the trip check above is enough.

## Parent settings (decisions 9 and 11)

- **Removed:** the per-kind check boxes, quiet hours, and the "How do you want to be told about the bus?" box with its
  "coming soon" text.
- **New "Notifications" status card on the parent settings:**
  - "In-app notifications: always on. Every bus, trip and attendance update appears under the bell."
  - "Phone notifications on this device": on, off, blocked in the settings of this phone or browser, or not available.
    It reuses `PhoneAlerts.svelte`'s state and its turn-on and turn-off, so the device permission stays the parent's
    choice.
- **Kept:** the second contact card with its own "Save" button.

## Saved choices and consent (decision 10)

`mutedKinds`, `quietHours` and `notifyBy` stay stored and accepted by the API, and are not applied. They are not
applied only when the setting `SAVED_PUSH_CHOICES` is `ignore`. Until then it is `honour`, which keeps today's
behaviour.

The owner switches it to `ignore` only after:

1. **The privacy notice:** each school's published notice is confirmed to cover phone alerts about the child's transport
   (owner and schools; the code cannot check the text);
2. **Parents are told:** those with saved choices get one in-app notification, before or with the switch: "Phone alerts
   now include all bus updates. You can turn phone alerts off for this phone in Settings";
3. **The count is known:** how many parents have saved choices, counted read-only on Atlas, with approval.

Turning phone alerts off on a device stays one tap and removes the device's registration. That is the consent
withdrawal, as today.

## Records

New collection `notices`:

- `_id`, `kind`, `minutes`, `message`;
- `source` (`driver` | `office`), `senderId`, `senderName`, `requestId`;
- `schoolIds`, `busId`, `routeId`, `tripId`, `scope` (`trip` | `route` | `bus` | `students` | `all`), `studentIds`;
- `recipients` and `alreadyTold` (counts), `createdAt`, `sentAt`;
- `delivery` (counts from the notifications: delivered, phone sent, phone failed, withdrawn, not connected) and
  `failureReason`;
- `simulated`.

Each `Notification` gets optional `source` (`automatic` | `driver` | `office`) and `noticeId`. Old records have neither
and read as automatic. Notices are kept a year; notifications keep their 90 days.

## Database compatibility and migration

- Additive only:
  - a new collection `notices`, with the indexes `{ senderId: 1, requestId: 1 }` (unique), `{ tripId: 1, createdAt: -1 }`
    and `{ schoolIds: 1, createdAt: -1 }`;
  - optional fields on `notifications`.
  - optional fields on trips: `points[].departedEarly` ({ seconds, exceptionId }) and `departureExceptions[]` (stop,
    reason, text, requested by and at, decided by and at, outcome);
  - optional `held` on the points of stored estimates (`etaPredictions`).
    Old trips and estimates have none of these and read as "no waiting data".
- No migration script and no backfill. Nothing stored is deleted or rewritten.
- Atlas: indexes are created by Mongoose on start, as for every collection. Nothing runs against Atlas in development.

## Testing strategy

- **Unit:**
  - early-episode hysteresis;
  - the stationary rule (each threshold, missing and stale fixes, mock, accuracy);
  - text building and the link filter;
  - scope resolution;
  - the timeliness duplicate rule, including late → on time → late;
  - limit arithmetic.
- **Integration (`bell_test`, fake channels):**
  - saved choices honoured, then ignored after the switch;
  - a driver notice to the own trip;
  - refused for another trip, while moving, and with stale or missing fixes;
  - SOS while over the limit and while moving;
  - the office by bus, route, trip and students, and a bulk notice with its confirmation;
  - unrelated families and students get nothing;
  - automatic and manual delay told once, and state changes told;
  - a repeated `requestId`;
  - a delivery failure and retry;
  - an unlinked parent withdrawn on socket and phone;
  - records and audit;
  - students only about themselves;
  - early wording for pickup and drop-off;
  - waiting: depart refused before the pickup time;
  - each exception path (all accounted for, office approval and refusal, office in advance);
  - GPS early departure recorded and told to the office and the families of students not boarded;
  - no waiting at drop-off stops;
  - the ETA floor: later stops shifted, the stop's own arrival not floored, `held` marked, no new "late", the baseline
    vectors and the model unchanged.
- **Browser (Playwright, installed Chrome):**
  - the parent settings status card and the second contact save;
  - the driver sheet at 390 px;
  - the office page at 390, 768 and 1366 px;
  - English and Tamil.
- **Regression:** full backend, frontend, scripts, lint, OpenSpec strict, Tamil review, and the e2e suites for
  parents, drivers and operations.
- **Isolation:** the test databases and fake channels only. No real device token is used. The simulation sends no
  phone alerts (Window 2).

## Rollback

- **Frontend:** reverting restores the preferences section. Saved choices were never changed, so they work again as
  before.
- **Saved choices:** setting `SAVED_PUSH_CHOICES=honour` applies them again without a deploy of code.
- **Notices:** `NOTICES_ENABLED=false` hides the send pages and answers 404 on the endpoints. Automatic notifications,
  SOS and trip actions are not affected.
- **Waiting:** `PICKUP_WAITING=false` turns the waiting rule, its refusal, the ETA floor and the office alert of a
  driver's request off; a request is then stored and audited as before. Departures and `early_departure` records stay.
- **Backend:** reverting removes the endpoints. `notices` and the optional fields can stay; nothing else reads them.
- **Rollback to a release before task 6.6's fixes (for example `9144e16`), checked 27 Dec 2026:** the older code was
  run over a database written by this change (request alerts withdrawn, delivered and pending, a queued phone retry,
  `actionableUntil` on request alerts and null on the other notifications, refused, pending, granted and automatic
  exceptions, early departures, audit entries, estimates).
  - **Functional:** no failure. Listing, filters, mark read, mark all read, live delivery and its acknowledgement,
    phone retries, privacy erasure, the trip page, decisions and point actions on that trip, and the audit list and
    export all work. Records need no change to be read or updated. The older code never loads a notification as a
    full document to save it, which would fail on the unknown kind.
  - **Behaviour:** the older code does not know `actionableUntil`, so a request alert still pending is sent late. Before
    starting the older release, on the live and the simulation database:

    ```js
    db.notifications.countDocuments({ kind: 'departure_exception_requested' }); // 0 while PICKUP_WAITING stayed false
    db.notifications.updateMany(
      { kind: 'departure_exception_requested', 'delivery.state': 'pending' },
      { $set: { 'delivery.state': 'withdrawn', 'delivery.lastError': 'rollback: request alert withdrawn' } },
    );
    db.channelDeliveries.updateMany(
      { notificationId: /^departure_exception_requested:/, state: 'queued' },
      { $set: { state: 'expired', error: 'rollback: request alert withdrawn' } },
    );
    ```

  - **Cosmetic:** the older Notifications page shows the kind's key (`departure_exception_requested`) instead of
    "Early departure requested" under such alerts and does not offer it in the kind filter. Their title and text are
    stored and show as written. A filter on that kind typed into the API answers 400. Phone alerts get the general
    lock-screen title. The records expire with the 90-day retention.
