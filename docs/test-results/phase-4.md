# Phase 4 test output

Recorded on 17 December 2026. Browser tests ran for both cities, everything else with Coimbatore.

## Scripts, backend, frontend and Python (npm test)

```text
> school-transport-platform@0.3.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai
> school-transport-platform@0.3.0 test:scripts
> node --test "scripts/tests/*.test.mjs"
✔ exists for at least one city (1.4808ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.5444ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.6329ms)
  ✔ contains no contact details that could be real (1.3483ms)
  ✔ places stops inside the service area and apart from each other (10.4926ms)
  ✔ links students, parents and stops in both directions (3.6158ms)
  ✔ has enough seats for every student (0.6218ms)
✔ demo data for chennai (20.5353ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.4573ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.1358ms)
  ✔ contains no contact details that could be real (0.8632ms)
  ✔ places stops inside the service area and apart from each other (5.0769ms)
  ✔ links students, parents and stops in both directions (2.4566ms)
  ✔ has enough seats for every student (0.3387ms)
✔ demo data for coimbatore (11.3444ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (93.5189ms)
✔ downloads (95.3826ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.5964ms)
✔ database safety (0.8284ms)
▶ geography
  ✔ measures and moves points consistently (0.5539ms)
✔ geography (0.7985ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.5772ms)
✔ random numbers (0.792ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 291.6328
> school-transport-platform@0.3.0 test:backend
> npm test -w backend
> @bell/backend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./backend
 Test Files  21 passed (21)
      Tests  943 passed | 1 skipped (944)
   Start at  19:15:10
   Duration  143.30s (tests 85%, import 14%)
> school-transport-platform@0.3.0 test:frontend
> npm test -w frontend
> @bell/frontend@0.1.0 test
> vitest run
 RUN  v5.1.2 ./frontend
 Test Files  7 passed (7)
      Tests  37 passed (37)
   Start at  19:17:35
   Duration  4.45s (environment 69%, transform 16%, tests 11%, import 3%)
> school-transport-platform@0.3.0 test:ai
> node scripts/python.mjs -m pytest
============================= test session starts =============================
platform win32 -- Python 3.13.18, pytest-9.2.0, pluggy-1.7.0
rootdir: .\ai-ml
configfile: pyproject.toml
testpaths: tests
plugins: anyio-4.16.0
collected 14 items
tests\test_api.py ...........                                            [ 78%]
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
======================= 14 passed, 4 warnings in 3.63s ========================
```

## Browser, Chennai

