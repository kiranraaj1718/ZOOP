# Change: Automatic family notifications without choices, and manual notifications from drivers and the office

## Why

The owner's request of 26 December 2026 ("Automatic and Manual Notification System Enhancement"):

- Parents see eleven "Phone messages" check boxes and quiet hours. They should get every relevant notification without
  choosing.
- Drivers cannot tell families that the bus is late, early, in heavy traffic or broken down. The office cannot send an
  announcement to a bus, route, trip or chosen students. The announcements of `add-notification-channels` (tasks 3.1
  and 3.2) were never built.

## Owner decisions (26 December 2026)

The analysis and this proposal are approved with these conditions. Implementation waits for a separate approval.

1. **Branch:** built on a separate branch, from the verified integrated baseline. That baseline is Window 1 and Window 2
   merged, with the complete combined regression passing.
2. **Bus arriving early:** automatic and manual early notices. An early notice never implies that a student boards
   before the scheduled pickup time. The stop waiting and departure policy is confirmed before this behaviour is
   finalised (design, "Early arrival").
3. **Students** receive relevant automatic and manual notifications, only about themselves and their own transport.
4. **Driver emergency** keeps the existing SOS and the office-controlled family message. It is not bypassed.
5. **Rate limits:**
   - drivers: 3 notices per trip in 10 minutes, 10 per trip;
   - office users: 20 an hour;
   - "everyone" announcements: 10 a day per school;
   - SOS is never limited by them.
6. **Custom messages:** 300 characters, plain text, no links, audited.
7. **Driver safety:** only when the bus is safely stationary. Missing or stale GPS does not bypass this. The proposed
   5 km/h threshold was reviewed and replaced (design, "Driver safety").
8. **Permissions:**
   - `notifications.send` is a default of Transport Admin.
   - Transport Staff get it only by explicit assignment.
   - Super Admin keeps oversight.
9. **Parent settings:**
   - Per-kind choices, quiet hours and the outdated channel box are removed.
   - A simple status replaces them: in-app notifications always on; phone notifications depend on this device's
     permission.
10. **Saved choices** are no longer applied, but stay stored and compatible. The privacy and consent conditions are
    verified before previously muted phone alerts are sent (design, "Saved choices and consent").
11. **Second contact** and its save action stay.
12. **Duplicates:** request idempotency and a shared automatic/manual rule. A real change of state, such as late → on
    time → late again, is always told.
13. **Trip cancelled and bus arrived** use the existing operational actions, never a message that contradicts the trip
    or stop status.
14. **Delivery:** the common delivery service. Window 2's delivery-time recipient check applies on every channel.

## Final owner decisions (26 December 2026, second round)

1. **Waiting:** a wait-until-planned-time rule at every scheduled pickup stop. A bus does not normally leave before the
   pickup time.
2. **Driver's stop card:** the scheduled pickup time, the actual arrival time and the remaining waiting time, with a
   clear "Wait until HH:MM" when the bus is early.
3. **Early departure:**
   - only with an authorised exception and a recorded reason, never by a simple confirmation;
   - departures detected by GPS are recorded as they happened and reported to the office.
