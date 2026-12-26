# 09 Login, users and permissions

The code (`backend/src/config/permissions.js` and `backend/src/routes/endpoints.js`) is the final authority.

## 1. Overview

| Question | Answer |
| --- | --- |
| Who is it? | Email (or optional username for demo/simulation accounts) and bcrypt password at login → 15 min JWT access token + rotating HTTP-only refresh cookie |
| What may they do? | Permissions from their role + per-user `grants[]`, read from MongoDB on every request |
| Which city/record? | Admins switch Coimbatore/Chennai via `X-Bell-City`; non-admin roles (`driver`, `attendant`, `parent`, `student`) ignore `X-Bell-City` and pass record-ownership checks on every REST & Socket.IO call |
| Audit trail? | Logins, changes, denials, and live location views are recorded in `auditLogs` / `locationAccessLogs` |

## 2. System roles (7 roles across 5 portals)

Updated on 26 December 2026 from the role definitions in the code. The Attendant role was added by the fleet, compliance and operations change.

| Role | Key | Portal | Purpose |
| --- | --- | --- | --- |
| Super Admin | `super_admin` | `admin` | Full administration, settings, schools, roles, audit log, recovery checks, AI model activation, administrative trip closure; cannot be weakened or deleted |
| Transport Admin | `transport_admin` | `admin` | Day-to-day operations, optimisation, simulator, analytics, concerns, privacy decisions; closure by exception only when a Super Admin grants it |
| Transport Staff | `transport_staff` | `admin` | Minimal default (`system.read`); receives individual operational duties via `grants[]` |
| Driver | `driver` | `driver` | Own assigned trips, live GPS, attendance, QR card scanning, SOS (`own.trips`) |
| Attendant | `attendant` | `attendant` | Attendance and authorised handover on own assigned trips only (`own.attendance`) |
| Parent | `parent` | `parent` | Own children's live tracking, schedules, history, absence notices, concerns, preferences, deletion requests (`own.children`) |
| Student | `student` | `student` | Own assigned bus, live view (while active and not dropped off), schedule, attendance (`own.transport`) |

Custom roles can also be created on the Roles page (`roles.manage`).

School limits: an office user (Transport Admin or Transport Staff) assigned to schools sees and changes only those schools, and cannot create or leave an office account without a school (DR-09). An office user with no school assigned works for every school of the city, as the operator's organisation-wide staff do; only a Super Admin or another organisation-wide office user can create such an account. Drivers and attendants reach the schools of their own buses and routes, parents and students only their own records. The isolation sweep test (26 December 2026) calls every read endpoint of the API as each of the six school-bound roles with the other school's IDs and search terms, and checks that nothing of the other school is returned, and that each role still sees its own school.

## 3. Permission matrix

"Grantable" means a holder of that permission can grant it to one individual user of the role: Transport Staff receive operational duties this way, and a Super Admin grants closure by exception to one named Transport Admin at a time, with a written reason.

| Permission | Group | Super Admin | Transport Admin | Transport Staff | Driver | Attendant | Parent | Student |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `users.read` | Users | Yes | Yes | Grantable | – | – | – | – |
| `users.manage` | Users | Yes | Yes | – | – | – | – | – |
| `users.manage_admins` | Users | Yes | – | – | – | – | – | – |
| `roles.read` | Users | Yes | Yes | – | – | – | – | – |
| `roles.manage` | Users | Yes | – | – | – | – | – | – |
| `audit.read` | System | Yes | – | – | – | – | – | – |
| `system.read` | System | Yes | Yes | Yes | – | – | – | – |
| `system.recovery` | System | Yes | – | – | – | – | – | – |
| `settings.manage` | System | Yes | – | – | – | – | – | – |
| `students.read` | Students | Yes | Yes | Grantable | – | – | – | – |
| `students.manage` | Students | Yes | Yes | Grantable | – | – | – | – |
| `drivers.read` | Fleet | Yes | Yes | Grantable | – | – | – | – |
| `fleet.manage` | Fleet | Yes | Yes | Grantable | – | – | – | – |
| `allocations.manage` | Transport | Yes | Yes | Grantable | – | – | – | – |
| `routes.approve` | Transport | Yes | Yes | – | – | – | – | – |
| `trips.manage` | Transport | Yes | Yes | Grantable | – | – | – | – |
| `trips.close_exception` | Transport | Yes | Grantable | – | – | – | – | – |
| `trips.close_admin` | Transport | Yes | – | – | – | – | – | – |
| `tracking.view_all` | Transport | Yes | Yes | Grantable | – | – | – | – |
| `simulator.manage` | Transport | Yes | Yes | – | – | – | – | – |
| `reports.read` | Reports | Yes | Yes | Grantable | – | – | – | – |
| `privacy.decide` | System | Yes | Yes | – | – | – | – | – |
| `own.children` | Own records | – | – | – | – | – | Yes | – |
| `own.transport` | Own records | – | – | – | – | – | – | Yes |
| `own.trips` | Own records | – | – | – | Yes | – | – | – |
| `own.attendance` | Own records | – | – | – | – | Yes | – | – |

### Privilege-escalation safeguards

