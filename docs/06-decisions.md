# 06 Decisions

**Updated:** 18 December 2026, Phase 7

## 1. The nine mentor decisions

"Default" is what the project uses until someone decides otherwise. All defaults can be changed later; the last column shows when a change starts to cost rework.

| # | Question | Default | Status | Who decides | Needed before |
|---|---|---|---|---|---|
| M1 | What is the "naive baseline" for route optimisation? | The sweep method from every starting stop in both directions, full capacity, nearest next stop, same limits and distances as the optimiser ([04, section 2.4](04-ai-integration-contract.md#24-baselines)) | **Approved on 19 December 2026** as proposed, version `naive 1.0.0`, before any evaluation run. Not changed after the results | Mentor | Phase 8 |
| M2 | What is the shared ETA baseline? | Remaining road distance ÷ expected speed by time of day, plus planned stop time ([04, section 3.1](04-ai-integration-contract.md#31-shared-baseline)) | **Approved** on 18 December 2026, as proposed in 04, section 3.1. Version 1.0.0 is implemented in Node.js and Python | – | – |
| M3 | When does a parent lose live tracking? | When their child is dropped off or marked absent, or when the trip ends, whichever comes first | **Approved** on 16 December: at the child's drop-off, and never beyond the active trip. "Marked absent" is an addition in the same spirit | – | – |
| M4 | What can a parent see on the map? | The bus, their own stop and the number of stops before it. Other stops are hidden | **Approved** on 18 December 2026, with additional safeguards | – | – |
| M5 | How is simulated data kept separate? | In its own database, `bell_sim`, on the same MongoDB server. Each login belongs to one of the two databases | Technical default, in use and tested since Phase 2 | – | – |
| M6 | May a model trained on simulated data serve real trips? | No. Real trips use the baseline until an administrator enables a model | **Approval needed.** Affects what parents are told | Business or mentor | Phase 9 |
| M7 | How long is data kept? | GPS and ETA history 90 days; notifications and location access logs 180 days; audit logs 1 year | **Approval needed.** May have legal requirements | Business | Any use with real families |
| M8 | How many schools? | One. Records keep a school reference, so more can be added | Technical default | – | Phase 3 |
| M9 | Which optional features are included? | Web Push and email: yes. QR attendance and Docker: only if time allows | **Approval needed.** Affects scope | Mentor | Phase 12 |

M1 was approved on 19 December 2026. M8: Phase 3 works with one school or several, without separate tenants.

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
| Login attempts are counted in MongoDB, not Redis | Redis is a short-lived cache only; login limits must survive a cache restart |
| Collections, indexes and the five standard roles are created when the backend starts | Only missing things are added, in the project's own database. Existing records are not changed, except that Super Admin always receives every permission |
| Ports 4100 and 5273 | Another project on this computer uses 4000 and 5173 |
| Redis is an optional cache, enabled locally with signed Memurai Developer Edition | The platform works without it; the Developer licence is for local development and demonstrations only (10-day automatic shutdown, no production use) |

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

## 8. Decisions made during Phase 5

These were made without asking. All can be changed.

| Decision | Reason |
|---|---|
| Points of a trip are kept inside the trip, not in a `tripStops` collection | Always read with the trip; a change must be checked against the other points in one write |
| Trips are made when somebody looks at a day, for today and up to 7 days ahead. No nightly job | Nothing to schedule or to miss. The database makes each trip once |
| A trip that has not started follows route changes; one that has started never does | The approval asks that running trips are not affected; planned ones should show the current plan |
| "Ready" is the driver confirming the bus, which also checks that the phone may share its position | A refused location is noticed while the bus still stands |
| A trip can be made ready and started from 60 minutes before its planned start, on its own day only (setting) | Early enough for the depot, not a day early by mistake |
| The office cannot start a trip in the driver's place | Positions must come from the bus. The office can end, interrupt and cancel |
| The office may complete an interrupted trip, with a reason | After a breakdown the children may have reached school another way. The Phase 1 diagram had only "cancel" |
| A delay is a condition, not a status | The approval allows it; a late trip is still in progress |
| Correcting a trip that is over needs the right to approve routes | The same level as other overrides of Phase 4 |
| Positions are identified by an ID made on the phone, not by the phone's time | The approval asks for unique event IDs; two positions may share a second |
| Stops are also recorded from GPS: arrival after two positions inside the area, departure after leaving it, "passed" when the bus is beyond a stop on its route | Fewer taps while driving. The driver's buttons still work, and the first record stays |
| Live updates come from MongoDB change streams | Several backend servers stay in step without Redis or another database |
| Estimates use the road network for the way to the next point when the bus is off the route or before the first point; without it there is no estimate | A straight line would give a precise-looking but wrong time |
| Estimates are marked as older from 1 minute and left out after 5 minutes without a new position | An old estimate would look precise while saying nothing |
| The phone keeps at most 2,000 positions while offline, dropping the oldest, and forgets them on logout | Limits the space used; nothing of one driver stays for the next person |
| Reports are hidden while the bus moves faster than about 15 km/h | Avoids typing while driving; "Arrived" stays available |
| A bus on the road cannot be sent to the workshop or switched off | The trip has to be interrupted or ended first |
| Positions up to about 5 km outside the city's area are accepted | Roads of approved routes leave the area in places |
| Parents are refused live tracking until Phase 6 | The approval puts parent tracking in Phase 6 |
| Location access logs are kept 180 days, GPS history 90 days | The defaults of decision M7 |
| The drive between two trips is counted with the usual 25 % buffer and the 10-minute turnaround | Same assumptions as the timetables |
| The existing demonstration routes whose second trips now conflict were not changed | Published versions must not be changed, and you asked that data is not corrected directly. They show the conflict; the generator was corrected for new installations |
| `socket.io-client` is a dependency of the frontend | It was already installed for the backend tests, at the same version. No new download |

## 9. Decisions made during Phase 6

These were made without asking. All can be changed.

| Decision | Reason |
|---|---|
| Six new versions resolved all 12 route conflicts | A conflict lies between two trips. Only the second trip of each pair was moved, by 5 to 15 minutes, so as few families as possible get another time |
| The new route versions apply from 19 December | A version cannot start in the past, and today's trips had begun |
| In the morning, tracking ends with the arrival at school. In the evening, with the recorded departure from the child's stop | The place where the child gets off decides |
| If the bus passed or skipped the child's stop, it stays visible | The child may still be on board. Hiding the bus then would be the wrong moment |
| Before the pickup, the estimate is for the own stop. Afterwards for the school | That is what a parent waits for |
| Parents see the driver's name, but no phone number | Calls during a trip would distract. The office can be reached |
| Reasons for a cancellation, delay or interruption are not shown | They are free text and can name people |
| "Approaching" is at most 5 minutes with no stop in between. "On time" is up to 5 minutes late (setting) | Easy to understand; the same limit as planned for delay messages |
| The history shows trips on which the child had a seat | Attendance does not exist yet, and the page says so |
| Refused access is recorded and answered like an unknown child. Ten refusals close the connection | Nobody can find out which children exist |
| One demonstration family for each city, linked to existing simulated students | No family had children on different buses |
| All GPS settings of Phase 5 can now be changed on the Settings page | They existed only in the programming interface |

## 10. Decisions made during Phase 7

You approved this phase with "start phase 7", without further conditions. These were made without asking. All can be changed.

| Decision | Reason |
|---|---|
| Each simulated trip has its own clock, and every time rule asks the trip | Positions at 10 times speed would otherwise be refused as being in the future, and old ones shown as current. Real trips have no clock |
| A live run starts five minutes before its first trip, whatever the time of day | A morning run can be shown in the evening |
| Live runs use today's trips of the simulated data, and leave them completed | They are real trips of the simulation, seen by the office and by parents |
| One live run at a time | Two runs could pick the same buses. The database allows one |
| The simulator acts in the drivers' names, without their login | The same services and checks as the phone. The audit log marks the request as `simulation-<run>` |
| A refusal with real data answers `SIMULATION_ONLY` (409), not 403 | The role may run the simulator; only the data is wrong |
| Datasets are written to files, not into MongoDB | The approval of Phase 1 said so; they are large and made again at will |
| The default dataset uses both cities, 4 weeks from 5 October 2026, seed 42 | One city has fewer than 150 pickup locations. A fixed date makes the same dataset on every computer |
| Datasets contain the true place as well as what the phone reported | To judge the data. A model may only use what the phone reports, and the description says so |
| The dataset uses the route files of the demonstration data | Without the database, the same on every computer. Later changes in the application are not in it |
| All traffic, weather and fault numbers are my assumptions | There are no measurements. They are in one versioned file and in every dataset |
| A Python loader refuses files whose checksums do not fit | Phase 9 cannot train on changed data by mistake |

## 11. Decisions made during Phase 8

Made without an explicit approval; each can be changed.

| Decision | Reason |
|---|---|
| Running an optimisation needs `allocations.manage`; approving or rejecting needs `routes.approve` as well. No new permission | The same rights as preparing and publishing routes by hand. A new permission would change the roles stored in the database |
| One optimisation at a time per city, by a unique index | The solver uses a whole processor core for the time limit; two runs would slow each other and could plan the same buses |
| A run is a vehicle per published route trip plus each ready spare bus with a driver | One bus can make two trips; a route's second trip must fit between the first and the turnaround |
| Students seated on the chosen buses always take part; students without a seat take part when chosen | A plan must never leave a seated student behind; approval refuses it (`SEATS_WOULD_BE_LOST`) |
| Approval starts tomorrow at the earliest, at most 60 days ahead | Trips of today, and trips under way, are never changed |
| A changed input marks the proposal out of date, and nothing is changed | The fingerprint covers buses, capacities, drivers, route versions, stops and seats of the run |
| A route the proposal does not need stops the day before; a spare bus gets a new route named after the bus | The approval applies the whole proposal. Stopping a route with other seats on it is refused |
| Fuel at an assumed 5 km per litre, shown as an estimate only | There are no fuel measurements. Not used for any claim |
| Percentages against the routes in force only when they carry the same students | Otherwise the numbers compare unlike plans |
| The optimiser does not try to keep students on their present bus | Not in the specification. The explanation says how many change bus |
| Road shapes for the maps from OSRM; a route OSRM cannot draw is drawn as dotted straight lines and labelled so | Straight lines are never presented as roads |
| A proposed route is timed again as publishing will time it; over the limit, the proposal cannot be approved | Otherwise an approval would be refused in the middle by the publishing checks. The two measurements differ in turning at stops (see the report) |
| The longest route of a run may not exceed the limit of the settings | Publishing applies that limit; a longer one was silently cut before |
| Diagnostics with other settings (120 s, more buses, a lower bound) are reported apart from the registered evaluation | They explain results; they do not change the criterion |

## 12. Decisions made during Phase 8.1

The routing rule was decided by the reviewer on 19 December 2026: a bus does not turn round at a stop (the rule of Phase 4 publishing), and the baseline, the optimiser, OSRM and publishing are aligned to it. The rest was made without an explicit approval; each can be changed.

| Decision | Reason |
|---|---|
| Each stop is one matrix node per direction a bus can pass it on its road (contract 1.2); a route takes exactly one of them | OSRM's route for publishing passes a stop and drives on. A matrix of pairs measured on their own (1.1) lets a bus turn at every stop |
| The road direction at a stop is the bearing OSRM gives where a bus leaves it for the school; the opposite direction is kept only where OSRM places it within 3 m of the same point | On a one-way or divided road the opposite direction lands on another road, which is not the stop |
| For a stop order, the measure takes the quickest directions (ties: shortest) | This is what OSRM's route chooses; checked against it on every route of the evaluation |
| Each vehicle carries the buffer of its own route (`trafficFactor`) | Publishing applies the route's own buffer, not the default |
| The baseline reads a stop with two directions as its nearer direction; its rules and version (`naive 1.0.0`) are unchanged | The approved rules say "road distance"; this is how that reads with two nodes. With one node per stop the result is identical (tested). To be confirmed by the reviewer |
| A stop with two directions has a very large penalty for being left out instead of a hard rule; a plan that still leaves somebody out is not a solution | With the hard rule OR-Tools found no first plan for 150 stops and 5 buses even in 300 s; with the penalty it did in 30 s. Found by the diagnostics; the first run with the hard rule is kept and reported |
| Optimiser version `bell-cvrp 1.1.0` | The model changed (directions, own buffers, penalty) |
| Requests of schema 1.0 and 1.1 are still answered as in Phase 8 | The original evaluation can be repeated; it is reported apart |
| A proposal is approvable only if every route has a road shape and is within the limit by the publishing calculation; the difference from the optimiser's measure is kept per route | OSRM chooses directions by its own routing weight, which can differ by a few seconds from the quickest choice |
| Browser tests answer map tile requests with a local blank tile (`E2E_MAP_TILES=online` loads the real ones) | Tile downloads from openstreetmap.org failed tests when the internet was slow |
| Test helpers no longer put trips at 03:00 at the earliest | Between midnight and about 02:00 the trips were then too early to start, and several routes of one bus landed on the same time |

### Decided by the reviewer on 20 December 2026

| Decision | Consequence |
|---|---|
| Option B: the routing corrections approved; the baseline's reading of a stop with two directions (its nearer direction) accepted; the revised evaluation method approved with six classes | Registered in [revised-method.json](../ai-ml/evaluation/revised-method.json) (file version 1) before the revised run; the original criterion of [scenarios.json](../ai-ml/evaluation/scenarios.json) stays registered and is reported unchanged |
| One final, time-limited investigation of Chennai's five-bus scenarios | Configurations I1 to I7 registered and run ([investigation](../ai-ml/evaluation/investigation/README.md)); no plan found and none proven impossible |
| **Coimbatore is the only demonstration city** from now on: development, simulation, AI/ML training and testing | Chennai optimisation experiments stopped. Chennai data (`data/demo/chennai`, its OSRM files) and every Chennai result are kept, nothing deleted. The installation still supports both cities (`CITY`); only the demonstration and the tests use Coimbatore |
| The scope change does not alter earlier results | [revised-method-v2.json](../ai-ml/evaluation/revised-method-v2.json) (file version 2) judges Coimbatore only; file version 1 (both cities, with the Chennai run made before the change) and the original criterion keep their own verdicts, all reported side by side |
