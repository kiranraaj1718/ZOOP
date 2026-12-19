# Phase 7 test output

Recorded on 19 December 2026 (a Saturday). Browser tests ran for both cities, everything else with Coimbatore. Local paths are shortened.

## Scripts, backend, frontend and Python (npm test)

```text

> school-transport-platform@0.7.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai


> school-transport-platform@0.7.0 test:scripts
> node --test "scripts/tests/*.test.mjs"

✔ exists for at least one city (1.2106ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.4993ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.7026ms)
  ✔ contains no contact details that could be real (2.4366ms)
  ✔ places stops inside the service area and apart from each other (8.9058ms)
  ✔ links students, parents and stops in both directions (3.8498ms)
  ✔ has enough seats for every student (0.5434ms)
✔ demo data for chennai (19.4216ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.3998ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.537ms)
  ✔ contains no contact details that could be real (1.1463ms)
  ✔ places stops inside the service area and apart from each other (4.4195ms)
  ✔ links students, parents and stops in both directions (2.4265ms)
  ✔ has enough seats for every student (0.2325ms)
✔ demo data for coimbatore (10.8972ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (73.0093ms)
✔ downloads (74.4571ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.3712ms)
✔ database safety (0.5546ms)
▶ geography
  ✔ measures and moves points consistently (0.5364ms)
✔ geography (0.7509ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.6681ms)
✔ random numbers (0.8938ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 272.5519

> school-transport-platform@0.7.0 test:backend
> npm test -w backend


> @bell/backend@0.1.0 test
> vitest run


 RUN  v5.1.2 ./backend


 Test Files  27 passed (27)
      Tests  1182 passed | 1 skipped (1183)
   Start at  15:02:43
   Duration  317.21s (tests 92%, import 8%)


> school-transport-platform@0.7.0 test:frontend
> npm test -w frontend


> @bell/frontend@0.1.0 test
> vitest run


 RUN  v5.1.2 ./frontend


 Test Files  9 passed (9)
      Tests  59 passed (59)
   Start at  15:08:03
   Duration  5.26s (environment 64%, transform 23%, tests 8%, import 4%)


> school-transport-platform@0.7.0 test:ai
> node scripts/python.mjs -m pytest

============================= test session starts =============================
platform win32 -- Python 3.13.18, pytest-9.2.0, pluggy-1.7.0
rootdir: .\ai-ml
configfile: pyproject.toml
testpaths: tests
plugins: anyio-4.16.0
collected 26 items

tests\test_api.py ...........                                            [ 42%]
tests\test_dataset.py ..                                                 [ 50%]
tests\test_eta_baseline.py ..........                                    [ 88%]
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
======================= 26 passed, 4 warnings in 4.38s ========================
```

## Browser, Chennai

