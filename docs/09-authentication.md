# 09 Login, users and permissions

Built in Phase 2. The code is the final authority; this page explains the reasons behind it.

## 1. Overview

| Question | Answer |
|---|---|
| Who is it? | Email and password at login, then a short-lived access token with each request |
| What may they do? | Permissions from their role, read from the database for every request |
| Which record may they see? | A separate check for each single child or driver |
| What happened? | Every login and change is in the audit log |

The web application hides pages that a user may not open. That is only for convenience: the server decides.

| Part | File |
|---|---|
| Permissions and standard roles | [permissions.js](../backend/src/config/permissions.js) |
| All addresses with their access rules | [endpoints.js](../backend/src/routes/endpoints.js) |
| Login, sessions and tokens | [authService.js](../backend/src/services/authService.js) |
| Role limits and single-record checks | [accessService.js](../backend/src/services/accessService.js) |
| Requests from other websites, permission check | [access.js](../backend/src/middleware/access.js) |

## 2. Roles

| Role | Area | Purpose |
|---|---|---|
| Super Admin | Office | Everything, including administrators and roles. Cannot be weakened or deleted |
| Transport Admin | Office | School transport operations. Manages staff, drivers and parents, but not administrators |
| Transport Staff | Office | Almost nothing at first. Receives single duties from an administrator |
| Driver | Driver | Own profile and own trips |
| Parent | Parent | Own profile and own children |

A Super Admin can add roles on the Roles page. No code is needed.

## 3. Permission matrix

"If granted" means that an administrator can add it to one person. Permissions for later phases exist already but have no effect yet.

| Permission | Used from phase | Super Admin | Transport Admin | Transport Staff | Driver | Parent |
|---|---|---|---|---|---|---|
| View user accounts (`users.read`) | 2 | Yes | Yes | If granted | – | – |
| Create and change user accounts (`users.manage`) | 2 | Yes | Yes | – | – | – |
| Create and change administrators (`users.manage_admins`) | 2 | Yes | – | – | – | – |
| View roles and permissions (`roles.read`) | 2 | Yes | Yes | – | – | – |
| Create and change roles (`roles.manage`) | 2 | Yes | – | – | – | – |
| View the audit log (`audit.read`) | 2 | Yes | Yes | – | – | – |
| View dashboard, schools, settings and system status (`system.read`) | 2 | Yes | Yes | Yes | – | – |
| Change schools and settings (`settings.manage`) | 3 | Yes | – | – | – | – |
| View students and locations (`students.read`) | 2 | Yes | Yes | If granted | – | – |
| Create, change and import students and locations (`students.manage`) | 3 | Yes | Yes | If granted | – | – |
| View buses, drivers and maintenance (`drivers.read`) | 2 | Yes | Yes | If granted | – | – |
| Create and change buses, drivers and maintenance (`fleet.manage`) | 3 | Yes | Yes | If granted | – | – |
| Allocate seats and prepare routes (`allocations.manage`) | 4 | Yes | Yes | If granted | – | – |
| Approve routes and changes of the waiting order (`routes.approve`) | 4 | Yes | Yes | – | – | – |
| Create and cancel trips (`trips.manage`) | 5 | Yes | Yes | If granted | – | – |
| Track all buses (`tracking.view_all`) | 5 | Yes | Yes | If granted | – | – |
| Run the simulator (`simulator.manage`) | 7 | Yes | Yes | – | – | – |
| Export lists and view reports (`reports.read`) | 3 | Yes | Yes | If granted | – | – |
| Decide deletion requests (`privacy.decide`) | 13 | Yes | Yes | – | – | – |
| View own children's transport (`own.children`) | 2 | – | – | – | – | Yes |
| Run own assigned trips (`own.trips`) | 5 | – | – | – | Yes | – |

### Rules that prevent gaining power

- Nobody can change their own role, permissions or status, or reset their own password through user management.
- Nobody can give, or manage, more than they have themselves.
- Accounts whose role can manage users, roles or settings can be changed only by a Super Admin.
- A driver or parent role can never receive permissions for other people's records.
- Parent, driver and office accounts cannot be turned into each other.
- The last active Super Admin cannot be switched off, even by two people acting at the same moment.

