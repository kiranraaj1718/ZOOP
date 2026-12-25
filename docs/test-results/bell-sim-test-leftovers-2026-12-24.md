# Test leftovers in Atlas `bell_sim`, audit analysis and cleanup proposal (24 December 2026)

Written for: the project owner. The proposal (sections 1 to 6) was approved in part on 24 December 2026; the outcome comes first. Every figure in the proposal was read from Atlas on 24 December 2026 (11:00 UTC) with read-only queries; the scripts used are listed at the end.

## Outcome (24 December 2026, after the owner's approval)

The owner decided:
- remove groups A to C;
- review the two trips before any closure;
- keep every audit entry, with no deletion and no change of expiry.

**Groups A to C: removed.** All times are UTC.

| Step | Time | Result |
|---|---|---|
| Backup | 11:20 | Fresh `mongodump` of `bell` and `bell_sim` (`.data/backups/atlas-snapshot-2026-12-24T11-20-06-485Z`, not in Git). Restored into the local test copies: all 69 collections identical to Atlas in count, record id hash and index list |
| Dry run | | The ids were read from this document's appendix, with no pattern matching. All 81 present, and every one still matched its evidence: "E2E" name, and child, parent, school, recipient or trip gone. Every document of every collection in `bell` and `bell_sim` was searched for any of the 81 ids: none found |
| Removal | 11:24 | One transaction: deletion by `_id` of exactly 9 deletion requests, 6 attendance records and 66 notifications, plus one audit entry. The entry is `data.test_records_removed`, actor "Owner-approved cleanup", and gives the counts, this document as the rule, and the reason |
| After | | `bell_sim` went from 110,049 to 109,969 documents (−81 +1). The three collections are smaller by exactly 9, 6 and 66; the audit log is larger by 1; the other 65 collections are unchanged in count, id hash and indexes. `bell` (live) is unchanged. The 21 relations have no orphans in either database. `npm run test-records-report` finds nothing in either database |
| Rollback | | Restore the three collections' listed ids from the backup above |

**Group D: not closed. Your decision is needed.**
- **The trips:**

  | Trip | Date | City | Children on board at the start |
  |---|---|---|---:|
  | "14 Tollgate" (CHE-M14) | 18 December | Chennai | 39 |
  | "16 Appanaickenpalayam" (COI-M16) | 21 December | Coimbatore | 42 |

- **What exists:** both were started by the simulation, not by a driver. Neither has any boarding or drop-off mark: 0 attendance records. Apart from their GPS points and map views, no record refers to them, and no incident was reported.
- **What completing would do:** it sends a "Trip completed" message today to the families of all 81 children.
- **Why they stay open:** each child's boarding and drop-off status is unresolved, and the rule is not to force completion or invent attendance. Both trips are left as they are.

Options:
1. Leave both trips as they are. `npm run test-records-report` keeps listing them.
2. Complete both with a reason, accepting the 81 family messages.
3. Complete them without messages, which needs a separate, approved maintenance step.

**Group E: kept.** All audit entries stay, test entries included, with their expiry unchanged. Storage keeps being watched with `npm run storage-report -- --target atlas`.

## 1. Summary

| Group | Records | Created | Evidence that a test made them | Proposal |
|---|---:|---|---|---|
| A. Deletion requests about E2E children | 9 | 21 Dec, 02:30 to 02:45 UTC | Child label "E2E …" (browser test naming); child, requesting parent and school no longer exist | Delete (after approval) |
| B. Attendance records | 6 | 21 Dec, 02:40 to 02:45 UTC | Trip, child and school no longer exist; the audit log names each child "E2E …" (`student.created`) | Delete (after approval) |
| C. Notifications | 66 | 21 Dec, 02:30 to 02:45 UTC | Text names an "E2E …" child or route; recipient account no longer exists | Delete (after approval) |
| D. Trips left running | 2 | 18 and 21 Dec | Demo routes ("14 Tollgate", "16 Appanaickenpalayam") with 91 GPS points each; no audit entry and no simulation run refers to them, so a script wrote them directly. **Not proven to be test data** | Do not delete. End them through the app as the office (audited), after approval |
| E. Audit entries made by or about tests | 41,547 of 61,776 | 17 to 24 Dec | 10,028 by "E2E …" accounts; 31,519 about "E2E …" records | Keep. Optionally let them expire sooner (section 4), after approval |