```text

Running 153 tests using 3 workers

  ok   2 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.3s)
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.8s)
  ok   4 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.5s)
  ok   6 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.5s)
  ok   5 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (5.6s)
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (1.8s)
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (3.2s)
  ok   9 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.7s)
  ok  10 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.4s)
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (1.9s)
  ok  13 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (312ms)
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (2.5s)
  ok   3 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (17.3s)
  ok  15 [mobile] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.2s)
  ok  16 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (2.9s)
  ok  17 [mobile] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.2s)
  ok  19 [mobile] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.3s)
  ok  14 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (9.2s)
  ok  20 [mobile] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.8s)
  ok  18 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.6s)
  ok  23 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.3s)
  ok  22 [mobile] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (9.1s)
  ok  25 [mobile] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.0s)
  ok  24 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (9.4s)
  ok  26 [mobile] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.3s)
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.6s)
  ok  27 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.6s)
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.5s)
  ok  30 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (2.9s)
  ok  31 [mobile] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.3s)
  ok  32 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.0s)
  ok  34 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.4s)
  -   35 [mobile] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  36 [mobile] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.5s)
  ok  37 [mobile] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.4s)
  ok  33 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (12.6s)
  ok  38 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.7s)
  ok  39 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (11.0s)
  ok  40 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.3s)
  ok  41 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (5.0s)
  ok  43 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (4.7s)
  ok  42 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.2s)
  ok  45 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (2.6s)
  ok  44 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.4s)
  ok  46 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.5s)
  ok  21 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  47 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.2s)
  ok  48 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (2.8s)
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.4s)
  ok  50 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.4s)
  ok  49 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (6.3s)
  ok  52 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.5s)
  ok  53 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (2.9s)
  ok  55 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (3.1s)
  ok  54 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.6s)
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.5s)
  ok  56 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (5.6s)
  ok  58 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (4.1s)
  ok  59 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (2.6s)
  ok  60 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (1.8s)
  ok  62 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.6s)
  ok  61 [tablet] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.4s)
  ok  64 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.0s)
  ok  66 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (355ms)
  ok  65 [tablet] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.2s)
  ok  67 [tablet] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.3s)
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.7s)
  ok  68 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (9.2s)
  ok  63 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (18.5s)
  ok  70 [tablet] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (10.9s)
  ok  72 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (2.9s)
  ok  73 [tablet] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.0s)
  ok  75 [tablet] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.2s)
  ok  74 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.1s)
  ok  76 [tablet] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.7s)
  ok  77 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.0s)
  ok  78 [tablet] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.5s)
  ok  80 [tablet] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.5s)
  ok  79 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (9.7s)
  ok  82 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.9s)
  ok  81 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (14.2s)
  ok  83 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.0s)
  ok  85 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.7s)
  ok  86 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)
  -   87 [tablet] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  88 [tablet] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.5s)
  ok  89 [tablet] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.5s)
  ok  84 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (10.9s)
  ok  91 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (4.9s)
  ok  92 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (4.6s)
  ok  90 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.3s)
  ok  93 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.0s)
  ok  94 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.4s)
  ok  71 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  95 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.1s)
  ok  98 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.3s)
  ok  97 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (6.1s)
  ok  99 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (2.7s)
  ok 101 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.5s)
  ok  96 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.4s)
  ok 103 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (3.0s)
  ok 102 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.4s)
  ok 100 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.5s)
  ok 104 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.6s)
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (3.1s)
  ok 106 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (4.1s)
  ok 108 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.5s)
  ok 107 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.1s)
  ok 110 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (3.1s)
  ok 112 [desktop] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.5s)
  ok 111 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (6.7s)
  ok 113 [desktop] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.2s)
  ok 114 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.0s)
  ok 115 [desktop] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.2s)
  ok 116 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.8s)
  ok 118 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.0s)
  ok 117 [desktop] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.8s)
  ok 119 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (337ms)
  ok 109 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (20.7s)
  ok 121 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (8.9s)
  ok 120 [desktop] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (9.2s)
  ok 122 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (3.2s)
  ok 124 [desktop] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.2s)
  ok 126 [desktop] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.6s)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.6s)
  ok 127 [desktop] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.9s)
  ok 128 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.1s)
  ok 129 [desktop] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.6s)
  ok 131 [desktop] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.4s)
  ok 130 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (9.1s)
  ok 133 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.0s)
  ok 132 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (14.2s)
  ok 134 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.0s)
  ok 136 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.7s)
  ok 137 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.4s)
  ok 135 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (11.9s)
  ok 139 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (4.9s)
  ok 140 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.1s)
  ok 141 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (4.8s)
  ok 142 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (3.6s)
  ok 143 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.2s)
  ok 123 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 145 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (5.6s)
  ok 138 [desktop] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks (37.7s)
  ok 147 [desktop] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.5s)
  ok 146 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.1s)
  ok 144 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.2s)
  ok 148 [desktop] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.5s)
  ok 149 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (3.7s)
  ok 150 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.3s)
  ok 151 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.0s)
  ok 152 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (3.0s)
  ok 153 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.5s)

  2 skipped
  151 passed (5.4m)
```

## Browser, Coimbatore

