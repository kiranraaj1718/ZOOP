# 10 Administration of schools, fleet, people and locations

**Phase 3, 17 December 2026.** How the transport office works with the platform, and the rules behind it.

## 1. Pages

| Menu | What it does | Who can see it | Who can change it |
|---|---|---|---|
| Dashboard | Figures, charts, map, warnings, activity and state of the services | Office | – |
| School Management | Times, position, holidays, classes and sections | Office | Super Admin |
| Fleet Management | Buses with documents, driver and status | Transport Admin, granted staff | The same |
| Driver Management | Licence, employment, availability, bus | Transport Admin, granted staff | The same |
| Student Management | Classes, guardians, stops, changes for many at once, import | Transport Admin, granted staff | The same. Guardians need the right to manage accounts |
| Parent Management | Parent accounts with their children | Transport Admin, granted staff | Transport Admin |
| Pickup & Drop-off Locations | List and map, possible duplicates, distance by road | Transport Admin, granted staff | The same |
| Maintenance | Planned work, work in progress, history | Transport Admin, granted staff | The same |
| Settings | Warning times and limits | Office | Super Admin |

Each dashboard section appears only for people who may open the list behind it. Attendance, parent tracking, optimisation and notifications are named as "not available yet", without figures. Trips and live tracking have their own pages: [12 Trips and tracking](12-trips-and-tracking.md).

## 2. Rules

### Buses and drivers

| Status | Meaning |
|---|---|
| Available | Can be used, has no driver |
| Assigned | Can be used and has a driver |
| Under maintenance | A maintenance record is in progress. Ends when that record is completed or cancelled |
| Temporarily unavailable | Set by hand, with a reason |
| Inactive | No longer in use. Gives up its driver. Can be reactivated |

- One driver has at most one bus. Moving a driver from another bus has to be chosen explicitly.
- A driver who is inactive, unavailable or without a valid licence cannot be assigned.
- Deactivating a driver's account ends the login and frees the bus in one step.
- The capacity cannot be set below the number of allocated seats. MongoDB checks this as well.
- A bus that has a route cannot be set to inactive. Its routes need another bus first.
- [`eligibility.js`](../backend/src/services/eligibility.js) says why a bus or driver cannot be used on a day. Seat allocation, routes and trips use it: a trip cannot be made ready or started with a bus or driver it names.

### Students and guardians

| Transport status | Meaning |
|---|---|
| Without transport | Neither morning nor evening |
| Stop missing | Transport is wanted, but a stop has not been chosen |
| Ready | Everything that seat allocation needs is known |

A student's location or transport wish cannot be changed, and the student cannot be deactivated, while a seat depends on it. The seat has to be changed or cancelled first. See [11 Seats and routes](11-seats-and-routes.md).

- An admission number is unique within a school, a student ID everywhere.
- A change for many students happens for all of them or for none.
- Parents can change their second contact and how they want to be told. There is no address that lets a parent link a child.
- Parents do not see office notes or who else is linked to their child.

### Locations

- A location is used for pickup, for drop-off or for both, and lies inside the service area of the configured city.
- Another active location within 100 m causes a question before saving.
- A location cannot be deactivated while students use it.
- Distances between locations in this context are in a straight line and labelled that way. Road distances come only from the road routing service. Without it, or outside its map, there is no figure.

## 3. Importing students

```mermaid
flowchart LR
  A[Upload CSV] --> B{File readable?}
  B -- no --> X[Refused with the reason]
  B -- yes --> C[Check every line]
  C --> D[Report: valid, invalid, duplicate]
  D -- cancel --> Y[Nothing added]
  D -- confirm --> E[Add 100 students per transaction]
  E -- more lines --> E
  E -- interrupted --> F[Continue later from the same place]
  F --> E
  E -- done --> G[Summary]
```

| Topic | Rule |
|---|---|
| File | UTF-8, at most 2 MB and 5,000 students, only known columns |
| Duplicates | By admission number and student ID, within the file and against the database. Checked again while adding. Existing students are never changed |
| Guardians | Email addresses of existing parent accounts. Needs the right to manage accounts |
| Stop | Stop ID, or coordinates for the closest location within 500 m in a straight line |
| Privacy | The stored report names lines and columns, not the values. Checked lines are deleted when the import ends, or after a day |
| Interruption | Shown as "Interrupted" about a minute after the server stopped, then it can be continued |

Exports start every cell that a spreadsheet would run as a formula with an apostrophe. Imports refuse such cells.

## 4. Changes at the same moment