Groups A to C were all made in one browser test run on 21 December, before the cleanup step of the browser tests covered them. Nothing in `bell_sim` refers to any of these 81 records (checked across every collection), so removing them breaks no relation. The audit entries that describe the same children stay.

## 2. Safe cleanup procedure for groups A to C (after approval)

1. **Backup:** a fresh `mongodump` of `bell_sim` from Atlas into `.data/backups/` (as on 24 December, `atlas-snapshot-…`), proven by restoring it into the local test copy and comparing counts and id hashes of every collection.
2. **Dry run:** the cleanup reads the exact ids listed in the appendix (no pattern matching), and reports how many of them are present and what refers to them. It stops if any id is missing, any other record refers to one of them, or any of the evidence above no longer holds (for example, the child exists again).
3. **Removal:** delete by `_id` only, in one transaction per collection, and write one audit entry (`maintenance.test_records_removed`) with the counts, the rule and the approval date. No other collection is touched.
4. **Verification:** the counts of every other collection and their id hashes are unchanged; the three collections are smaller by exactly 9, 6 and 66; `npm run test-records-report` lists nothing for these rules; the 21 relation checks pass.
5. **Rollback:** restore only those documents from the backup (`mongorestore --nsInclude bell_sim.<collection>` into the test copy, then copy back the listed ids).

Group D (two trips): the office completes each through the existing trip completion with a reason (`POST /api/v1/trips/:id/complete`), for example "Left running by a demonstration script on 18/21 December". That keeps the trip, its 91 positions and the history, and records who ended it. The positions expire with the GPS retention.

## 3. Audit entries (group E): analysis

| Class | Entries | Share | Size (data and indexes) |
|---|---:|---:|---:|
| By an "E2E …" test account (3,134 such accounts) | 10,028 | 16% | about 8.6 MB |
| About an "E2E …" record, made by a demo account during tests | 31,519 | 51% | about 27.1 MB |
| Others | 20,229 | 33% | about 17.4 MB |
| **Total** | **61,776** | | **53.0 MB** (60% of `bell_sim`) |

- "Others" are mostly logins (17,284) and logouts (949) of the demonstration accounts, with user, import and export events. Many come from automated tests that log in as those accounts, but they cannot be told apart from demonstration use one by one, so they are treated as genuine.
- Entries per day: 3,598 (17 Dec), 7,906, 14,513, 2,848, 20,517 (21 Dec), 5,726, 6,518, 150 (24 Dec so far). The peaks are full browser test runs against the shared copy, before the tests moved to the isolated local copies.
- Entries written before 24 December keep their 365-day expiry (December 2027); new entries expire after 90 days.

**Integrity rule:** audit entries are never edited or deleted through the app. The options below change only how long the test entries are kept; they need your approval.

| Option | Effect | Storage freed |
|---|---|---|
| 1. Keep everything (default) | All entries stay until December 2027 | none |
| 2. Export, then let the test entries expire in 30 days | The 41,547 entries of the first two classes are exported to a backup file kept off Atlas, then their `expireAt` is set 30 days ahead; one audit entry records this change | about 35.7 MB, a month later |
| 3. Option 2 for the first class only (by test accounts) | 10,028 entries | about 8.6 MB |

Recommended: option 2. The entries are provably about test records, an exported copy stays, and the change itself is audited.

## 4. Atlas storage now and growth forecast

Measured on 24 December 2026, 11:09 UTC (`npm run storage-report -- --target atlas`, read-only):

| Database | Data | Indexes | Documents |
|---|---:|---:|---:|
| `bell` | 0.1 MB | 1.2 MB | 274 |
| `bell_sim` | 41.6 MB | 45.8 MB | 110,049 |
| **Total** | | | **87.6 MB of 512 MB (17%)** |

Largest collections in `bell_sim`: audit log 61,776 entries (53.0 MB with indexes), GPS history 30,553 points (13.6 MB), location access log 2,970 (1.0 MB), notifications 1,306 (1.1 MB).

