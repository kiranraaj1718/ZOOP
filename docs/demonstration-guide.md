# Demonstration guide (Coimbatore)

The full flow, from data entry to reports, on the simulated data. About 30 minutes.

## Before

```sh
npm start              # MongoDB, OSRM (Coimbatore), AI service, backend, frontend
npm run seed           # once: simulated accounts, buses, stops, students and routes
```

Open <http://127.0.0.1:5273>, choose **Use simulated data**. All accounts share the password in `.env.demo` ([accounts](09-authentication.md#8-accounts-for-trying-it-out)). Use three browser windows (or one normal and two private): office, driver, parent.

| Window | Account |
|---|---|
| Office | `admin1@example.com` (approvals and ETA model activation need `superadmin1@example.com`) |
| Driver | the driver assigned to the trip you pick, e.g. `driver1@coimbatore.example.com` |
| Parent | a parent whose child is on that trip (Student Management → the child → guardians) |

Redis caching is enabled for local use with Memurai Developer Edition (15 s cache for latest positions and ETA, with MongoDB fallback); nothing below depends on it being available.

## The flow

| Step | Who | Where | What to see |
|---|---|---|---|
| 1. Students, buses, stops | Office | Student Management, Fleet Management, Pickup & Drop-off Locations | Create one of each, or use the seeded ones; a stop is placed on the map |
| 2. Seats | Office | Seat Allocation | Allocate a student to a route; a full bus refuses (capacity is enforced by the database) |
| 3. Optimise | Office | AI Route Optimisation | Choose a school and direction, run; the AI service (OR-Tools) returns proposals compared with the current routes on two maps |
| 4. Approve | Super Admin | AI Route Optimisation → proposal | Approve from tomorrow; new route versions are published, the old ones end the day before |
| 5. ETA model | Super Admin | AI Performance | `eta-lgbm 1.0.0` with its measured test results; activate it (or leave the baseline) |
| 6. Start the trip | Driver | Home → today's trip | "Ready", then "Start"; allow location |
| 7. GPS | – | terminal | `npm run gps-sender` drives today's simulated trips like drivers' phones (every 10 s). Or move with the driver's phone |
| 8. Track | Parent | Live Tracking | The bus, the own stop and school only; "Pickup in about … min" with the method (model or baseline) |
| 9. Delay and arrival | Parent | bell icon | "Bus approaching", "arrived", and "delayed" when the estimate is more than 5 minutes late; one notification per event |
| 10. Attendance | Driver | trip page, bus stopped | Boarded / Absent / Got off per child; the parent is told, and after "Got off" the parent no longer sees the bus |
| 11. Complete | Driver | trip page | "Complete"; parents told |
| 12. Reports | Office | Analytics, Attendance, Trips, AI Performance | Trips, delays, occupancy, utilisation, attendance, optimisation savings, estimated fuel, ETA accuracy, all from the records |
| 13. Privacy | Parent → Office | Records and Privacy → Deletion Requests | The parent asks; the office approves or rejects with a reason; the completion record shows what was removed, what was kept (shared bus history) and the verification |
| 14. Weather and traffic | Office | Dashboard | Coimbatore weather from Open-Meteo with its time and source; traffic on 5 main roads once a TomTom key is set (otherwise the setup steps) |
| 15. Place search | Office | Pickup & Drop-off Locations → new location | Search "Gandhipuram bus stand", choose "Use this place"; the map and the position follow |
| 16. Transport card | Office → Driver | Student → Transport card; trip page → Scan a transport card | Print the card; the driver scans it (or types its code): first scan boarded, second got off |
| 17. Concerns | Parent → Office | Concerns → Parent Concerns | The parent raises one; the office replies and resolves it; the parent sees the reply and a notification |
| 18. Installable app | Anyone | production build (`docs/17-pwa-and-offline.md`) | Install from the address bar; with the network off the app still opens and says it is offline |

## Simulation instead of a phone

Office → Simulator: start a simulation for a direction and number of buses; it drives buses through the same checks as phones. Pause and stop from the same page.

## Stop

```sh
npm stop
```
