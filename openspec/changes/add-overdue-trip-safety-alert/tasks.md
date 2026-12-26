# Tasks

## 0. Before building

- [x] 0.1 Owner approved operational policy decisions in `proposal.md` (20-min default grace, urgent `unaccounted_student` for onboard, urgent escalating `overdue_unverified` for missing/uncertain attendance, deduplicated `trip_overdue` reminder when all accounted for, never auto-complete/mutate attendance)
- [x] 0.2 Workstream 3 worktree created from the verified combined baseline commit; copy this proposal into
      `openspec/changes/add-overdue-trip-safety-alert/` and validate with `--strict` Verified 26 Dec (final audit): built on `enhance/safety-readiness` from `6320d78`; this change is in `openspec/changes/`.

## 1. Settings and schemas

- [x] 1.1 Add `overdueGraceSeconds: 1200` (bounds 300–7200 s) to `SAFETY_DEFAULTS` in `schoolSafety.js` and
      validate in `transportSchemas.js` / `schoolForm.js` / `SchoolForm.svelte` Verified 26 Dec (final audit): `schoolSafety.js`, `transportSchemas.js`, `utils/schoolForm.js`, `SchoolForm.svelte`.
- [x] 1.2 Add optional `overdueAlertedAt` on `tripSchema` (`models/tracking.js`) Verified 26 Dec (final audit): `models/tracking.js`.
- [x] 1.3 Add `overdue_unverified` to `INCIDENT_TYPES` and `URGENT_TYPES` (`models/tracking.js`); append `overdue_unverified` and `trip_overdue` to `NOTIFICATION_KINDS` (`models/operations.js`, `overdue_unverified` in `URGENT_KINDS`) and add both to `OFFICE_KINDS`, `SCHOOL_KINDS`, and `PLAIN_TITLE_KINDS` in `notificationAccess.js` Verified 26 Dec (final audit): `models/tracking.js`, `models/operations.js`, `notificationAccess.js`.

## 2. Sweep implementation

- [x] 2.1 Implement `sweepOverdueTrips(models)` in `safetyService.js`, wired into `sweep(models)` via
      `Promise.allSettled` Verified 26 Dec (final audit): `safetyService.js` (`Promise.allSettled` with the other sweeps).
- [x] 2.2 Reuse `tripAccounting.unaccountedOf` and `unaccountedIncidents` (`requestKey: "unaccounted:<studentId>"`),
      then `raise` and `recordAudit` (`trip.overdue_unaccounted`) Verified 26 Dec (final audit): `safetyService.js`.
- [x] 2.3 Handle uncertain attendance (Case B) and missing attendance (Case C) by creating urgent escalating `overdue_unverified` incidents (`requestKey: "overdue_unverified:<tripId>"`) via `safetyService.raise`, and all-accounted-for overdue (Case D) with atomic `overdueAlertedAt` claim, `recipientsWithAudience`, rollback on send error, and audit `trip.overdue` Verified 26 Dec (final audit): `safetyService.js` (claim and rollback of `overdueAlertedAt`).
- [x] 2.4 Add Tamil draft wording, labels, and regenerate `docs/26-tamil-review.md` Verified 26 Dec (final audit): `docs/26-tamil-review.md` (drafts).

## 3. Verification

- [x] 3.1 Unit and integration tests covering all 12 edge cases in `design.md`, including GPS failure, restart
      recovery, concurrent sweeps, revoked recipients, and school isolation Verified 26 Dec (final audit): `overdue-trip.test.js`: one test per edge case 1 to 12, plus the grace bounds.
- [x] 3.2 Run `query-plans.mjs` (verify no unexpected collection scan) and affected backend/frontend/lint/OpenSpec
      suites Verified 26 Dec (final audit): query plans 14 of 14; backend, frontend and lint passed on `integration/zoop-final`.
