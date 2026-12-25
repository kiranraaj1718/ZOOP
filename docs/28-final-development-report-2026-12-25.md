# Final development report, 25 December 2026 (`enhance/safety-security`)

Written for the owner. Everything below was checked on one development laptop with the isolated MongoDB on port
27038. **Automated verification only**: no real phone, bus, mobile network, SMS, e-mail or push provider, Railway
deployment or Atlas run was part of this phase. Atlas was not touched.

## 1. What this phase added or fixed

| Area | Result | Evidence |
| --- | --- | --- |
| Tamil for the office screens | Every text of the office screens goes through the translation: texts, sentences with values and plural forms, table headings, dialogs, attributes and screen-reader labels. 1,983 Tamil texts in all (502 before). Still English: server messages and data people type | `docs/26-tamil-review.md`; Tamil coverage test; browser test "the Super Admin, office and attendant pages show in Tamil" |
| Language switching, 7 account types | Super Admin, Transport Admin, Staff and Attendant (new test), Parent, Student and Driver (existing tests): log in in Tamil, every menu page, back to English | `frontend/tests/e2e/language.spec.js` |
| Morning and evening handover | Evening: parent, named adult (remembered), or "no adult at the stop", which keeps the child on the bus, alerts the office once and blocks normal completion. Morning: now recorded as "handed over at the school" (F-53). No special clock needed: the test trips leave 20 to 25 minutes after the test starts | `operations.spec.js`; `handover.test.js` |
| Attendant | Own trips only, attendance and handover only, no GPS (403), cannot be changed once the trip has started (409), office sees the handover | `attendants.test.js`; new browser test |
| Capacity, full target | 20 buses, 1,000 parent accounts, 10 office screens, GPS every 10 s, 30 min: passed every criterion. Recovery after a backend restart: passed after fixing F-54 | `docs/test-results/capacity-2026-12-25.md` |
| F-54, day planning under load | Requests arriving together each planned the whole day; after a restart memory reached 1,135 MB. Fixed: 598 MB in the same run | `day-planning.test.js` (25 plannings before the fix, 1 after) |
| F-46, all processes stopped | Cause found in the Windows log: a power off from the desktop at 01:21, then sleep. Not a Bell fault. Added `npm run watch` (restarts stopped or hanging services, at most 3 an hour), notes of unclean stops with the Windows events, quiet MongoDB log | `docs/installation-guide.md` section 3 |
| Branch integration | Plan written, trial merge without conflicts, not executed | `docs/27-branch-integration-plan.md` |

## 2. Test results (25 December 2026, after all changes)

| Suite | Result |
| --- | --- |
| Backend (Vitest, 67 files) | 2,250 passed, 3 skipped, 0 failed |
| Frontend unit (Vitest) | 86 passed |
| Scripts (node:test) | 75 passed |
| Python AI/ML (pytest) | 70 passed, 2 skipped (no generated dataset in this worktree) |
| Browser (Playwright), production build with the security policy, 3 screen sizes | 318 passed, 12 skipped, 0 failed (9.4 min); see section 2.1 |
| Android | `assembleDebug` up to date, `testDebugUnitTest` 1 of 1 (the template's example test only; the app's real checks are `nativeLocation.test.js` and `scripts/tests/driver-app.test.mjs`) |
| Dependency audits | npm: 0 vulnerabilities; Python: only the documented LightGBM exception, mitigation still in place (no SHAP use, model checksum checked before loading) |
| Tamil coverage, lint, Prettier, OpenSpec | pass; clean; 10 of 10 valid (`--strict`) |
| Removed or weakened tests since `398a941` | none removed: every test name of `398a941` still exists; test declarations 659 then, 922 now. The 4 conditional skips added are by screen size, production build only, or no data to act on, each with its reason |

### 2.1 Browser suite

