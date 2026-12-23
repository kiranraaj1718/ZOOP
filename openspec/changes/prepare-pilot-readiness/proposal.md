# Change: Prepare Bell for a pilot with real schools

## Why

The pre-deployment readiness and usability audit of commit `398a941` (23 December 2026) found Bell ready for a supervised demonstration, with gaps that matter once real schools, parents and drivers use it. Each gap below was confirmed in the code, not assumed:

1. **Login history and sessions are incomplete.**
   - `auth.logout` entries carry no role (`backend/src/services/authService.js:259`), and failed logins carry neither the role nor the actor. The role filter on Audit Logs therefore never finds logouts or failures.
   - The browser and device are kept only on the session (`sessionSchema.device`, `backend/src/models/index.js:66-88`). That record is deleted 7 days after its final expiry (`models/index.js:88`), and the audit entry never had the device.
   - User Sessions lists **open** sessions only, with no filters or search. Ended and expired sessions can't be listed; only "ended" audit events exist, and nothing is recorded when a session simply expires.
2. **Transport Admin screens are dense or technical.**
   - The dashboard (`frontend/src/components/AdminHome.svelte`) shows about 14 sections at once.
   - Seat allocation (`frontend/src/pages/SeatsPage.svelte`) shows 8 filters before the list.
   - AI Optimisation is introduced as "OR-Tools on road distances from OSRM" (`frontend/src/pages/OptimisationPage.svelte:256`).
   - The notification bell shows "99+" with no way to filter by kind (`frontend/src/components/NotificationBell.svelte:39`, `frontend/src/pages/NotificationsPage.svelte`).
   - On phones the top bar takes two rows, and tab strips hide tabs without any sign that there are more.
3. **Parents can't tell the school that a child won't travel, and see no contact number.**
   - Absence is recorded only by the driver or the office, per trip (`backend/src/services/attendanceService.js:85-110`).
   - Trips exist only for scheduled service days, so a parent's advance notice has nowhere to go.
   - The school phone and email already exist (`schoolSchema.phone`, `schoolSchema.email`, `models/index.js:113-114`), but parents never see them.
4. **Atlas storage will run out.** Read-only measurements on Atlas, 23 December 2026:
   - A GPS point costs about 0.45 KB including indexes; a trip produces about 380 points.
   - An audit entry costs about 0.86 KB including indexes.
   - With 32 trips a school day and the current retention (GPS 90 days, audit 365 days), GPS reaches about 350 MB and the audit log about 600 MB at steady state. That exceeds the 512 MB free tier.

## What Changes

- **Audit and sessions (Super Admin only):**
  - Logout, failed-login and token-reuse entries also store the role. A failed login stores the role of the account that was tried, when the account exists.
  - Login, logout and session-end entries store a short device label such as "Chrome on Windows", never the full browser string.
  - User Sessions gets three views: **Open**, **Ended** (with who or what ended it) and **Expired**, each with filters for search by person, role, device and date.
  - The page states that ended and expired sessions are listed only while the session record exists (up to 7 days after its final expiry), and that the audit log holds the full history for its retention period.
  - No event is written when a session expires; the expired view is worked out from the stored expiry times.
- **Transport Admin usability:**
  - The dashboard keeps the figures, the quick actions and an "Needs attention" list at the top. Charts, the map, weather, traffic and system services go into collapsible sections that remember whether they were open.
  - Seat allocation shows Direction and Search, with the other six filters under "More filters (n active)".
  - AI Optimisation uses plain language, with the technical method under "How this works".
  - Notifications can be filtered by kind and grouped by day, and can be marked read by kind. The bell keeps the honest unread count.
  - On phones the city selector moves into the menu, and tab strips scroll with a visible sign that more tabs follow.
