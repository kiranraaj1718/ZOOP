# Change: Active student safety alerts

## Why

The product audit of 24 December 2026 (`docs/21-product-audit-and-improvement-plan.md`, register S-01 to S-05 and S-08 to S-10) found that Bell records safety-relevant facts but does not act on them:

- **S-01:** A driver's accident, medical or breakdown report is stored and audited, but nobody is notified (`backend/src/services/tripService.js:505-523`), and there is no one-tap SOS.
- **S-02:** A trip can be completed while boarded children are not marked off (`tripService.js:403-412`).
- **S-03:** `gps_lost` and `offline` are worked out for display (`tripView.js:13-24`), but no alert follows.
- **S-04:** Speed is stored but used only as a 120 km/h jump filter.
- **S-05:** A wrong-bus scan is refused (`attendanceService.js:89`) and the office is not told.
- **S-08:** "Complete anyway" discards unsent offline attendance.
- **S-09:** A long wait at a planned stop is not reported.
- **S-10:** The driver has no emergency screen.

## Owner decisions (24 December 2026)

- SOS reaches the **designated transport responders** of the school immediately. Acknowledgement is tracked. Escalation goes to the **authorised school officials** of the school, then Super Admin.
- **Failed delivery is visible:**
  - to the office, as a delivery state per recipient;
  - to the driver, as "Office not reached – call now" with call buttons.
- **Normal trip completion is blocked** while any boarded child has no drop-off. The only way past is a strictly authorised exception: a dedicated permission, a mandatory reason per child, escalation and full audit history.
- **Configurable thresholds:**
  - signal loss 2 min and offline 5 min as provisional defaults;
  - escalation time configurable.
  - **No speed limit is preset:** speeding alerts stay off for a school until an office user enters a limit, after the applicable regulation has been verified.
- **Push uses Firebase Cloud Messaging (FCM).** This change adds the delivery layer, FCM for office users who receive urgent alerts, and the delivery state. Parents' push and preferences follow in `add-notification-channels`. SMS and email are designed as adapters, never activated or purchased here.

## What Changes

- **Responders and officials:**
  - Per school, office users can be marked **transport responder** (receives urgent alerts first) or **school official** (receives escalations). Setting either needs `schools.manage` and is audited.
  - A school without a responder is listed under "Needs attention".
- **SOS:**
  - A red SOS control on the driver trip screen with a 2-second press-and-hold. It is always available, also while moving.
  - It creates an `sos` incident with the last known position. Offline, it is queued with an idempotency key, and the screen offers direct calls to the transport office and 112 at once.
- **Urgent tier:**
  - `sos`, `accident`, `medical`, `unaccounted_student` and `wrong_bus` are urgent. They go to the responders (and to every office user of the school if there are none), through in-app, live socket and FCM.
  - A persistent banner stays until one responder acknowledges it, and the acknowledgement is audited.
  - Without acknowledgement within `escalateAfterSeconds` (default 120), the alert goes to the school officials. After a second period it goes to Super Admin. Each step is recorded.
- **Delivery state and fallback:**
  - Each urgent notification records its delivery per recipient and channel (`stored`, `socket`, `fcm_sent`, `fcm_failed`, `seen`).
  - If no recipient has a live socket or a successful FCM send within 30 s, the incident is marked **not delivered**. The driver's screen then shows "Office not reached – call now" with the office number and 112, and the alert escalates immediately.
  - The office alert list shows each recipient's delivery state.
- **End-of-trip check:**
  - `complete` is refused with 409 `UNACCOUNTED` while any boarded child has no drop-off. The driver resolves each child (got off, or "still on bus").
  - A child marked "still on bus" raises an `unaccounted_student` urgent alert, and the trip stays running.
  - Only a user with the new `trips.close_exception` permission (Transport Admin by default; not Transport Staff, Driver or others) can close such a trip. They must give a mandatory reason per child (at least 10 characters) and one of the outcomes: handed to school, collected by parent, recorded in error, or other.
  - The exception creates or keeps an `unaccounted_student` incident per child, escalates it to the school officials, and is audited with the reasons. The trip shows "Closed by exception".
- **Attention alerts to the office:**
  - `gps_lost`: no position for `gpsLostAfterSeconds`, default 120, while in contact.
  - `offline`: no contact for `offlineAfterSeconds`, default 300.
  - `speeding`: only when the school has a `speedLimitKmh`; over it for at least 3 readings or 30 s.
  - `prolonged_stop`: inside a planned point longer than the larger of 3 times its dwell and 300 s.

  Each fires once per episode with a stable event ID and reports recovery. Parents do not receive these.

- **Wrong bus:** a refused scan of a known card creates a `wrong_bus` urgent alert naming the child's assigned bus.
- **Late offline attendance:** queued marks are accepted for 24 h after completion with `source: offline_late`, audited. "Complete anyway" no longer discards attendance.
- **Emergency screen:** 112, 108, 100, the transport office number and the school's emergency steps (editable).
- **Wording:** the driver Emergency screen, the parent help and the office alert list state that Bell assists the transport office and does not guarantee safety.

## Impact

- **Affected capabilities:** `safety-alerts`, `trip-closure`, `emergency-response`, `alert-delivery` (new).
- **Backend:**
  - `services/tripWatch.js`, `trackService.js`, `tripService.js`, `attendanceService.js`, `notificationService.js`;
  - a new `services/safetyService.js` (sweep, escalation, delivery check) and a new `services/fcmService.js` (FCM HTTP v1 with a service account; off without credentials);
  - `config/permissions.js` (`trips.close_exception`).
- **Models:**
  - optional fields on incidents (`acknowledgedAt`, `acknowledgedByName`, `escalations[]`, `delivery`, `location`, `closure`) and on notifications (`urgent`, `deliveries[]`);
  - `school.safety` settings and `school.responders`, `school.officials`;
  - new collection `deviceTokens` for FCM registrations;
  - new incident types `sos`, `unaccounted_student`, `wrong_bus`.
- **Frontend:** `DriverTripPage.svelte`, a new `EmergencyScreen.svelte`, an office `UrgentBanner.svelte` in `AppLayout.svelte`, `TripPage.svelte`, the school form (responders, officials, thresholds), and the FCM token registration in the service worker.
- **Database:** optional fields, enum values and one collection. No existing document is changed.
- **Infrastructure:** a Firebase project (free) created by the owner. Until its credentials are set, FCM is reported as "not configured" and the other channels work.
