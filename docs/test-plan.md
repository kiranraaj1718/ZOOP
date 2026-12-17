# Test plan

The overall approach and the acceptance criteria are in [05, sections 2 and 3](05-roadmap-tests-risks.md#2-test-strategy). This page lists the automated tests and says when each critical scenario from §24 of the specification will be covered.

## Running the tests

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Scripts, backend, frontend and Python tests | MongoDB running |
| `npm run test:e2e` | Browser tests at phone, tablet and desktop size | Everything running, after `npm run seed` |
| `npm run test:load` | Short k6 load test | Everything running |
| `npm run lint` | Code rules and formatting | – |

Backend tests use the databases `bell_test` and `bell_test_sim`, and stop if they are connected to anything else. The test with a real Redis is skipped while Redis is off. Browser tests use simulated accounts and remove the ones they create.

## Critical regression scenarios

Names are fixed now so that none is lost. "Started" means that the underlying mechanism already has a test.

| # | Scenario | Test name | Phase | State |
|---|---|---|---|---|
| R01 | Concurrent seat allocation | `R01 concurrent allocation never exceeds capacity` | 4 | Started: mechanism tested in `database.test.js` |
| R02 | Insufficient seats | `R02 no seats gives a reason and a waiting-list place` | 4 | Planned |
| R03 | Impossible route constraints | `R03 impossible problems are proven and explained` | 8 | Started: exact check tested in `test_libraries.py` |
| R04 | Unavailable buses | `R04 unavailable bus cannot be assigned` | 3 | Planned |
| R05 | Conflicting driver assignments | `R05 driver cannot have two trips at once` | 4 | Planned |
| R06 | Duplicate GPS updates | `R06 duplicate point is stored once` | 5 | Planned |
| R07 | Impossible GPS jumps | `R07 impossible jump is rejected` | 5 | Planned |
| R08 | Late GPS updates | `R08 late point enters history only` | 5 | Planned |
| R09 | GPS after trip completion | `R09 point recorded after completion is refused` | 5 | Planned |
| R10 | Unauthorised parent tracking | `R10 parent cannot open another child's trip` | 6 | Started: access to another child is refused in `access.test.js` |
| R11 | Unauthorised Socket.IO subscriptions | `R11 subscription without permission is refused` | 6 | Started: connections without login are refused, and closed when a session ends, in `users.test.js` |
| R12 | Duplicate delay events | `R12 continuing delay creates one event` | 10 | Planned |
| R13 | Notification retry failures | `R13 failed delivery is retried, then reported` | 10 | Planned |
| R14 | AI service unavailable | `R14 trip continues with baseline ETA` | 9 | Started: health check reports it as degraded |
| R15 | Redis unavailable | `R15 tracking continues from MongoDB` | 6 | Started: cache tests in `cache.test.js` |
| R16 | Network loss and reconnection | `R16 queued points arrive once and in order` | 5 | Planned |
| R17 | Scoped data deletion | `R17 deleting one sibling keeps the other` | 13 | Planned |
| R18 | Multiple simultaneous trips | `R18 twenty trips stay separate` | 14 | Planned |

## Phase 2 scenarios

| Scenario from the approval | Test file in `backend/tests/integration` |
|---|---|
| Valid and invalid login, rate limiting, simultaneous logins | `login.test.js` |
| Expired access token, rotation, reuse, revoked session, password change | `login.test.js` |
| Duplicate registration, deactivation, reactivation, password reset | `users.test.js` |
| Database interruption | `users.test.js`, and by stopping the real database |
| Every address against every role, and against visitors | `access.test.js` |
| Parent and another child, driver and another driver, gaining power | `access.test.js` |
| Repeated seeding | `seed.test.js` |
| First administrator | `create-admin.test.js` |
| Login, roles and account handling at three screen sizes, with accessibility checks | `frontend/tests/e2e/accounts.spec.js` |
