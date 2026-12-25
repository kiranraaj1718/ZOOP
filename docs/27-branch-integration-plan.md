# Branch integration plan: `enhance/pilot-readiness` and `enhance/safety-security`

Status: **steps 1 to 3 executed locally on 25 December 2026** on the new branch `integration/bell-final` (owner
approval of the same day). Steps 4 and 5 (Atlas, `main`) are not done and wait for approval. Section 7 records what
was done and verified. No push, no deployment, no Atlas change.

## 1. Where the branches stand

| Branch | Commit | State |
| --- | --- | --- |
| `main` | `398a941` | Rollback baseline; stays as it is until the owner approves a merge into it |
| `enhance/pilot-readiness` | `cf6e3bc` | Frozen. Its code runs the Atlas demo (main checkout, port 4100) |
| `enhance/safety-security` | `9c52993` | Verified head; kept as it is |
| `integration/bell-final` | from `9c52993` | Merge of both (`f3fb85c`) and all later corrections; isolated MongoDB on port 27038 |

`enhance/safety-security` was started from `enhance/pilot-readiness` at **`4c6f185`**, so the pilot readiness work
up to that commit (login history, sessions, office simplification, absence notices, transport contact, retention,
storage report) is already in it. After `4c6f185`, `enhance/pilot-readiness` has 8 more commits that touch 7 files:

| File | Change on pilot-readiness | Also changed on safety-security? |
| --- | --- | --- |
| `backend/src/services/familyService.js` | A parent's children read with parallel queries (fewer round trips to Atlas) | Yes, another part: past trips include the new `closed` status |
| `frontend/tests/e2e/cleanup.js` | Browser test cleanup removes the absence notices of E2E children | Yes, other lines: profiles of E2E users |
| `docs/03-database.md`, `docs/09-authentication.md`, `docs/final-report.md` | Atlas verification, retention, final report | No |
| `docs/test-results/bell-sim-test-leftovers-2026-12-24.md` | Inventory of test leftovers and the approved cleanup | No |
| `openspec/changes/prepare-pilot-readiness/tasks.md` | Tasks marked done | No |

**Trial merge** (`git merge-tree --write-tree HEAD enhance/pilot-readiness`, which writes no branch or file): **no
conflicts.** The two changes to `familyService.js` are in different functions and do not depend on each other.

## 2. Proposed order

1. **Freeze check.** `enhance/safety-security` committed and clean; full regression green (section 5).
2. **Merge `enhance/pilot-readiness` into `enhance/safety-security`** (a merge commit, no rebase, so both
   histories stay as they were verified). Expected: no conflicts.
3. **Regression after the merge**, on the isolated databases only: backend, frontend, scripts, Python, the
   production-build browser run. The two shared files get their own tests first: `backend/tests/integration/family*`
   and the browser cleanup (a full browser run ends with the cleanup).
4. **Atlas, with a backup first** (section 3), on approval only: start the merged backend once against Atlas, which
   adds the new collections and indexes, then the role change of section 3.2, then the Atlas browser checks.
5. **Merge into `main`**, on approval only, as a merge commit. `398a941` stays reachable as the rollback point (tag it
   `baseline-2026-12-23` before the merge).
6. Push and deployment are separate decisions (docs/18-deployment-plan.md).

Estimated time: steps 1 to 3 about 1.5 hours (most of it the test runs); step 4 about 45 minutes with Atlas reachable;
step 5 about 10 minutes.

## 3. Database changes on Atlas

### 3.1 Added automatically at the first start (no existing document changes)

`prepareDatabase` creates missing collections and indexes and inserts missing system roles. It never edits an
existing document, except that Super Admin always receives every permission. **Verified on 25 Dec** on isolated
copies of the Atlas snapshot of 24 Dec (section 7.2): every other existing document stayed byte-identical, and a
second run changed nothing.

