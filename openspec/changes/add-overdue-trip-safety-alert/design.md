# Design: overdue running trip and unaccounted-child safety alert

## Architecture

Add a third independent step to `safetyService.sweep(models)`:

```text
sweep(models) = Promise.allSettled([
  sweepSignals(models),       // existing GPS loss / offline / tracking_unreliable
  sweepIncidents(models),     // existing delivery check + escalation
  sweepOverdueTrips(models),  // NEW: plannedEnd + overdueGraceSeconds check
])
```

- Runs on the existing `SAFETY_SWEEP_SECONDS` interval (default 30 s) inside the existing `serialRounds` loop.
- Uses `tripNow(trip)` (`simClock.js`) so live trips use real wall time and simulated trips use their own clock.
- Queries `{ status: { $in: ['in_progress', 'interrupted'] } }` (i.e. `ACTIVE_STATUSES`), projecting only the fields
  needed (`plannedEnd`, `clock`, `timeZone`, `schoolId`, `busId`, `driverId`, `routeName`, `direction`,
  `studentIds`, `overdueAlertedAt`, `reportedDelay`).
- Uses existing `trip.plannedEnd` index scan / small active-trip set (active trips are bounded by fleet size, e.g.
  20 buses; add `{ status: 1, plannedEnd: 1 }` only if query plans show a need).

## Classification rules (per overdue trip)

Let `now = tripNow(trip)` and `graceMs = rules.overdueGraceSeconds * 1000`.
Skip unless `trip.plannedEnd && now >= new Date(trip.plannedEnd).getTime() + graceMs`.
Also skip if `trip.status` is not in `ACTIVE_STATUSES` (completed, cancelled, closed, scheduled, ready).

When overdue, inspect `Attendance` for `{ tripId: trip._id }` (read-only; never mutated):

| Case                             | Condition                                                                                          | Action                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Unaccounted children**      | Rows with `boarded != null && droppedOff == null` (via `tripAccounting.unaccountedOf`)             | Create one urgent `unaccounted_student` incident per child via `tripAccounting.unaccountedIncidents` (`requestKey: "unaccounted:<studentId>"`, `notificationsSuppressed: Boolean(trip.simulationRunId && simulationSuppressed)` — wait: for overdue alerts in real data `false`; match closure policy!). Call `safetyService.raise(models, incident)` for each newly created incident. Audit `trip.overdue_unaccounted`.                      |
| **B. Uncertain attendance**      | Rows with `droppedOff != null && boarded == null` or unexpected state (not absent/boarded/dropped) | Create one urgent `overdue_unverified` incident per trip (`requestKey: "overdue_unverified:<tripId>"`, `urgent: true`) via `TripIncident` (deduplicated by `one_per_request`). Call `safetyService.raise` so it routes to `responders` with stored audience and escalates through `sweepIncidents` (`not_delivered` 30 s, `unacknowledged` `officials` → `super_admin`). Keep existing attendance untouched. Audit `trip.overdue_unverified`. |
| **C. Zero attendance rows**      | `trip.studentIds.length > 0` and zero `Attendance` documents for `tripId`                          | Same urgent `overdue_unverified` incident (`requestKey: "overdue_unverified:<tripId>"`, `urgent: true`) stating attendance is missing/unsynced — never assumes children are accounted for. Escalates through the existing safety workflow until verified and resolved. If offline boarding arrives later with no drop-off, Case A still creates per-child `unaccounted_student` incidents. Audit `trip.overdue_unverified`.                   |
| **D. All accounted for / empty** | Zero unaccounted, zero uncertain, and either `studentIds.length === 0` or attendance rows exist    | Raise deduplicated normal `trip_overdue` office alert reminding office to confirm physical bus walk-through and close the trip.                                                                                                                                                                                                                                                                                                               |

## Deduplication and concurrency safety

- **Case A (per child):** `TripIncident` already enforces unique partial index `{ tripId: 1, requestKey: 1 }`
  (`one_per_request`). Using `requestKey: "unaccounted:<studentId>"` guarantees:
  1. Repeated sweeps create zero duplicate incidents.
  2. Two backend replicas sweeping simultaneously create at most one incident per child.
  3. A later manual closure-by-exception reuses the existing incident cleanly rather than duplicating it.
  - Because `safetyService.sweepIncidents` also re-raises any urgent incident that has zero notifications (crash
    recovery after insert before `raise`), a crash between creating the incident and sending the alert recovers
    automatically on the next sweep!
