# Change: Attendants, compliance reminders, fuel records and day cancellation

## Why

Audit S-06, S-11, O-01 and N-03 (`docs/21-product-audit-and-improvement-plan.md`):

- **S-06:** The Tamil Nadu school bus Special Rules (2012, as amended; the current text must be verified) require an attendant on every school bus, and a female attendant on girls-only buses. The attendant checks that an authorised person receives each child. Bell has no attendant and no handover record.
- **S-11:** Document expiry is shown on the dashboard, and expired documents block trips (`backend/src/services/eligibility.js:19-34`), but nobody is reminded in advance.
- **O-01:** Fuel is only estimated, from distance and the stated consumption.
- **N-03:** An unplanned closure, such as a rain holiday, means cancelling trips one by one.

## Owner decisions (24 December 2026)

- Attendant management and authorised student handover are **essential transport operations**. They are built first in Phase 2.
- A child kept on the bus at a drop-off feeds the blocked completion and the authorised exception of `add-student-safety-alerts`.

## What Changes

- **Attendants:**
  - An `Attendant` role and profile (name, phone, gender, ID document number; no photo is stored). The attendant is assigned to a bus with a default and changeable per trip, like `reassign`.
  - The attendant uses the driver's trip screen with attendance and handover only (no GPS, no trip start or end).
  - A trip shows "No attendant" to the office when none is assigned. Configurable per school: warn, or block start.
- **Handover at evening drop-off:** "Handed to parent or guardian", "Handed to authorised person" (name typed once, then remembered per child) or "No adult at stop: kept on bus". The last raises an attention alert to the office, and the child stays boarded, so normal completion stays blocked (see `add-student-safety-alerts`).
- **Compliance reminders:** notifications to office users at 30, 15, 7 and 1 days before licence, insurance, fitness and registration expiry, once each, with a link to the record.
- **Fuel and odometer:**
  - Per-bus fill-ups (date, litres or kWh, cost, odometer) and odometer readings.
  - Analytics shows the real km per unit next to the estimate, labelled.
  - Implausible entries (a lower odometer, over 2,000 km between fills) are refused with an explanation.
- **Day cancellation:** cancel every trip of a school (or chosen routes) on a date with one reason. Each family gets one notice per child per day, not per trip. It is audited, and it can be undone until the first trip of that day starts.

## Impact

- **Affected capabilities:** `attendants`, `compliance-reminders`, `fuel-records`, `day-cancellation` (new).
- **Backend:**
  - models: `attendants`, optional `trip.attendantId`, `handover` on attendance rows, `fuelRecords`;
  - permissions: an `attendant` role with `own.trips.attendance`;
  - services: `attendantService.js`, `fuelService.js`, `tripService.cancelDay`, a daily reminder sweep.
- **Frontend:** attendant pages, handover buttons, a fuel log on the Bus page, and "Cancel a day" on Trips.
- **Data:** new collections and optional fields only.
