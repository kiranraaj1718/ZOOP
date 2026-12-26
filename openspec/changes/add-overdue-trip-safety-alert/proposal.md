# Change: Automatic detection of overdue running trips and unaccounted children

## Why

Identified in [05-final-readiness-audit.md](../../../05-final-readiness-audit.md) as **C-1 (P1)**:

- Today, the check that every boarded child got off (`tripAccounting.unaccountedOf`) runs only when a person presses
  "Complete" or requests closure.
- If a driver walks away with a trip left `in_progress` or `interrupted`, or the phone dies at the depot, no
  time-based rule raises an alert naming children who may still be on the bus.
- The existing prolonged-stop and GPS-loss alerts are normal priority and never name children.
- Today's mitigation is manual only (`docs/field/pilot-plan.md` §7.2 step 4: walk the bus before "Complete", plus
  the paper attendance sheet).

## Goals

- Reuse the existing scheduled safety sweep (`safetyService.sweep`), adding an independent `sweepOverdueTrips`
  round inside `Promise.allSettled` so GPS-check failures cannot block overdue-trip safety checks and vice versa.
- Detect running trips (`in_progress` or `interrupted`) past `plannedEnd + overdueGraceSeconds` on each trip's own
  clock (`simClock.tripNow`).
- Raise the existing urgent `unaccounted_student` incident per child still recorded as boarded with no drop-off,
  reusing `tripAccounting.unaccountedOf` and `tripAccounting.unaccountedIncidents` (deduplicated via
  `requestKey: "unaccounted:<studentId>"`).
- Handle missing or uncertain attendance records honestly without fabricating attendance or completing any trip.
- Preserve school isolation, delivery-time audience revalidation (`recipientsWithAudience`), and existing urgent
  escalation (`responders` → `officials` → `super_admin`).
- Never auto-complete a trip or automatically mark any child dropped off. Physical bus inspection and attendant
  confirmation remain mandatory.

## Non-goals

- Does not change the manual "Complete" refusal (`409 UNACCOUNTED`), closure-by-exception, or administrative
  closure rules.
- Does not auto-send family messages for overdue alerts (urgent incidents remain office-controlled under the
  existing `tellFamilies` workflow).
- Does not overlap with `add-manual-notifications` (different trigger and files; only additive coordination on
  `NOTIFICATION_KINDS` and Tamil strings).

## Owner-approved policy decisions (26 December 2026)

1. **Grace period default (`overdueGraceSeconds`):** `1200` seconds (20 minutes) past `plannedEnd`, configurable per school in `school.safety` (bounds 300–7200 s), measured strictly from `plannedEnd + overdueGraceSeconds` (fail-safe even if a stale `reportedDelay` exists).
2. **Confirmed children still onboard:** raise the existing urgent `unaccounted_student` incident per child via `tripAccounting.unaccountedOf` and `unaccountedIncidents`, escalating through `responders` → `officials` → `super_admin`.
3. **Missing or uncertain attendance:** raise an **urgent, high-priority office incident (`overdue_unverified`)** requiring immediate verification — do **not** assume children are safely accounted for. Escalate unresolved cases through the existing safety workflow (`not_delivered` at 30 s, `unacknowledged` at `escalateAfterSeconds` and `2 * escalateAfterSeconds`).
4. **All children confirmed accounted for:** raise one deduplicated normal office alert (`trip_overdue`) reminding the office to perform physical bus inspection and manual trip completion.
5. **No automatic mutation:** never automatically complete trips or alter attendance records.

## Impact

- **Backend:**
  - `backend/src/services/schoolSafety.js`: add `overdueGraceSeconds: 1200` default (validated in
    `transportSchemas.js` / `schoolForm.js`).
  - `backend/src/models/operations.js`: append `overdue_unverified` (urgent) and `trip_overdue` (normal) to
    `NOTIFICATION_KINDS` (`overdue_unverified` also in `URGENT_KINDS`; both in `OFFICE_KINDS`, `SCHOOL_KINDS`, and
    `PLAIN_TITLE_KINDS` in `notificationAccess.js`).
  - `backend/src/models/tracking.js`: add `overdue_unverified` to `INCIDENT_TYPES` and `URGENT_TYPES`; add optional
    `overdueAlertedAt: { type: Date, default: null }` on `tripSchema` (additive; old trips read as not yet alerted).
  - `backend/src/services/safetyService.js`: add `sweepOverdueTrips(models)` in `sweep(models)`; reuse
    `tripAccounting.unaccountedOf` and `unaccountedIncidents`, then `raise` + `recordAudit`.
  - `backend/src/services/wordsTa.js` / `frontend/src/utils/labels.js` / `frontend/src/i18n/ta.js`: Tamil draft
    for `trip_overdue` and school setting label.
- **Database:** additive only. No migration, no backfill, no change to existing attendance or trip statuses.
- **Rollback:** disable via school setting or revert `sweepOverdueTrips` call; optional fields remain harmless.