- **Case B & C (`overdue_unverified`, per trip):** `TripIncident` unique partial index `{ tripId: 1, requestKey: 1 }`
  with `requestKey: "overdue_unverified:<tripId>"` ensures at most one urgent incident per trip even under
  concurrent sweeps; `sweepIncidents` auto-recovers if a crash occurs before `raise`.
- **Case D (`trip_overdue`, per trip):** atomic conditional update on `Trip`:
  `Trip.updateOne({ _id: trip._id, status: { $in: ACTIVE_STATUSES }, overdueAlertedAt: null }, { $set: { overdueAlertedAt: new Date(now) } })`.
  Only the winner (`modifiedCount === 1`) sends `notifications.toUsers` (with `eventId: "trip_overdue:<tripId>"`,
  `audience` from `recipientsWithAudience(models, trip.schoolId, 'responders')`) and writes audit `trip.overdue`.
  If sending fails, revert `overdueAlertedAt` to `null` so the next sweep retries.
- **Note on Case A + Case B/C/D ordering:** If a trip triggers Case C first (zero rows at T+20m), and later an
  offline boarding sync uploads a `boarded` row with no `droppedOff`, the next sweep MUST still detect Case A
  because Case A does NOT gate on `overdueAlertedAt` or `overdue_unverified` — it checks `unaccountedOf` directly
  and relies on `one_per_request`!
- **No false `notificationsSuppressed`:** real trips always have `suppressed: false`. Simulated trips follow the
  existing `SIMULATION_PHONE_ALERTS=false` channel rule (no real phone/email/SMS alerts ever).

## School isolation, audience revalidation, and lock screen

- `trip_overdue` joins `OFFICE_KINDS` and `SCHOOL_KINDS` in `notificationAccess.js`, and `KIND_PERMISSION` stays
  null (audience stored explicitly by `recipientsWithAudience`: designated responders get `schoolIds`, assigned
  staff get `schoolIds + anyPermission: ['trips.manage', 'tracking.view_all']`, Super Admin fallback gets `role`).
- Before every socket emit, push, email, SMS, and retry, `notificationAccess.withdrawnReason` rechecks status, role,
  grants, and schools.
- Lock screen uses `lockScreenWords` generic/plain title only — never child names or driver phone numbers.
- Existing `escalate` handles `unaccounted_student` (`not_delivered` at 30 s, `unacknowledged` at
  `escalateAfterSeconds` and `2 * escalateAfterSeconds`).

## Data integrity & mandatory physical inspection

- **Never** writes to `Attendance.droppedOff`.
- **Never** changes `Trip.status` or sets `Trip.actualEnd`.
- Alert text explicitly instructs office staff to call the driver/attendant and confirm physical walk-through of
  every seat before closing the trip.

## Edge cases covered in testing

1. Overdue `in_progress` trip with 2 boarded, 0 dropped → 2 urgent `unaccounted_student` incidents raised and
   escalated through responders → officials → Super Admin.
2. Overdue `interrupted` trip with 1 boarded, 0 dropped → 1 urgent `unaccounted_student` incident.
3. Missing attendance (0 rows, students expected) → `trip_overdue` alert, then later offline boarding upload
   triggers Case A `unaccounted_student` on next sweep.
4. Uncertain attendance (`droppedOff` without `boarded`) → `trip_overdue` warning, attendance row unchanged.
5. Legitimately delayed trip (active `reportedDelay`) past `plannedEnd + grace` → still raises fail-safe alert
   (or respects owner choice on decision 1).
6. Running trip before `plannedEnd + grace` → no alert.
7. Completed / cancelled / closed trip past `plannedEnd + grace` → no alert.
8. GPS failure (no `LatestPosition` or stale/offline GPS) → `sweepOverdueTrips` still runs independently and
   raises the alert (because it does not depend on `LatestPosition`!).
9. Repeated sweeps & concurrent calls → zero duplicate incidents or notifications.
10. Crash/restart recovery → incident created before crash with no notification is raised by `sweepIncidents`;
    failed `trip_overdue` send clears `overdueAlertedAt` and retries.
11. Revoked recipient permissions/school transfer while queued → withheld at delivery time by `withdrawnReason`.
12. Alert resolution → office acknowledges/resolves incident; trip remains `in_progress` until physical check &
    manual completion; resolved push alert replaced via `retractResolved`.