4. **Drop-off stops:** no waiting. Parents are told updated arrival estimates so they can receive their children.
5. **ETA:** the effect of waiting on later estimates, route timing and accuracy is analysed (design, "ETA
   compatibility"). The AI/ML model is not changed.
6. **Stationary check:** the two-reading check is approved provisionally.
   - It is verified on real Android and iOS phones before the pilot.
   - It is no guarantee of safe vehicle operation.
   - SOS stays available whatever the GPS state.
7. **Consent:** `SAVED_PUSH_CHOICES` stays `honour` until the privacy, parent communication and approved Atlas
   checks are done.
8. **Duplicates:** the state-based rule is approved. Late → on time → late is told each time.
9. **Scope:** this proposal, the design, the specs and the tasks carry these decisions. The dependencies of the waiting
   rule are listed in the design.
10. **Implementation:** not before three things: the combined regression passes, a separate development branch exists,
    and the owner gives explicit approval.

## Findings of the analysis (code read on 26 December 2026)

- **One store and one delivery path already exist.**
  - `notificationService.publish` (families of students) and `toUsers` (named people) write one record per event and
    person, with `_id` `eventId:userId` written with `$setOnInsert`.
  - The dispatcher sends it to open apps with retries.
  - `channelDelivery.js` sends phone, email and SMS alerts once per notification and device, with retries.
- **Every automatic trigger of the request exists, except "early" for families:**

  | Request            | Today                                                                                            |
  | ------------------ | ------------------------------------------------------------------------------------------------ |
  | Bus approaching    | `approaching`, once per trip and stop, at 5 min or less (`approachesOf`)                         |
  | Bus arrived        | `arrived`, once per stop (`afterPoints`, by GPS or the driver)                                   |
  | Bus running late   | `delayed`, more than 5 min late, a new episode only after recovery (`delaysOf`)                  |
  | Bus back on time   | `delay_recovered`, at 4 min or less (hysteresis)                                                 |
  | Trip started/ended | `trip_started`, `trip_completed` (`afterStatus`)                                                 |
  | Child on/off       | `boarded`, `dropped_off` (`attendanceService`)                                                   |
  | Trip cancelled     | `trip_cancelled` (one trip), and one notice per child for a cancelled day (`dayCancellation.js`) |
  | **Bus early**      | **Gap:** `early_arrival` is judged only at the arrival, and only the office is told.             |

- **No waiting rule exists.**
  - Nothing makes a bus wait at a stop until its planned time. The driver or GPS marks the departure whenever the bus
    leaves (`tripService` point actions, `trackService` geofence).
  - The estimate does not assume waiting (`docs/phase-5-report.md`).
  - So today an early bus may leave a pickup stop before the planned pickup time.
- **The preferences act only on phone alerts:**
  - `mutedKinds` and `quietHours` make `pushSkipReason` skip phone alerts of eleven kinds. The app list still gets
    them.
  - `notifyBy` without `app` stops `publish` from storing anything for that parent.
  - Hiding the page alone would leave saved choices in force.
- **Consent today:**
  - Turning on phone alerts on a device registers it, which is the consent to push (`channelDelivery.js`). Turning
    them off removes the registration.
  - The privacy notice is text each school writes and versions. The code cannot tell whether it mentions phone alerts.
- **Students get no notifications today.** `publish` looks only at parents. A student sees their own bus position
  (`familyService.studentTransport`).
- **The driver app sends positions only after 5 m of movement** (`nativeLocation.js`, `distanceFilter: 5`). A parked
  bus therefore has no fresh stored position, so a stored position alone cannot prove that it is stationary.
- **No manual sending exists, and there is no idempotency key or general rate limit.** Drivers already report
  `delay`, `breakdown`, `traffic` and SOS incidents. The office decides how families learn of an urgent incident
  (`tellFamilies`).
- **Window 2 changes the same files** (`notificationService.js`, `channelDelivery.js`, `models/operations.js`,
  `safetyService.js`). It adds `notificationAccess.js` (an audience checked again before every socket, push, email,
  SMS and "Resolved" replacement) and turns off phone alerts for simulated data.

## What Changes

- **Parent settings:** a status card replaces the per-kind choices, quiet hours and channel box:
  - "In-app notifications: always on";
  - "Phone notifications on this device": on, off, blocked in the device settings, or not available, with the existing
    turn-on and turn-off.
  - The second contact keeps its own save.
- **Saved choices:** the server stops applying `mutedKinds`, `quietHours` and the `notifyBy` gate, behind a setting
  that stays on "honour" until the consent conditions are met. Nothing stored is changed. The API still accepts the old
  fields and ignores them.
- **Pickup waiting:**
  - buses wait at pickup stops until the pickup time; the driver's stop card shows the countdown;
  - leaving early needs an authorised exception with a reason;
  - early departures detected by GPS are recorded and reported to the office and to the families of students not yet
    boarded;
  - a schedule floor keeps later estimates honest, without changing the model.
- **Automatic:** the existing triggers are kept. Running early is added from the existing estimate, with hysteresis,
  and worded so that nobody is asked to come earlier for a pickup. The ETA calculation is not changed.
- **Students** with an account receive the family notifications and notices about themselves.
- **Notices:** one `noticeService.js` for drivers and the office.
  - **Kinds:** late or early by 5, 10, 15, 20 or 30 minutes, back on time, heavy traffic, breakdown, announcement.
    Arrived and trip cancelled go through the existing actions; emergency through the existing SOS.
  - **Before sending:** an optional 300-character plain-text message, a preview, the recipient count and a
    confirmation.
  - **Once only:** a request ID makes each notice go once. A shared duplicate rule covers automatic and manual
    notices, and rate limits apply.
- **Driver:** "Send notification" on the own running trip, only with fresh evidence that the bus is stationary. SOS
  stays separate and always available.
- **Office:**
  - a "Send notification" page with `notifications.send`;
  - recipients: a bus, route, trip, chosen students, or everyone in the sender's schools;
  - bulk sends need a typed confirmation;
  - Super Admin sees every notice of the city.
- **Records and audit:** each notice keeps its kind, text, source, sender, bus, route, trip, recipients, times,
  delivery counts and failures. Each notification records its source. `notice.sent` and `notice.refused` go to the
  audit log.

## Impact

- **Capabilities:** `family-notifications` (changed), `manual-notifications` (new), `notification-records` (new),
  `pickup-waiting` (new).
  Supersedes requirement "Parent preferences per kind" and tasks 3.1 and 3.2 of `add-notification-channels`.
- **Backend:**
  - `notificationService.js` and `channelDelivery.js` (`pushSkipReason`, `publish`), the early episodes next to
    `delaysOf`;
  - a new `noticeService.js` and `noticeEndpoints.js`, and a new `Notice` model;
  - optional `source` and `noticeId` on `Notification`;
  - `config/permissions.js` (`notifications.send`), `accountSchemas.js` (old fields ignored), `wordsTa.js`.
- **Frontend:**
  - `ParentPreferences.svelte` and `ParentSettingsPage.svelte`;
  - a send sheet on `DriverTripPage.svelte`, and a new `SendNotificationPage.svelte` with its route and menu entry;
  - labels and Tamil drafts.
- **Pickup waiting:**
  - `tripService.js` (the `WAIT_UNTIL` refusal, exceptions) and `tripWatch.js` (`early_departure`);
  - the ETA combination next to `etaHorizon.js` (schedule floor, `held`), and `simulation/engine.js` (waiting);
  - optional trip and estimate fields;
  - the driver's stop card, and the office's exception answers on the trip page and live tracking.
  - **Not changed:** the model, the baseline formula and its Python twin.
- **Database:** additive only. No record is deleted or rewritten. No Atlas change without approval.
