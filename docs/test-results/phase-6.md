# Phase 6 test output

Recorded on 18 December 2026. Browser tests ran for both cities, everything else with Coimbatore.

## Scripts, backend, frontend and Python (npm test)

```text
> school-transport-platform@0.5.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai
> school-transport-platform@0.5.0 test:scripts
> node --test "scripts/tests/*.test.mjs"
✔ exists for at least one city (0.4722ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.17ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.8097ms)
  ✔ contains no contact details that could be real (1.7701ms)
  ✔ places stops inside the service area and apart from each other (5.2716ms)
  ✔ links students, parents and stops in both directions (1.6173ms)
  ✔ has enough seats for every student (0.2088ms)
✔ demo data for chennai (10.3049ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.1365ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.4979ms)
  ✔ contains no contact details that could be real (0.3023ms)
  ✔ places stops inside the service area and apart from each other (1.8366ms)
  ✔ links students, parents and stops in both directions (0.8078ms)
  ✔ has enough seats for every student (0.1327ms)
✔ demo data for coimbatore (4.0092ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (43.8213ms)
✔ downloads (44.5646ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.207ms)
✔ database safety (0.2819ms)
▶ geography
  ✔ measures and moves points consistently (0.3774ms)
✔ geography (0.5448ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.3111ms)
✔ random numbers (0.4443ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 147.3837
> school-transport-platform@0.5.0 test:backend
> npm test -w backend
> @bell/backend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./backend
 Test Files  25 passed (25)
      Tests  1118 passed | 1 skipped (1119)
   Start at  21:57:03
   Duration  134.87s (tests 90%, import 10%)
> school-transport-platform@0.5.0 test:frontend
> npm test -w frontend
> @bell/frontend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./frontend
 Test Files  9 passed (9)
      Tests  59 passed (59)
   Start at  21:59:19
   Duration  3.13s (environment 81%, transform 9%, tests 5%, import 4%)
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
======================= 24 passed, 4 warnings in 2.43s ========================
```

## Browser, Chennai

