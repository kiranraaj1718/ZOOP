# 11 Seats and routes

**Phase 4, 17 December 2026.** How seats are given, how routes are planned and approved, and why a bus cannot be overfilled.

## 1. The main idea

A student gets a seat on a **route**, and the route says which bus drives it. One bus can make several trips in a morning as long as they do not overlap, and each trip has all its seats. So seats are counted for each route and day, not for each bus.

```mermaid
erDiagram
  routes ||--o{ routeVersions : "has versions"
  routes ||--o{ seatAllocations : "gives seats"
  students ||--o{ seatAllocations : "morning, evening"
  students ||--o{ waitingList : "waits"
  buses ||--o{ routes : "drives, in periods"
  drivers ||--o{ routes : "drives, in periods"
  stops }o--o{ routeVersions : "in order"
  stops ||--o{ seatAllocations : "gets on or off"
```

| Collection | One record is |
|---|---|
| `routes` | A route with its status and its **periods**: which version is in force from when to when |
| `routeVersions` | One version: bus, driver, locations in order, timetable, road distances. Never changed after approval |
| `seatAllocations` | One seat of one student in one direction, with first and last day and its history |
| `waitingList` | One request, with its history |

The expected collections `routeSchedules` and `allocationHistory` were not needed. A timetable belongs to a version and must be as unchangeable as the version. The history belongs to the seat and is always read with it.

## 2. Seats

### Why a bus cannot be overfilled

```mermaid
sequenceDiagram
  participant A as Request 1
  participant M as MongoDB
  participant B as Request 2
  A->>M: Begin, lock student, route and bus
  B->>M: Begin, lock the same route
  M-->>B: Conflict, start again
  A->>M: Count seats on every day, add seat, write new load
  A->>M: Commit
  B->>M: Begin again, now sees the new seat
  M-->>B: No free seat
```

| Safeguard | Protects against |
|---|---|
| Locks on student, route and bus at the start of each transaction | Two requests that count the same free seat, also from two servers |
| Rule of the database: seats in use may not exceed the capacity | A mistake in the program |
| Unique index: one open seat for each student and direction | Double submission |
| One transaction for seats, student record, waiting list and audit log | Half-finished changes |

A change of capacity, a new route version and a seat all lock the same bus, so they cannot pass each other.

### Days

Every seat has a first day and perhaps a last day. Free seats are counted for every day of the wished period, because a bus can be full in January and free in February, or be replaced by a smaller one. "Current", "begins later", "break" and "ended" follow from the dates. Nothing has to run at midnight.

| Action | Effect |
|---|---|
| Give seats | One or many students, morning and evening. All or nothing, unless "each on its own" is chosen |
| Change | The old seat ends on the day before. Only on request, never by accident |
| Cancel | From a day on. The record stays |
| Break | The student does not travel, but **keeps the seat** |

### Refusals

| Code | Meaning |
|---|---|
| `NO_SEATS` | Full on at least one day of the period |
| `WAITING_FIRST` | Free seats are needed for students who asked earlier |
| `ALREADY_ALLOCATED` | The student has a seat in this direction |
| `BUS_UNAVAILABLE` | Workshop, inactive, expired document, or no driver who may drive |
| `STOP_NOT_ON_ROUTE`, `ROUTE_NOT_IN_FORCE`, `ROUTE_ENDS`, `OTHER_SCHOOL` | Route and student do not fit |

The other way round, a student record, location or bus cannot be changed so that a seat loses its basis. Nobody is ever removed from a bus silently.

### Suggestions

They follow rules that can be explained, not a model:

1. Routes with free seats come first.
2. Then routes that already stop at the student's location.
3. Then the smallest extra distance by road if the bus stopped there as well.
4. Then routes with more students from the same location.

Only usable buses and drivers are considered. Another location is offered only within 2 km by road. A person always decides. For many students, "Propose seats" fills the fullest suitable bus first, serves waiting students first, and says why somebody gets no proposal.

## 3. Waiting list

The order is first come, first served, separately for each school and direction. "Seat available" is worked out when the list is read: with one free seat, only the first suitable request shows it. Nobody moves up without a decision.

Changing the order, or passing over waiting students, needs the right to approve routes and a reason. Both are in the audit log.

## 4. Routes

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Published: checked and approved
  Draft --> Archived
  Published --> Published: new version approved
  Published --> Inactive: no seats left on it
  Inactive --> Published: earlier version brought back and approved
  Inactive --> Archived
  Archived --> [*]