- Nobody can edit their own role, grants, status, or reset their own password through user management.
- Nobody can grant or manage permissions they do not hold themselves.
- Administrative roles (`users.manage`, `users.manage_admins`, `roles.manage`, `settings.manage`) can only be modified by a Super Admin.
- Driver, attendant, parent, and student roles can never hold cross-user operational permissions, and portal profile types cannot be converted across portals (`PROFILE_OF = { admin: 'staff', driver: 'driver', attendant: 'attendant', parent: 'parent', student: 'student' }`).
- The last active Super Admin cannot be deactivated, even concurrently.
- `/api/v1/docs/` Swagger documentation is gated to `settings.manage`.

## 4. Token & session lifecycle

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Backend
  participant D as MongoDB
  B->>S: POST /auth/login (email or demo username, password, environment)
  S->>D: Check rateLimits + bcrypt compare
  S->>D: Transaction: save session (hashed refresh token), lastLoginAt, audit log
  S-->>B: 15 min JWT access token (memory) + HTTP-only bell_refresh cookie
  B->>S: API request with Authorization: Bearer <token> + X-Bell-City (admin only)
  S->>D: Verify active session, user, role, grants
  S-->>B: Response (or 401 TOKEN_EXPIRED → silent refresh + retry)
```

- **Refresh token reuse detection:** presenting an already-rotated refresh token outside the 10-second multi-tab grace window immediately revokes the session and closes active sockets.
- **Data environment separation:** `environment: 'live'` (`bell`) vs `environment: 'simulation'` (`bell_sim`) is baked into the session at login and cannot be switched mid-session.
- **Privacy purge:** approved student deletion requests also delete any linked student-portal `User`, its `Session`s, and direct notifications.

### Audit log and user sessions (added 23 December 2026)

Change: `openspec/changes/add-audit-session-monitoring/`. It extends the existing `auditLogs` and `sessions` collections; there is no second log and no second session store.

| Need | Where |
|---|---|
| Logins (success and failure with reason), logout, session ended, token reuse, access denied; the role is recorded also on failures and logouts of known accounts, and the device (browser and system) on every entry from 24 December 2026 | `backend/src/services/authService.js`, `backend/src/middleware/access.js` → `auditLogs` (`auth.*`, `access.denied`) |
| About 70 change events (users, roles, schools, students, guardians, drivers, buses, stops, routes, seats, waiting list, trips, attendance, settings, imports, exports, privacy) | `recordAudit` in each service, written in the same transaction as the change |
| Role and city of the person acting | `auditLogs.actorRole`, `auditLogs.city` (entries from 23 December 2026 on) |
| Search by person; filters by event, result, role, record type, date; pages | `GET /audit-logs`, page **Administration → Audit Logs** (`frontend/src/pages/AuditPage.svelte`) |
| CSV download | `GET /audit-logs/export`: newest 10,000 matching entries; the download itself is audited (`list.exported`) |
| Open, ended and expired sessions of everybody, with who ended a session and why; search by person; filters by role, device (system) and last activity; login counts (24 hours, 7 days) | `GET /sessions?status=open\|ended\|expired`, page **Administration → User Sessions** (`frontend/src/pages/SessionsPage.svelte`) |
| End one session | `DELETE /sessions/:id` (`users.manage` and `audit.read`, same rank rules as other account changes; own sessions end on My account). Audited as `user.session_ended`; the session's live connection closes |
| Retention | `AUDIT_RETENTION_DAYS` (default 90 since 24 December 2026, earlier 365; 30 to 3650), fixed per entry when written, so existing entries keep their date; MongoDB deletes expired entries itself (TTL on `expireAt`). Ended and expired sessions are kept 90 days. The Audit Logs and User Sessions pages state both |

- **Not recorded:** passwords, tokens, keys, request bodies, GPS points, ordinary reads. The network is stored cut to /24 (`203.0.113.0`), the device as the browser's description.
- **Older entries are shown as they were recorded:** where the role or device was not recorded yet, the pages say "role not recorded" or "device not recorded"; nothing is filled in afterwards.
- **An open session is not proof that someone is online**: it only means the login has not ended or expired. The page says so.
- **Entries cannot be changed or deleted through the app.** The only exception is an approved privacy deletion, which replaces the person's name.
- **Owner decision (23 December 2026): global audit access is Super Admin only by default.** `audit.read` is no longer in the default Transport Admin role, and ending a single session needs `audit.read` as well as `users.manage`. So the audit log, per-user activity, who-viewed-locations and User Sessions are Super Admin pages; Transport Admin keeps account management, including "end all sessions" of an account. Existing databases keep stored roles, so the change is made there on the Roles page (audited). A Super Admin can grant the permission to another role.

## 5. Multi-city scoping

- Admins (`portal === 'admin'`) may pass `X-Bell-City: coimbatore` or `X-Bell-City: chennai` (defaulting to `CITY` in `.env`, `coimbatore`). Unknown city headers return `400 UNKNOWN_CITY`.
- Drivers, parents, and students ignore `X-Bell-City`; their `/cities` response returns only the default city metadata and every data endpoint returns only their own linked records.
- Every route and access rule is covered automatically by the generated matrix in `backend/tests/integration/access.test.js` (**1,171 tests**).

## 6. Demonstration accounts

Working local demonstration credentials for all 6 roles across Coimbatore and Chennai are kept in the **gitignored** file `docs/demo-credentials.md` (shared password stored in `.env.demo`). Never commit passwords or copy them into reports.