```text
Running 144 tests using 6 workers
  ok   3 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (6.3s)
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.7s)
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.9s)
  ok   9 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (4.8s)
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (7.7s)
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.7s)
  ok  10 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.7s)
  ok   2 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (17.9s)
  ok  12 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.2s)
  ok  13 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.1s)
  ok  15 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.5s)
  ok  17 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (609ms)
  ok   5 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (22.2s)
  ok  16 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (3.5s)
  ok   6 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (24.0s)
  ok   4 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (27.2s)
  ok  20 [mobile] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (3.1s)
  ok  18 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (5.6s)
  ok  19 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.7s)
  ok  23 [mobile] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.7s)
  ok  25 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.9s)
  ok  22 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.5s)
  ok  26 [mobile] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.6s)
  ok  27 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (4.3s)
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (3.5s)
  ok  30 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.0s)
  ok  24 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (12.1s)
  ok  21 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (15.7s)
  ok  28 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (10.2s)
  ok  32 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.5s)
  ok  36 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (3.2s)
  ok  35 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.8s)
  ok  33 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (7.2s)
  ok  34 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (8.0s)
  ok  31 [mobile] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (12.1s)
  ok  37 [tablet] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (3.3s)
  ok  39 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (2.1s)
  ok  42 [tablet] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (3.3s)
  ok  41 [mobile] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (5.0s)
  ok  40 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (6.9s)
  ok  44 [tablet] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (3.3s)
  ok  43 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.4s)
  ok  45 [mobile] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (5.4s)
  ok  47 [tablet] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (5.0s)
  ok  38 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (14.4s)
  ok  46 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (7.7s)
  ok  48 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (7.6s)
  ok  49 [mobile] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (5.3s)
  ok  53 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.6s)
  ok  54 [mobile] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (3.5s)
  ok  55 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.1s)
  ok  52 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (5.8s)
  ok  51 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (8.2s)
  ok  57 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.4s)
  ok  56 [mobile] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.3s)
  ok  60 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (553ms)
  ok  58 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.0s)
  ok  59 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.4s)
  ok  50 [tablet] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (12.6s)
  ok  63 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.5s)
  ok  65 [tablet] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (4.3s)
  ok  66 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.3s)
  ok  67 [tablet] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (4.3s)
  ok  61 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (12.9s)
  ok  14 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (6.4s)
  ok  72 [tablet] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (3.6s)
  ok  71 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (9.0s)
  ok  64 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (21.5s)
  ok  73 [tablet] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.6s)
  ok  62 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (25.2s)
  ok  68 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (18.0s)
  ok  74 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (6.9s)
  ok  76 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (4.2s)
  ok  77 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.6s)
  ok  80 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.9s)
  ok  78 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (4.9s)
  ok  79 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (5.7s)
  ok  82 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (4.8s)
  ok  75 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (15.0s)
  ok  84 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.5s)
  ok  85 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.2s)
  ok  81 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (12.1s)
  ok  87 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.4s)
  ok  86 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (8.9s)
  ok  90 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (5.0s)
  ok  83 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (16.7s)
  ok  89 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (7.4s)
  ok  88 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.7s)
  ok  92 [desktop] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (3.2s)
  ok  95 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.3s)
  ok  91 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (7.1s)
  ok  96 [desktop] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (3.5s)
  ok  97 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.9s)
  ok  93 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (7.7s)
  ok 101 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (2.0s)
  ok  99 [desktop] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (3.5s)
  ok 100 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (3.7s)
  ok 103 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (558ms)
  ok  98 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (8.1s)
  ok 102 [desktop] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (3.5s)
  ok  94 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (14.2s)
  ok 106 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (6.6s)
  ok 109 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.2s)
  ok 108 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (8.1s)
  ok 104 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (12.6s)
  ok 107 [desktop] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (12.2s)
  ok 110 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.6s)
  ok 113 [desktop] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (4.2s)
  ok 114 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.7s)
  ok  70 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 116 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.2s)
  ok 115 [desktop] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (4.3s)
  ok 105 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (26.4s)
  ok 119 [desktop] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (5.6s)
  ok 117 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (9.4s)
  ok 120 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (3.8s)
  ok 121 [desktop] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (3.3s)
  ok 112 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (19.9s)
  ok 124 [desktop] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.1s)
  ok 122 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (6.8s)
  ok 123 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (9.1s)
  ok 126 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (4.4s)
  ok 118 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (16.9s)
  ok 127 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.7s)
  ok 128 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (4.2s)
  ok 125 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (13.5s)
  ok 131 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (5.6s)
  ok 129 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.3s)
  ok 130 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (10.7s)
  ok 132 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.8s)
  ok 134 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (5.1s)
  ok 133 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.4s)
  ok 136 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.8s)
  ok 137 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.4s)
  ok 135 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.4s)
  ok 138 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.9s)
  ok 140 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.6s)
  ok 139 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (4.4s)
  ok 141 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.3s)
  ok 111 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 142 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (5.8s)
  ok 143 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.2s)
  ok 144 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (3.7s)
  144 passed (3.8m)
```

## Browser, Coimbatore (repeated run, see the report)