**Forecast from the last 14 days:** 50% in 30 days, full in about 87 days (21 March 2027). That rate is inflated by automated tests on the shared copy and is an upper bound for testing, not for real use.

**Forecast for real use**, from the measured size of a record including its share of the indexes. Assumptions for one bus: two one-hour trips a day, 40 children, a GPS point every 10 seconds (the default), one boarding and one drop-off mark per child per trip (each audited), and up to three notifications per child per trip.

| Record | Size each | Per bus per day | Kept | Per bus at steady state |
|---|---:|---:|---|---:|
| GPS points | 0.46 KB | 720 | 30 days | 9.7 MB |
| Audit entries (attendance marks, trips, logins) | 0.88 KB | about 170 | 90 days | 13.5 MB |
| Notifications | 0.85 KB | up to 240 | 90 days | up to 18.4 MB |
| Trips | 6.3 KB | 2 | not deleted | 4.6 MB a year |
| **Total** | | | | **about 42 MB, plus 4.6 MB a year** |

The free tier has about 424 MB left. That is room for **about 9 buses** for the first year, or about 10 if option 2 above is applied. It is not enough for a whole school fleet. A larger pilot needs one of:
- the paid Atlas Flex or M10 tier;
- a longer GPS interval, for example 20 seconds, which halves the GPS share;
- fewer notification kinds per trip.

The ETA predictions (0.64 KB, 30 days) are left out because their number depends on how often families open the map. These are estimates; measure again after two weeks of real use.

## 5. Decisions asked for (answered: see the outcome above)

1. Remove groups A to C (81 records) by the procedure in section 2: yes or no.
2. Complete the two trips left running (group D) through the app with a reason: yes or no.
3. Test audit entries (group E): option 1, 2 or 3.

Until you answer, nothing is changed.

## 6. How the figures were made

All of these are read-only queries from this computer on 24 December 2026, kept outside the repository with the session's working files:
- an inventory of every candidate record, with its relations and evidence;
- a search for references to the 81 ids across every collection of `bell_sim` (none found);
- a classification of the audit entries;
- `npm run storage-report -- --target atlas`.

The rules that pick the candidates are the same as those of `npm run test-records-report`.

## Appendix: exact record ids

### A. Deletion requests about E2E children (9)

| ID | Created (UTC) | Status | Child label | Child, requester, school exist |
|---|---|---|---|---|
| `6b2890818c13aa11c185e810` | 2026-12-21 02:35 | pending | E2E DES-MXWNXJFE4J Child 1, 5 A | no, no, no |
| `6b2890168c13aa11c185e69e` | 2026-12-21 02:33 | pending | E2E TAB-MXWNV89O72 Child 1, 5 A | no, no, no |
| `6b288f478c13aa11c185e4e8` | 2026-12-21 02:30 | pending | E2E MOB-MXWNQTU6N2 Child 1, 5 A | no, no, no |
| `6b2892e28c13aa11c185ecfb` | 2026-12-21 02:45 | rejected | E2E DES-MXWOALRXY9 Child 1, 5 A | no, no, no |
| `6b28927a8c13aa11c185ec3e` | 2026-12-21 02:44 | rejected | E2E TAB-MXWO8D95AO Child 1, 5 A | no, no, no |
| `6b2892628c13aa11c185eb95` | 2026-12-21 02:43 | rejected | E2E MOB-MXWO7UGF6R Child 1, 5 A | no, no, no |
| `6b2892178c13aa11c185eafa` | 2026-12-21 02:42 | rejected | E2E DES-MXWO69BFRH Child 1, 5 A | no, no, no |
| `6b2891a98c13aa11c185ea3d` | 2026-12-21 02:40 | rejected | E2E TAB-MXWO3W9DIG Child 1, 5 A | no, no, no |
| `6b2891918c13aa11c185e98e` | 2026-12-21 02:40 | rejected | E2E MOB-MXWO3DC1AV Child 1, 5 A | no, no, no |

### B. Attendance of removed E2E trips and children (6)

