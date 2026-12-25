# Final integration and release readiness report, 25 December 2026 (`integration/bell-final`)

Written for the owner. Everything below was checked on one development laptop, on the isolated MongoDB (port 27038)
and on copies of the Atlas snapshot. **Automated and local verification only.** No real phone, bus, mobile network,
SMS, e-mail or push provider, Docker build, Railway deployment or Atlas change was part of it. Nothing was pushed.

## 1. The branch

| | |
| --- | --- |
| Branch | `integration/bell-final` (worktree `.claude/worktrees/safety`) |
| Built from | `enhance/safety-security` `9c52993`, then merged `enhance/pilot-readiness` `cf6e3bc` (`f3fb85c`) and `enhance/deployment-readiness` `290378e` (`e7ea853`) and `783242f` (`318e12d`) |
| Unchanged | `main` `398a941` (rollback baseline), `enhance/pilot-readiness` `cf6e3bc` (runs the Atlas demo), `enhance/safety-security` `9c52993`, `enhance/deployment-readiness` `783242f` |
| Final commit | see the hand-over message (this report is part of it) |

## 2. What the integration added or fixed

| Item | Result | Evidence |
| --- | --- | --- |
| Pilot readiness merged | No conflicts; index definitions 0 removed or changed, 22 added; permissions only added | `docs/27-branch-integration-plan.md` section 7 |
| Exceptional trip closure | Granted to one Transport Admin at a time by Super Admin, with a reason, audited; never to all automatically; on an existing database Super Admin first offers it on the role | `safety-scope.test.js`; docs/27 section 3.2 |
| Server messages in Tamil (DR-26) | Error and field messages shown in Tamil by code and template; coverage test fails on a new untranslated message | `serverMessages.test.js`; Tamil coverage test |
| School limits (DR-09) | Office users assigned to schools see and change only those schools: lists, searches, exports, dashboards, seats, routes, stops, trips, accounts, live updates. Another school's record answers "not found" | `school-scope.test.js` (9) |
| Hosting health (DR-01, DR-21) | Codex's `HEALTHCHECK_HOSTS` for Railway's checker; readiness only for the private network, that checker or `system.read`; `/health` public | `app.test.js` |
| Retraining and Atlas settings (DR-16, DR-20) | Production does not retrain (409); `MONGODB_URI` not needed with Atlas | `model-endpoints.test.js`, `env.test.js` |
| Phone alerts (DR-08), app side | Provider-independent registration, status endpoint, alerts and taps in the service worker. **Not active yet:** needs the approved Firebase project, `google-services.json` and the native push plugin | `pushRegistration.test.js` (12) |
| Android release (DR-11, DR-29) | Release https only; cleartext in debug only; signing from an ignored `keystore.properties`; keys, Firebase files and `.claude/` ignored. No production key created | `driver-app.test.mjs`; `docs/test-results/android-apk-2026-12-25.txt` |
| Android tracking tests | 9 tests of the queue, duplicates, resend, tracking lifecycle, permissions and recovery after a kill (in the shared web code, where the logic runs) | `androidTracking.test.js` |
| F-43, intermittent safety test | Two real races fixed: the dispatcher overwrote a delivery recorded while it waited; a direct round returned while the timer's round was busy | `docs/test-results/f43-*.txt`; `dispatcher-race.test.js`, `rounds.test.js` |
| F-56, repeatable migration | Every start re-stamped all roles; now existing roles are untouched and a second run changes nothing | `docs/test-results/migration-test-2026-12-25.txt` |
| DR-32 / F-57, map setup | Setup builds Coimbatore from the kept map when the Geofabrik extract is gone; same routes as the original | `docs/test-results/dr32-map-2026-12-25.txt` |
| Deployment preparation merged | Codex's images, Caddy, Railway definition, CI, runbook; conflicts in `.gitignore` and `app.test.js` resolved keeping both | Merge commit `e7ea853` |
| Final deployment changes merged (`783242f`) | The backup job's writable tool folder (DR-34) and its check, the container checks for the merged health rules, the deployment guide, the read-only check of the deployed site (DR-38). Every deployment file is byte for byte as in `783242f`, except one corrected comment in `deploy/test/containers.sh` | Merge commit `318e12d` |
| Publishing to the personal repository | The guide's procedure corrected: copy of `integration/bell-final` and `main` with no way back to the original, identity and message rewrite, tree check per commit, push of both branches and a pull request without merging (the workflows start only on `main`, `production` or a pull request). The organisation's name removed from the current documents | `docs/review/deployment-guide.md` section 4 |
| Pilot checklist | Supervised real-phone and real-bus checklist | `docs/29-supervised-pilot-checklist.md` |

