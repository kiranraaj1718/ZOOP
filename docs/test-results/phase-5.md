# Phase 5 test output

Recorded on 18 December 2026. Browser tests ran for both cities, everything else with Coimbatore.

## Scripts, backend, frontend and Python (npm test)

```text
> school-transport-platform@0.5.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai
> school-transport-platform@0.5.0 test:scripts
> node --test "scripts/tests/*.test.mjs"
✔ exists for at least one city (0.8772ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.3054ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.6333ms)
  ✔ contains no contact details that could be real (2.3308ms)
  ✔ places stops inside the service area and apart from each other (7.4507ms)
  ✔ links students, parents and stops in both directions (2.3091ms)
  ✔ has enough seats for every student (0.3712ms)
✔ demo data for chennai (15.0909ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.4651ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.7586ms)
  ✔ contains no contact details that could be real (0.6984ms)
  ✔ places stops inside the service area and apart from each other (3.0495ms)
  ✔ links students, parents and stops in both directions (2.6745ms)
  ✔ has enough seats for every student (0.3031ms)
✔ demo data for coimbatore (8.5261ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (67.9105ms)
✔ downloads (69.3719ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.5399ms)
✔ database safety (0.7062ms)
▶ geography
  ✔ measures and moves points consistently (0.5123ms)
✔ geography (0.7308ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.4745ms)
✔ random numbers (0.6229ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 245.5911
> school-transport-platform@0.5.0 test:backend
> npm test -w backend
> @bell/backend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./backend
 Test Files  24 passed (24)
      Tests  1071 passed | 1 skipped (1072)
   Start at  14:26:16
   Duration  213.46s (tests 90%, import 10%)
> school-transport-platform@0.5.0 test:frontend
> npm test -w frontend
> @bell/frontend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./frontend
 Test Files  8 passed (8)
      Tests  50 passed (50)
   Start at  14:29:52
   Duration  2.63s (environment 76%, tests 10%, transform 7%, import 6%, worker 1%)
> school-transport-platform@0.5.0 test:ai
> node scripts/python.mjs -m pytest
============================= test session starts =============================
platform win32 -- Python 3.13.18, pytest-9.2.0, pluggy-1.7.0
rootdir: .\ai-ml
configfile: pyproject.toml
testpaths: tests
plugins: anyio-4.16.0
collected 24 items
tests\test_api.py ...........                                            [ 45%]
tests\test_eta_baseline.py ..........                                    [ 87%]
tests\test_libraries.py ...                                              [100%]
============================== warnings summary ===============================
.venv\Lib\site-packages\fastapi\testclient.py:1
  .\ai-ml\.venv\Lib\site-packages\fastapi\testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyPacked has no __module__ attribute
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyObject has no __module__ attribute
<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type swigvarlink has no __module__ attribute
-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
======================= 24 passed, 4 warnings in 2.88s ========================
```

## Browser, Chennai