```text
Running 114 tests using 6 workers
  ok   5 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (6.5s)
  ok   2 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (7.0s)
  ok   4 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.9s)
  ok   6 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (7.8s)
  ok   7 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.5s)
  ok   8 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.5s)
  ok  11 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (6.6s)
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (6.4s)
  ok   9 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.2s)
  ok  10 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.5s)
  ok  15 [mobile] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.2s)
  ok  13 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.3s)
  ok  16 [tablet] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.9s)
  ok  14 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (5.5s)
  ok  17 [mobile] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (3.1s)
  ok  19 [tablet] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.6s)
  ok  18 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (3.6s)
  ok  20 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (4.1s)
  ok  21 [mobile] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.2s)
  ok  25 [mobile] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (914ms)
  ok  22 [tablet] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.7s)
  ok  23 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.9s)
  ok  26 [tablet] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (936ms)
  ok   3 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (29.1s)
  ok  24 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (4.0s)
  ok   1 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (29.8s)
  ok  27 [tablet] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.3s)
  ok  30 [mobile] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (5.3s)
  ok  32 [tablet] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.3s)
  ok  31 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.6s)
  ok  35 [tablet] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.4s)
  ok  34 [mobile] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.6s)
  ok  38 [mobile] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.6s)
  ok  37 [tablet] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.4s)
  ok  39 [mobile] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (3.9s)
  ok  29 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (20.4s)
  ok  36 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (14.4s)
  ok  28 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (25.0s)
  ok  43 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.0s)
  ok  40 [tablet] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (14.1s)
  ok  42 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (11.6s)
  ok  46 [tablet] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (5.5s)
  ok  41 [mobile] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (16.4s)
  ok  33 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (30.2s)
  ok  48 [tablet] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (5.1s)
  ok  49 [mobile] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (5.2s)
  ok  50 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.7s)
  ok  45 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (15.0s)
  ok  47 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (9.0s)
  ok  52 [mobile] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (5.2s)
  ok  44 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (20.0s)
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (6.3s)
  ok  58 [tablet] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.8s)
  ok  55 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (9.7s)
  ok  54 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.5s)
  ok  56 [mobile] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (8.0s)
  ok  59 [tablet] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (4.4s)
  ok  57 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (10.8s)
  ok  53 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (15.9s)
  ok  61 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.8s)
  ok  62 [mobile] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (4.7s)
  ok  65 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.7s)
  ok  67 [mobile] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (4.7s)
  ok  60 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (10.6s)
  ok  66 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (4.7s)
  ok  64 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.5s)
  ok  68 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.5s)
  ok  63 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (9.0s)
  ok  70 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.3s)
  ok  69 [mobile] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.7s)
  ok  73 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (5.7s)
  ok  74 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.7s)
  ok  72 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (10.4s)
  ok  77 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (6.0s)
  ok  80 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (5.4s)
  ok  71 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (20.4s)
  ok  78 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (9.7s)
  ok  79 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (10.9s)
  ok  81 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (4.3s)
  ok  83 [desktop] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.2s)
  ok  86 [desktop] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.4s)
  ok  84 [tablet] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (4.3s)
  ok  85 [desktop] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (4.3s)
  ok  82 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.1s)
  ok  87 [desktop] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.4s)
  ok  88 [desktop] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.4s)
  ok  90 [desktop] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (934ms)
  ok  76 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (26.4s)
  ok  91 [desktop] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.3s)
  ok  89 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.2s)
  ok  94 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (3.9s)
  ok  93 [desktop] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.2s)
  ok  75 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (32.0s)
  ok  95 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (3.1s)
  ok  97 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.4s)
  ok  92 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (15.3s)
  ok  96 [desktop] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (12.1s)
  ok  98 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (9.6s)
  ok 100 [desktop] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (3.6s)
  ok  99 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (6.8s)
  ok 101 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.1s)
  ok 102 [desktop] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (3.6s)
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (4.4s)
  ok 103 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (6.1s)
  ok 106 [desktop] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (2.9s)
  ok 108 [desktop] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (2.6s)
  ok 107 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (5.8s)
  ok 104 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (11.0s)
  ok 109 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (5.4s)
  ok 110 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (5.9s)
  ok 111 [desktop] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.3s)
  ok 112 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.1s)
  ok 113 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.6s)
  ok 114 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.5s)
  114 passed (3.0m)
```

## Browser, Coimbatore

