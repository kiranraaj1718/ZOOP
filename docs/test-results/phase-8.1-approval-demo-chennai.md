# Phase 8.1 approval demonstration (Chennai, simulated data)

Run 2026-12-20 07:08 UTC by scripts/demo-optimisation-approval.mjs, environment "simulation", records named "E2E DEMO-MXVI7YH2".

## 1. Starting point

- E2E DEMO-MXVI7YH2 route 1: version 1, 6 locations, 22.2 km, 43 min, bus E2E DEMO-MXVI7YH2 bus 1
- E2E DEMO-MXVI7YH2 route 2: version 1, 6 locations, 17.5 km, 40 min, bus E2E DEMO-MXVI7YH2 bus 2
- Spare bus with a driver: E2E DEMO-MXVI7YH2 bus 3 (20 seats). 12 students seated, 12 without a seat.
- Today's trip of E2E DEMO-MXVI7YH2 route 1: in_progress, route version 1. Today's trip of E2E DEMO-MXVI7YH2 route 2: scheduled.

## 2. Optimisation

- Run 6b277ed5bf3497ddd4552a3e: completed, outcome FEASIBLE; 12 locations, 24 students, 3 buses; solver bell-cvrp 1.1.0, 10.0 s.
- Baseline (naive 1.0.0): FEASIBLE, 24.2 km. Proposal: 19.2 km. Routes in force: 39.7 km with 12 students (only those seated; the 12 without a seat are not on them, so no saving is claimed against them).
- PASS: the comparison with the baseline is fair (both pass the checks, the same 24 students)
- PASS: saving against the baseline: 20.6 % of the distance
- PASS: the independent Node.js checks pass: every student once, at their own stop, seats, time limit, roads
- PASS: no bus over its seats (20/30, 4/30)
- PASS: every route calculated again as publishing does, with its road shape: within 90 minutes (46 min, 10 min), largest difference from the optimiser's measure 0 s
- PASS: the proposal can be approved

## 3. An approval refused half way changes nothing

- PASS: the approval is refused: 409 DRAFT_EXISTS (There is already a draft of this route. Continue with it or discard it first.)
- PASS: no route was created
- PASS: no seat changed
- PASS: E2E DEMO-MXVI7YH2 route 2 has no new version
- PASS: the proposal is still pending
- Inside the transaction, before the refusal, the proposal had been marked approved and the seats that change had been ended (the order of `approve` in optimisationService.js); both are undone.
- The other draft was discarded again.

## 4. Approval from tomorrow

- PASS: approved by Bhuvan R, from 2026-12-21
- Routes of the school now: E2E DEMO-MXVI7YH2 route 1, E2E DEMO-MXVI7YH2 route 2.
- E2E DEMO-MXVI7YH2 route 1: versions 3 from 2026-12-21; 1 from 2026-12-20.
- PASS: E2E DEMO-MXVI7YH2 route 1: version 1 is kept unchanged (same locations in the same order, same distance)
- PASS: E2E DEMO-MXVI7YH2 route 1 version 3 starts 2026-12-21, not today
- PASS: E2E DEMO-MXVI7YH2 route 1 version 3: 46 min by the publishing calculation, within 90
- E2E DEMO-MXVI7YH2 route 2: versions 2 from 2026-12-21; 1 from 2026-12-20.
- PASS: E2E DEMO-MXVI7YH2 route 2: version 1 is kept unchanged (same locations in the same order, same distance)
- PASS: E2E DEMO-MXVI7YH2 route 2 version 2 starts 2026-12-21, not today
- PASS: E2E DEMO-MXVI7YH2 route 2 version 2: 10 min by the publishing calculation, within 90
- PASS: today's trip under way is untouched: in_progress, still version 1
- PASS: today's other trip keeps version 1
- Students with a seat that starts tomorrow: 18 of 24.
- PASS: every seat of today is kept for today (12)
- PASS: the approval is in the audit log (allocation.created, route.published, route.draft_saved, optimisation.approved)
- PASS: a second approval is refused (NOT_PENDING)