| Kind | What |
| --- | --- |
| New collections | `attendants`, `fuelRecords`, `dayCancellations`, `deviceTokens`, `channelDeliveries`, `backupRuns`, `healthChecks`, `privacyNotices`, `privacyAcknowledgements` |
| New indexes on existing collections | `users {schoolIds, status}`; `buses {attendantId}` (unique, only where set); `notifications {incidentId}` and `{urgent, delivery.state, delivery.nextAttemptAt}`; `tripIncidents` urgent and one-per-request-key indexes |
| Indexes that delete old records (TTL) | `backupRuns`, `healthChecks`, `channelDeliveries`, `deviceTokens`: only their own new records |
| New system role | `attendant` (permission `own.attendance`) |
| Super Admin | Gains `system.recovery`, `trips.close_exception`, `trips.close_admin` (the existing "Super Admin has everything" rule); written only when the list differs |
| New fields with defaults | `School.safety.attendantRule` = `warn`, `Trip.attendantId`, `User.language` = `en`, `Session.scope` = `full`: read with their default, not written |
| New trip status | `closed` (administrative closure). The old code would not list such trips; only the new code writes them |

Rollback for 3.1: switching the demo back to `cf6e3bc` is safe. The old code ignores the extra collections, indexes
and the `attendant` role. Nothing has to be removed.

### 3.2 The Transport Admin role on Atlas: what Super Admin does, nothing automatic

Since `48aa896` the exceptional closure (`trips.close_exception`: close a trip although a child has no drop-off) is
**not** in the default Transport Admin role. It is granted **to one person at a time** by Super Admin, with a reason of
at least 10 characters, audited as `user.role_changed`, removable without a reason. A Transport Admin cannot pass it
on or give it to themselves, and it cannot be given to Transport Staff or with a new account.

On a new database the role offers it (`grantable`). An existing database keeps its stored role, so on Atlas:

1. Super Admin, Roles page, Transport Admin: add "close a trip as an exception" to the permissions that may be given to
   single persons (`grantable`). Audited as `role.updated`. Nobody receives it by this step.
2. Users page, the chosen Transport Admin: give the permission, with the reason. Only that person has it.

Tested in `safety-scope.test.js` (an existing database whose role does not offer it yet). The migration test found
that on the Atlas copy of 24 Dec **no Transport Admin holds it** and the role offers nothing.

Separately, the Atlas `bell` Transport Admin role still holds `audit.read` (16 permissions; the approved removal is
the deferred "live role correction" of the deployment phase). The migration does not touch it.

### 3.3 Not to be done during integration

- The two historical simulation trips on Atlas stay as they are (owner instruction); closing them uses the new
  administrative closure, after a separate approval.
- No synthetic capacity data goes to Atlas: the LOAD- records exist only in the local test databases.

## 4. Configuration

New settings, all optional outside production: e-mail (`SMTP_*`, `MAIL_FROM`, `PUBLIC_APP_URL`), SMS (`SMS_*`), FCM
(`FCM_SERVICE_ACCOUNT_JSON`), backups (`BACKUP_*`). With them empty the features say "not set up" and the rest works.
In **production** the backend refuses to start without `MFA_ENCRYPTION_KEY`, a TLS database address, `CLIENT_IP_HEADER`
or `TRUST_PROXY`, and an `https` `PUBLIC_APP_URL`; Super Admin must use a second factor there. The `.env` of the main
checkout needs no change for the demo (it is not production).

## 5. Regression risks and how they are covered

| Risk | Covered by |
| --- | --- |
| Parent home after both `familyService.js` changes | Backend family and absence tests; parent browser tests (`parent.spec.js`, `language.spec.js`) |
| Browser test cleanup after both `cleanup.js` changes | Every full browser run ends with it; leftover check (`/^E2E /`, `e2e-` accounts) afterwards |
| Tamil wrapping of 1,270 office texts changes an English text by mistake | English browser tests find elements by their English names; unit tests; Tamil coverage test |
| Atlas latency: the browser suite against Atlas timed out once on 24 Dec | Condition-based waits; preparation outside the test budget (`trip.js`) |
| Duplicate features | None found: absence notices (pilot) and day cancellation (safety) are different things, a parent's notice for one child and a school's cancellation of a day; both stay |