Run against the production build: `vite build`, then `vite preview` on 127.0.0.1:5383, which sends the same content
security policy as the server, with `E2E_CSP=true`. Desktop, tablet and phone sizes, 330 tests: **318 passed, 12
skipped, 0 failed** in 9.4 minutes. The 12 skips are the 6 tests that run on one screen size only (one optimisation,
one live run or one session change at a time, the phone menu, the phone layout), each skipped on the other two sizes.
The security-policy test and the unread-notification test ran. Afterwards no test school, account, student, bus or
route was left in `bell` or `bell_sim`.

An earlier run the same day used the development server by mistake: the security-policy test failed on all 3 sizes
because no header was sent, so it was rerun as above. That run also found three real problems, all fixed before this
run:

- **Office texts still in English** in Tamil (new test): the home page's quick actions and "Recent activity", "Export
  CSV", and labels passed to shared parts (statistic cards, chart captions, permission lists). These parts now
  translate what they show.
- **The evening handover test** set up a school whose evening departure came before its morning arrival, and gave the
  bus the attendant's account id instead of the profile id: test mistakes, corrected. The remembered name is now
  checked where the attendant sees it, in the trip's attendance list.

## 3. Product audit by account type

| Account | Works and is tested | Remaining problems and risks |
| --- | --- | --- |
| Super Admin | Audit log and sessions only for Super Admin (backend and screens); roles; settings; storage and backups page; Tamil | Production needs the second factor and its key; Atlas IP access is still a manual step on a changing address |
| Transport Admin | Home shows what needs attention first; fleet, people, routes, seats, trips, live map, concerns, attendance, reports; Tamil | On Atlas the existing role does not get the new "close a trip although a child has no drop-off" permission automatically (integration plan 3.2). Many screens: training needed |
| Staff | Same screens as their permissions allow; Tamil | Nothing new found |
| Driver | Today's trips, large buttons, attendance, SOS hold, offline queue, Android app with background GPS | **Background GPS not verified on a real phone** (device test plan D1–D14 in `docs/25-android-driver-app.md`); battery use unknown |
| Attendant | Own trips, attendance and handover, evening handover choices; Tamil | Needs a phone and a trained person on every bus; the school setting decides whether a trip may start without one (default: warn) |
| Parent | Live bus, schedule, history, absence notice, transport contact, concerns, records and privacy; Tamil | Only in-app notifications work until SMS, e-mail or FCM is configured (external accounts, costs); Tamil not checked by a native speaker |
| Student | Own bus, schedule, attendance; Tamil | Nothing new found |

**Student safety risks still open, none of them fixable without the outside world:**

1. GPS from real phones in buses, with locked screens and weak networks, is not verified.
2. Alerts reach parents only in the app until a message provider is set up.
3. The ETA model and route optimiser were measured on generated Coimbatore data, not real journeys.
4. Tamil texts are a draft; a wrong word in a safety message could mislead.
5. The capacity figures are local; Atlas adds 80–150 ms per database round trip, and Railway's limits are untested.

## 4. Open items in the drawback register

- **F-43, flaky:** two tests failed once each under load and then passed 3 of 3; not changed without evidence. To be
  watched in the next full runs.
- **Server messages in English** for Tamil users (errors, refusals, office notifications): a larger change of the
  backend; not done in this phase.

## 5. Deployment readiness

Ready for a pilot deployment **after** these steps, which need the owner:

1. Approve and run the integration plan (`docs/27-branch-integration-plan.md`), including the Atlas role decision.
2. Railway services and secrets (`MFA_ENCRYPTION_KEY`, `CLIENT_IP_HEADER`, `PUBLIC_APP_URL` with https), the Atlas
   network rule for Railway, a fixed address or the Atlas integration instead of a changing laptop address.
3. Linux Redis check and the capacity run on the deployed setup (`verify-capacity-and-scale` task 3).
4. Real-phone tests D1–D14 with the drivers' own phones, and one supervised real trip.
5. A native Tamil speaker's review, and a message provider if parents must be reached outside the app.
