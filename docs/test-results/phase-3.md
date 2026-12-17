# Phase 3 test output

Recorded on 17 December 2026. Browser tests ran for both cities, everything else with Coimbatore.

## Code rules, scripts, backend, frontend and Python (npm run lint, npm test)

```text
> school-transport-platform@0.3.0 lint
> eslint . && prettier --check .
Checking formatting...
[warn] README.md
[warn] Code style issues found in the above file. Run Prettier with --write to fix.
> school-transport-platform@0.3.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai
> school-transport-platform@0.3.0 test:scripts
> node --test "scripts/tests/*.test.mjs"
✔ exists for at least one city (1.3273ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.4798ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.8052ms)
  ✔ contains no contact details that could be real (1.4966ms)
  ✔ places stops inside the service area and apart from each other (9.0219ms)
  ✔ links students, parents and stops in both directions (3.9058ms)
  ✔ has enough seats for every student (0.3594ms)
✔ demo data for chennai (19.1895ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.2067ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.9702ms)
  ✔ contains no contact details that could be real (0.8506ms)
  ✔ places stops inside the service area and apart from each other (3.9353ms)
  ✔ links students, parents and stops in both directions (2.234ms)
  ✔ has enough seats for every student (0.294ms)
✔ demo data for coimbatore (9.0216ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (76.9505ms)
✔ downloads (78.2748ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.4249ms)
✔ database safety (0.6255ms)
▶ geography
  ✔ measures and moves points consistently (0.5338ms)
✔ geography (0.7777ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.682ms)
✔ random numbers (0.8565ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 265.5648
> school-transport-platform@0.3.0 test:backend
> npm test -w backend
> @bell/backend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./backend
 Test Files  16 passed (16)
      Tests  640 passed | 1 skipped (641)
   Start at  15:40:12
   Duration  66.07s (tests 79%, import 20%, transform 1%)
> school-transport-platform@0.3.0 test:frontend
> npm test -w frontend
> @bell/frontend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./frontend
 Test Files  7 passed (7)
      Tests  29 passed (29)
   Start at  15:41:20
   Duration  3.46s (environment 81%, tests 9%, transform 6%, import 4%)
> school-transport-platform@0.3.0 test:ai
> node scripts/python.mjs -m pytest
============================= test session starts =============================
platform win32 -- Python 3.13.18, pytest-9.2.0, pluggy-1.7.0
rootdir: C:\project\bell\ai-ml
configfile: pyproject.toml
testpaths: tests
plugins: anyio-4.16.0
collected 14 items
tests\test_api.py ...........                                            [ 78%]
tests\test_libraries.py ...                                              [100%]
============================== warnings summary ===============================
.venv\Lib\site-packages\fastapi\testclient.py:1
  C:\project\bell\ai-ml\.venv\Lib\site-packages\fastapi\testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyPacked has no __module__ attribute
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyObject has no __module__ attribute
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type swigvarlink has no __module__ attribute
-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
======================= 14 passed, 4 warnings in 3.77s ========================
```

## Browser, coimbatore (npm run test:e2e)

