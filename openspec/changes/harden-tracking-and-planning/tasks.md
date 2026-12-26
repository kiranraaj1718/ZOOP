# Tasks

## 1. GPS trust

- [x] 1.1 Judge each point for mock location and frozen position; episodes and recovery after 3 clean points over 30 s
- [x] 1.2 Store untrusted points in the history only; keep the last trusted position for families and estimates
- [x] 1.3 One office alert per episode and per recovery, with audit entries
- [x] 1.4 Answer `late` with `trust: untrusted` so the phone's queue does not resend
- [x] 1.5 Show the trust state on the office trip and live tracking pages
- [x] 1.6 Unit and integration tests, including offline batches and points after the trip
- [ ] 1.7 Physical Android check with a mock-location app (needs a phone)
- [x] 1.8 Release review finding 3: recovery only on accurate, newer, plausible evidence stored as live; re-sent points use the stored copy; simultaneous flushes keep the episode
- [x] 1.9 Escalate tracking that stays unreliable to the school responders by two school thresholds; untrusted alerts stay normal

## 2. Safety verification

- [x] 2.1 Isolation sweep over every read endpoint for the six school-bound roles, with own-school controls
- [x] 2.2 SOS acknowledgement, escalation and missing-child tests

## 3. Optimisation

- [x] 3.1 Termination and attempts from OR-Tools' status values; shown on the page
- [x] 3.2 Approval only for `FEASIBLE` and `PARTIAL`
- [x] 3.3 Traffic profile from completed trips; published with the routes
- [x] 3.4 Stored road-time matrices as the OSRM fallback

## 4. ETA

- [x] 4.1 Trusted horizon from the registered test bands; shown on the AI performance page
- [ ] 4.2 Measure the horizon on real trips during the pilot (`evaluate-ai-on-real-trips`)
- [x] 4.3 Release review finding 6: every estimated stop records its method (model or baseline); live figures count each stop under its own
- [x] 4.4 Acceptance check: live accuracy counts only estimates made and based before the arrival, not shadow copies
- [x] 4.5 Live accuracy attributes stops as the field benchmark does: per stop, legacy by record, partial ones unknown

## 5. Documentation

- [x] 5.1 README, architecture, AI contract, roles and tracking documents
