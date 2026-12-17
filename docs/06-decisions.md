# 06 Decisions

**Updated:** 17 December 2026, Phase 4

## 1. The nine mentor decisions

"Default" is what the project uses until someone decides otherwise. All defaults can be changed later; the last column shows when a change starts to cost rework.

| # | Question | Default | Status | Who decides | Needed before |
|---|---|---|---|---|---|
| M1 | What is the "naive baseline" for route optimisation? | Group stops by direction around the school until each bus is full, then always drive to the nearest next stop. Same limits and distances as the optimiser ([04, section 2.4](04-ai-integration-contract.md#24-baselines)) | **Approval needed.** Agreed on 16 December: it must be documented before evaluation. The definition itself is still open | Mentor | Phase 8 |
| M2 | What is the shared ETA baseline? | Remaining road distance ÷ expected speed by time of day, plus planned stop time ([04, section 3.1](04-ai-integration-contract.md#31-shared-baseline)) | **Approval needed.** Same as M1 | Mentor | Phase 5 |
| M3 | When does a parent lose live tracking? | When their child is dropped off or marked absent, or when the trip ends, whichever comes first | **Approved** on 16 December: at the child's drop-off, and never beyond the active trip. "Marked absent" is an addition in the same spirit | – | – |
| M4 | What can a parent see on the map? | The bus, their own stop and the number of stops before it. Other stops are hidden | **Approval needed.** Privacy choice | Business or mentor | Phase 6 |
| M5 | How is simulated data kept separate? | In its own database, `bell_sim`, on the same MongoDB server. Each login belongs to one of the two databases | Technical default, in use and tested since Phase 2 | – | – |
| M6 | May a model trained on simulated data serve real trips? | No. Real trips use the baseline until an administrator enables a model | **Approval needed.** Affects what parents are told | Business or mentor | Phase 9 |
| M7 | How long is data kept? | GPS and ETA history 90 days; notifications and location access logs 180 days; audit logs 1 year | **Approval needed.** May have legal requirements | Business | Any use with real families |
| M8 | How many schools? | One. Records keep a school reference, so more can be added | Technical default | – | Phase 3 |
| M9 | Which optional features are included? | Web Push and email: yes. QR attendance and Docker: only if time allows | **Approval needed.** Affects scope | Mentor | Phase 12 |

None of the open decisions blocks Phase 5 except M2, the shared ETA baseline. A precise proposal is in [04, section 3.1](04-ai-integration-contract.md#31-shared-baseline). M8: Phase 3 works with one school or several, without separate tenants.

## 2. Principles approved on 16 December 2026

- AI-generated routes are proposals until an administrator approves them.
- The route and ETA baselines are defined and documented before any evaluation.
- Training and test data are separated by complete trips. The plan goes further and separates them by whole days, so trips that shared the same traffic and weather are never split between the two.
- AI accuracy is reported as measured, whether or not it meets the target.
- The standard ETA calculation continues whenever the AI service is unavailable.

## 3. Demonstration city

**Decided on 17 December 2026:** Coimbatore is the primary city and Chennai the secondary one. Both are tested. The city is the setting `CITY` in `.env`, and no code depends on a particular city.

## 4. Decisions made during Phase 1

| Decision | Reason |
|---|---|
| Use the installed `mongod.exe` program with separate data, settings, port and login | Avoids a second copy of about 600 MB. The existing service, its settings and its data are not read or changed. `MONGOD_PATH` can point to another copy |
| Require a login for MongoDB and Redis, even locally | Other programs on the computer cannot read the data. The application's login works only for the project's databases |
| Keep the database administrator's password in a separate file, `.env.admin` | The application never receives it |
| Refuse MongoDB port 27017 outside production | Protects the existing databases even if a setting is wrong |
| Block packages from running their own install scripts | Reduces the risk from a compromised package. It also blocked a usage-tracking script that comes with Swagger UI |
| Refuse all real-time connections until login exists | Live data cannot be exposed by accident before Phase 2 |
| Add each package in the phase that first uses it | Keeps the project small. All approved packages were checked for compatibility now. bcrypt and jsonwebtoken are already installed for Phase 2 |
| Use the installed Chrome for browser tests | Avoids downloading a browser outside the project folder |
| Serve the map preview from generated files | A temporary, development-only route. Phase 3 replaces it with stops from the database |

## 5. Decisions made during Phase 2

These were made without asking, because the project needed an answer. All can be changed.

| Decision | Reason |
|---|---|
| New people get a one-time link instead of a first password | Nobody but the person ever knows the password |
| Passwords need 12 characters, with no rule about symbols | Length protects more than symbols, which lead to predictable patterns |
| Sessions end after 12 hours without use and after 7 days at the latest | Balance for a school office. Parents may want longer once the mobile app exists |
| Transport Admins manage staff, drivers and parents, but not other administrators | Follows the approved permission table |
| Transport Staff see almost nothing until duties are granted | Same table: "if granted" |
| Parent, driver and office accounts cannot be turned into each other | Keeps histories clean and prevents a parent from keeping old office rights, or the reverse |
| A refused child or driver record looks like a missing one | Nobody can test which records exist |
| Login attempts are counted in MongoDB, not Redis | Redis is switched off, and it is meant as a cache only |
| Collections, indexes and the five standard roles are created when the backend starts | Only missing things are added, in the project's own database. Existing records are not changed, except that Super Admin always receives every permission |
| Ports 4100 and 5273 | Another project on this computer uses 4000 and 5173 |
| Redis is optional and off | It must not run before its virus scan |

Approved on 17 December with the start of Phase 3: the session times, the limits of Transport Admins, separate staff and parent accounts, automatic preparation of the development and simulation databases only, and the ports.

## 6. Decisions made during Phase 3

These were made without asking. All can be changed.

| Decision | Reason |
|---|---|
| A production server never prepares its database. It refuses to work and says what is missing until somebody runs `npm run prepare-database -- --apply` | Follows the approval of Phase 3 |
| No new permissions. Schools and settings can be changed by Super Admins only; Transport Admins can see them | Follows the approved permission table, and existing roles stay as they are |
| "Assigned" is an available bus with a driver, not a separate stored status | The two can never contradict each other |
| A bus under maintenance follows its maintenance record. It cannot be set by hand | Same reason |
| A driver always has a login account, and is deactivated through that account | One switch ends the login and frees the bus together |
| People with the duty "buses and drivers" may correct a driver's name and phone number, but not the email address or account | Otherwise every phone number would need a Transport Admin |
| Linking a child to a guardian needs the right to manage accounts, also in an import | A link gives a person access to a child's data |
| An import only adds students. It never changes existing ones | "Never silently overwrite" |
| Import files link only parent accounts that exist already | New accounts need a one-time link for each person, which a file cannot hand over safely |
| Coordinates in an import choose the closest existing location within 500 m in a straight line | Prevents hundreds of nearly equal locations |
| Every export of a list is written to the audit log | A list can contain personal data |
| Warning times: licences 60 days, other documents 30, maintenance 7. Locations closer than 100 m count as possible duplicates | Can be changed under Settings |
| Pages are downloaded when they are opened | Parents do not wait for the maps and charts of the office |

## 7. Decisions made during Phase 4

These were made without asking. All can be changed.

| Decision | Reason |
|---|---|
| A seat belongs to a route, not directly to a bus | One bus can make several trips, and each has all its seats |
| Students can get seats only on published routes that stop at their location | Otherwise a child could have a seat on a bus that never comes |
| No new permissions. Staff with the duty "seats" prepare routes, administrators approve them | Follows the approved permission table. Existing roles stay as they are |
| A break keeps the seat reserved | A child who was ill must not lose the bus. To free the seat, cancel it from a day on |
| Free seats are kept for waiting students, also against direct allocation | First come, first served would mean little otherwise. An administrator can pass over them with a reason |
| Two trips of a bus or driver need 10 minutes in between, a route takes at most 90 minutes | Starting values under Settings. 90 minutes comes from the contract for the optimiser |
| 25% extra driving time for traffic | The road network knows none. Same factor as in the contract for the optimiser |
| An approved route stays published if its bus breaks down later. The problem is shown, and no new seats are given | Taking it off automatically would leave children without a plan |
| "Seat available" and "expired" are worked out when reading, not stored | They can never be out of date |
| No separate collections for timetables and allocation history | See [11, section 1](11-seats-and-routes.md#1-the-main-idea) |
| Demonstration routes are added only to a school that has no route yet | Afterwards they could overfill a bus that somebody has changed |