Every editable record has a version. Saving a form that was opened before somebody else's change is refused with a request to reload. Changes of several records and their audit entries are one transaction.

## 5. Addresses of the API

Fields and rules are at <http://127.0.0.1:4100/api/v1/docs/> while the platform runs.

| Method | Address | Who | Purpose |
|---|---|---|---|
| GET | `/dashboard` | `system.read` | Current figures. Sections without permission are null |
| GET | `/schools` | `system.read` | All schools |
| POST | `/schools` | `settings.manage` | Register a school |
| GET | `/schools/:id` | `system.read` | One school with its number of students, stops and buses |
| PATCH | `/schools/:id` | `settings.manage` | Change a school |
| GET | `/buses` | `drivers.read` | Search buses |
| GET | `/buses/export` | `reports.read` and `drivers.read` | The filtered list as a CSV file |
| POST | `/buses` | `fleet.manage` | Add a bus |
| GET | `/buses/:id` | `drivers.read` | One bus |
| PATCH | `/buses/:id` | `fleet.manage` | Change a bus |
| PUT | `/buses/:id/state` | `fleet.manage` | Make available, unavailable or inactive |
| PUT | `/buses/:id/driver` | `fleet.manage` | Assign, change or remove the driver |
| GET | `/maintenance` | `drivers.read` | Search maintenance records |
| GET | `/maintenance/export` | `reports.read` and `drivers.read` | The filtered list as a CSV file |
| POST | `/maintenance` | `fleet.manage` | Plan or record work on a bus |
| PATCH | `/maintenance/:id` | `fleet.manage` | Change, start, complete or cancel |
| GET | `/drivers` | `drivers.read` | Search drivers |
| GET | `/drivers/export` | `reports.read` and `drivers.read` | The filtered list as a CSV file |
| GET | `/drivers/accounts` | `fleet.manage` | Driver accounts that have no driver record yet |
| POST | `/drivers` | `fleet.manage` | Register a driver for an existing or a new account |
| GET | `/drivers/:id` | Any logged-in user | One driver. Drivers can open only their own record |
| PATCH | `/drivers/:id` | `fleet.manage` | Change a driver |
| GET | `/students` | `students.read` | Search students |
| GET | `/students/export` | `reports.read` and `students.read` | The filtered list as a CSV file |
| POST | `/students` | `students.manage` | Register a student |
| POST | `/students/bulk` | `students.manage` | One change for many students: all of them or none |
| GET | `/students/:id` | Any logged-in user | One student. Parents can open only their own children |
| PATCH | `/students/:id` | `students.manage` | Change a student |
| PUT | `/students/:id/guardians` | `users.manage` and `students.read` | Choose the guardians of a student |
| GET | `/parents` | `users.read` and `students.read` | Search parents, also by the name of a child |
| GET | `/parents/export` | `reports.read` and `users.read` | The filtered list as a CSV file |
| GET | `/stops` | `students.read` | Search pickup and drop-off locations |
| GET | `/stops/export` | `reports.read` and `students.read` | The filtered list as a CSV file |
| GET | `/stops/map` | `students.read` | All locations and schools for a map |
| GET | `/stops/nearby` | `students.read` | Active locations near a point, in a straight line |
| GET | `/stops/duplicates` | `students.read` | Pairs of locations that are very close together |
| POST | `/stops` | `students.manage` | Add a location |
| POST | `/stops/bulk` | `students.manage` | Activate or deactivate many locations: all of them or none |
| GET | `/stops/:id` | `students.read` | One location |
| PATCH | `/stops/:id` | `students.manage` | Change a location |
| GET | `/stops/:id/road-distance` | `students.read` | Distance by road to and from the school |
| GET | `/student-imports` | `students.manage` | Earlier imports, newest first |
| POST | `/student-imports` | `students.manage` | Check a CSV file. Nothing is added yet |
| GET | `/student-imports/template` | `students.manage` | Empty file with the right columns |
| GET | `/student-imports/example` | `students.manage` | Example file with invented students |
| GET | `/student-imports/:id` | `students.manage` | Progress and result of an import |
| GET | `/student-imports/:id/problems` | `students.manage` | All problems as a CSV file |
| POST | `/student-imports/:id/confirm` | `students.manage` | Start a checked import or continue an interrupted one |
| POST | `/student-imports/:id/cancel` | `students.manage` | Discard a checked file |
| GET | `/settings` | `system.read` | Warning times and limits |
| PATCH | `/settings` | `settings.manage` | Change warning times and limits |