```text
Running 144 tests using 6 workers
  ok   3 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (6.6s)
  ok   4 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.6s)
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.4s)
  ok   9 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (6.5s)
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.3s)
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (3.0s)
  ok  10 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.4s)
  ok   2 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (20.3s)
  ok  12 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.2s)
  ok  13 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.2s)
  ok   5 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (23.6s)
  ok  15 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.7s)
  ok  18 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (601ms)
  ok   6 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (24.7s)
  ok  16 [mobile] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (3.5s)
  ok   1 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (28.1s)
  ok  17 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (5.0s)
  ok  21 [mobile] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (3.4s)
  ok  20 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.4s)
  ok  25 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.8s)
  ok  22 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.0s)
  ok  24 [mobile] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.7s)
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.6s)
  ok  26 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (4.2s)
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (3.3s)
  ok  19 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (14.9s)
  ok  23 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (11.6s)
  ok  30 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.3s)
  ok  27 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (11.5s)
  ok  34 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.4s)
  ok  33 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (6.2s)
  ok  36 [tablet] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (3.2s)
  ok  35 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.7s)
  ok  32 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (8.5s)
  ok  37 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (2.2s)
  ok  38 [tablet] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (3.2s)
  ok  31 [mobile] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (13.8s)
  ok  42 [tablet] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (2.9s)
  ok  41 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (3.7s)
  ok  40 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (7.1s)
  ok  44 [tablet] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (2.7s)
  ok  43 [mobile] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (4.0s)
  ok  47 [tablet] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (4.3s)
  ok  39 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (13.3s)
  ok  48 [mobile] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (5.3s)
  ok  45 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (7.3s)
  ok  46 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (7.7s)
  ok  52 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.4s)
  ok  54 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.3s)
  ok  51 [mobile] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (5.0s)
  ok  53 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (5.3s)
  ok  50 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (7.8s)
  ok  55 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.9s)
  ok  59 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (557ms)
  ok  56 [mobile] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (3.5s)
  ok  57 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.0s)
  ok  49 [tablet] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (11.3s)
  ok  58 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.4s)
  ok  61 [mobile] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.0s)
  ok  62 [tablet] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.8s)
  ok  64 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.0s)
  ok  67 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.1s)
  ok  65 [tablet] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (4.9s)
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (6.0s)
  ok  14 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  63 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (15.7s)
  ok  70 [tablet] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (4.5s)
  ok  73 [tablet] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.4s)
  ok  60 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (26.0s)
  ok  71 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (9.3s)
  ok  66 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (22.7s)
  ok  68 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (18.2s)
  ok  74 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.1s)
  ok  75 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (3.1s)
  ok  80 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (1.9s)
  ok  78 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (5.1s)
  ok  76 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (7.8s)
  ok  81 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › superAdmin sees the home page and menu of that role (4.1s)
  ok  83 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (6.5s)
  ok  84 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › admin sees the home page and menu of that role (4.9s)
  ok  79 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (11.0s)
  ok  85 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › driver sees the home page and menu of that role (3.5s)
  ok  77 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (16.1s)
  ok  86 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.1s)
  ok  82 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (13.6s)
  ok  87 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (4.9s)
  ok  88 [desktop] › frontend\tests\e2e\accounts.spec.js:44:3 › parent sees the home page and menu of that role (5.1s)
  ok  93 [desktop] › frontend\tests\e2e\accounts.spec.js:53:1 › a typed address does not open a page that the role may not see (4.1s)
  ok  89 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (10.7s)
  ok  91 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (8.2s)
  ok  92 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (8.7s)
  ok  94 [desktop] › frontend\tests\e2e\accounts.spec.js:59:1 › a login survives a reload, and a logout does not (3.3s)
  ok  96 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (2.1s)
  ok  97 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size (2.9s)
  ok  98 [desktop] › frontend\tests\e2e\accounts.spec.js:71:1 › a logout in one tab logs out the other tab (3.4s)
  ok  99 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back (2.4s)
  ok  90 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.0s)
  ok  95 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (8.1s)
  ok 101 [desktop] › frontend\tests\e2e\accounts.spec.js:82:1 › an ended session leads to the login page and back to the same place (4.1s)
  ok 102 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained (2.8s)
  ok 106 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login (611ms)
  ok 104 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (7.6s)
  ok 103 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (9.2s)
  ok 109 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.0s)
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:94:1 › an administrator registers a driver, who activates the account and is later deactivated (12.8s)
  ok 108 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (6.6s)
  ok 110 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.2s)
  ok 107 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends (13.3s)
  ok 113 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.1s)
  ok 112 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.2s)
  ok 111 [desktop] › frontend\tests\e2e\accounts.spec.js:145:1 › search and filters find people (3.9s)
  ok 115 [desktop] › frontend\tests\e2e\accounts.spec.js:157:1 › the account page shows sessions, activity and a checked password form (4.5s)
  ok 100 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (25.5s)
  ok  72 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 118 [desktop] › frontend\tests\e2e\accounts.spec.js:169:1 › a Super Admin adds and deletes a role (4.7s)
  ok 119 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.3s)
  ok 121 [desktop] › frontend\tests\e2e\accounts.spec.js:186:1 › the audit log can be filtered (3.3s)
  ok 120 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (7.9s)
  ok 123 [desktop] › frontend\tests\e2e\accounts.spec.js:194:1 › the notification panel and account menu work with the keyboard (3.0s)
  ok 122 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (9.2s)
  ok 117 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection (18.0s)
  ok 124 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (6.2s)
  ok 116 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (19.4s)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (3.7s)
  ok 126 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts (4.6s)
  ok 127 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (5.1s)
  ok 129 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.7s)
  ok 128 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (13.5s)
  ok 130 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page (10.6s)
  ok 131 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.9s)
  ok 133 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves (5.9s)
  ok 132 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (6.7s)
  ok 135 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking (1.7s)
  ok 134 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.3s)
  ok 137 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.9s)
  ok 136 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.2s)
  ok 138 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.6s)
  ok 139 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (4.8s)
  ok 140 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (3.7s)
  ok 141 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.1s)
  ok 114 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 142 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy (5.5s)
  ok 143 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser (5.0s)
  ok 144 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport (3.5s)
  144 passed (3.9m)
```