```text

Running 153 tests using 3 workers

  ok   3 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.5s)
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.6s)
  ok   4 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.6s)
  ok   6 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.1s)
  ok   5 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (5.9s)
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (3.2s)
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (1.9s)
  ok  10 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.7s)
  ok   9 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.6s)
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (1.9s)
  ok  13 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (279ms)
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (2.5s)
  ok   2 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (17.2s)
  ok  15 [mobile] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.2s)
  ok  16 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (2.9s)
  ok  17 [mobile] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.1s)
  ok  19 [mobile] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.0s)
  ok  14 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (8.9s)
  ok  20 [mobile] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.8s)
  ok  18 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.4s)
  ok  23 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.1s)
  ok  22 [mobile] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (8.5s)
  ok  25 [mobile] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (2.9s)
  ok  24 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (8.9s)
  ok  26 [mobile] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.3s)
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.6s)
  ok  27 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.5s)
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.4s)
  ok  30 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (2.9s)
  ok  31 [mobile] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.3s)
  ok  32 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.9s)
  ok  34 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.4s)
  -   35 [mobile] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  36 [mobile] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.4s)
  ok  37 [mobile] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.4s)
  ok  33 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (12.3s)
  ok  38 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.3s)
  ok  39 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (10.9s)
  ok  40 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.4s)
  ok  41 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (5.0s)
  ok  43 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (4.6s)
  ok  42 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.1s)
  ok  45 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (2.5s)
  ok  44 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.1s)
  ok  46 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.4s)
  ok  21 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  47 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.1s)
  ok  48 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (2.8s)
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.4s)
  ok  50 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.2s)
  ok  49 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (6.0s)
  ok  52 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.3s)
  ok  53 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.1s)
  ok  55 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (2.8s)
  ok  54 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.4s)
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.6s)
  ok  56 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (5.8s)
  ok  59 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (2.7s)
  ok  60 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (1.8s)
  ok  58 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (4.1s)
  ok  61 [tablet] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.3s)
  ok  62 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.7s)
  ok  65 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.4s)
  ok  64 [tablet] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.6s)
  ok  66 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (347ms)
  ok  67 [tablet] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.1s)
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.7s)
  ok  68 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (8.8s)
  ok  70 [tablet] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (9.1s)
  ok  63 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (19.2s)
  ok  72 [tablet] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.2s)
  ok  73 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (2.9s)
  ok  74 [tablet] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.4s)
  ok  76 [tablet] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.9s)
  ok  77 [tablet] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.6s)
  ok  75 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.5s)
  ok  78 [tablet] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.5s)
  ok  79 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.2s)
  ok  81 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (9.4s)
  ok  80 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (13.6s)
  ok  82 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.6s)
  ok  84 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.0s)
  ok  85 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.7s)
  ok  86 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)
  -   87 [tablet] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  83 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (11.2s)
  ok  88 [tablet] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.4s)
  ok  90 [tablet] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.5s)
  ok  89 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (5.0s)
  ok  92 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (4.7s)
  ok  93 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.0s)
  ok  91 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.4s)
  ok  94 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.3s)
  ok  71 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  95 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.3s)
  ok  96 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.4s)
  ok  99 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (2.7s)
  ok  97 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (6.4s)
  ok 100 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.5s)
  ok  98 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.6s)
  ok 102 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (3.4s)
  ok 101 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.4s)
  ok 103 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (3.0s)
  ok 104 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (3.1s)
  ok 106 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.5s)
  ok 105 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (4.0s)
  ok 107 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (2.5s)
  ok 109 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (2.8s)
  ok 108 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.2s)
  ok 111 [desktop] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (2.7s)
  ok 113 [desktop] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.5s)
  ok 112 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (6.4s)
  ok 114 [desktop] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.3s)
  ok 115 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.0s)
  ok 117 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (1.7s)
  ok 116 [desktop] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (2.9s)
  ok 118 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.0s)
  ok 120 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (335ms)
  ok 110 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (20.9s)
  ok 119 [desktop] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (9.2s)
  ok 121 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (8.7s)
  ok 122 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (3.0s)
  ok 123 [desktop] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.2s)
  ok 126 [desktop] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (3.6s)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (7.5s)
  ok 127 [desktop] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (3.7s)
  ok 129 [desktop] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (2.5s)
  ok 128 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.2s)
  ok 130 [desktop] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (2.6s)
  ok 131 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.0s)
  ok 133 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.0s)
  ok 132 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (14.3s)
  ok 134 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.1s)
  ok 136 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.8s)
  ok 137 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)
  ok 135 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (11.8s)
  ok 139 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (4.8s)
  ok 140 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (4.7s)
  ok 141 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.0s)
  ok 142 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (3.9s)
  ok 143 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.2s)
  ok 124 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 145 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (5.8s)
  ok 138 [desktop] › frontend\tests\e2e\simulator.spec.js:4:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks (38.0s)
  ok 144 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (14.0s)
  ok 146 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.0s)
  ok 147 [desktop] › frontend\tests\e2e\simulator.spec.js:47:1 › the simulator page fits every screen (2.7s)
  ok 150 [desktop] › frontend\tests\e2e\simulator.spec.js:54:1 › staff without the right do not get the simulator (1.5s)
  ok 148 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (3.3s)
  ok 149 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (3.9s)
  ok 151 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (9.2s)
  ok 152 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (2.8s)
  ok 153 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.4s)

  2 skipped
  151 passed (5.3m)
```

## The default dataset made again from the same seed

The dataset of 18 December was made again on 19 December into another folder and compared file by file.

```text
seconds 11.8
hash new cc74ce1519fc5f6b stored cc74ce1519fc5f6b SAME
trips.csv same
stop_events.csv same
gps.csv same
```

