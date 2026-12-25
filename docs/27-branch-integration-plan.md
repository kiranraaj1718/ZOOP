# Branch integration plan: `enhance/pilot-readiness` and `enhance/safety-security`

Status: **proposed, not executed.** Prepared 25 December 2026. Nothing here is done until the owner approves it.
No branch, database or deployment is changed by this document.

## 1. Where the branches stand

| Branch | Commit | State |
| --- | --- | --- |
| `main` | `398a941` | Rollback baseline; stays as it is until the owner approves a merge into it |
| `enhance/pilot-readiness` | `cf6e3bc` | Frozen. Its code runs the Atlas demo (main checkout, port 4100) |
| `enhance/safety-security` | this branch | All later development; isolated MongoDB on port 27038 |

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
existing document, except that Super Admin always receives every permission.

| Kind | What |
| --- | --- |
| New collections | `attendants`, `fuelRecords`, `dayCancellations`, `deviceTokens`, `channelDeliveries`, `backupRuns`, `healthChecks`, `privacyNotices`, `privacyAcknowledgements` |
| New indexes on existing collections | `users {schoolIds, status}`; `buses {attendantId}` (unique, only where set); `notifications {incidentId}` and `{urgent, delivery.state, delivery.nextAttemptAt}`; `tripIncidents` urgent and one-per-request-key indexes |
| Indexes that delete old records (TTL) | `backupRuns`, `healthChecks`, `channelDeliveries`, `deviceTokens`: only their own new records |
| New system role | `attendant` (permission `own.attendance`) |
| Super Admin | Gains `system.recovery`, `trips.close_exception`, `trips.close_admin` (the existing "Super Admin has everything" rule) |
| New fields with defaults | `School.safety.attendantRule` = `warn`, `Trip.attendantId`, `User.language` = `en`, `Session.scope` = `full`: read with their default, not written |
| New trip status | `closed` (administrative closure). The old code would not list such trips; only the new code writes them |

Rollback for 3.1: switching the demo back to `cf6e3bc` is safe. The old code ignores the extra collections, indexes
and the `attendant` role. Nothing has to be removed.

### 3.2 Needs an owner decision: the Transport Admin role on Atlas

The default Transport Admin now has `trips.close_exception` (close a trip although a child has no drop-off, with
reasons and escalation). Existing roles are never changed automatically, so on Atlas the existing Transport Admin role
**does not get it**. Options: (a) add it through the Roles page as Super Admin (audited), (b) leave it to Super Admin
only. The earlier approved removal of "View the audit log" from that role is not affected.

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
