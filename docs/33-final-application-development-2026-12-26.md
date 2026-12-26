# Final application development and verification report, 26 December 2026 (Window 1)

Written for the owner. This covers the work of Window 1 ("ZOOP final application development and verification") in
the worktree `.claude/worktrees/safety`, branch `integration/bell-final`, based on `6283b81`. **All changes are
uncommitted**; the owner does all Git operations. Everything was checked on one development laptop, on the worktree's
own MongoDB (port 27038) with synthetic Coimbatore data. **Automated and local verification only:** no real phone,
bus, mobile network, push provider, Docker build, deployment or Atlas change was part of it.

Window 2 ("ZOOP production readiness", `.claude/worktrees/infra`) reports separately in
`docs/32-infrastructure-verification-report.md` and `docs/field/owner-checklist.md` on its own branch.

## 1. What was done

| # | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| 1 | School isolation and parent privacy | Every read endpoint, including CSV exports and searches, plus the live-update subscriptions, called as each of the six school-bound roles with the other school's IDs: **no leak found**. Each role still sees its own school | `isolation-sweep.test.js` |
| 2 | GPS spoofing | Mock-location and frozen positions are stored as "untrusted". Families never see them and they never change arrival times. The office gets one alert per episode and one when trust returns (after 3 accurate, plausible, newer clean points over 30 s, the last of them accepted as live; section 8), both audited, with no duplicates. An episode that lasts goes to the school's responders (section 8). Offline batches still work; untrusted points are answered `late` with `trust: untrusted`, which Window 2's phone queue already accepts, so nothing is resent | `gps-trust.test.js`, `tracking.test.js`; `gpsTrust.js` |
| 3 | SOS, missing child, acknowledgement | Acknowledgement, escalation, refusal for the wrong roles and "nobody reached" all tested. No defect found | `emergency-response.test.js` (4) |
| 4 | Traffic-aware planning | The bus buffer is learned from completed trips of the last 28 days, morning and evening separately; it never lowers the school's own buffer and is published with the routes. With too few trips the road-network times and each bus buffer are used, and the page says so | `trafficProfile.js`, `traffic-profile.test.js` |
| 5 | Static OSRM fallback | If OSRM does not answer, the stored road-time matrix of an earlier run is used and the page shows its date; with no stored copy the run fails and the routes in force stay unchanged | `optimisationMatrix.js`, `optimisation-runs.test.js` |
| 6 | OR-Tools reporting | The real first-solution strategy and how the search ended (optimal, feasible, stopped at the time limit, timed out, infeasible, failed) are reported from OR-Tools' own status values, with every strategy tried. Only `FEASIBLE` and `PARTIAL` can be approved; a failed run never replaces approved routes | `solver.py`, `test_optimisation.py` (`TestSolverReporting`, 7) |
| 7 | ETA on long horizons | The model is used only as far ahead as its registered test beats the baseline, band by band (eta-lgbm 1.0.0: up to 15 min); further stops keep the baseline. The AI performance page shows the limit | `etaHorizon.js`, `eta-horizon.test.js`, `eta-model-horizon.test.js` |
| 8 | Refactoring | Child-accounting rules moved out of `tripService.js` (1,159 to 1,095 lines) into `tripAccounting.js`; APIs and behaviour unchanged | full backend suite |
| 9 | Documentation | README: ZOOP, seven roles, separate Python AI service. Updated docs 02, 04, 09, 12 and the regenerated Tamil list (26). OpenSpec change `harden-tracking-and-planning` | this report |

The ETA evidence behind item 7 (simulated test days, trips weighted equally): eta-lgbm 1.0.0 beats the baseline at
0-5 min (14.9 against 19.9 s) and 5-15 min (46.1 against 54.6 s), but not over 15 min (127.9 against 122.0 s; RMSE
181.8 against 165.5 s). Overall it is 3.2 % better, with a 95 % interval of -17.6 s to 15.3 s, so the improvement is
**not certain**. These are simulated trips; they choose between methods and say nothing about real roads.

## 2. Defects found and fixed

