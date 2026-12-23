# Change: Complete audit search, export and session monitoring

## Why

Bell already records a central audit log (`auditLogs`, written by `backend/src/services/auditService.js` from about 70 actions) and keeps revocable login sessions (`sessions`, `backend/src/services/authService.js`). An audit of the implementation on 23 December 2026 found these gaps against the delivery requirements:

- Audit entries do not record the actor's role or the city the action was taken in, so the log cannot be filtered by role or city.
- The Audit Logs page filters by event, result and dates only: there is no search by person, no role filter, and no CSV export.
- Administrators can end all sessions of one user, but nobody can see the active sessions across all users, revoke a single session, or see successful and failed login counts.
- Sessions record the browser (user agent) but not the network the login came from.
- Audit retention is fixed at 365 days in code.

## What Changes

- **Audit context:** new audit entries also store `actorRole` (role key) and `city` (the city key the request worked in, when known). Older entries keep their fields; filters on the new fields only match newer entries, and the page says so.
- **Audit search and export:** `GET /api/v1/audit-logs` accepts `user` (entries by or about one user), `role` and `targetType` in addition to the existing filters. `GET /api/v1/audit-logs/export` returns the filtered log as CSV (at most 10,000 rows, newest first) and is itself audited (`list.exported`).
- **Session monitoring:** `GET /api/v1/sessions` lists sessions that are not revoked and not expired, across all users of the environment, with person, role, browser, network, start, last activity and end, newest activity first, paginated; plus counts of active sessions and of successful and failed logins in the last 24 hours and 7 days. `DELETE /api/v1/sessions/:id` revokes one session, with the same "may manage this user" rule as the existing "End sessions" action, audited as `user.session_ended`.
- **Session network:** new sessions store the truncated network (`/24` for IPv4, first three groups for IPv6), the same privacy rule the audit log already uses.
- **Retention:** `AUDIT_RETENTION_DAYS` (default 365, 30 to 3650) sets the expiry of new audit entries. The existing TTL index on `expireAt` deletes them.
- **UI:** the existing Audit Logs page gains a person search, role filter and "Download CSV"; a "User Sessions" tab is added to the existing Administration module (no new navigation module).

Not changed: audit records stay append-only (no update or delete endpoint; only the approved privacy deletion pseudonymises names), GPS updates and ordinary reads are still not audited, and passwords, tokens and keys are never written.

## Impact

- Affected specs: `audit-logging` (modified), `session-monitoring` (added).
- Affected code: `backend/src/services/auditService.js`, `authService.js`, `userService.js`, `backend/src/models/index.js` (two fields and one index on `auditLogs`, one field on `sessions`), `backend/src/config/env.js`, `backend/src/routes/endpoints.js`, `backend/src/validators/accountSchemas.js`; `frontend/src/pages/AuditPage.svelte`, a new `frontend/src/pages/SessionsPage.svelte`, `frontend/src/routes.js`, `frontend/src/services/api.js`.
- Database: no migration. New fields are optional; the new indexes are created by the existing preparation at start.
- No new infrastructure or service.

## Owner decision (23 December 2026)

Global audit access is **Super Admin only by default**. `audit.read` is removed from the default Transport Admin role, and ending a single session needs `audit.read` as well as `users.manage`, so the audit log, per-user activity, the location-access log and the User Sessions overview are Super Admin features. Transport Admin keeps account management, including ending all sessions of an account it manages. A Super Admin can still grant "View the audit log" to another role on the Roles & Permissions page. School-level audit isolation stays out of scope: Bell's administrators are organisation-wide (users have no school).

Existing databases keep their stored roles (roles are only inserted when missing), so the change is applied there by a Super Admin on the Roles page, which is itself audited.
