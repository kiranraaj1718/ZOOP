# Tasks

Rollback baseline: commit `398a941`. Each section is committed separately. No existing document is changed; all tests run against the isolated `bell_test` and `bell_test_sim` databases.

## 0. Owner decisions before starting

- [x] 0.1 GPS retention: 30 days for new history on the free tier; audit 90 days; sessions 90 days (`collMod`, approved)
- [x] 0.2 Contact: school phone and email plus an optional transport office phone
- [x] 0.3 Absence notice: morning, evening or both; 14 days ahead; blocked once the trip starts
- [x] 0.4 Atlas additions (collection, indexes, TTL change) approved after local verification
- [x] 0.5 Branch `enhance/pilot-readiness` from `398a941`

## 1. Audit and sessions (about 1 day)

- [x] 1.1 One backend helper `deviceLabel(userAgent)`; the frontend uses the label from the API
- [x] 1.2 `auditSchema.device` (optional, at most 60 characters); role and device on `auth.login` (success and failure), `auth.logout`, `auth.token_reused` and the three session-end events
- [x] 1.3 `GET /sessions?status=open|ended|expired&q=&role=&device=&from=&to=` with counts; index `{revokedAt: 1, lastUsedAt: -1}`
- [x] 1.3a 90 days of session history (fixed in the schema, owner decision); start-up preparation changes the session TTL in place with `collMod` when it differs
- [x] 1.4 Sessions page: three views, filters, match count, and the history-window text
- [x] 1.5 Audit Logs: show the retention in force and the date from which the role and device filters apply
- [x] 1.6 Tests: unit (status derivation, device label); integration (each view, each filter, role and device on logout and failure, no secret in entries or CSV); generated endpoint-by-role test includes the new query forms; browser test for each view

## 2. Transport Admin usability (about 1.5 days)

- [x] 2.1 Dashboard: "Needs attention" list; collapsible sections loaded on opening, with their state kept per user
- [x] 2.2 Seat allocation: Direction and Search shown; "More filters (n active)" and "Clear filters"
- [x] 2.3 AI Optimisation: plain introduction; technical method under "How this works"; also the OSRM wording on Live Tracking and Trip pages
- [x] 2.4 Notifications: kind filter, grouping by day, "Mark these as read" (`POST /notifications/read` with `all` and `kind`)
- [x] 2.5 Mobile: one-row top bar with the city selector in the menu; scrollable tab strips with an overflow hint
- [x] 2.6 Tests: browser tests for each change at 390, 768 and 1440 pixels with the existing accessibility checks; integration test for marking read by kind; network check that closed dashboard sections make no request

## 3. Parent absence notice and contact (about 1.5 days)

- [x] 3.1 `absenceNotices` model and indexes; `absenceService` (create, cancel, list own; list by school and date for the office; list for a trip)
- [x] 3.2 Endpoints: `GET/POST /children/:id/absences`, `DELETE /children/:id/absences/:noticeId` (`own.children` and the ownership check); trip and attendance responses carry the tag; `POST /trips/:id/attendance/confirm-notices` (driver of the trip, or office with `attendance.manage`)
- [x] 3.3 Audit `absence.reported` and `absence.cancelled`; rate limit of 20 a day per parent
- [x] 3.4 Parent UI: "Not travelling" on Home and My Children (date, direction, optional reason, list with Cancel); the message after the trip has started shows the office number
- [x] 3.5 Driver trip list: "Parent: not travelling" tag and the one-tap confirmation; office Attendance page: tag column and filter
- [x] 3.6 Optional `transportPhone` on schools (form and API); "Transport office" contact card on parent and student Home and Live Tracking
- [x] 3.7 Tests: unit (time rules: 14 days, trip started); integration (ownership, other roles refused, cancel, confirmation skips boarded children, existing absent notification sent, audit entries); browser test of the parent → driver → office flow on desktop and phone sizes

## 4. Retention and storage (about 0.5 day)

- [x] 4.1 `scripts/storage-report.mjs` and `npm run storage-report` (read-only, no connection string in output)
- [x] 4.2 Defaults: `AUDIT_RETENTION_DAYS` 90, `gpsRetentionDays` 30 (session history is fixed at 90 days); `.env.example` and the deployment plan (Railway with Atlas)
- [x] 4.3 Test: before and after counts and `expireAt` of existing audit entries are unchanged after starting with 90 days (isolated database); the report makes no writes (checked by count and content hash)

## 5. Regression, documentation and commits (about 1 day)

- [x] 5.1 Full backend, frontend, scripts and Python suites; full local browser suite; lint and build
- [ ] 5.2 Atlas smoke test of the Super Admin-only rule and the new views (no destructive tests on Atlas)
- [x] 5.3 Update `docs/09-authentication.md`, `docs/final-report.md`, the database document and `docs/18-deployment-plan.md`
- [ ] 5.4 Separate local commits per section; secret scan; no push
