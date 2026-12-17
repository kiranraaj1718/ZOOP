# Phase 2 report: login, users and permissions

**Date:** 17 December 2026. **State:** complete, waiting for approval. Phase 3 has not been started.

## 1. Result

People can log in, and administrators can manage accounts, roles and permissions. The server checks every request against the database. Parents can open only their own children, and drivers only their own profile.

| Check | Result |
|---|---|
| Scripts | 17 of 17 passed |
| Backend | 260 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 25 of 25 passed |
| Python service | 14 of 14 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 66 of 66 passed |
| Browser, Chennai | 66 of 66 passed |
| Known vulnerabilities (`npm audit`) | 0 |
| Load test from Phase 1 (health checks only) | No errors, 95% of answers within 2.1 ms |

The CI workflow has been updated but has never run, because nothing is pushed. Full output: [test results](test-results/phase-2.md).

## 2. Pending issues from Phase 1

| Issue | State |
|---|---|
| Unsigned Redis program | **Switched off and not started.** Source, version and checksum are in the [tool review](07-tool-review.md#redis-review). Your virus scan of `.tools\redis` is still needed |
| AI service sometimes closed at start | 20 further starts without a failure. What closed it in Phase 1 was never proven ([details](08-startup-investigation.md)) |
| Independence from your other programs | Your other project uses ports 4000 and 5173, so this one now uses 4100 and 5273. Both ran side by side. While this project still used port 4000, it received three login requests from your other project on 16 December (18:01:29, 18:01:51 and 18:02:13 UTC). It answered "not found" each time and stored nothing except the address and time. *Corrected in Phase 3: this report first said one request. Since Phase 3 the backend also refuses requests that come from other applications* |
| Baseline commit | `e84e594` |

## 3. Completed features

- **Login:** login, logout, renewal with token rotation, detection of copied tokens, expiry, login limits, password change.
- **Accounts:** registration by administrators, one-time links for activation and password reset, deactivation that ends all sessions at once, reactivation.
- **People:** staff, driver and parent profiles, links between parents and several children, student identity records (read only).
- **Permissions:** five standard roles, custom roles, duties granted to single staff members.
- **Audit log:** who did what, with filters, and a history for each account.
- **Web application:** login, password pages, account page, user management, roles, audit log, separate home pages for office, driver and parent, notification placeholder, no-access page, handling of ended sessions.
- **Real-time channel:** the same login check. Connections close when the session ends.
- **Commands:** `npm run seed` and `npm run create-admin`.

## 4. Details

| Topic | Where |
|---|---|
| Design, sequence diagrams, session life, security measures | [09 Login, users and permissions](09-authentication.md) |
| Roles and full permission matrix | [09, sections 2 and 3](09-authentication.md#3-permission-matrix) |
| All 33 addresses with their access rules | [09, section 9](09-authentication.md#9-addresses-of-the-api) |
| Collections and indexes | [03 Database design](03-database.md#people-and-access) |
| Which test covers which scenario | [Test plan](test-plan.md#phase-2-scenarios) |

**Collections in use:** `roles`, `users`, `sessions`, `parents`, `drivers`, `staff`, `students`, `auditLogs` and `rateLimits`, all only on the project's MongoDB on port 27018.

**Main new files:** `backend/src/{models,routes/endpoints.js,middleware/access.js}`, the services for login, access, users, roles, records and audit, `backend/src/validators/accountSchemas.js`, `frontend/src/{pages,components,stores}`, `scripts/{seed-demo,create-admin}.mjs`. The complete list is in the commit.

## 5. How to log in

1. Run `npm start`, then `npm run seed`.
2. Open <http://127.0.0.1:5273> and choose "Use simulated data".
3. Use one of these accounts with the password from the file `.env.demo`.

| Role | Email |
|---|---|
| Super Admin | `superadmin1@example.com` |
| Transport Admin | `admin1@example.com` |
| Transport Staff | `staff1@example.com` |
| Driver | `driver1@coimbatore.example.com` |
| Parent with two children | `parent1@coimbatore.example.com` |

The real database contains no accounts.

## 6. Security review

Besides the normal tests, 16 protections were removed from the code one at a time to see whether the tests notice, such as the check of a parent's children or the login limit. At first two removals went unnoticed, because a second protection covered the same case. Tests for both were added, and now all 16 are noticed.

The database was also stopped while the platform was running. Requests were refused with a clear message after 5 seconds, and work continued after it returned, without a new login.

This was a review by the developer of the code, not an independent security audit.

### Problems found and fixed

| Problem | Fix |
|---|---|
| A one-time link could have stayed on the screen when opening another person's page | Each person gets a fresh page |
| The Roles page could be scrolled sideways on phones and tablets | Fixed |
| The user list cut off email addresses on tablets | Other layout on tablets |
| The account button had a spoken name that did not match its text | Fixed |

## 7. Screens

| | |
|---|---|
| ![Login](screenshots/phase-2/login-desktop.png) Login | ![Home page of an administrator](screenshots/phase-2/admin-home-desktop.png) Home page, Super Admin |
| ![User list](screenshots/phase-2/users-desktop.png) Users | ![One user](screenshots/phase-2/user-desktop.png) One user |
| ![Roles](screenshots/phase-2/roles-desktop.png) Roles | ![Audit log](screenshots/phase-2/audit-desktop.png) Audit log |
| ![Home page of a parent on a phone](screenshots/phase-2/parent-home-mobile.png) Parent, phone | ![Home page of a driver on a phone](screenshots/phase-2/driver-home-mobile.png) Driver, phone |

More are in [screenshots/phase-2](screenshots/phase-2/).

## 8. Limits and open points

- Redis has not been tested since it was switched off. Its test is skipped, not passed.
- There is no "forgot password" email and no second login step. All known limits are in [09, section 10](09-authentication.md#10-known-limits).
- Login was not load tested. 30 simultaneous logins work, but with the fast password setting of the tests.
- Browser tests ran only in Chrome.
- Duties for later phases can be granted to staff already, but have no effect yet.
- The simulated data holds the accounts of both cities, because Chennai was tested too.

## 9. Decisions made without asking

They are listed with reasons in [06, section 5](06-decisions.md#5-decisions-made-during-phase-2). These deserve a look:

1. Sessions end after 12 hours without use and after 7 days at the latest.
2. Transport Admins cannot manage other administrators.
3. A person who is both staff and parent needs two accounts.
4. The backend creates missing collections, indexes and standard roles when it starts.

## 10. Plan for Phase 3: administration portal

| Part | Content |
|---|---|
| Fleet | Buses, capacity, documents with expiry dates, maintenance |
| Drivers | Profile, licence, availability |
| Students | Create, change, link to parents and stops, CSV import with a check before saving |
| Places | School and stops on the map. They replace the generated map preview |
| Dashboard | Figures for fleet and students, warnings for expiring documents |

Done when 20 buses and 1,000 students can be managed in the browser.
