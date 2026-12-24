# Design: active student safety alerts

## Tiers

| Tier      | Kinds                                                                                      | Office                                                                               | Parents                                                                | Driver                                                         |
| --------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| Urgent    | sos, accident, medical, unaccounted_student, wrong_bus                                     | Responders first; banner, acknowledgement, escalation to officials, then Super Admin | Only after office confirmation, generic text and office number         | Confirmation "Office told", or "Office not reached – call now" |
| Attention | gps_lost, offline, speeding, prolonged_stop, route_deviation, unexpected_stop, stop_missed | Notification; "Needs attention"                                                      | Existing kinds only (missed stop); never speeding, GPS loss or offline | Nothing while moving                                           |

## Detection

- **GPS loss and offline:** no points arrive in these cases, so a sweep every 30 s over `latestPositions` of active trips compares `recordedAt` and `lastContactAt` with the school's thresholds. Episode counters are stored in `watch`, and event IDs are stable, so restarts and repeated sweeps do not repeat alerts.
- **Speeding:** only when `speedLimitKmh` is set. It uses reported GPS speed, or the derived speed between accepted points, and ignores readings with an accuracy worse than `maxAccuracyMeters`. It needs 3 consecutive readings or 30 s over the limit, and it clears after 30 s at or under the limit.
- **Prolonged stop:** uses the existing `inside` tracking, when inside a point longer than max(3 × dwell, 300 s).

## Delivery and escalation

- The urgent notification is stored first, as today, in the same transaction as the incident. Delivery then goes out per recipient:
  - socket room (`user:<id>`), recorded as `socket` when the server emits to at least one connected socket of that user;
  - FCM for each registered token, `fcm_sent` or `fcm_failed` with the error code; tokens reported unregistered are removed.
- `seen` is recorded when the user opens the alert.
- The sweep checks urgent incidents:
  - not acknowledged after `escalateAfterSeconds`: escalate to officials (once), and after the same time again to Super Admin (once);
  - no `socket` or `fcm_sent` delivery to anyone after 30 s: mark `delivery: not_delivered`, escalate at once, and tell the driver through the trip response and socket.
- The driver app also shows the call fallback when its SOS request is not confirmed within 15 s.

## Completion exception

- `complete` (driver or office) is refused with `UNACCOUNTED` and the list of children.
- `POST /trips/:id/close-exception` needs `trips.close_exception` and `{ version, children: [{ studentId, outcome, reason }] }` covering exactly the unresolved children. Outcomes are `handed_to_school`, `collected_by_parent`, `recorded_in_error` and `other`, with a reason of 10–300 characters.
- In one transaction, it marks the trip completed with `closure: { kind: 'exception', byId, byName, at, children }`, creates or keeps the `unaccounted_student` incidents, and writes the audit entry `trip.closed_by_exception` with the reasons.
- Escalation to the officials follows at once.
- Attendance rows are **not** changed: the record stays honest that no drop-off was recorded. The exception reason sits beside it.

## FCM

- HTTP v1 (`https://fcm.googleapis.com/v1/projects/<id>/messages:send`) with an OAuth2 access token obtained by signing a JWT with the service account key (Node `crypto`, no new dependency).
- The key is read from `FCM_SERVICE_ACCOUNT_JSON` (base64), never logged.
- In tests the transport is replaced by a fake.
- The web client gets its token with the Firebase JS SDK only when configured. Until then the registration UI says "Phone alerts are not set up yet".

## Not included

- No automatic call to 112: a false emergency call does harm.
- No camera, sensor or fatigue detection (hardware).