## Description of the default dataset (README.md)

```text
# Simulated dataset cc74ce1519fc5f6b

**Simulated trips. Results on this data say nothing reliable about real roads.**

Seed 42, 20 school days from 2026-10-05, scenario "mixed", simulator 1.0.0, cities coimbatore and chennai.

## Requirements of the specification

| Check | Result | Value |
|---|---|---|
| At least 100 trips | Met | 1280 |
| At least 5 buses | Met | 28 |
| At least 150 pickup locations | Met | 257 |
| Positions every 10 seconds | Met | all gaps are 10 s |
| Different weather | Met | clear, rain, heavy_rain |
| Different traffic | Met | faults, normal, rain, rush |
| Delays and early arrivals | Met | 396 over 5 min late, 576 early |

## Contents

1280 trips, 64 routes, 28 buses, 257 pickup locations, 466689 positions every 10 seconds (464110 with a GPS fix), 11940 stop visits.

Weather days: clear 16, rain 3, heavy_rain 1. Scenario days: faults 4, normal 12, rain 2, rush 2.

Delay at the end of a trip: median -2 s, 10% at most -441 s, 90% at most 964 s; 396 trips over 5 minutes late, 576 over a minute early. Late starts 121, breakdowns 96, trips with lost GPS 205, without network 198, duplicate positions 8167, out of order 4528, impossible jumps 2570.

Split by whole days: training 14, validation 3, test 3 days.

## Files

| File | SHA-256 |
|---|---|
| trips.csv | `0916f97de1a6e3d0ade65df9814ede7fc955cd873f4f6201d0d2b4e453df5ba6` |
| stop_events.csv | `e554b70567d596936fd3b37856d1b5f15bbf858d0f8638ef3a33927767a0b8a8` |
| gps.csv | `e618a593d8bdd2bde8736b1e75023e9edd82d44cc5def96ef069b1c3dc6caab6` |

`gps.csv` has the true place and speed (`true_*`) and what the phone reported (`lon`, `lat`, `accuracy_m`, empty while GPS was lost). `flags`: gps_lost, sent_late, out_of_order, duplicate, jump. A model may only use what a phone reports.
```

## Checks of the default dataset (manifest.json)

```json
{
  "counts": {
    "trips": 1280,
    "stopEvents": 11940,
    "gpsRows": 466689,
    "observed": 464110,
    "buses": 28,
    "pickupLocations": 257,
    "routes": 64
  },
  "coverage": {
    "weather": {
      "clear": 16,
      "rain": 3,
      "heavy_rain": 1
    },
    "scenarios": {
      "faults": 4,
      "normal": 12,
      "rain": 2,
      "rush": 2
    },
    "lateStarts": 121,
    "breakdowns": 96,
    "tripsWithGpsLoss": 205,
    "tripsOffline": 198,
    "duplicatePositions": 8167,
    "outOfOrderPositions": 4528,
    "jumps": 2570,
    "delayAtEndSeconds": {
      "p10": -441,
      "median": -2,
      "p90": 964,
      "over5Minutes": 396,
      "early": 576
    }
  },
  "split": {
    "train": [
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08",
      "2026-10-09",
      "2026-10-12",
      "2026-10-13",
      "2026-10-14",
      "2026-10-15",
      "2026-10-16",
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22"
    ],
    "validation": [
      "2026-10-23",
      "2026-10-26",
      "2026-10-27"
    ],
    "test": [
      "2026-10-28",
      "2026-10-29",
      "2026-10-30"
    ]
  },
  "validation": {
    "passed": true,
    "checks": [
      {
        "check": "At least 100 trips",
        "passed": true,
        "value": 1280
      },
      {
        "check": "At least 5 buses",
        "passed": true,
        "value": 28
      },
      {
        "check": "At least 150 pickup locations",
        "passed": true,
        "value": 257
      },
      {
        "check": "Positions every 10 seconds",
        "passed": true,
        "value": "all gaps are 10 s"
      },
      {
        "check": "Different weather",
        "passed": true,
        "value": "clear, rain, heavy_rain"
      },
      {
        "check": "Different traffic",
        "passed": true,
        "value": "faults, normal, rain, rush"
      },
      {
        "check": "Delays and early arrivals",
        "passed": true,
        "value": "396 over 5 min late, 576 early"
      }
    ]
  },
  "datasetHash": "cc74ce1519fc5f6b"
}
```

## Known vulnerabilities (npm audit)

```text
found 0 vulnerabilities
```
