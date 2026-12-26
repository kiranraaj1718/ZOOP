# 01 Requirements analysis

"Spec" means the project specification; "§" refers to its sections. "Phase" refers to the [roadmap](05-roadmap-tests-risks.md).

## 1. Mandatory requirements

| ID | Requirement | Spec | Phase | How it is verified |
|---|---|---|---|---|
| AUT-1 | Login, bcrypt hashing, short-lived JWT, session expiry and revocation | §20 | 2 | API tests, including a revoked session |
| AUT-2 | Six roles across four portals (`super_admin`, `transport_admin`, `transport_staff`, `driver`, `parent`, `student`) with permissions checked on every API route | §5 | 2 | Test matrix: every route against every role (`access.test.js`, 1,171 tests) |
| AUT-3 | Ownership checks: parent to own child, driver to own trip | §12, §20 | 2, 6 | Attempts to read other people's records, over API and Socket.IO |
| FLT-1 | Bus records, capacity, availability, maintenance, insurance and fitness expiry | §5.1 | 3 | API and browser tests |
| FLT-2 | Unavailable buses cannot be assigned | §5.1 | 3 | Regression test |
| DRV-1 | Driver and staff records, licence expiry, availability, trip history | §5.1 | 3 | API and browser tests |
| DRV-2 | No conflicting driver or bus assignments | §5.1 | 3, 4 | Simultaneous assignment test |
| STU-1 | Student and guardian records, map-based locations, morning and evening needs | §5.1 | 3 | API and browser tests |
| STU-2 | CSV bulk registration with row-level errors | §5.1 | 3 | Import of 1,000 rows, including bad rows |
| SEA-1 | Automatic and manual allocation, reassignment, waiting list, reasons for refusal | §5.1 | 4 | API tests |
| SEA-2 | Capacity is never exceeded, including under simultaneous requests | §5.1 | 4 | Concurrency test; a database rule as the last guard |
| SEA-3 | Safe capacity changes; configurable same-stop grouping | §5.1 | 4 | API tests |
| RTE-1 | Route editing, ordered stops, version history | §7 | 4 | API and browser tests |
| OPT-1 | OR-Tools optimisation using OSRM road distances | §6 | 8 | Solver tests on fixed datasets |
| OPT-2 | Impossible problems are reported separately from timeouts | §6 | 8 | Impossible and time-limited test cases |
| OPT-3 | Alternative proposals, manual adjustment, recalculation, and admin approval before use | §6 | 8 | Browser test; an active route is never replaced automatically |
| OPT-4 | Comparison dashboard: distance, time, stops, students, utilisation, estimated fuel | §6 | 8 | Figures checked against an independent calculation |
| TRP-1 | Trip lifecycle with cancelled and interrupted states, and an audit history | §7 | 5 | Every allowed and forbidden transition |
| TRP-2 | Planned against actual arrival records | §7 | 5, 11 | Integration test |
| GPS-1 | Driver GPS every 10 seconds, only during an active trip | §8 | 5 | Browser test with simulated location |
| GPS-2 | Offline GPS & attendance queues in IndexedDB, retry, no duplicates | §8 | 5 | Disconnect and reconnect test |
| GPS-3 | Reject invalid positions, impossible jumps and duplicates | §9 | 5 | Regression tests |
| GPS-4 | Late points enter history but never replace a newer position | §9 | 5 | Regression test |
| TRK-1 | Live map with route, stops, speed, heading and five tracking statuses | §9 | 6 | Browser test |
| TRK-2 | Parents receive updates within 5 seconds of backend receipt | §9 | 6, 14 | Load test |
| PAR-1 | Parent portal: children, bus, timings, ETA, delays, history, concerns, deletion requests | §12 | 6, 13 | Browser test |
| SIM-1 | Simulator: multiple buses, faults, speed control, fixed seeds, labelled and isolated data | §16 | 7 | Same seed gives the same dataset |
| SIM-2 | Dataset: at least 150 stops, 5 buses and 100 trips at 10-second intervals | §4 | 7 | Dataset validation report |
| ETA-1 | One shared baseline used by both Node.js and Python | §10 | 5, 9 | Both must match the same test values |
| ETA-2 | Baseline continues if the AI service or model is unavailable | §10 | 5, 9 | Stop the AI service during a trip |
| ETA-3 | LightGBM trained and tested on separate complete trips, with MAE and RMSE | §10 | 9 | Evaluation report |
| ETA-4 | Lower MAE than the baseline on unseen trips | §10 | 9 | Evaluation report; reported as unmet if it fails |
| ETA-5 | AI dashboard, model versions, controlled retraining | §10 | 9 | Browser and API tests |
| DLY-1 | Predicted delay when more than 5 minutes late, with a stable event ID | §11 | 10 | Boundary tests at 5:00 and 5:01 |
| DLY-2 | Actual delay, recovery, early arrival, deviation, unexpected stop, missed stop | §11 | 10 | Unit/integration tests + 7 live simulator scenarios (`normal_trip`, `heavy_traffic`, `early_arrival`, `route_deviation`, `missed_stop`, `breakdown`, `gps_interruption`) |
| DLY-3 | Inferred causes shown separately from confirmed causes | §11 | 10 | API and browser tests |
| GEO-1 | Configurable geofences using accuracy, distance and dwell time | §14 | 10 | Test with position jitter: one arrival event only |
| GEO-2 | A geofence never confirms that a student boarded | §14 | 10 | Regression test |
| NTF-1 | In-app notifications, history, read status, preferences | §13 | 5, 10 | API and browser tests |
| NTF-2 | Durable outbox with retries, deduplication and delivery log | §13 | 5, 10 | Crash and repeat-processing tests |
| ATT-1 | Driver-confirmed boarding, drop-off and absence, with timestamps | §15 | 5, 11 | API and browser tests |
| REP-1 | Sixteen reports with filters, CSV export and printing | §17 | 11 | Totals checked against known data |
| PWA-1 | Installable driver and parent apps, offline shell, automatic sync (GPS & attendance) | §22 | 12 | Browser & production preview offline reload test |
| PRV-1 | Deletion workflow: verify, approve, purge, completion record | §20 | 13 | Shared GPS and other students' data remain |
| PRV-2 | Location access audit and configurable retention | §20 | 6, 13 | API tests |
| SEC-1 | Validation, rate limits, Helmet, CORS, NoSQL injection protection, secured AI service | §20 | 2, 13 | Security tests |
| OPS-1 | Health checks, structured logs, timeouts, backup and restore | §23 | 1, 13, 15 | Failure tests; one real restore |
| OPS-2 | MongoDB fallback when Redis is unavailable | §23 | 6 | Stop Redis during a trip |
| UIX-1 | Responsive, accessible interface with loading, empty and error states | §21 | 3–12 | Automated accessibility checks, three screen sizes |
| DOC-1 | Requirements, architecture, DB/ER, API, AI/ML, guides, phase reports, final report & demonstration pack | §28 | All | Verified and updated at submission freeze |

