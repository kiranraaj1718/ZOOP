# 09 Login, users and permissions

The code (`backend/src/config/permissions.js` and `backend/src/routes/endpoints.js`) is the final authority.

## 1. Overview

| Question | Answer |
| --- | --- |
| Who is it? | Email (or optional username for demo/simulation accounts) and bcrypt password at login → 15 min JWT access token + rotating HTTP-only refresh cookie |
| What may they do? | Permissions from their role + per-user `grants[]`, read from MongoDB on every request |
| Which city/record? | Admins switch Coimbatore/Chennai via `X-Bell-City`; non-admin roles (`driver`, `parent`, `student`) ignore `X-Bell-City` and pass record-ownership checks on every REST & Socket.IO call |
| Audit trail? | Logins, changes, denials, and live location views are recorded in `auditLogs` / `locationAccessLogs` |

## 2. System roles (6 roles across 4 portals)

| Role | Key | Portal | Purpose |
| --- | --- | --- | --- |
| Super Admin | `super_admin` | `admin` | Full administration, settings, schools, roles, AI model activation; cannot be weakened/deleted |
| Transport Admin | `transport_admin` | `admin` | Day-to-day operations, city selector, optimisation, simulator, analytics, concerns, privacy |
| Transport Staff | `transport_staff` | `admin` | Minimal default (`system.read`); receives individual operational duties via `grants[]` |
| Driver | `driver` | `driver` | Own assigned trips, live GPS, attendance, and QR card scanning (`own.trips`) |
| Parent | `parent` | `parent` | Own children's live tracking, schedules, history, concerns, preferences, deletion requests (`own.children`) |
| Student | `student` | `student` | Own assigned bus, live view (while active and not dropped off), schedule, attendance (`own.transport`) |

Custom roles can also be created on the Roles page (`roles.manage`).

## 3. Permission matrix

"Grantable" means a Super Admin or Transport Admin (holding that permission) can grant it to an individual `transport_staff` user.

| Permission | Group | Super Admin | Transport Admin | Transport Staff | Driver | Parent | Student |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `users.read` | Users | Yes | Yes | Grantable | – | – | – |
| `users.manage` | Users | Yes | Yes | – | – | – | – |
| `users.manage_admins` | Users | Yes | – | – | – | – | – |
| `roles.read` | Users | Yes | Yes | – | – | – | – |
| `roles.manage` | Users | Yes | – | – | – | – | – |
| `audit.read` | System | Yes | Yes | – | – | – | – |
| `system.read` | System | Yes | Yes | Yes | – | – | – |
| `settings.manage` | System | Yes | – | – | – | – | – |
| `privacy.decide` | System | Yes | Yes | – | – | – | – |
| `students.read` | Students | Yes | Yes | Grantable | – | – | – |
| `students.manage` | Students | Yes | Yes | Grantable | – | – | – |
| `drivers.read` | Fleet | Yes | Yes | Grantable | – | – | – |
| `fleet.manage` | Fleet | Yes | Yes | Grantable | – | – | – |
| `allocations.manage` | Transport | Yes | Yes | Grantable | – | – | – |
| `routes.approve` | Transport | Yes | Yes | – | – | – | – |
| `trips.manage` | Transport | Yes | Yes | Grantable | – | – | – |
| `tracking.view_all` | Transport | Yes | Yes | Grantable | – | – | – |
| `simulator.manage` | Transport | Yes | Yes | – | – | – | – |
| `reports.read` | Reports | Yes | Yes | Grantable | – | – | – |
| `own.trips` | Own records | – | – | – | Yes | – | – |
| `own.children` | Own records | – | – | – | – | Yes | – |
| `own.transport` | Own records | – | – | – | – | – | Yes |

### Privilege-escalation safeguards

- Nobody can edit their own role, grants, status, or reset their own password through user management.
- Nobody can grant or manage permissions they do not hold themselves.
- Administrative roles (`users.manage`, `users.manage_admins`, `roles.manage`, `settings.manage`) can only be modified by a Super Admin.
- Driver, parent, and student roles can never hold cross-user operational permissions, and portal profile types cannot be converted across portals (`PROFILE_OF = { admin: 'staff', driver: 'driver', parent: 'parent', student: 'student' }`).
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

## 5. Multi-city scoping

- Admins (`portal === 'admin'`) may pass `X-Bell-City: coimbatore` or `X-Bell-City: chennai` (defaulting to `CITY` in `.env`, `coimbatore`). Unknown city headers return `400 UNKNOWN_CITY`.
- Drivers, parents, and students ignore `X-Bell-City`; their `/cities` response returns only the default city metadata and every data endpoint returns only their own linked records.
- Every route and access rule is covered automatically by the generated matrix in `backend/tests/integration/access.test.js` (**1,171 tests**).

## 6. Demonstration accounts

Working local demonstration credentials for all 6 roles across Coimbatore and Chennai are kept in the **gitignored** file `docs/demo-credentials.md` (shared password stored in `.env.demo`). Never commit passwords or copy them into reports.