## 4. Login and renewal

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Backend
  participant D as MongoDB
  B->>S: Email and password
  S->>D: Count the attempt
  alt Too many attempts
    S-->>B: 429, try again later
  else
    S->>S: Compare with the bcrypt hash
    S->>D: One transaction: save session, login time and audit entry
    S-->>B: Access token (15 min) and refresh cookie
  end
  B->>S: Request with access token
  S->>D: Read session, user and role
  S-->>B: Answer
  Note over B,S: After 15 minutes
  B->>S: Request, answered with TOKEN_EXPIRED
  B->>S: Renew with the cookie
  S->>D: Replace the token, only if it is still the current one
  S-->>B: New access token and new cookie
  B->>S: Same request again
```

### A copied refresh token

```mermaid
sequenceDiagram
  participant U as User
  participant S as Backend
  participant T as Thief
  Note over T: Has copied an old cookie
  U->>S: Renew (token 1)
  S-->>U: Token 2
  T->>S: Renew (token 1)
  S->>S: Genuine, but already replaced
  S->>S: End the session and record it
  S-->>T: 401
  U->>S: Next request
  S-->>U: 401, log in again
```

Two tabs of one browser may renew at the same moment. Within 10 seconds, the token just replaced is therefore answered with "try again" instead of ending the session. It gives no access in that time.

### New account or password reset

```mermaid
sequenceDiagram
  participant A as Administrator
  participant S as Backend
  participant P as Person
  A->>S: Create account, or reset password
  S-->>A: One-time link, shown once
  A->>P: Passes on the link
  P->>S: Link and the password of their choice
  S->>S: Check the link, save the password, end old sessions
  S-->>P: Done, please log in