```text

Running 93 tests using 6 workers

  ok  2 [mobile] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (7.4s)
  ok  4 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (7.3s)
  ok  5 [tablet] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (7.8s)
  ok  3 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (8.2s)
  ok  7 [mobile] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (3.2s)
  ok  9 [tablet] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (2.8s)
  ok 11 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (5.8s)
  ok 12 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (7.3s)
  ok 10 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (10.5s)
  ok 15 [mobile] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (4.5s)
  ok 13 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (6.9s)
  ok 14 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (6.1s)
  ok  8 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (16.6s)
  ok 16 [mobile] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.8s)
  ok 19 [tablet] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (2.7s)
  ok 18 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (3.8s)
  ok 17 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (5.2s)
  ok 21 [tablet] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.6s)
  ok 20 [mobile] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (4.3s)
  ok 25 [mobile] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (1.1s)
  ok 22 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (3.8s)
  ok 23 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (5.3s)
  ok 24 [tablet] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (4.1s)
  ok 28 [tablet] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (769ms)
  ok 26 [tablet] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (3.5s)
  ok  1 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (35.4s)
  ok  6 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (36.3s)
  ok 27 [mobile] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (4.4s)
  ok 29 [tablet] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (3.4s)
  ok 30 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (6.4s)
  ok 33 [mobile] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (3.8s)
  ok 34 [tablet] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (4.0s)
  ok 31 [desktop] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (6.1s)
  ok 32 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (7.3s)
  ok 39 [desktop] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (2.2s)
  ok 35 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (5.6s)
  ok 37 [mobile] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (3.7s)
  ok 38 [tablet] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (3.9s)
  ok 43 [mobile] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (5.1s)
  ok 41 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (7.0s)
  ok 42 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (10.8s)
  ok 46 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (6.5s)
  ok 47 [desktop] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.5s)
  ok 36 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (19.0s)
  ok 40 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (17.7s)
  ok 44 [tablet] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (16.0s)
  ok 49 [desktop] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (3.2s)
  ok 48 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (5.6s)
  ok 52 [tablet] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (4.4s)
  ok 50 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.3s)
  ok 51 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.3s)
  ok 53 [desktop] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (4.9s)
  ok 58 [desktop] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (803ms)
  ok 54 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (5.1s)
  ok 45 [mobile] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (20.0s)
  ok 55 [tablet] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (5.5s)
  ok 60 [desktop] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (5.5s)
  ok 61 [mobile] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (7.1s)
  ok 63 [desktop] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (4.3s)
  ok 62 [tablet] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (7.1s)
  ok 65 [desktop] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (4.0s)
  ok 66 [tablet] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (4.0s)
  ok 64 [mobile] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (6.1s)
  ok 57 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (18.3s)
  ok 56 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (19.3s)
  ok 68 [tablet] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (4.1s)
  ok 67 [desktop] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (5.8s)
  ok 69 [mobile] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (7.3s)
  ok 73 [mobile] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (4.0s)
  ok 70 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.5s)
  ok 71 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.9s)
  ok 59 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (29.4s)
  ok 74 [mobile] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (3.6s)
  ok 75 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.9s)
  ok 76 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.8s)
  ok 77 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.3s)
  ok 72 [desktop] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (14.6s)
  ok 78 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.9s)
  ok 79 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.1s)
  ok 82 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.9s)
  ok 83 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.5s)
  ok 81 [desktop] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (4.4s)
  ok 84 [desktop] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (3.5s)
  ok 80 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (9.8s)
  ok 86 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.4s)
  ok 85 [desktop] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (4.5s)
  ok 88 [desktop] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (2.6s)
  ok 89 [desktop] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (2.4s)
  ok 87 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (8.8s)
  ok 90 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.1s)
  ok 91 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.0s)
  ok 92 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.6s)
  ok 93 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)

  93 passed (2.3m)
```

## Browser, chennai (npm run test:e2e)