```

### Versions

- A published version is never changed or deleted. The program refuses it in one central place.
- A change starts a new draft with a reason. At most one draft exists for each route.
- Approval puts the new version in force on its first day. The old one ends on the day before and stays in the history.
- Bringing back an old version copies it into a new draft, which has to be approved.
- Trips from Phase 5 on will name the version they follow.

### Check before approval

| Topic | Refused if |
|---|---|
| Bus and driver | Missing, not usable on the first day, of another school, or already on another trip at that time |
| Locations | None, inactive, not used in this direction, of another school or city |
| Roads | Not calculated, or a location or time has changed since |
| Time | Longer than the limit, arrival after or departure before the times of the school, not within one day |
| Days | None, or days on which the school is closed |
| Seats | More students than seats, or students whose location is missing on the new version |

Whoever approves sends back a fingerprint of everything that was checked. If anything has changed in the meantime, approval is refused and the check has to be repeated.

### Distances and times

| Figure | Comes from |
|---|---|
| Distance, driving time, line on the map | Road routing service (OSRM), never a straight line |
| Extra time for traffic | Percentage of the driving time, 25% unless changed |
| Stay at a location | Seconds for each location, 45 unless changed |
| Times at locations | Morning: counted back from the arrival at school. Evening: counted from the departure |

These are estimates without live traffic, and the pages say so. If road routing is down, saved figures stay, drafts can be saved, and nothing can be approved without a calculation.

Two trips of the same bus or driver need 10 minutes in between. The way from the school to the first location of the next trip is not included in this.

## 5. Who may do what

| Action | Right | Super Admin | Transport Admin | Staff | Driver, parent |
|---|---|---|---|---|---|
| See routes, seats, waiting list | `students.read` | Yes | Yes | If granted | No |
| Give and cancel seats, prepare drafts | `allocations.manage` | Yes | Yes | If granted | No |
| Approve, take out of service, change the waiting order | `routes.approve` | Yes | Yes | No | No |

Parents see bus, planned time and days of their own children on their home page. Drivers see their own routes without names.

## 6. Addresses of the API

| Method | Address | Right | Purpose |
|---|---|---|---|
| GET | `/routes` | `students.read` | Search routes |
| GET | `/routes/export` | `reports.read` and `students.read` | The filtered list as a CSV file |
| POST | `/routes` | `allocations.manage` | Create a route with an empty draft |
| GET | `/routes/stops` | `students.read` | Locations a route can serve, with the number of students |
| POST | `/routes/preview` | `allocations.manage` | Distances and times of a route that is being drawn. Nothing is saved |
| GET | `/routes/:id` | `students.read` | One route with the version in force, the draft and all versions |
| PATCH | `/routes/:id` | `allocations.manage` | Rename a route |
| POST | `/routes/:id/duplicate` | `allocations.manage` | Copy as a new draft, on request for the other direction |
| PUT | `/routes/:id/status` | `routes.approve` | Take out of service, or archive |
| PUT | `/routes/:id/draft` | `allocations.manage` | Save the draft. Starts a new version of a published route |
| DELETE | `/routes/:id/draft` | `allocations.manage` | Discard the draft of a route that was published before |
| POST | `/routes/:id/draft/calculate` | `allocations.manage` | Calculate the road distances again |
| GET | `/routes/:id/draft/check` | `students.read` | What still speaks against publishing the draft |
| POST | `/routes/:id/draft/publish` | `routes.approve` | Approve the draft. It can never be changed again |
| GET | `/routes/:id/compare` | `students.read` | Two versions side by side |
| GET | `/routes/:id/versions/:number` | `students.read` | One version with its map |
| POST | `/routes/:id/versions/:number/restore` | `allocations.manage` | Start a new draft from an earlier version |
| GET | `/route-versions` | `students.read` | Versions of all routes |
| GET | `/schedules` | `students.read` | What runs on one day, and why something does not |
| GET | `/allocations` | `students.read` | All seats, also past ones |
| GET | `/allocations/export` | `reports.read` and `students.read` | The filtered list as a CSV file |
| GET | `/allocations/summary` | `students.read` | Figures and conflicts, counted from the records |
| GET | `/allocations/students` | `students.read` | Students who need transport, with their seats |
| GET | `/allocations/suggestions` | `allocations.manage` and `students.read` | Suitable routes for one student, with the reasons |
| POST | `/allocations/plan` | `allocations.manage` and `students.read` | A proposal for many students. Nothing is saved |
| POST | `/allocations` | `allocations.manage` | Give seats to one or many students, or move them |
| GET | `/allocations/:id` | `students.read` | One seat with its history |
| POST | `/allocations/:id/cancel` | `allocations.manage` | Free the seat from a day on |
| POST | `/allocations/:id/suspend` | `allocations.manage` | Enter a break. The seat stays reserved |
| POST | `/allocations/:id/resume` | `allocations.manage` | End the break |
| GET | `/students/:id/seats` | `students.read` | All seats and requests of one student |
| GET | `/waiting-list` | `students.read` | Open requests in their order, or closed ones |
| GET | `/waiting-list/export` | `reports.read` and `students.read` | The filtered list as a CSV file |
| POST | `/waiting-list` | `allocations.manage` | Put a student on the list |
| POST | `/waiting-list/:id/cancel` | `allocations.manage` | Close a request |
| PUT | `/waiting-list/:id/priority` | `routes.approve` | Change the order, with a reason |
| POST | `/waiting-list/:id/allocate` | `allocations.manage` | Give the student a seat |