- **Parent absence notice and contact:**
  - Parents can say a child will not travel on a date (morning, evening or both), up to 14 days ahead, and cancel the notice. Both are possible only until that trip starts.
  - The driver's list for the trip and the office Attendance page show "Parent: not travelling". The driver can confirm all such children as absent with one tap.
  - The driver still confirms attendance: a notice is not an attendance record.
  - Parents and students see their school transport office phone and email, from the school record, on Home and Live Tracking. The driver's own number is never shown.
- **Retention and storage:**
  - Set `AUDIT_RETENTION_DAYS=90` for new entries. Existing entries keep their expiry dates, so nothing is deleted early.
  - The Audit Logs page shows the retention in force.
  - A read-only storage report (`npm run storage-report`) gives size and growth per collection, plus the projected size at the current retention settings.
  - New GPS history is kept 30 days by default; session history 90 days (see decisions).

Not changed: audit entries can still not be changed or deleted, no audit entry is written for GPS updates or ordinary reads, and no existing record is rewritten or deleted.

## Owner decisions (23 December 2026)

- **GPS retention:** 30 days for new GPS history (default `gpsRetentionDays` 30), staying on the free Atlas tier. Existing points keep their stored expiry.
- **Audit retention:** 90 days for new entries (`AUDIT_RETENTION_DAYS` default 90). Existing entries keep their stored expiry.
- **Session history:** ended and expired sessions stay listable for 90 days (`SESSION_HISTORY_DAYS`, default 90). The existing TTL index on `sessions.absoluteExpiresAt` is changed in place from 7 to 90 days with `collMod`, which deletes nothing. Approved, including applying it on Atlas.
- **Existing records:** no existing document is deleted, rewritten or re-expired. Demo audit entries and sessions are not cleared.
- **Missing history:** entries written before this change are never back-filled. Where the role or device was not recorded the app shows "Not recorded".
- **Family contact:** the school's phone and email, plus an optional separate transport office phone on the school record. Driver personal numbers are never shown.
- **Absence notices:** morning, evening or both, up to 14 days ahead, blocked once the relevant trip has started; kept separate from confirmed attendance; parent-child ownership and school/city isolation enforced on the server.
- **Atlas:** after everything passes locally, the enhancement backend is started once against Atlas. This creates the `absenceNotices` collection and new indexes and applies the session TTL change. Approved.
- **Delivery:** implemented phase by phase on branch `enhance/pilot-readiness`; `main` stays at `398a941`. Future deployment target is Railway for the application services with the existing Atlas cluster, without a purchased domain or Vercel. No push, merge or deployment without approval.

## Impact

- **Affected capabilities:** `audit-logging`, `session-monitoring`, `admin-usability`, `parent-absence`, `data-retention` (all added in this change; there is no archived baseline spec).
- **Backend:**
  - `backend/src/services/authService.js`, `userService.js`, `auditService.js`, `attendanceService.js`
  - a new `backend/src/services/absenceService.js`
  - `backend/src/models/index.js` (an optional `device` on audit entries) and `backend/src/models/operations.js` (a new `absenceNotices` collection)
  - `backend/src/routes/endpoints.js`, `operationEndpoints.js`
  - `backend/src/validators/accountSchemas.js`, `transportSchemas.js`
- **Frontend:**
  - `frontend/src/pages/SessionsPage.svelte`, `AuditPage.svelte`, `SeatsPage.svelte`, `OptimisationPage.svelte`, `NotificationsPage.svelte`, `DriverTripPage.svelte`, `AttendancePage.svelte`
  - `frontend/src/components/AdminHome.svelte`, `ParentHome.svelte`, `StudentHome.svelte`
  - `frontend/src/layouts/AppLayout.svelte`, `frontend/src/routes.js`
- **Scripts:** a new `scripts/storage-report.mjs`.
- **Database:**
  - One new collection with its indexes, created by the existing start-up preparation.
  - Optional new fields only.
  - No migration and no change to existing documents.
- **Infrastructure:** none new.
- **Rollback baseline:** commit `398a941`.