```

An administrator never sees or chooses a password. Activation links last 72 hours and reset links 24 hours.

## 5. Session life

| Event | Result |
|---|---|
| Login | One new session per device |
| 12 hours without use | The session ends |
| 7 days | The session ends, however much it was used |
| Logout | This session ends on the server |
| Password change | All other sessions of the user end |
| Password reset, deactivation | All sessions of the user end |
| Role or permission change | Applies to the next request. Real-time connections are closed and checked again |
| Reactivation | Old sessions stay ended |

Open real-time connections close together with their session, and at the latest when the access token expires.

Times can be changed in `.env`: `ACCESS_TOKEN_MINUTES`, `SESSION_IDLE_HOURS`, `SESSION_MAX_HOURS`.

## 6. Security measures

| Risk | Measure |
|---|---|
| Stolen database | Passwords with bcrypt (cost 12). Refresh tokens and links only as SHA-256 hashes of long random values |
| Password guessing | Per 15 minutes: 5 failures for one account from one address, 50 for one account, 100 from one address. Counted in MongoDB before the password is checked |
| Finding out who has an account | Same message for a wrong password, an unknown account and an inactive one. An unknown account also takes the time of a password check |
| Script injection | Access token only in memory, refresh token in an HTTP-only cookie, Helmet headers |
| Requests from other websites (CSRF) | Cookie with `SameSite=Strict` that only `/api/v1/auth` receives, plus a check of origin and a custom header. All other addresses ignore cookies |
| Database operators in input (NoSQL injection) | Every input is checked by a schema, and Mongoose filters are cleaned |
| Extra fields in a request | Refused, for example `role` in a profile update |
| Secrets in answers | Only described fields are sent. Hash fields are left out of queries by default |
| Secrets or personal data in logs | Hidden in the log. The audit log names the changed fields but not personal values, and keeps only the network part of an address |
| A forgotten access rule | Each address needs a rule or the server does not start. The access tests use the same list |
| Too many requests | 600 per minute and client address by default |
| Simultaneous changes | Transactions, version numbers and unique indexes |

## 7. Real and simulated data

Both use the same code and separate databases, `bell` and `bell_sim`. The login page offers a choice, and simulated sessions show a "Simulated data" mark. A session belongs to one database and can never read the other. In production, simulated login is off unless `SIMULATION_ENABLED=true`.

## 8. Accounts for trying it out

```sh
npm run seed
```

This adds accounts to the simulated data for the selected city. It can be repeated: existing accounts are neither changed nor deleted. All accounts share one random password, saved in `.env.demo` on your computer and not in Git.

| Role | Email | Notes |
|---|---|---|
| Super Admin | `superadmin1@example.com`, `superadmin2` | `superadmin3` is inactive |
| Transport Admin | `admin1@example.com` to `admin3` | `admin4` is not activated, `admin5` is inactive |
| Transport Staff | `staff1@example.com` to `staff4` | 1 to 3 have different duties, 4 has none. `staff5` is not activated, `staff6` is inactive |
| Driver | `driver1@coimbatore.example.com` to `driver24` | |
| Parent | `parent1@coimbatore.example.com` to `parent1328` | Parent 1 has two children. Every 40th is inactive; every 60th, unless inactive, is not activated |

For Chennai, use `@chennai.example.com`. Choose "Use simulated data" when logging in.

If `.env.demo` was lost, run `npm run seed -- --reset-passwords`.

### The first real administrator

```sh
npm run create-admin -- --email you@school.example --name "Your Name"
```

It prints a link for choosing a password. It refuses if an active Super Admin exists, except to help that same person log in again.

## 9. Addresses of the API

The full description with fields is at <http://127.0.0.1:4100/api/v1/docs/> while the platform runs.

| Method | Address | Who | Purpose |
|---|---|---|---|
| POST | `/auth/login` | Open | Log in |
| POST | `/auth/refresh` | Open | Renew access with the login cookie |
| POST | `/auth/logout` | Open | Log out |
| POST | `/auth/set-password` | Open | Set a password with a one-time link |
| POST | `/auth/change-password` | Any logged-in user | Change own password |
| GET | `/me` | Any logged-in user | Own account and permissions |
| PATCH | `/me` | Any logged-in user | Change own name or phone number |
| PATCH | `/me/parent` | `own.children` | Change own second contact and message channels. Never children |
| GET | `/me/sessions` | Any logged-in user | Own active sessions |
| DELETE | `/me/sessions/:id` | Any logged-in user | End one of the own sessions |
| GET | `/me/activity` | Any logged-in user | Own account activity |
| GET | `/users` | `users.read` | Search users |
| GET | `/users/summary` | `users.read` | Number of users by role and status |
| POST | `/users` | `users.manage` | Register a user and get an activation link |
| GET | `/users/:id` | `users.read` | One user |
| PATCH | `/users/:id` | `users.manage` | Change details |
| PUT | `/users/:id/role` | `users.manage` | Assign a role and extra permissions |
| PUT | `/users/:id/children` | `users.manage` | Link a parent to students |
| POST | `/users/:id/deactivate` | `users.manage` | Deactivate and end all sessions |
| POST | `/users/:id/reactivate` | `users.manage` | Reactivate |
| POST | `/users/:id/reset-password` | `users.manage` | Remove the password and get a one-time link |
| POST | `/users/:id/end-sessions` | `users.manage` | End all sessions of a user |
| GET | `/users/:id/activity` | `audit.read` | Activity of a user |
| GET | `/permissions` | `roles.read` | All permissions |
| GET | `/roles` | `roles.read` | All roles |
| POST | `/roles` | `roles.manage` | Create a role |
| PATCH | `/roles/:key` | `roles.manage` | Change a role |
| DELETE | `/roles/:key` | `roles.manage` | Delete an unused custom role |
| GET | `/audit-logs` | `audit.read` | Audit log, newest first |
| GET | `/city` | Any logged-in user | Configured city |

The addresses for schools, buses, students and the rest of the transport office are in [10, section 5](10-administration.md#5-addresses-of-the-api), those for seats and routes in [11, section 6](11-seats-and-routes.md#6-addresses-of-the-api).

Requests from other applications are refused: the host name must be this server's, and a browser's `Origin` must be the project's own web page.

Open addresses need the header `X-Requested-With: bell`. The two health checks are open without it.

## 10. Known limits

- There is no "forgot password" email. Resets go through an administrator until email exists in Phase 10.
- There is no second login step (such as a code from a phone). It is worth considering for administrators before real use.
- A person who is both staff and parent needs two accounts with different email addresses.
- Someone who knows an email address can block its login for up to 15 minutes by failing 50 times from several addresses. The audit log shows this.
- Real-time connections are closed within one backend process. Running several needs a shared message channel.
- The web application runs without HTTPS on this computer. The login cookie is marked "Secure" only in production, which needs HTTPS.
- The audit log can still be changed by someone with direct database access.