```text
Running 129 tests using 6 workers
  ok   6 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (5.9s)
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.5s)
  ok   2 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (6.6s)
  ok   9 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.1s)
  ok   7 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.3s)
  ok  10 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.8s)
  ok  11 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (6.1s)
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (8.9s)
  ok  14 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (3.0s)
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (4.6s)
  ok  13 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.2s)
  ok  15 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.0s)
  ok  16 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (2.9s)
  ok  18 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.6s)
  ok  17 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (3.3s)
  ok  20 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (724ms)
  ok   4 [mobile] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (23.8s)
  ok   3 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (24.8s)
  ok  19 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.1s)
  ok  21 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.4s)
  ok  24 [mobile] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.0s)
  ok   5 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (28.2s)
  ok  26 [tablet] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.6s)
  ok  25 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.3s)
  ok  22 [mobile] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (6.6s)
  ok  27 [mobile] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.2s)
  ok  28 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.0s)
  ok  29 [tablet] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.5s)
  ok  32 [mobile] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (2.8s)
  ok  34 [tablet] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (4.0s)
  ok  35 [mobile] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.6s)
  ok  30 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (8.6s)
  ok  36 [tablet] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (3.8s)
  ok  38 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.9s)
  ok  23 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (18.1s)
  ok  40 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.4s)
  ok  31 [mobile] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (15.3s)
  ok  33 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (13.6s)
  ok  42 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (3.4s)
  ok  45 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (1.0s)
  ok  44 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.5s)
  ok  37 [mobile] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (14.1s)
  ok  41 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (10.0s)
  ok  43 [mobile] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (8.0s)
  ok  50 [mobile] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (2.4s)
  ok  39 [tablet] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (15.3s)
  ok  48 [mobile] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.5s)
  ok  49 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (8.4s)
  ok  52 [mobile] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (4.2s)
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.8s)
  ok  56 [tablet] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (4.6s)
  ok  55 [mobile] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (6.1s)
  ok  47 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.0s)
  ok  54 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (8.8s)
  ok  58 [mobile] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.7s)
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (7.2s)
  ok  61 [mobile] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.9s)
  ok  46 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (27.8s)
  ok  60 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (7.1s)
  ok  62 [tablet] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (4.3s)
  ok  59 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (9.5s)
  ok  64 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.3s)
  ok  63 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.8s)
  ok  66 [tablet] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.9s)
  ok  67 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.3s)
  ok  53 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (25.5s)
  ok  69 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.1s)
  ok  70 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.6s)
  ok  73 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.0s)
  ok  74 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.0s)
  ok  71 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.9s)
  ok  75 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.5s)
  ok  68 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (13.0s)
  ok  65 [tablet] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (18.4s)
  ok  76 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.1s)
  ok  78 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.1s)
  ok  79 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.5s)
  ok  81 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.8s)
  ok  84 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (3.1s)
  ok  82 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (4.7s)
  ok  80 [tablet] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (7.7s)
  ok  72 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (20.0s)
  ok  85 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (3.5s)
  ok  89 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (717ms)
  ok  86 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (4.1s)
  ok  91 [desktop] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.6s)
  ok  92 [desktop] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.9s)
  ok  83 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.1s)
  ok  88 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (11.5s)
  ok  93 [desktop] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (4.4s)
  ok  77 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (31.2s)
  ok  87 [tablet] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (16.9s)
  ok  96 [desktop] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.3s)
  ok  95 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (8.4s)
  ok  94 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (11.5s)
  ok  97 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.8s)
  ok  98 [tablet] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (7.6s)
  ok 103 [tablet] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (2.4s)
  ok 101 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.7s)
  ok  90 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (25.1s)
  ok 100 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (8.7s)
  ok 104 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.7s)
  ok 108 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.4s)
  ok  99 [desktop] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (15.3s)
  ok 102 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (12.9s)
  ok 106 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (6.8s)
  ok 109 [desktop] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.0s)
  ok 111 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.2s)
  ok 110 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.5s)
  ok 112 [desktop] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (3.5s)
  ok 105 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (15.7s)
  ok 114 [desktop] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (4.0s)
  ok 107 [desktop] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (17.7s)
  ok 116 [desktop] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.3s)
  ok 115 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (6.5s)
  ok 113 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.9s)
  ok 118 [desktop] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (2.7s)
  ok 117 [desktop] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (4.4s)
  ok 119 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.7s)
  ok 120 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.5s)
  ok 122 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.3s)
  ok 123 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.9s)
  ok 121 [desktop] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (9.9s)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.1s)
  ok 124 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.8s)
  ok 127 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.6s)
  ok 126 [desktop] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (4.5s)
  ok 128 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.4s)
  ok 129 [desktop] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (1.6s)
  129 passed (2.9m)
```

## Browser, Coimbatore