## 6. Rollback

- Before step 2: nothing to undo.
- After step 2 (local only): `git reset --hard` of `enhance/safety-security` to its commit before the merge, with
  approval, or simply leave the merge unused.
- After step 4: run the demo from `cf6e3bc` again; additions of 3.1 stay harmlessly. A role change of 3.2 is undone on
  the Roles page. The Atlas backup taken in step 4 is the last resort.
- After step 5: `main` back to `398a941` (or the tag) only with explicit approval.

## 7. Executed integration (25 December 2026)

### 7.1 Branch

`integration/bell-final` was created from `enhance/safety-security` `9c52993`, then `enhance/pilot-readiness` `cf6e3bc`
was merged (`f3fb85c`, no conflicts). `main` `398a941`, `enhance/pilot-readiness` `cf6e3bc` and
`enhance/safety-security` `9c52993` are unchanged. Later commits on the integration branch: helper scripts, the
per-person closure grant, server messages in Tamil, the Codex review corrections (DR-09, DR-01/16/20/21, DR-08, DR-11/29),
F-43, repeatable database preparation, and the Android rebuild. Losslessness of the merge: every file of both heads is
either identical or merged; index definitions 0 removed or changed, 22 added; permissions only added.

### 7.2 Migration test on isolated copies

Source: the read-only Atlas snapshot `atlas-snapshot-2026-12-24T11-20-06-485Z`, restored on the local test server
(port 27038) as `bell_migtest` and `bell_migtest_sim`. Each document's canonical EJSON was hashed before and after.
Full record: `docs/test-results/migration-test-2026-12-25.txt`.

| Database | Documents | First run | Second run |
| --- | --- | --- | --- |
| `bell_migtest` (274 documents, 34 collections) | 274 -> 275 | 9 collections and 6 indexes on existing collections added; role `attendant` added; Super Admin permissions updated | no change |
| `bell_migtest_sim` (110,049 documents, 35 collections) | 110,049 -> 110,050 | the same; all indexes built on the existing 3,709 users, 40 buses, 1,306 notifications and 12 incidents without a conflict | no change |

Found and fixed during the test: every start re-stamped `updatedAt` on all 7 roles (Mongoose timestamps on
`updateOne`), so the preparation was not repeatable. Since `5d7145e` existing roles are not touched at all.

### 7.3 Merge of Codex's deployment work (`e7ea853`)

`enhance/deployment-readiness` `290378e` was merged after this branch's own checks passed (backend 2,275 passed,
0 failed). Two files conflicted; both sides were kept:

- `.gitignore`: both rule sets; `google-services.json` and `GoogleService-Info.plist` stay ignored (the open question
  of Codex's report); `.claude/` once.
- `backend/tests/unit/app.test.js`: Codex's health-checker tests and this branch's DR-21 test.

One design had to be chosen: both branches had fixed DR-01. This branch answered `/api/v1/health` for any host;
Codex's `HEALTHCHECK_HOSTS` lets only the configured checker through, and its test requires a refusal without that
setting. Codex's stricter version was kept and this branch's early route removed. DR-21 was kept and extended:
readiness answers the private network, the configured checker (so Railway can keep `/api/v1/health/ready` as the
`api` health path) or `system.read`. A new test found that the probe must get the full path inside the `/api/v1`
router; fixed in the merge commit. `env.js`, `env.test.js` and `access.js` merged without conflict and keep both
sides (`HEALTHCHECK_HOSTS`, the `PORT` fallback, the optional `MONGODB_URI`). Runbook check S2 now reads readiness
signed in as Super Admin. After the merge: DR-32 (map setup) was done, and `npm run lint` over the whole repository
found two small issues, fixed.
