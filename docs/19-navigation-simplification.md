# Navigation simplification by role

This change simplifies the web application's navigation without changing any route address, permission or
server rule. The sidebar now shows modules (one clear job each), and the related pages that already existed
are tabs inside their module. Direct links, the browser's back and forward buttons and bookmarks continue to
work.

## Roles and permissions in the system

The roles below are the ones defined in `backend/src/config/permissions.js`. No role or permission was added
or changed.

| Role              | Portal  | Permissions used by the navigation                                                                                                                                                                                               |
| ----------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Super Admin       | `admin` | Every permission except `own.*`                                                                                                                                                                                                  |
| Transport Admin   | `admin` | Transport operations, `users.read`, `users.manage`, `roles.read`, `system.read`, `routes.approve`, `tracking.view_all`, `simulator.manage`, `reports.read`, `privacy.decide`                                      |
| Transport Staff   | `admin` | `system.read`, plus the individual duties granted to that account (`students.*`, `drivers.read`, `fleet.manage`, `allocations.manage`, `trips.manage`, `users.read`, `tracking.view_all`, `reports.read`)                         |
| Driver            | `driver`| `own.trips`                                                                                                                                                                                                                      |
| Parent            | `parent`| `own.children`                                                                                                                                                                                                                   |
| Student           | `student`| `own.transport`                                                                                                                                                                                                                 |

The server checks every API request and real-time subscription again. Hiding or grouping a page in the
browser only simplifies the interface; it does not grant or remove access.

## Before

### Super Admin, Transport Admin and Transport Staff (office portal)

The sidebar showed up to 29 separate links, grouped under five headings:

- **Transport:** Dashboard, School Management, Fleet Management, Driver Management, Student Management,
  Parent Management, Pickup & Drop-off Locations, Maintenance
- **Seats and routes:** Seat Allocation, Waiting List, Route Management, Route Builder, AI Route Optimisation,
  Transport Schedules, Route Version History
- **Trips and tracking:** Live Tracking, Trips, Simulator (only in simulation mode), Attendance, Parent Concerns,
  Analytics
- **Administration:** User Management, Roles & Permissions, Audit Logs, Settings, Deletion Requests,
  AI Performance, System Status
- **Account:** My Account (also available from the profile menu)

Transport Admin saw the same list (some pages were read-only). Transport Staff saw only the individual pages
allowed by their grants, still spread across the same headings.

### Driver

- Home, My Account

### Parent

- Home, Live Tracking, My Children, Transport Schedule, Transport History, Records and Privacy, Concerns,
  Profile, Settings
- Mobile quick menu: Home, Live, Children, Schedule, History

## After

### Super Admin and Transport Admin (12 modules)

| Module            | Address        | Tabs inside the module                                                                                  |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| Dashboard         | `#/`           | —                                                                                                       |
| Schools           | `#/schools`    | —                                                                                                       |
| Fleet             | `#/buses`      | Buses, Maintenance                                                                                      |
| People            | `#/students`   | Students, Drivers, Parents                                                                              |
| Routes & Stops    | `#/routes`     | Routes, Stops, Route Builder, AI Optimisation, Versions                                                 |
| Seat Management   | `#/seats`      | Seat Allocation, Waiting List                                                                           |
| Trips & Schedules | `#/trips`      | Trips, Schedules, Attendance, Simulator (only with `simulator.manage` in simulation mode)                |
| Live Tracking     | `#/live`       | —                                                                                                       |
| Parent Concerns   | `#/concerns`   | —                                                                                                       |
| Reports & Analytics | `#/analytics`| Analytics                                                                                               |
| Administration    | `#/users`      | Users, Roles & Permissions, Audit Logs, Deletion Requests                                               |
| Settings          | `#/settings`   | Settings, System Status, AI Performance                                                                 |

My Account was removed from the sidebar and stays in the profile dropdown at the top right, together with
Log out. The Dashboard also shows role-aware quick actions (for example Add student, Add bus, New route,
Trips, Live map and Parent concerns) only for duties the user actually has.

### Transport Staff

The same 12-module layout is used, but every module and tab is filtered by the account's effective
permissions (role permissions plus grants):

- With only `system.read`: Dashboard, Schools, Settings (Settings, System Status, AI Performance).
- With `students.read` and `users.read` (for example `staff3@example.com`): Dashboard, Schools, People
  (Students, Parents), Routes & Stops (Routes, Stops, Versions), Seat Management (Seat Allocation, Waiting
  List), Trips & Schedules (Schedules, Attendance), Parent Concerns, Administration (Users), Settings
  (Settings, System Status, AI Performance).