```text
Running 129 tests using 6 workers
  ok   2 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (5.8s)
  ok   1 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (6.1s)
  ok   5 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.1s)
  ok   7 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.0s)
  ok   8 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.1s)
  ok  10 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.4s)
  ok  11 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.1s)
  ok   9 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (7.0s)
  ok  14 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (3.2s)
  ok  13 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (4.7s)
  ok  12 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.1s)
  ok  15 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.0s)
  ok  18 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.6s)
  ok  16 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (3.3s)
  ok  17 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (3.4s)
  ok  19 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (632ms)
  ok   4 [mobile] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (22.8s)
  ok   6 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (23.8s)
  ok  20 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.7s)
  ok  21 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.6s)
  ok   3 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (26.2s)
  ok  25 [mobile] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (2.8s)
  ok  23 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.9s)
  ok  26 [tablet] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.0s)
  ok  22 [mobile] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (6.2s)
  ok  27 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.5s)
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.3s)
  ok  30 [tablet] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.2s)
  ok  33 [mobile] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.1s)
  ok  34 [tablet] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.2s)
  ok  29 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (7.8s)
  ok  35 [mobile] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (3.9s)
  ok  37 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.5s)
  ok  36 [tablet] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (3.9s)
  ok  39 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.2s)
  ok  24 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (17.7s)
  ok  32 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (11.8s)
  ok  41 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.9s)
  ok  31 [mobile] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (14.8s)
  ok  44 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (789ms)
  ok  43 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.0s)
  ok  42 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (8.7s)
  ok  38 [mobile] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (13.6s)
  ok  45 [mobile] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (7.8s)
  ok  40 [tablet] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (13.3s)
  ok  50 [mobile] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (2.3s)
  ok  49 [mobile] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.4s)
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.7s)
  ok  48 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (8.0s)
  ok  52 [mobile] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (4.6s)
  ok  53 [tablet] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (4.3s)
  ok  47 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (15.3s)
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (6.0s)
  ok  56 [mobile] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (6.1s)
  ok  55 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (9.3s)
  ok  60 [mobile] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.5s)
  ok  59 [tablet] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.6s)
  ok  46 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (26.3s)
  ok  58 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (8.8s)
  ok  62 [mobile] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.6s)
  ok  63 [tablet] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.8s)
  ok  61 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (6.3s)
  ok  64 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.9s)
  ok  65 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.7s)
  ok  66 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (4.2s)
  ok  54 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (22.3s)
  ok  70 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.2s)
  ok  69 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (4.7s)
  ok  73 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.6s)
  ok  74 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.1s)
  ok  71 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.5s)
  ok  67 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (12.6s)
  ok  75 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.4s)
  ok  76 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (8.5s)
  ok  79 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.1s)
  ok  78 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.3s)
  ok  68 [tablet] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (19.2s)
  ok  80 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (3.4s)
  ok  81 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (4.1s)
  ok  72 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (18.3s)
  ok  84 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.5s)
  ok  85 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.5s)
  ok  87 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.6s)
  ok  83 [tablet] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (6.8s)
  ok  89 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (1.0s)
  ok  88 [desktop] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.9s)
  ok  86 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (10.3s)
  ok  92 [desktop] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (4.3s)
  ok  82 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.3s)
  ok  94 [desktop] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.9s)
  ok  77 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (28.3s)
  ok  93 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (9.0s)
  ok  96 [desktop] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.6s)
  ok  90 [tablet] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (16.4s)
  ok  97 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.6s)
  ok  95 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (9.8s)
  ok 102 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.5s)
  ok 100 [tablet] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (7.1s)
  ok  98 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (9.0s)
  ok  91 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (24.2s)
  ok 104 [tablet] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (2.1s)
  ok 103 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.8s)
  ok 107 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.5s)
  ok 101 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (11.6s)
  ok  99 [desktop] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (13.9s)
  ok 105 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (6.7s)
  ok 109 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.8s)
  ok 111 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.9s)
  ok 110 [desktop] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (4.2s)
  ok 113 [desktop] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (3.3s)
  ok 106 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (15.4s)
  ok 114 [desktop] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (4.3s)
  ok 112 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.4s)
  ok 116 [desktop] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (2.8s)
  ok 108 [desktop] › frontend\tests\e2e\tracking.spec.js:81:1 › a driver runs a trip on the phone, also through a lost connection (16.9s)
  ok 115 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (5.8s)
  ok 118 [desktop] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (2.7s)
  ok 119 [desktop] › frontend\tests\e2e\tracking.spec.js:118:1 › a refused location is explained before the trip starts (4.0s)
  ok 117 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.4s)
  ok 120 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.4s)
  ok 122 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.1s)
  ok 124 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.7s)
  ok 123 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.3s)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.7s)
  ok 121 [desktop] › frontend\tests\e2e\tracking.spec.js:131:1 › the office sees the bus move on the live map and the trip page (9.9s)
  ok 126 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.5s)
  ok 128 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.3s)
  ok 127 [desktop] › frontend\tests\e2e\tracking.spec.js:167:1 › the trips of the day are counted from the trips themselves (4.2s)
  ok 129 [desktop] › frontend\tests\e2e\tracking.spec.js:175:1 › parents and drivers cannot open the office pages of tracking (1.5s)
  129 passed (2.9m)
```

## GPS load test (npm run test:gps-load)

```text
Test databases filled with the demonstration data of both cities
Left out 5 Marudhamalai: This trip cannot run: The fitness certificate has expired.
Left out 5 Thiruneermalai: This trip cannot run: The fitness certificate has expired.
20 buses running
{
  "buses": 20,
  "minutes": 10,
  "watchers": 5,
  "positionsSent": 1198,
  "results": {
    "accepted": 1198
  },
  "requestFailures": 0,
  "storeMs": {
    "median": 30,
    "p95": 42,
    "p99": 62,
    "max": 86
  },
  "deliveryMs": {
    "median": 29,
    "p95": 41,
    "p99": 61,
    "max": 84
  },
  "messagesReceived": 5990,
  "expectedMessages": 5990,
  "socketDisconnects": 0,
  "positionsStoredInTestDatabase": 1198,
  "backendCpuPercentOfOneCore": {
    "average": 3.8,
    "highest10s": 6.6
  },
  "backendMemoryMb": {
    "start": 205,
    "highest": 212,
    "end": 141
  },
  "backendErrorOutput": 0
}
exit 0
```

## Known vulnerabilities (npm audit)

```text
found 0 vulnerabilities
```