```text

Running 93 tests using 6 workers

  ok  4 [tablet] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (6.3s)
  ok  3 [mobile] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (7.2s)
  ok  5 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (7.2s)
  ok  1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (7.8s)
  ok  7 [tablet] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (2.2s)
  ok  8 [mobile] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (2.9s)
  ok 11 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (6.2s)
  ok  9 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (8.5s)
  ok 12 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (6.1s)
  ok 10 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.3s)
  ok 14 [tablet] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (2.5s)
  ok 13 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (5.2s)
  ok 16 [mobile] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.1s)
  ok 17 [tablet] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.9s)
  ok 15 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (5.3s)
  ok 19 [mobile] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.5s)
  ok 18 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (4.1s)
  ok 20 [tablet] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (2.9s)
  ok 24 [tablet] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (905ms)
  ok 21 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (4.0s)
  ok 22 [mobile] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.6s)
  ok 26 [mobile] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (722ms)
  ok 23 [tablet] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (4.1s)
  ok 25 [mobile] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (4.1s)
  ok  2 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (31.7s)
  ok 28 [tablet] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (4.1s)
  ok  6 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (31.6s)
  ok 30 [mobile] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (3.9s)
  ok 27 [desktop] › frontend\tests\e2e\accounts.spec.js:17:1 › the login page explains a wrong password without saying what was wrong (5.1s)
  ok 29 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.3s)
  ok 32 [tablet] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (3.3s)
  ok 34 [mobile] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (3.1s)
  ok 35 [desktop] › frontend\tests\e2e\accounts.spec.js:24:1 › simulated accounts cannot log in to real data (2.7s)
  ok 31 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.4s)
  ok 33 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.1s)
  ok 37 [tablet] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (3.7s)
  ok 38 [mobile] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (4.3s)
  ok 39 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › superAdmin sees the home page and menu of that role (5.9s)
  ok 42 [tablet] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (4.1s)
  ok 36 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.1s)
  ok 43 [mobile] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (4.3s)
  ok 44 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › admin sees the home page and menu of that role (4.6s)
  ok 46 [desktop] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.1s)
  ok 49 [desktop] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.7s)
  ok 40 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (14.0s)
  ok 48 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › driver sees the home page and menu of that role (4.0s)
  ok 41 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (14.0s)
  ok 50 [desktop] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.6s)
  ok 54 [desktop] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (993ms)
  ok 52 [desktop] › frontend\tests\e2e\accounts.spec.js:39:3 › parent sees the home page and menu of that role (3.9s)
  ok 51 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.4s)
  ok 53 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.3s)
  ok 45 [tablet] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (14.5s)
  ok 56 [desktop] › frontend\tests\e2e\accounts.spec.js:48:1 › a typed address does not open a page that the role may not see (4.1s)
  ok 47 [mobile] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (15.2s)
  ok 60 [desktop] › frontend\tests\e2e\accounts.spec.js:54:1 › a login survives a reload, and a logout does not (3.6s)
  ok 59 [tablet] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (5.5s)
  ok 61 [mobile] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (4.7s)
  ok 62 [desktop] › frontend\tests\e2e\accounts.spec.js:66:1 › a logout in one tab logs out the other tab (3.8s)
  ok 63 [tablet] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (4.5s)
  ok 64 [mobile] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (4.7s)
  ok 65 [desktop] › frontend\tests\e2e\accounts.spec.js:77:1 › an ended session leads to the login page and back to the same place (3.9s)
  ok 57 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (15.8s)
  ok 58 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.0s)
  ok 66 [tablet] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (7.1s)
  ok 67 [mobile] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (6.2s)
  ok 71 [tablet] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (4.1s)
  ok 72 [mobile] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (4.3s)
  ok 55 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (27.1s)
  ok 70 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (9.3s)
  ok 69 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.2s)
  ok 73 [tablet] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (3.9s)
  ok 74 [mobile] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (3.5s)
  ok 68 [desktop] › frontend\tests\e2e\accounts.spec.js:89:1 › an administrator registers a driver, who activates the account and is later deactivated (14.1s)
  ok 75 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (3.9s)
  ok 76 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.9s)
  ok 77 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.6s)
  ok 78 [desktop] › frontend\tests\e2e\accounts.spec.js:140:1 › search and filters find people (3.3s)
  ok 80 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.1s)
  ok 81 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.0s)
  ok 83 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.8s)
  ok 84 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.8s)
  ok 82 [desktop] › frontend\tests\e2e\accounts.spec.js:152:1 › the account page shows sessions, activity and a checked password form (3.2s)
  ok 79 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (8.4s)
  ok 85 [desktop] › frontend\tests\e2e\accounts.spec.js:164:1 › a Super Admin adds and deletes a role (3.7s)
  ok 86 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.0s)
  ok 87 [desktop] › frontend\tests\e2e\accounts.spec.js:181:1 › the audit log can be filtered (2.5s)
  ok 89 [desktop] › frontend\tests\e2e\accounts.spec.js:189:1 › the notification panel and account menu work with the keyboard (2.3s)
  ok 88 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (8.2s)
  ok 90 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.2s)
  ok 91 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.0s)
  ok 92 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.5s)
  ok 93 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)

  93 passed (2.0m)
```

## Known vulnerabilities (npm audit)

```text
found 0 vulnerabilities
```

## Load test of the health checks (npm run test:load)

```text
    ✓ 'rate==1' rate=100.00%
    http_req_duration
    ✓ 'p(95)<250' p(95)=2.69ms
    http_req_failed
    ✓ 'rate==0' rate=0.00%
    checks_total.......: 103886  6924.77836/s
    ✓ backend answers
    ✓ every service is up
    http_req_duration..............: avg=1.35ms min=0s    med=1.08ms max=27.45ms p(90)=2.21ms p(95)=2.69ms
    http_req_failed................: 0.00%  0 out of 103886
    iterations.....................: 51943  3462.38918/s
```