## 2. Optional enhancements

The specification marks these as optional or "where supported".

| Feature | Spec | Proposal |
|---|---|---|
| Web Push notifications | §13, §22 | Include in Phase 12 |
| Email through Nodemailer | §13 | Include in Phase 12; off until mail settings are supplied |
| QR-code student identification | §15 | Only if time allows |
| Docker files | §2 | Only if time allows; can be built in CI but not tested on this computer |

## 3. Gaps and conflicts in the specification

| # | Issue | Proposed resolution |
|---|---|---|
| G1 | "Naive baseline" for routes is not defined | Defined in [04, section 2.4](04-ai-integration-contract.md#24-baselines) (decision M1) |
| G2 | The shared ETA baseline has no source for expected speeds | Defined in [04, section 3.1](04-ai-integration-contract.md#31-shared-baseline) (decision M2) |
| G3 | Ending parent tracking only at trip completion exposes other children's homes | Tracking ends at the child's own drop-off (decisions M3 and M4) |
| G4 | Parents can submit concerns, but no collection stores them | Added `concerns` |
| G5 | Sessions must be revocable, but no collection stores them | Added `sessions` |
| G6 | "GPS signal lost" and "Offline" are not distinguished | The driver app sends a heartbeat. Heartbeat without a position means signal lost; no heartbeat means offline |
| G7 | "Average student waiting time" cannot be measured, because nobody records when a student reaches the stop | Reported as an estimate: minutes the bus arrived after its scheduled time |
| G8 | "Total distance" does not say whether empty running counts | Counted from the first pickup to the school, or the school to the last drop-off. If a bus has a garage location, that leg is shown separately. All compared routes use the same rule |
| G9 | Python must "notify" Node.js of delays, but must not act on its own | The delay flag is part of the ETA response. Node.js creates the event |
| G10 | Weather and traffic are model inputs, but paid APIs are not allowed | Both are optional inputs, simulated in the dataset and left empty for real trips |
| G11 | Splitting data by trip still leaks information, because trips on the same day share weather and traffic | Split by whole days, which also keeps trips complete |
| G12 | One late bus could send an administrator a notification for every remaining stop | Administrators get one per trip; parents get one for their own stop |
| G13 | The order of phases has dependencies: the simulator (7) needs OSRM (8), and parent ETAs (6) need the baseline (9) | OSRM setup moves to Phase 1, the baseline and outbox to Phase 5. All 15 phases remain |

## 4. Assumptions

- One school, with its time zone set to Asia/Kolkata. This comes from the computer's clock; it is a setting and can be changed.
- One run per bus per direction per day.
- A student may use different buses in the morning and evening.
- A student can have several guardians, and a guardian several children.
- Administrators create parent and driver accounts. First login uses a single-use activation link, so no SMS is needed.
- The interface is in English.