| ID | Created (UTC) | Trip, child, school exist | Child in the audit log |
|---|---|---|---|
| `6b28918606df5b8c1b585027` | 2026-12-21 02:40 | no, no, no | E2E MOB-MXWO34D0QK Child 1 |
| `6b28919f06df5b8c1b585028` | 2026-12-21 02:40 | no, no, no | E2E TAB-MXWO3NPVP3 Child 1 |
| `6b28920e06df5b8c1b585029` | 2026-12-21 02:42 | no, no, no | E2E DES-MXWO62GDWB Child 1 |
| `6b28925806df5b8c1b58502a` | 2026-12-21 02:43 | no, no, no | E2E MOB-MXWO7N25HA Child 1 |
| `6b28926f06df5b8c1b58502b` | 2026-12-21 02:43 | no, no, no | E2E TAB-MXWO84EYZB Child 1 |
| `6b2892da06df5b8c1b58502c` | 2026-12-21 02:45 | no, no, no | E2E DES-MXWOAFNYBZ Child 1 |

### C. Notifications to removed E2E parents (66)

All created 2026-12-21 02:30 to 02:45 UTC; every text names an "E2E …" child or route; no recipient exists; trip removed except for the 6 deletion decisions (no trip).

| ID | Created (UTC) | Kind |
|---|---|---|
| `approaching:6b288f3f8c13aa11c185e49a:1:6b288f408c13aa11c185e4a7` | 2026-12-21 02:30 | approaching |
| `approaching:6b288f6f8c13aa11c185e527:1:6b288f6f8c13aa11c185e533` | 2026-12-21 02:31 | approaching |
| `approaching:6b288f768c13aa11c185e55f:1:6b288f778c13aa11c185e56b` | 2026-12-21 02:31 | approaching |
| `approaching:6b288fb88c13aa11c185e5ba:1:6b288fb98c13aa11c185e5cd` | 2026-12-21 02:32 | approaching |
| `approaching:6b288fbe8c13aa11c185e5f7:1:6b288fbf8c13aa11c185e603` | 2026-12-21 02:32 | approaching |
| `approaching:6b28900c8c13aa11c185e64e:1:6b28900c8c13aa11c185e65a` | 2026-12-21 02:33 | approaching |
| `approaching:6b28901f8c13aa11c185e6bd:1:6b28901f8c13aa11c185e6cc` | 2026-12-21 02:34 | approaching |
| `approaching:6b2890278c13aa11c185e6f5:1:6b2890288c13aa11c185e701` | 2026-12-21 02:34 | approaching |
| `approaching:6b2890688c13aa11c185e756:1:6b2890698c13aa11c185e766` | 2026-12-21 02:35 | approaching |
| `approaching:6b28906e8c13aa11c185e790:1:6b28906e8c13aa11c185e79c` | 2026-12-21 02:35 | approaching |
| `approaching:6b2890788c13aa11c185e7c9:1:6b2890788c13aa11c185e7d5` | 2026-12-21 02:35 | approaching |
| `approaching:6b2890aa8c13aa11c185e83e:1:6b2890ab8c13aa11c185e84a` | 2026-12-21 02:36 | approaching |
| `approaching:6b2890b38c13aa11c185e876:1:6b2890b38c13aa11c185e882` | 2026-12-21 02:36 | approaching |
| `approaching:6b2890f48c13aa11c185e8b8:1:6b2890f48c13aa11c185e8c8` | 2026-12-21 02:37 | approaching |
| `approaching:6b2890f98c13aa11c185e8ef:1:6b2890f98c13aa11c185e8fb` | 2026-12-21 02:37 | approaching |
| `approaching:6b2891838c13aa11c185e92d:1:6b2891848c13aa11c185e939` | 2026-12-21 02:40 | approaching |
| `approaching:6b28919c8c13aa11c185e9c8:1:6b28919c8c13aa11c185e9d5` | 2026-12-21 02:40 | approaching |
| `approaching:6b28920c8c13aa11c185eaad:1:6b28920c8c13aa11c185eab9` | 2026-12-21 02:42 | approaching |
| `approaching:6b2892558c13aa11c185eb2e:1:6b2892568c13aa11c185eb3a` | 2026-12-21 02:43 | approaching |
| `approaching:6b28926c8c13aa11c185ebdc:1:6b28926c8c13aa11c185ebec` | 2026-12-21 02:43 | approaching |
| `approaching:6b2892d88c13aa11c185ecae:1:6b2892d88c13aa11c185ecba` | 2026-12-21 02:45 | approaching |
| `arrived:6b288f6f8c13aa11c185e527:1:6b288f6f8c13aa11c185e533` | 2026-12-21 02:31 | arrived |
| `arrived:6b28901f8c13aa11c185e6bd:1:6b28901f8c13aa11c185e6cc` | 2026-12-21 02:34 | arrived |
| `arrived:6b2890aa8c13aa11c185e83e:1:6b2890ab8c13aa11c185e84a` | 2026-12-21 02:36 | arrived |
| `attendance:6b2891838c13aa11c185e92d:6b2891838c13aa11c185e92e:boarded:6b2891848c13aa11c185e939` | 2026-12-21 02:40 | boarded |
| `attendance:6b2891838c13aa11c185e92d:6b2891838c13aa11c185e92e:dropped_off:6b2891848c13aa11c185e939` | 2026-12-21 02:40 | dropped_off |
| `attendance:6b28919c8c13aa11c185e9c8:6b28919c8c13aa11c185e9c9:boarded:6b28919c8c13aa11c185e9d5` | 2026-12-21 02:40 | boarded |
| `attendance:6b28919c8c13aa11c185e9c8:6b28919c8c13aa11c185e9c9:dropped_off:6b28919c8c13aa11c185e9d5` | 2026-12-21 02:40 | dropped_off |
| `attendance:6b28920c8c13aa11c185eaad:6b28920c8c13aa11c185eaae:boarded:6b28920c8c13aa11c185eab9` | 2026-12-21 02:42 | boarded |
| `attendance:6b28920c8c13aa11c185eaad:6b28920c8c13aa11c185eaae:dropped_off:6b28920c8c13aa11c185eab9` | 2026-12-21 02:42 | dropped_off |
| `attendance:6b2892558c13aa11c185eb2e:6b2892568c13aa11c185eb2f:boarded:6b2892568c13aa11c185eb3a` | 2026-12-21 02:43 | boarded |
| `attendance:6b2892558c13aa11c185eb2e:6b2892568c13aa11c185eb2f:dropped_off:6b2892568c13aa11c185eb3a` | 2026-12-21 02:43 | dropped_off |
| `attendance:6b28926c8c13aa11c185ebdc:6b28926c8c13aa11c185ebdd:boarded:6b28926c8c13aa11c185ebec` | 2026-12-21 02:43 | boarded |
| `attendance:6b28926c8c13aa11c185ebdc:6b28926c8c13aa11c185ebdd:dropped_off:6b28926c8c13aa11c185ebec` | 2026-12-21 02:44 | dropped_off |
| `attendance:6b2892d88c13aa11c185ecae:6b2892d88c13aa11c185ecaf:boarded:6b2892d88c13aa11c185ecba` | 2026-12-21 02:45 | boarded |
| `attendance:6b2892d88c13aa11c185ecae:6b2892d88c13aa11c185ecaf:dropped_off:6b2892d88c13aa11c185ecba` | 2026-12-21 02:45 | dropped_off |
| `deletion:6b2891918c13aa11c185e98e:rejected:6b28918f8c13aa11c185e97e` | 2026-12-21 02:40 | deletion_decided |
| `deletion:6b2891a98c13aa11c185ea3d:rejected:6b2891a78c13aa11c185ea32` | 2026-12-21 02:40 | deletion_decided |
| `deletion:6b2892178c13aa11c185eafa:rejected:6b2892158c13aa11c185eaf0` | 2026-12-21 02:42 | deletion_decided |
| `deletion:6b2892628c13aa11c185eb95:rejected:6b28925f8c13aa11c185eb85` | 2026-12-21 02:43 | deletion_decided |
| `deletion:6b28927a8c13aa11c185ec3e:rejected:6b2892788c13aa11c185ec34` | 2026-12-21 02:44 | deletion_decided |
| `deletion:6b2892e28c13aa11c185ecfb:rejected:6b2892e08c13aa11c185ecf1` | 2026-12-21 02:45 | deletion_decided |
| `trip_completed:6b288f6f8c13aa11c185e527:6b288f6f8c13aa11c185e533` | 2026-12-21 02:31 | trip_completed |
| `trip_completed:6b28901f8c13aa11c185e6bd:6b28901f8c13aa11c185e6cc` | 2026-12-21 02:34 | trip_completed |
| `trip_completed:6b2890aa8c13aa11c185e83e:6b2890ab8c13aa11c185e84a` | 2026-12-21 02:36 | trip_completed |
| `trip_started:6b288f3f8c13aa11c185e49a:6b288f408c13aa11c185e4a7` | 2026-12-21 02:30 | trip_started |
| `trip_started:6b288f6f8c13aa11c185e527:6b288f6f8c13aa11c185e533` | 2026-12-21 02:31 | trip_started |
| `trip_started:6b288f768c13aa11c185e55f:6b288f778c13aa11c185e56b` | 2026-12-21 02:31 | trip_started |
| `trip_started:6b288fb88c13aa11c185e5ba:6b288fb98c13aa11c185e5cd` | 2026-12-21 02:32 | trip_started |
| `trip_started:6b288fbe8c13aa11c185e5f7:6b288fbf8c13aa11c185e603` | 2026-12-21 02:32 | trip_started |
| `trip_started:6b28900c8c13aa11c185e64e:6b28900c8c13aa11c185e65a` | 2026-12-21 02:33 | trip_started |
| `trip_started:6b28901f8c13aa11c185e6bd:6b28901f8c13aa11c185e6cc` | 2026-12-21 02:34 | trip_started |
| `trip_started:6b2890278c13aa11c185e6f5:6b2890288c13aa11c185e701` | 2026-12-21 02:34 | trip_started |
| `trip_started:6b2890688c13aa11c185e756:6b2890698c13aa11c185e766` | 2026-12-21 02:35 | trip_started |
| `trip_started:6b28906e8c13aa11c185e790:6b28906e8c13aa11c185e79c` | 2026-12-21 02:35 | trip_started |
| `trip_started:6b2890788c13aa11c185e7c9:6b2890788c13aa11c185e7d5` | 2026-12-21 02:35 | trip_started |
| `trip_started:6b2890aa8c13aa11c185e83e:6b2890ab8c13aa11c185e84a` | 2026-12-21 02:36 | trip_started |
| `trip_started:6b2890b38c13aa11c185e876:6b2890b38c13aa11c185e882` | 2026-12-21 02:36 | trip_started |
| `trip_started:6b2890f48c13aa11c185e8b8:6b2890f48c13aa11c185e8c8` | 2026-12-21 02:37 | trip_started |
| `trip_started:6b2890f98c13aa11c185e8ef:6b2890f98c13aa11c185e8fb` | 2026-12-21 02:37 | trip_started |
| `trip_started:6b2891838c13aa11c185e92d:6b2891848c13aa11c185e939` | 2026-12-21 02:40 | trip_started |
| `trip_started:6b28919c8c13aa11c185e9c8:6b28919c8c13aa11c185e9d5` | 2026-12-21 02:40 | trip_started |
| `trip_started:6b28920c8c13aa11c185eaad:6b28920c8c13aa11c185eab9` | 2026-12-21 02:42 | trip_started |
| `trip_started:6b2892558c13aa11c185eb2e:6b2892568c13aa11c185eb3a` | 2026-12-21 02:43 | trip_started |
| `trip_started:6b28926c8c13aa11c185ebdc:6b28926c8c13aa11c185ebec` | 2026-12-21 02:43 | trip_started |
| `trip_started:6b2892d88c13aa11c185ecae:6b2892d88c13aa11c185ecba` | 2026-12-21 02:45 | trip_started |

## Addendum: closure of the two trips (24 December 2026, late evening)

The owner approved an administrative closure that tells no family and does not present the trips as completed. The app cannot do that:
- completing sends "Trip completed" to 108 parents;
- cancelling, which is possible after an interruption, sends "Trip cancelled" to the same 108 parents;
- interrupting alone leaves the trip unfinished.

Nothing was changed. See section "Final maintenance" in [final-report.md](../final-report.md).

The owner then decided to leave both trips unchanged. Their administrative closure is handed to the drawback rectification work on `enhance/safety-security`.