## GPS load test with 200 parents (npm run test:gps-load)

```text
Test databases filled with the demonstration data of both cities
Left out 5 Marudhamalai: This trip cannot run: The fitness certificate has expired.
Left out 5 Thiruneermalai: This trip cannot run: The fitness certificate has expired.
20 buses running
200 parents follow 20 buses, up to 10 on one bus
{
  "buses": 20,
  "minutes": 10,
  "positionsPlanned": 1200,
  "officeScreens": 5,
  "parents": 200,
  "positionsSent": 1200,
  "results": {
    "accepted": 1200
  },
  "requestFailures": 0,
  "storeMs": {
    "median": 25,
    "p95": 43,
    "p99": 53,
    "max": 77
  },
  "officeDeliveryMs": {
    "median": 23,
    "p95": 43,
    "p99": 52,
    "max": 96
  },
  "messagesReceived": 6000,
  "expectedMessages": 6000,
  "parentDeliveryMs": {
    "median": 25,
    "p95": 50,
    "p99": 59,
    "max": 109
  },
  "parentPositionsReceived": 12000,
  "parentPositionsExpected": 12000,
  "parentMessagesAboutOtherBuses": 0,
  "parentsOver5Seconds": 0,
  "socketDisconnects": 0,
  "positionsStoredInTestDatabase": 1200,
  "backendCpuPercentOfOneCore": {
    "average": 4.6,
    "highest10s": 18.9
  },
  "databaseCpuPercentOfOneCore": 6.6,
  "backendMemoryMb": {
    "start": 222,
    "highest": 222,
    "end": 197
  },
  "backendErrorOutput": 0
}
exit 0
```

## Correction of the 12 demonstration routes

```text
in conflict before: COI-M15 05:50-06:40, COI-M16 06:14-07:05, COI-M13 07:00-08:15, COI-M14 07:25-08:15, COI-E13 15:45-16:49, COI-E14 15:45-16:45, COI-E15 17:15-18:19, COI-E16 17:15-18:18
COI-M15 published 200 version 1 -> 2 school time 06:40 -> 06:25 now 05:35 - 06:25
COI-M16 published 200 version 1 -> 2 school time 07:05 -> 06:50 now 05:59 - 06:50
COI-E15 published 200 version 1 -> 2 school time 17:15 -> 17:30 now 17:30 - 18:34
COI-E16 published 200 version 1 -> 2 school time 17:15 -> 17:20 now 17:20 - 18:23
in conflict after: 0 | other problems: COI-M05: The fitness certificate has expired.; COI-E05: The fitness certificate has expired.
  COI-M15 v2 05:35 06:25 Bus 13 26 students
  COI-M16 v2 05:59 06:50 Bus 14 34 students
  COI-M13 v1 07:00 08:15 Bus 13 45 students
  COI-M14 v1 07:25 08:15 Bus 14 42 students
  COI-E13 v1 15:45 16:49 Bus 13 52 students
  COI-E14 v1 15:45 16:45 Bus 14 36 students
  COI-E16 v2 17:20 18:23 Bus 14 45 students
  COI-E15 v2 17:30 18:34 Bus 13 43 students
in conflict before: CHE-M16 05:45-06:35, CHE-M15 05:59-06:45, CHE-M14 06:59-08:15, CHE-M13 07:08-08:15
CHE-M16 published 200 version 1 -> 2 school time 06:35 -> 06:25 now 05:35 - 06:25
CHE-M15 published 200 version 1 -> 2 school time 06:45 -> 06:40 now 05:54 - 06:40
in conflict after: 0 | other problems: CHE-M05: The fitness certificate has expired.; CHE-E05: The fitness certificate has expired.
  CHE-M16 v2 05:35 06:25 Bus 14 37 students
  CHE-M15 v2 05:54 06:40 Bus 13 42 students
  CHE-M14 v1 06:59 08:15 Bus 14 39 students
  CHE-M13 v1 07:08 08:15 Bus 13 42 students
  CHE-E13 v1 15:45 17:04 Bus 13 37 students
  CHE-E14 v1 15:45 16:19 Bus 14 36 students
  CHE-E16 v1 16:45 17:27 Bus 14 46 students
  CHE-E15 v1 17:30 18:44 Bus 13 44 students
```

## Known vulnerabilities (npm audit)

```text
found 0 vulnerabilities
```