- Fleet, Live Tracking, Reports & Analytics, Simulator and other restricted tabs appear only when the
  relevant permission is granted.

### Driver

- Sidebar: **My trips** (`#/`) only. My account remains in the profile dropdown.
- The trip screen keeps its large, mobile-first controls and now has a **Back to my trips** link at the top.
- No office module is shown; typed office addresses still show "No access".

### Parent

| Module        | Address        | Tabs inside the module                                      |
| ------------- | -------------- | ----------------------------------------------------------- |
| Home          | `#/`           | —                                                           |
| Live Tracking | `#/track`      | —                                                           |
| My Children   | `#/children`   | Children, Schedule, History, Records & Privacy              |
| Concerns      | `#/my-concerns`| —                                                           |
| Settings      | `#/preferences`| —                                                           |

Profile (`#/account`) moved out of the sidebar and is reached from the profile dropdown. The mobile quick
menu keeps the five most-used parent actions: Home, Live, Children, Schedule and History.

## Preserved behaviour

- Every existing route path in `frontend/src/routes.js` is unchanged, including detail, create, import,
  compare, card and print pages.
- The same permission checks guard every page. Nested pages (for example `#/buses/:id`,
  `#/students/new`, `#/routes/:id/compare`, `#/route-builder/:id`, `#/trips/:id` and `#/drive/:id`) highlight
  their parent module and tab.
- Module tabs are ordinary links with their own history entries, so browser back and forward work.
- Simulator remains restricted to `simulator.manage` and to the simulation environment.
- Backend permissions, API access rules and AI/ML code were not changed.

## Verification

All checks below ran against the local stack with `MONGODB_TARGET=local`; MongoDB Atlas was not contacted and
no deployment or push was performed.

| Check                                      | Result                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `npm run lint` (ESLint and Prettier)       | Passed                                                                 |
| `npm run test:scripts`                     | 35 passed (9 suites)                                                   |
| Frontend unit tests (`npm test -w frontend`)| 69 passed (11 files, including module, quick-menu and route-guard tests) |
| Backend tests (`npm run test:backend`)     | 1,447 passed (40 files, including API/permission matrix regression tests) |
| Full browser suite (`npx playwright test`) | 198 tests across mobile, tablet and desktop: 192 passed (175 + 17 rate-limited re-run with `--workers=1`), 6 skipped, 0 failed |
| Role screenshots                           | Captured locally in conversation artifacts and verified visually       |

The browser suite covered:

- Each role's home page, sidebar modules and module tabs: Super Admin, Transport Admin, Transport Staff (with
  grants), Driver and Parent.
- Restricted pages and APIs for staff, drivers and parents, plus Simulator and AI Optimisation permission checks.
- Deep links and nested pages keeping their module/tab highlighted, browser Back after changing tabs, keyboard
  navigation and the account menu.
- Mobile quick menu for parents, mobile-first driver trip flow, and the same workflows on tablet and desktop.
- Dashboard quick actions for Super Admin/Transport Admin and the limited Transport Staff view.

Screenshots for each role at desktop (1440×900), tablet (820×1180) and mobile (390×844):

- `super-admin-{desktop,tablet,mobile}.png`
- `transport-admin-{desktop,tablet,mobile}.png`
- `transport-staff-{desktop,tablet,mobile}.png`
- `driver-{desktop,tablet,mobile}.png`
- `parent-{desktop,tablet,mobile}.png`
- `super-admin-people-tabs-desktop.png`, `super-admin-trips-tabs-desktop.png`,
  `parent-children-tabs-desktop.png`

### Student (4 items — duplicate `My Account` removed)

- Sidebar & mobile quick menu: **Home** (`#/`), **Live** (`#/my-bus`), **Schedule** (`#/my-schedule`), **Attendance** (`#/my-attendance`).
- **My account** (`#/account`) and **Log out** stay in the top-right profile dropdown, consistent with all other portals.

### Header controls

- **City selector:** Shown in the header for `admin` portal users only (**Coimbatore** default, **Chennai**). Hidden for drivers, parents, and students.
- **Notification bell badge:** Capped visibly at `99+` with WCAG-matching `aria-label` (`Notifications, 99+ (N) not read`) to prevent badge overflow while passing automated accessibility checks.