| Defect | Fix |
| --- | --- |
| Mock-location points became the live bus position that families saw | GPS trust (item 2) |
| The ETA model was used for all stops, although it is worse than the baseline beyond 15 minutes | Trusted horizon (item 7) |
| The solver reported the wrong first-solution strategy and called every time-limited run "not proven" the same way | Real OR-Tools statuses (item 6) |
| The Tamil review list was out of date | Regenerated (`npm run tamil-review`) |
| Found in the final visual check: on a phone, the Optimisation result's Comparison and "Why this plan" cards were wider than the screen (149 px in English, 390 px in Tamil), because the grid had no explicit column and the comparison table set its width. Older than this work | `grid-cols-1` on that grid in `OptimisationPage.svelte`; the table now scrolls inside its card. Re-measured: 0 px in both languages |
| Release review finding 3: GPS trust returned after three non-mock readings 30 s apart, even with 999 m error, and a point sent again could move the bus with values that were never stored | Section 8 |
| Release review finding 6: a model estimate held baseline times past the horizon under the one method "model", so a per-stop comparison counted them as the model's | Section 8 |
| Found while testing section 8 (older than this work): the school page always showed the default safety thresholds, whatever was stored, so saving a school put the defaults back | `schoolService.js` reads the stored sub-document; tested in `tracking-review.test.js` |

## 3. Final verification (26 December)

**Visual inspection.** The Optimisation and AI performance pages were opened as Super Admin in simulation mode, in
English and Tamil, at 1366 px and 390 px. There were no console or page errors.
- **AI performance:** both models' cards, the band chart and the new line "Used up to 15 min ahead. Further stops
  keep the baseline…" are shown correctly.
- **Optimisation:** one real run (15 buses, morning, solver limit 20 s) showed the new texts as intended:
  - "Stopped at the time limit… First plan from the SAVINGS strategy.";
  - "Solver searches (2)": PATH_CHEAPEST_ARC and SAVINGS, both ROUTING_SUCCESS at the time limit;
  - "Traffic: from 32 completed trips of this direction in the last 28 days, buses needed 30% more time…".
- The run is kept in `bell_sim` as an undecided suggestion (`6b2f6b9a4d54fbfc41d0a0e5`). It changed no routes, and it
  can be rejected from the page.
- The Super Admin account was left on English, as found.

Known, older gaps seen in Tamil (not changed here): some Optimisation texts are not yet passed through translation,
for example:
- "Every student is placed and every rule is kept.";
- "Not compared: the plans do not place the same students";
- "Colours stand for buses…";
- the explanation lines that come from the server.

The "Students of one stop" choice is cut off on a 1366 px screen ("Keep together whe…"). These are cosmetic and are
for the native Tamil review.

**Test records.** `npm run test-records-report` was run twice (before and after the re-run below):
- **0 records** found in `bell` and in `bell_sim`;
- one simulation trip from 24 December still shows as running: `6b2cbc12a8a4bb3c807166db`, "16 Appanaickenpalayam".
  It is the seed's deliberate "phone went silent" demonstration trip (`scripts/lib/demo-trips.mjs`), created at
  seeding time, not a test leftover.

**Dependencies and secrets.**

| Check | Result |
| --- | --- |
| `npm audit --audit-level=high` (all workspaces) | 0 vulnerabilities |
| `npm run audit:python` (42 locked packages) | No vulnerability that affects ZOOP. The known lightgbm 4.7.0 CVE-2026-92786 stays an approved exception (needs SHAP contributions, which ZOOP never computes; no fixed version yet) |
| gitleaks 8.30.1 (same version as CI; download checked against the official SHA-256), repository rules, every commit | 117 commits, no leaks |
| gitleaks 8.30.1 over the uncommitted changed and new files (47, then 48 with this report) | No leaks |

## 4. Test results

The full suites ran on 26 December, after the development work. After the later fixes (the phone layout, then the
release review corrections of section 8) the affected suites ran again; the afternoon column gives those results.

