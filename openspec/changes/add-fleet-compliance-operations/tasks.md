# Tasks

## 1. Attendants and handover (2 d)

- [x] 1.1 Role, profile, assignment per bus and trip; "No attendant" warn or block per school setting
- [x] 1.2 Attendant trip screen (attendance and handover only); permission tests for every endpoint
- [x] 1.3 Handover choices, authorised-person name per child (up to 5 remembered); "No adult at stop" keeps the child boarded and alerts the office once (`attendanceService.noAdult`, `handover.test.js`; evening drop-off choices on the driver screen; browser test pending, see docs/21 F-41)

## 2. Reminders (0.5 d)

- [x] 2.1 Sweep (a minute after start, then every 6 h); 30/15/7/1-day notifications once each with stable IDs, also after a missed day (`complianceService.js`, `compliance-reminders.test.js`)

## 3. Fuel (1 d)

- [x] 3.1 Fuel and odometer records with plausibility checks (`fuelService.js`, `fuel-records.test.js`, "Fuel and odometer" card on the bus page, `operations.spec.js`). Measured km per unit is shown next to the stated figure on the bus page; the Analytics page itself still uses the stated figure only

## 4. Day cancellation (0.5 d)

- [x] 4.1 Cancel all or chosen trips of a date; one family notice per child per day; undo until the first trip starts (`dayCancellation.js`, `day-cancellation.test.js`; "Cancel a whole day" card on Trips, `operations.spec.js`)

## 5. Tests

- [x] 5.1 Integration: attendant sees only assigned trips; handover alert; reminders once; cancellation notices once per child
- [x] 5.2 Browser: attendant flow on a phone; fuel entry; cancel a day and undo Verified 26 Dec (final audit): `operations.spec.js` (attendant on a phone, fuel and odometer, cancel a day and undo) on the mobile, tablet and desktop projects.