```text
Running 114 tests using 6 workers
  ok   3 [mobile] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (7.4s)
  ok   5 [tablet] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (8.2s)
  ok   6 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (8.4s)
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (9.2s)
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (3.7s)
  ok   8 [tablet] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.9s)
  ok  11 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (8.1s)
  ok  12 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (8.0s)
  ok   9 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (11.2s)
  ok  10 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (11.8s)
  ok  15 [tablet] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.6s)
  ok  16 [mobile] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (3.9s)
  ok  13 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (6.4s)
  ok  14 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (6.7s)
  ok  17 [tablet] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.8s)
  ok  18 [mobile] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.7s)
  ok  19 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (3.8s)
  ok  21 [tablet] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (2.7s)
  ok  20 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (4.3s)
  ok  24 [tablet] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (1.2s)
  ok  22 [mobile] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.5s)
  ok  27 [mobile] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (808ms)
  ok  23 [mobile] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.9s)
  ok  25 [tablet] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (3.9s)
  ok   4 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (35.3s)
  ok   2 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (37.1s)
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.5s)
  ok  29 [tablet] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.9s)
  ok  33 [mobile] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (4.2s)
  ok  34 [tablet] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (3.5s)
  ok  32 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (5.9s)
  ok  35 [mobile] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (3.2s)
  ok  36 [tablet] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (4.1s)
  ok  38 [mobile] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.6s)
  ok  39 [tablet] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (4.8s)
  ok  37 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (13.5s)
  ok  31 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (22.7s)
  ok  26 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (30.0s)
  ok  30 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (26.0s)
  ok  42 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (5.4s)
  ok  40 [mobile] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (16.3s)
  ok  44 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (4.6s)
  ok  41 [tablet] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (17.9s)
  ok  43 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (11.1s)
  ok  47 [mobile] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (5.9s)
  ok  49 [tablet] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (7.1s)
  ok  51 [mobile] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (8.2s)
  ok  50 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (10.5s)
  ok  46 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (18.5s)
  ok  48 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (15.9s)
  ok  52 [tablet] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (7.1s)
  ok  45 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (24.4s)
  ok  53 [mobile] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (6.8s)
  ok  56 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (6.2s)
  ok  54 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (10.5s)
  ok  55 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (10.5s)
  ok  59 [mobile] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (5.3s)
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (8.4s)
  ok  62 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.6s)
  ok  63 [mobile] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.9s)
  ok  64 [tablet] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (4.6s)
  ok  58 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (11.8s)
  ok  65 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (4.1s)
  ok  66 [tablet] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (3.9s)
  ok  61 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (10.5s)
  ok  69 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.1s)
  ok  68 [desktop] › frontend\tests\e2e\accounts.spec.js:18:1 › the login page explains a wrong password without saying what was wrong (4.1s)
  ok  70 [mobile] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.7s)
  ok  60 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (16.8s)
  ok  72 [desktop] › frontend\tests\e2e\accounts.spec.js:25:1 › simulated accounts cannot log in to real data (2.7s)
  ok  67 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (8.8s)
  ok  71 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (5.4s)
  ok  75 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › superAdmin sees the home page and menu of that role (6.0s)
  ok  74 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (13.0s)
  ok  79 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › admin sees the home page and menu of that role (7.5s)
  ok  78 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open (10.9s)
  ok  76 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (14.8s)
  ok  80 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (4.4s)
  ok  82 [desktop] › frontend\tests\e2e\foundation.spec.js:27:1 › the menu works with the keyboard at every screen size (4.1s)
  ok  81 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › driver sees the home page and menu of that role (5.1s)
  ok  85 [desktop] › frontend\tests\e2e\foundation.spec.js:42:1 › an unknown address offers a way back (2.9s)
  ok  84 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (5.3s)
  ok  86 [desktop] › frontend\tests\e2e\accounts.spec.js:40:3 › parent sees the home page and menu of that role (4.7s)
  ok  88 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (2.4s)
  ok  87 [desktop] › frontend\tests\e2e\foundation.spec.js:48:1 › a server that cannot be reached is explained (3.7s)
  ok  90 [desktop] › frontend\tests\e2e\foundation.spec.js:59:1 › real-time connections are refused before login (726ms)
  ok  83 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (10.7s)
  ok  89 [desktop] › frontend\tests\e2e\accounts.spec.js:49:1 › a typed address does not open a page that the role may not see (3.2s)
  ok  92 [desktop] › frontend\tests\e2e\accounts.spec.js:55:1 › a login survives a reload, and a logout does not (2.7s)
  ok  91 [tablet] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (3.0s)
  ok  77 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen (27.5s)
  ok  73 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen (31.5s)
  ok  93 [desktop] › frontend\tests\e2e\accounts.spec.js:67:1 › a logout in one tab logs out the other tab (2.5s)
  ok  95 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet (3.9s)
  ok  96 [desktop] › frontend\tests\e2e\accounts.spec.js:78:1 › an ended session leads to the login page and back to the same place (3.3s)
  ok  97 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back (9.4s)
  ok  94 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly (14.6s)
  ok  98 [desktop] › frontend\tests\e2e\accounts.spec.js:90:1 › an administrator registers a driver, who activates the account and is later deactivated (10.9s)
  ok  99 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice (4.3s)
  ok 101 [desktop] › frontend\tests\e2e\accounts.spec.js:141:1 › search and filters find people (3.6s)
  ok 100 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared (6.9s)
  ok 103 [desktop] › frontend\tests\e2e\accounts.spec.js:153:1 › the account page shows sessions, activity and a checked password form (4.6s)
  ok 104 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published (5.8s)
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:165:1 › a Super Admin adds and deletes a role (4.3s)
  ok 102 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it (10.9s)
  ok 107 [desktop] › frontend\tests\e2e\accounts.spec.js:182:1 › the audit log can be filtered (3.5s)
  ok 106 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved (6.1s)
  ok 109 [desktop] › frontend\tests\e2e\accounts.spec.js:190:1 › the notification panel and account menu work with the keyboard (2.7s)
  ok 108 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported (6.6s)
  ok 110 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run (5.9s)
  ok 111 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again (3.2s)
  ok 112 [desktop] › frontend\tests\e2e\planning.spec.js:230:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages (2.4s)
  ok 113 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection (2.9s)
  ok 114 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties (1.6s)
  114 passed (3.1m)
```

## Known vulnerabilities (npm audit)

```text
found 0 vulnerabilities
```