| Check | Morning | Afternoon (after section 8) |
| --- | --- | --- |
| Backend (unit and integration) | 2,337 passed, 3 skipped, 0 failed | **2,352 passed, 3 skipped, 0 failed** (15 new tests); after the acceptance correction, the ETA prediction tests again: 66 passed (2 new); analytics 16 passed |
| Frontend unit | 113 passed (113 again after the layout fix) | 113 passed |
| Python AI service | 84 passed, 2 skipped | Not run again: no Python change |
| Scripts, including Tamil coverage | 96 passed | 96 passed |
| Browser tests, production build, 3 screen sizes | 318 passed, 12 skipped, 0 failed | Not run in full again |
| Browser tests for the changed pages | Optimisation: 7 passed, 2 skipped | Management and foundation (school form): 48 passed; operations and parent (live tracking, family view): 54 passed; development build |
| Codex's fixtures (`checks.mjs`, `benchmark.py`) | Finding 3 and 6 reproduced | Both corrected (section 8); `benchmark.py`, Window 2's side, also gives 0 |
| Codex's acceptance verification (13:29) | Not yet | GPS recovery and replay: 11 of 11 passed. The live ETA check failed and is corrected; the per-stop attribution now matches the field benchmark (section 8); awaiting Codex's re-run |
| ESLint, Prettier | Clean | Clean |
| OpenSpec | 11 of 11 valid | 11 of 11 valid, no warnings |
| `npm run test-records-report` | 0 records | 0 records (after the browser tests) |
| gitleaks over the uncommitted files | No leaks (48 files) | No leaks (56 files) |

The 12 skipped browser tests are written for one screen size only, the same as on 25 December.

**Not verified** (needs devices, field data or deployment):
- the mock-location check on a real Android phone (OpenSpec task 1.7);
- the 15-minute horizon and the traffic buffer on real trips during the pilot (task 4.2);
- a native Tamil review of the new texts;
- everything Window 2 lists as needing Docker, cloud or phones.

## 5. Integration with Window 2

Both worktrees start from `6283b81`. Trial three-way merges of their uncommitted files were done on copies outside the
repository: at 13:00 on 26 December (0 conflicts), and again at 13:22, after the corrections of section 8 and while
Window 2 was fixing its own review findings. The second gave **one conflict**, in `backend/src/models/tracking.js`, and
every other merged JavaScript file parses.

Files changed in both worktrees (10 at 13:22):
- `backend/src/models/index.js`
- `backend/src/models/operations.js`
- `backend/src/models/tracking.js`: the one conflict (below)
- `backend/src/services/safetyService.js`: Window 2 began changing it for its own findings; merges cleanly
- `backend/src/services/trackService.js`
- `backend/src/validators/tripSchemas.js`
- `frontend/src/components/SchoolForm.svelte`: Window 2's branding lines and Window 1's two new fields are apart
- `frontend/src/i18n/ta.js`
- `frontend/src/pages/OptimisationPage.svelte`
- `frontend/src/utils/labels.js`

**The conflict and its resolution.** In `etaPredictionSchema`, Window 2 added a `role` line just above `points`, and
Window 1 gave `points` a per-stop `method`. Keep both, in this order:

```js
    /** in_force: the estimate shown; shadow: the other method's estimate from the same position, for comparison only. */
    role: { type: String, enum: ['in_force', 'shadow'], default: 'in_force' },
    /** method: what gave this time, "model" or "baseline" (past the model's horizon). */
    points: [sub({ index: Number, planned: Date, estimated: Date, method: String })],
```

**Steps for the owner** (all Git is done by the owner):

1. Commit each worktree on its own branch:
   - Window 1 on `integration/bell-final`, with the message in section 7;
   - Window 2 on `enhance/infrastructure-verification`, with its own messages.
2. Merge the two into one branch, for example `enhance/infrastructure-verification` into `integration/bell-final`.
   Resolve the `tracking.js` conflict as shown above. If the files changed after 26 December 13:22, resolve any new
   conflict by keeping both sides, and check behaviour with the tests.
3. Run `npm run tamil-review`. It regenerates `docs/26-tamil-review.md` from the merged `ta.js` and
   `taAdditions.js`; commit the result.
4. Start this worktree's services (`npm start`), then run the full checks:
   - `npm test`, `npm run lint`, `npx playwright test` (local database only);
   - `openspec validate --all`;
   - `npm audit --audit-level=high`, `npm run audit:python`;
   - `npm run test-records-report`.
5. Stop the services with `npm stop`.

**Points to check after the merge:**