## 3. Test results (final, on the merged code)

| Check | Result |
| --- | --- |
| Backend, all files (Vitest) | **2,282 passed, 3 skipped, 0 failed** (70 files, 1 skipped file; 439 s). The 3 skips are the Redis tests: no Redis runs for this worktree. Codex ran them with Redis on its branch |
| Backend before the merge with Codex's branch | 2,275 passed, 3 skipped, 0 failed |
| Backend unit after the merge | 183 of 183 (Codex's health-checker and `PORT` tests, this branch's DR-21 tests, a new checker-behind-a-relay test) |
| Frontend unit (Vitest) | 113 of 113 (18 files) |
| Scripts (node:test), incl. Codex's deployment checks (with DR-34's) | 96 of 96, none skipped (final tree) |
| Python AI/ML (pytest) | 77 passed, 2 skipped (they need the generated training dataset) |
| Browser (Playwright), production build with the security policy, 3 screen sizes | **318 passed, 12 skipped, 0 failed** (7.5 min); no retries; no test record left in `bell` or `bell_sim`. The 12 skips are 6 tests that run on one screen size only. All seven account types log in and use their pages in Tamil and back in English (Super Admin, Transport Admin, Staff and Attendant: every page of their menu; Driver, Parent, Student: their own pages); permissions per role are also covered by the backend suite |
| Capacity, 20 buses, 1,000 parents, 10 office screens, 30 min, synthetic data in `bell_test_sim` only | **Passed every criterion:** 3,600 of 3,600 positions stored; parent delivery p95 128 ms, p99 408 ms; storing p95 77 ms; 0 messages about another bus; memory at most 371 MB of 717 MB; no failure or disconnect. 1,000 parent accounts, **967 following** (one demo trip left out: its bus's fitness certificate has expired in the demo data). `docs/test-results/capacity-2026-12-25.md`, run 4 |
| Android | Debug and unsigned release APK built; Gradle unit test 1 of 1 (template only), lint 0 errors; shipped manifest checked with aapt2 |
| Migration test on copies of the Atlas snapshot | First run adds only what is missing; every other existing document unchanged; second run changes nothing |
| Lint: `npm run lint` (ESLint and Prettier over the whole repository) | Pass (after two fixes: an unused value in the service worker; the kept places file excluded from formatting) |
| OpenSpec | 10 of 10 valid (`--strict`) |
| Dependency audits | npm: 0 vulnerabilities (all and production). Python: only the documented LightGBM exception, mitigation in place |
| Secret scan: gitleaks 8.30.1 over every commit of the branch, the repository's rules | No leaks found (rerun on the final commit) |
| Railway definition (`.railway`, `tsc --noEmit`) | Pass |
| Removed or weakened tests since `398a941` | None: every test name of `398a941` still exists; 670 test declarations then, 1,018 now; the only skips added are 4 documented conditional ones |

**Not run here:** the six Docker images, the container test and the image scan (GitHub Actions, after the push); the
3 Redis tests; anything on Atlas, Railway, real phones or buses.

## 4. Migration plan for Atlas (not executed; needs approval)

1. Fresh Atlas backup with `npm run backup` from an allowed address, and `npm run restore-check` (runbook section 3).
2. `prepare-database --apply` as the Atlas administrator (runbook 3.5), or the first start of the new backend. It adds
   9 collections, 6 indexes on existing collections and the `attendant` role, and updates Super Admin's permissions.
   No other existing document changes; a second run changes nothing (tested on the copies, docs/27 section 7.2).
3. Least-privilege database users (runbook 3); remove `0.0.0.0/0` (DR-07).
4. Owner decisions on the roles, on the Roles and Users pages as Super Admin: the deferred removal of `audit.read`
   from Transport Admin in `bell`; and, only if wanted, offering and granting the exceptional closure to named people.
5. Rollback: the old code (`cf6e3bc`) ignores the additions; the backup of step 1 is the last resort.

The two historical simulation trips on Atlas stay open until a separate approval.

## 5. Deployment architecture (prepared by Codex, merged here)

```text
browser ──HTTPS──▶ Railway edge ──▶ web (Caddy, public) ──▶ api:4100 ──▶ ai:8000, osrm:5000, redis:6379
                                                              └──TLS──▶ MongoDB Atlas (static outbound IPs)
backup (cron 20:30 UTC) ──TLS──▶ Atlas ──▶ Cloudflare R2 (encrypted)
```

Six services in Singapore, one replica each, deployed only from a `production` branch after CI passes, variables only
in the Railway dashboard. Details: `deploy/README.md`, `docs/review/deployment-runbook.md` (steps, smoke tests S1 to
S20, rollback), `deploy/production.env.example` (every setting, no secret). Estimated cost: about USD 20 a month on
Railway Pro at the expected use, Atlas M0 free or Flex USD 8 to 30, R2 and FCM within their free tiers
(`docs/review/deployment-readiness-review.md` section 8).

## 6. Remaining blockers and drawbacks

**Before deployment (owner):**

1. **The six Docker images have never been built.** There is no Docker here; GitHub Actions builds and tests them
   (`Containers` workflow) after the push to the private repository. Budget time for fixes.
2. Private GitHub repository under the owner's personal account, and the manual push.
3. Railway Pro, static outbound IPs allowed in Atlas, `0.0.0.0/0` removed (DR-07), secrets, R2 bucket, domain.
4. Release signing key for the Android app, created and kept by the owner (DR-11); the app's address is built in
   (DR-31).
5. Firebase project, if phone alerts outside the open app are wanted (DR-08); until then alerts reach the open app
   only.

**After deployment or in the field:** client address check S3 (DR-12), Atlas M0 limits under pilot load (DR-15),
latency Singapore–Mumbai (DR-17), background GPS on real phones (DR-10, `docs/25` D1–D14), battery use, Linux Redis
on Railway, the supervised pilot (`docs/29`), and a native Tamil speaker's review.

**Accepted or owner decisions:** login lockout of 15 minutes for a known e-mail (DR-28), shared static IPs (DR-13),
public map tiles (DR-22), second factor for Transport Admin and Staff (DR-14, a setting).

## 7. Readiness assessment

- **Code and local verification: complete.** Every planned item is implemented and committed; every automated suite
  passes on the merged code. The remaining work is outside this computer.
- **Deployment: not yet possible.** It waits for the owner's steps in section 6, first the push to the private
  repository and green GitHub Actions (the images have never been built).
- **Pilot: possible only supervised,** after deployment, with the checklist of `docs/29`: background GPS, alerts
  outside the app, battery use and the Tamil wording are not verified in the real world.
- **Production readiness is not claimed.** It needs the field results, a native Tamil review, a message provider if
  parents must be reached outside the app, and measurements on Railway and Atlas.

## 8. Findings DR-01 to DR-38 (`docs/review/defect-register.md`)

All 38 are accounted for: **21 resolved, 3 partly done, 14 open**. No application correction that can be made on this
computer is open.

| State | Findings |
| --- | --- |
| Resolved | DR-01 to DR-06 (except DR-02's first build, which runs in CI), DR-09, DR-11, DR-16, DR-18 to DR-21, DR-23, DR-25, DR-26, DR-29, DR-32, DR-33, DR-34, DR-38 |
| Partly | DR-08 (app side done; Firebase project, `google-services.json` and the native plugin wait for approval), DR-14 (setting ready; two Super Admins is a procedure), DR-30 (backup job verified; bucket and schedule after deployment) |
| Owner decision or action | DR-07 (Atlas `0.0.0.0/0`), DR-13 (shared static IPs), DR-22 (map tiles), DR-24 (repository), DR-28 (login lockout), DR-31 (app address), DR-35 (GitHub Pro for branch protection), DR-36 (commit identity), DR-37 (baseline tag, made in the publishing copy) |
| After deployment or in the field | DR-10 (background GPS on phones), DR-12 (client address, S3), DR-15 (Atlas M0 under load), DR-17 (latency) |
| Review | DR-27: the integration changes are committed here, ready for Codex's re-review |

## 9. Nothing lost

- **Tests:** every test name of `398a941` still exists (670 declarations then, 1,018 now); no `.only`; the only skips
  added are 4 documented conditional ones. Both merges kept both sides' tests.
- **Security controls:** host and origin check with the checker allow-list; readiness hidden without login; school
  limits; Super Admin-only audit and sessions; second factor rules; per-person closure grant; rate limits; the API's
  own security policy; production start refusals (TLS, keys, client address header); https-only release app; secret
  scan in CI. Each is covered by the suites above.
- **Database:** index definitions only added (22), permissions only added, migration repeatable.
- **Deployment:** the files of `783242f` unchanged (one comment corrected); its deployment checks pass here.

## 10. Hand-over

()=>`Branch \`integration/bell-final\`; the final commit is the one that contains this report (its ID is given with the
hand-over). Nothing was pushed; no remote is configured. Publishing: \`docs/review/deployment-guide.md\` section 4
(personal account, publishing copy with the identity rewrite, push of \`main\` and \`integration/bell-final\`, a pull
request without merging so that CI builds the images). \`main\` stays at \`398a941\` until the owner approves the merge.`

## Appendix: account types (from the safety-security phase, still valid)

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