| Topic | What to check |
| --- | --- |
| ETA benchmark (finding 6, agreed with Window 2) | Every stored estimate point carries `method`: `model` or `baseline`. Window 2's export and benchmark use `points[i].method`, falling back to the record's `method` for records without it. That fallback is right: the horizon never existed in committed code, so every older "model" record holds model times only. Window 2 also pairs only estimates made (`madeAt`) and based (`positionTime`) before the arrival, measures lead time from `madeAt`, and reports unpaired and excluded counts. Window 2's shadow records are built from the same baseline points, so after the merge their points carry `method: baseline` too. Beyond eta-lgbm 1.0.0's 15-minute horizon the in-force points are the baseline, so those bands show no difference by design. Window 2's test model has no band results, so the horizon does not limit it |
| Phone queue | Untrusted points are answered `late` (in the phone's `ANSWERED` list) with `trust: untrusted`, so the native queue clears them. No app change needed. Add the mock-location check (task 1.7) to Window 2's Android field test plan |
| Push urgency | Decided by the owner: `location_untrusted` and `location_trusted` stay normal (not in `URGENT_KINDS`, 24 h push lifetime). Tracking that stays unreliable is escalated as the new normal kind `tracking_unreliable` to the school's responders (section 8); Window 2's push policy treats it as normal with no change |
| Notification kinds and labels | The merged `NOTIFICATION_KINDS` and `labels.js` must contain Window 2's `system_alert` and Window 1's `location_untrusted`, `location_trusted` and `tracking_unreliable`. The trial merge has all four |
| Safety sweep | Window 2 is changing `safetyService.js` (delivery and escalation of urgent alerts). Window 1 added `escalateTracking` and `trackingWords`, called at the end of `sweepSignals`. After the merge, run `tracking-review.test.js`, `safety.test.js` and `emergency-response.test.js` |
| Health checks (DR-40) | Window 1 did not touch the health code; Window 2 owns it |
| Branding | Window 2 changed "Bell" to "ZOOP" in one help text of the Optimisation page; Window 1's new texts contain no product name |
| Document numbers | Window 2 uses docs 30, 31 and 32; this report is 33 |

## 6. Changed files (uncommitted, 56 including this report)

**Python AI service**
- `ai-ml/optimization/solver.py`, `contract.py`, `service.py`: real OR-Tools status, strategies and attempts.
- `ai-ml/tests/test_optimisation.py`: solver reporting tests.

**Backend**
- New `gpsTrust.js`, with changes in `trackService.js`, `tripView.js` and models `tracking.js`, `operations.js`,
  `index.js`: GPS trust, alerts, audit; recovery evidence and stored copies of re-sent points (section 8).
- `safetyService.js`, `schoolSafety.js`, `validators/transportSchemas.js`: escalation of tracking that stays
  unreliable, with the two school thresholds (section 8).
- `schoolService.js`: the stored safety thresholds are shown (section 8).
- New `trafficProfile.js`, with changes in `optimisationService.js`, `optimisationMatrix.js`, `routeService.js` and
  model `optimisation.js`: traffic buffer and the stored road-time fallback.
- New `etaHorizon.js`, with changes in `etaModelService.js`: the trusted ETA horizon, and each stop's method (section 8).
- New `tripAccounting.js`, with changes in `tripService.js`: refactoring.
- `validators/tripSchemas.js`: trust fields in the trip and GPS answers.
- Tests:
  - new: `isolation-sweep.test.js`, `emergency-response.test.js`, `eta-model-horizon.test.js`,
    `tracking-review.test.js`, unit `gps-trust.test.js`, `traffic-profile.test.js`, `eta-horizon.test.js`;
  - changed: `tracking.test.js`, `optimisation-runs.test.js`.

**Frontend**
- `OptimisationPage.svelte`: solver ending, searches, traffic and fallback notice, and the phone layout fix.
- `AiPerformancePage.svelte`: horizon.
- `TripPage.svelte`, `LiveTrackingPage.svelte`: trust state.
- `labels.js`.
- `SchoolForm.svelte`, `utils/schoolForm.js` and its unit test: the two escalation thresholds.
- `i18n/ta.js` and new `i18n/taAdditions.js`: Tamil drafts.

**Documentation and tools**
- `README.md`.
- `docs/02`, `docs/04`, `docs/09`, `docs/12`, `docs/26`.
- New `docs/33` (this report).
- `scripts/tamil-review.mjs`.
- New `openspec/changes/harden-tracking-and-planning/`.

## 7. Remaining work and suggested commit

**Remaining:**
- the merge with Window 2 and a full re-test: about 1 to 1.5 hours;
- the merge resolution of `tracking.js` (section 5);
- Window 2's side of finding 6 (export and benchmark), and Codex's independent re-verification of findings 3 and 6;
- the mock-location check on a real phone;
- real-trip confirmation of the traffic buffer and the 15-minute horizon (pilot);
- a native Tamil review, including the older untranslated texts in section 3.

**Suggested commit message:**

```
Add GPS trust, honest solver reporting, traffic-aware planning and a bounded ETA model

Mock-location and frozen positions are kept for the office but never shown to families or used for estimates; one
audited alert per episode. OR-Tools' real status and strategies are reported and only feasible plans can be
approved. Bus buffers are learned from completed trips, with a stored road-time fallback. The ETA model is used only
as far ahead as its test beats the baseline. Isolation sweep and emergency tests added; child accounting moved out of
the trip service; phone layout of the optimisation result fixed; README and architecture updated for ZOOP.

Release review fixes: GPS trust returns only after accurate, newer, plausible positions, the last stored as live;
re-sent points use the stored copy; every estimate point records whether the model or the baseline gave it.
Tracking that stays unreliable is escalated to the school's responders by two school thresholds. The school page
now shows the stored safety thresholds.
```

## 8. Release review corrections (26 December, afternoon)

Codex's independent review (`release-review-20261226/01-review.md`, outside the repository) gave Window 1 two findings.
Both were reproduced with Codex's own fixtures before any change (`node checks.mjs` in that folder), corrected, and
checked again with the same fixtures and with new tests through the real API and database.

### Finding 3: false GPS recovery and replay side effects

**Reproduced before the fix:**
- a mock fix, then three clean readings at the same place with 999 m error at 10, 20 and 40 s, gave `trusted` and a
  `location_trusted` notice;
- the trusted transition was kept before the accuracy, movement and duplicate checks;
- a point sent again (same event ID) was added to the new positions with the values sent again, not the stored ones.

**Corrections:**
- `gpsTrust.js`: a clean position during an episode counts towards trust only as evidence. It must be:
  - as accurate as a live position must be (`maxAccuracyMeters`; a reading without accuracy is not evidence);
  - newer than the evidence before it;
  - a plausible movement from that evidence, or from the last trusted live position for the first.

  Anything else starts the count again. The evidence is stored with the trust, so a server restart keeps it.
- `trackService.js`:
  - a judgement is kept only for a point stored by this request: a point sent again was judged with its first copy;
  - the point that would end an episode restores trust only once it is really stored as the live position. If it is
    inaccurate, refused or a duplicate, trust stays off and no notice or audit is written;
  - a request writes the trust back only if it changed it, so a simultaneous flush that only repeats points cannot
    undo an episode;
  - after an interrupted write, a point sent again moves the bus only with the stored copy, and only if that copy was
    stored as live and is newer. Untrusted, inaccurate or late copies move nothing and decide no stop.

**After the fix,** Codex's fixture prints `untrusted` for the 10, 20 and 40 s readings, with no `location_trusted`.

**Evidence:**

| Test | What it shows |
| --- | --- |
| `gps-trust.test.js` (unit, 5 new) | Codex's 999 m case; inaccurate or accuracy-less readings restart the count; jumps between evidence and from the last trusted position do not count; good evidence still restores trust after 30 s; evidence survives storage |
| `tracking-review.test.js` (integration, 5 for this finding) | Through the API: Codex's case moves nothing, marks no stop, makes no estimate and writes only `gps.untrusted`. A 20 km jump is not evidence, while 3 accurate positions over 30 s still restore trust. A re-sent point after an interrupted write moves the bus to the stored copy, not the re-sent values. A re-sent point whose copy was inaccurate moves nothing. Two simultaneous flushes keep one episode and one alert |
| `tracking.test.js` (unchanged) | The earlier GPS trust tests still pass: recovery, on/off switching, re-sent mock points, frozen positions, offline batches, after-end points |

### Finding 6: model and baseline times mixed under one method

**Reproduced before the fix.** With a 900 s horizon, model times [90, 1200] and baseline times [100, 1300] gave
[90, 1300], stored under the method "model". The second time is the baseline's, so a per-stop comparison counted it
as the model's.

**Corrections:**
- `etaHorizon.withinHorizon` returns each time with its origin: `{ arrivals: [90, 1300], methods: ['model',
  'baseline'] }` for Codex's case.
- Every stored estimate point (the current position's `eta.points` and every `etaPredictions` record) carries
  `method`: `model` or `baseline`. The record's own `method` is unchanged.
- The AI performance page's live figures count each stop under its own method.
- The interface was agreed with Window 2 (section 5). Window 2 corrects its export and benchmark (estimates made after
  the arrival, lead time, unpaired counts) in its own files.
- **No model claim until both sides are merged and real trips are measured.**

**Evidence:**
- `eta-horizon.test.js` (unit): Codex's exact case, plus origins where the two methods meet and where a time is
  missing.
- `eta-model-horizon.test.js` (integration, 1 new): a live estimate stores `model` for the near stop and `baseline`
  further on, in the current position and in `etaPredictions`. After the trip, the live accuracy counts 1 model
  estimate and the rest as baseline. Before the fix all of them counted as the model's.

### Acceptance check: live ETA accuracy counted forecasts made after the arrival

Codex's acceptance verification (`release-review-20261226/acceptance/results.md`, 13:29) passed all 11 GPS recovery and
replay checks and failed one Window 1 ETA check:
- **The case:** one stop arrives; three estimates of it are made 60 s before, exactly at and 30 s after the arrival,
  each based on a position before the arrival.
- **Expected:** one baseline estimate. **Got:** three.

The live accuracy on the AI performance page compared only the position time (`basedOn`) with the arrival, not the
time the estimate was made (`madeAt`).

**Correction** (`etaModelService.performance`): an estimate counts only if both `madeAt` and `basedOn` are strictly
before the arrival of the stop it is compared with. An estimate without `madeAt` does not count. Each stop still counts
under its own method. Window 2's comparison copies (`role: shadow`, after the merge) are never counted, because they
were never shown; Codex's merged-build check expects exactly that.

**Evidence** (`eta-model-horizon.test.js`, 1 new test):
- estimates made 60 s before, exactly at and 30 s after the arrival, each with a model stop and a baseline stop past
  the horizon, plus a shadow copy: the live figures are model 1 (10 s error) and baseline 1 (40 s error);
- Codex's exact case gives `[['baseline', 1]]`;
- with the old check put back, the test fails; with the correction, it passes;
- all backend tests that touch ETA predictions pass: 5 files, 65 tests.

**Same attribution as the field benchmark.** Window 2's field benchmark (`scripts/lib/field-records.mjs`) and the live
figures now give each stop the same method:
- **Every stop records its method:** each stop counts under its own method.
- **No stop records a method** (records from before the per-stop field): every stop counts under the record's method.
- **Only some stops record one:** a stop without a method is not given the record's method. It is left out of the
  model and baseline figures and counted in the new `live.unknownMethod`. So is a method that is neither model nor
  baseline.

New estimates always record every stop's method, so unknown stops come only from incomplete or altered records.
Evidence: one new test in `eta-model-horizon.test.js`. A fully annotated, a legacy, a partly annotated and an
unrecognised record give model 3 (mean error 16.7 s), baseline 2 (50 s) and unknown 2. With the old rule put back, the
test fails. The ETA and tracking tests again: 5 files, 66 tests passed. The tests that read the analytics accuracy figures
(`operations`, `multi-city`): 16 passed. OpenSpec task 4.5; validation 11 of 11.

### Escalation of tracking that stays unreliable

As the owner asked:
- untrusted GPS alerts stay **normal** notifications to the office, as before;
- tracking that stays unreliable is escalated to the people responsible for the school, by two thresholds per school
  (School, Safety alerts):

| Threshold | Default | Limits | What it escalates |
| --- | --- | --- | --- |
| Untrusted GPS: tell the responders after | 5 min | 1 to 60 min | An untrusted GPS episode that lasts this long |
| No GPS or phone offline: tell the responders after | 10 min | 2 to 120 min | GPS lost, or the phone offline, for this long. Offline wins when both are true, so one escalation says both |

How it works:
- The safety sweep (every 30 s) sends one notification `tracking_unreliable` per episode and reason. It is not urgent,
  so it creates no incident and needs no acknowledgement.
- It goes to the school's designated responders, else its assigned staff who follow the buses, else Super Admin; the
  same people as urgent alerts.
- It names the trip, never a child, says what was seen without blaming anyone, and has a Tamil draft.
- It is claimed once in the database, also with two servers, and audited as `tracking.escalated`. If sending fails,
  the claim is given back for the next sweep.

Evidence (`tracking-review.test.js`, 3 tests):
- nothing is sent below the threshold, then exactly one alert goes to the responder, not urgent, never to the parent,
  with one audit entry;
- GPS lost for 11 min escalates to the assigned staff; the phone offline for 12 min adds one more, for the offline
  episode;
- the request rules refuse values outside the limits, and the stored values are shown with the school.

The school page was checked in the browser at 1366 px and 390 px: both fields show the defaults 5 and 10, the page
does not overflow, and there are no console errors.

### Defect found on the way

The school page showed the default safety thresholds whatever was stored. The server read the fields of a loaded
Mongoose sub-document as plain properties. Saving a school from the form therefore put the defaults back, for the
older thresholds too (GPS lost, offline, escalation). This is older than this work. It is fixed in `schoolService.js`
and tested.

## 9. Hand-over for Codex's independent verification

The Window 1 corrections of findings 3 and 6 are ready for independent verification. They are uncommitted in
`.claude/worktrees/safety` (base `6283b81`), and nothing was committed, pushed, deployed or changed on Atlas.

**Reproduce with the review's own fixtures** (from `release-review-20261226`, with this worktree layout):

```
node checks.mjs
python -B benchmark.py
```

Expected for Window 1:

```
900s horizon, model [90,1200], baseline [100,1300] { arrivals: [ 90, 1300 ], methods: [ 'model', 'baseline' ] }
0 untrusted [ 'location_untrusted' ]
10000 untrusted []
20000 untrusted []
40000 untrusted []
```

`checks.mjs` calls `judge()` without the server's movement check. The server also passes `maxAccuracyMeters`,
`plausibleFrom` and `lastTrusted` (`trackService.js`), which the integration tests cover.

**Focused tests** (local MongoDB of the worktree on port 27038, test databases only):

```
cd backend
npx vitest run tests/unit/gps-trust.test.js tests/unit/eta-horizon.test.js
npx vitest run tests/integration/tracking-review.test.js tests/integration/eta-model-horizon.test.js tests/integration/tracking.test.js
```

**Suggested further checks**, beyond these tests:
- duplicate IDs sent with changed fields while trust is off;
- an evidence point that the live path refuses as a jump: trust must stay off;
- two simultaneous flushes with different points;
- the escalation with two servers sweeping at the same time.

**Files and SHA-256 (first 16 hex digits)** at hand-over, 26 December 13:35; the two ETA files as corrected after the
acceptance check:

| File | SHA-256 |
| --- | --- |
| `backend/src/services/gpsTrust.js` | `ad82f85d8b07c8c4` |
| `backend/src/services/trackService.js` | `7dabc94c7c5657b9` |
| `backend/src/services/etaHorizon.js` | `f9396ceb1a06bf29` |
| `backend/src/services/etaModelService.js` | `d4a3991ddc3b02ac` |
| `backend/src/services/safetyService.js` | `07942459ed2906bd` |
| `backend/src/services/schoolSafety.js` | `9725eb4c6ba7608e` |
| `backend/src/services/schoolService.js` | `d4e3c7a6a62b9082` |
| `backend/src/models/tracking.js` | `c21a94591e91c723` |
| `backend/src/models/index.js` | `588cda05ed1c2731` |
| `backend/src/models/operations.js` | `e2c5cceb91053fcc` |
| `backend/src/validators/transportSchemas.js` | `d76ab6886eaab4f6` |
| `frontend/src/components/SchoolForm.svelte` | `8ece783f100b1033` |
| `frontend/src/utils/schoolForm.js` | `69a5c1846daef6da` |
| `backend/tests/unit/gps-trust.test.js` | `4db2808553524797` |
| `backend/tests/unit/eta-horizon.test.js` | `1ee841430b265aa2` |
| `backend/tests/integration/tracking-review.test.js` | `19353cd9e81a0226` |
| `backend/tests/integration/eta-model-horizon.test.js` | `8aeeff8130bcc2e2` |

**Open for others:**
- Window 2's own findings (1, 2, 4, 5, 7) and its side of finding 6 (export and benchmark). The last line of
  `checks.mjs` and `benchmark.py` test Window 2's code.
- The `tracking.js` merge resolution (section 5).
- The phone and pilot checks (section 4).
