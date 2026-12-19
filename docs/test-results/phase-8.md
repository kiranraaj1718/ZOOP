# Phase 8 test output

Recorded on 19 December 2026. Browser tests ran for both cities, everything else with Coimbatore. Local paths are shortened.

## Scripts, backend, frontend and Python (npm test)

```text

> school-transport-platform@0.7.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai


> school-transport-platform@0.7.0 test:scripts
> node --test "scripts/tests/*.test.mjs"

✔ exists for at least one city (1.1556ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.5808ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.4756ms)
  ✔ contains no contact details that could be real (2.2266ms)
  ✔ places stops inside the service area and apart from each other (7.0818ms)
  ✔ links students, parents and stops in both directions (3.1085ms)
  ✔ has enough seats for every student (0.4595ms)
✔ demo data for chennai (15.8913ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.289ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.7876ms)
  ✔ contains no contact details that could be real (0.65ms)
  ✔ places stops inside the service area and apart from each other (3.7556ms)
  ✔ links students, parents and stops in both directions (1.9264ms)
  ✔ has enough seats for every student (0.2668ms)
✔ demo data for coimbatore (8.1941ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (60.5249ms)
✔ downloads (61.8554ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.3585ms)
✔ database safety (0.5267ms)
▶ geography
  ✔ measures and moves points consistently (0.4848ms)
✔ geography (0.7292ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.4573ms)
✔ random numbers (0.6379ms)
▶ evaluation scenarios
  ✔ are registered before any run, with the approved baseline and fixed rules (1.731ms)
  ✔ select students of the direction, the first per location, and buses in code order (12.5894ms)
  ✔ cut the city matrix to the locations used, with the school first, and take the registered rules (0.9262ms)
  ✔ judge acceptance only when every repetition is lower in total and every comparison fair (0.9733ms)
✔ evaluation scenarios (17.9152ms)
ℹ tests 21
ℹ suites 7
ℹ pass 21
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 213.4777

> school-transport-platform@0.7.0 test:backend
> npm test -w backend


> @bell/backend@0.1.0 test
> vitest run


 RUN  v5.1.2 backend


 Test Files  29 passed (29)
      Tests  1238 passed | 1 skipped (1239)
   Start at  22:33:35
   Duration  210.62s (tests 91%, import 9%)


> school-transport-platform@0.7.0 test:frontend
> npm test -w frontend


> @bell/frontend@0.1.0 test
> vitest run


 RUN  v5.1.2 frontend


 Test Files  9 passed (9)
      Tests  59 passed (59)
   Start at  22:37:07
   Duration  3.02s (environment 78%, transform 10%, tests 7%, import 5%)


> school-transport-platform@0.7.0 test:ai
> node scripts/python.mjs -m pytest

============================= test session starts =============================
platform win32 -- Python 3.13.18, pytest-9.2.0, pluggy-1.7.0
rootdir: ai-ml
configfile: pyproject.toml
testpaths: tests
plugins: anyio-4.16.0
collected 49 items

tests\test_api.py ...........                                            [ 22%]
tests\test_dataset.py ..                                                 [ 26%]
tests\test_eta_baseline.py ..........                                    [ 46%]
tests\test_libraries.py ...                                              [ 53%]
tests\test_optimisation.py .......................                       [100%]

============================== warnings summary ===============================
.venv\Lib\site-packages\fastapi\testclient.py:1
  ai-ml\.venv\Lib\site-packages\fastapi\testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa

<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyPacked has no __module__ attribute

<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type SwigPyObject has no __module__ attribute

<frozen importlib._bootstrap>:488
  <frozen importlib._bootstrap>:488: DeprecationWarning: builtin type swigvarlink has no __module__ attribute

-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
======================= 49 passed, 4 warnings in 21.46s =======================
```

## Lint and formatting

```text

> school-transport-platform@0.7.0 lint
> eslint . && prettier --check .

Checking formatting...
All matched files use Prettier code style!
```

## Browser, Chennai (complete run on the final code except the last three small changes; the affected tests were run again in Coimbatore)

```text
  ok   3 [mobile] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok   1 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok   4 [mobile] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok   6 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok   5 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok  10 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok   9 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok  13 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  -   14 [mobile] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok   2 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok  16 [mobile] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok  15 [mobile] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok  17 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok  18 [mobile] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok  19 [mobile] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok  21 [mobile] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok  23 [mobile] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok  20 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok  22 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok  25 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok  24 [mobile] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok  27 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  ok  31 [mobile] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok  30 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok  32 [mobile] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok  34 [mobile] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  ok  33 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok  36 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok  37 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  -   38 [mobile] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  39 [mobile] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok  40 [mobile] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok  35 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok  42 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok  43 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok  41 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok  45 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok  44 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok  47 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok  48 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok  46 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok  49 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok  50 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok  52 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok  51 [tablet] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok  53 [tablet] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok  54 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok  55 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok  57 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok  56 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok  58 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok  59 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok  60 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok  61 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok  63 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok  62 [tablet] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok  64 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  ok  65 [tablet] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok  67 [tablet] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok  68 [tablet] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok  26 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  70 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  ok  66 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok  71 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok  72 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok  73 [tablet] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok  74 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  ok  76 [tablet] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  -   78 [tablet] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok  75 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok  77 [tablet] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok  79 [tablet] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok  81 [tablet] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok  82 [tablet] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok  80 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok  83 [tablet] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  ok  84 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok  85 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok  86 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok  88 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok  90 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok  91 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok  92 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  -   93 [tablet] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  89 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok  94 [tablet] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok  96 [tablet] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok  95 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok  98 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok  99 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok 100 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok 101 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok  97 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok 103 [desktop] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok 104 [desktop] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok 102 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok 107 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok 108 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok 109 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok 106 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok 110 [desktop] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok 112 [desktop] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok 111 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok 114 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok 113 [desktop] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok 115 [desktop] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok 116 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok 118 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok 117 [desktop] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok 119 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok 121 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok 120 [desktop] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok 122 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok 124 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  ok 123 [desktop] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  ok 126 [desktop] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok 127 [desktop] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok 128 [desktop] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  ok  87 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 125 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok 131 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok 130 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  ok 132 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok 129 [desktop] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok 133 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok 134 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok 135 [desktop] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok 136 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  ok 138 [desktop] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok 137 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok 140 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok 141 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok 139 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok 143 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok 145 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok 146 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  ok 144 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok 148 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok 149 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok 150 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok 151 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok 152 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok 153 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok 154 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok 155 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok 156 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok 157 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok 147 [desktop] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok 158 [desktop] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok 159 [desktop] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok 142 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 160 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  ok 161 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok 162 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  4 skipped
  158 passed (4.7m)
```

## Browser, Coimbatore

```text
  ok   1 [mobile] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok   2 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok   4 [mobile] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok   6 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok   5 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok   8 [mobile] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok   7 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok   9 [mobile] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok  10 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok  11 [mobile] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok  13 [mobile] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  -   14 [mobile] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok   3 [mobile] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok  12 [mobile] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok  17 [mobile] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok  15 [mobile] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok  16 [mobile] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok  19 [mobile] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok  18 [mobile] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok  22 [mobile] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok  23 [mobile] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok  20 [mobile] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok  25 [mobile] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok  21 [mobile] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok  24 [mobile] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok  28 [mobile] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok  29 [mobile] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  ok  26 [mobile] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok  30 [mobile] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok  32 [mobile] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok  31 [mobile] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok  33 [mobile] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  ok  34 [mobile] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok  36 [mobile] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok  37 [mobile] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  -   38 [mobile] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  39 [mobile] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok  40 [mobile] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok  35 [mobile] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok  42 [mobile] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok  43 [mobile] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok  41 [mobile] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok  44 [mobile] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok  45 [mobile] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok  46 [mobile] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok  48 [mobile] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok  49 [mobile] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok  47 [mobile] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok  50 [tablet] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok  52 [tablet] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok  51 [mobile] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok  54 [mobile] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok  53 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok  55 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok  56 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok  58 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok  59 [tablet] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok  60 [tablet] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok  57 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok  62 [tablet] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok  61 [tablet] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok  63 [tablet] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok  64 [tablet] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok  65 [tablet] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok  67 [tablet] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  ok  66 [tablet] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok  69 [tablet] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok  27 [mobile] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok  70 [tablet] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok  72 [tablet] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  ok  68 [tablet] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok  71 [mobile] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  ok  73 [tablet] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok  74 [tablet] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok  75 [mobile] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok  76 [tablet] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok  79 [tablet] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  -   80 [tablet] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok  78 [mobile] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  ok  77 [tablet] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok  81 [tablet] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok  82 [tablet] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok  84 [tablet] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok  83 [tablet] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok  85 [tablet] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok  86 [tablet] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok  88 [tablet] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok  90 [tablet] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok  91 [tablet] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok  92 [tablet] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  -   93 [tablet] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok  89 [tablet] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok  94 [tablet] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok  96 [tablet] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok  95 [tablet] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok  98 [tablet] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok  99 [tablet] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok 100 [tablet] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok 101 [tablet] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok 102 [desktop] › frontend\tests\e2e\accounts.spec.js:19:1 › the login page explains a wrong password without saying what was wrong
  ok  97 [tablet] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok 103 [desktop] › frontend\tests\e2e\accounts.spec.js:26:1 › simulated accounts cannot log in to real data
  ok 105 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › superAdmin sees the home page and menu of that role
  ok 104 [tablet] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok 106 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › admin sees the home page and menu of that role
  ok 108 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › driver sees the home page and menu of that role
  ok 109 [desktop] › frontend\tests\e2e\accounts.spec.js:45:3 › parent sees the home page and menu of that role
  ok 110 [desktop] › frontend\tests\e2e\accounts.spec.js:54:1 › a typed address does not open a page that the role may not see
  ok 111 [desktop] › frontend\tests\e2e\accounts.spec.js:60:1 › a login survives a reload, and a logout does not
  ok 107 [tablet] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok 112 [desktop] › frontend\tests\e2e\accounts.spec.js:72:1 › a logout in one tab logs out the other tab
  ok 113 [tablet] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok 114 [desktop] › frontend\tests\e2e\accounts.spec.js:83:1 › an ended session leads to the login page and back to the same place
  ok 115 [tablet] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok 117 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running
  ok 116 [desktop] › frontend\tests\e2e\accounts.spec.js:95:1 › an administrator registers a driver, who activates the account and is later deactivated
  ok 118 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the school and the locations as groups that open
  ok 119 [desktop] › frontend\tests\e2e\accounts.spec.js:146:1 › search and filters find people
  ok 120 [desktop] › frontend\tests\e2e\foundation.spec.js:29:1 › the menu works with the keyboard at every screen size
  ok 122 [desktop] › frontend\tests\e2e\foundation.spec.js:44:1 › an unknown address offers a way back
  ok 121 [desktop] › frontend\tests\e2e\accounts.spec.js:158:1 › the account page shows sessions, activity and a checked password form
  ok 123 [desktop] › frontend\tests\e2e\foundation.spec.js:50:1 › a server that cannot be reached is explained
  ok 125 [desktop] › frontend\tests\e2e\foundation.spec.js:61:1 › real-time connections are refused before login
  ok 124 [desktop] › frontend\tests\e2e\accounts.spec.js:170:1 › a Super Admin adds and deletes a role
  ok 127 [desktop] › frontend\tests\e2e\accounts.spec.js:187:1 › the audit log can be filtered
  ok 128 [desktop] › frontend\tests\e2e\accounts.spec.js:195:1 › the notification panel and account menu work with the keyboard
  ok  87 [tablet] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 130 [tablet] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  ok 126 [desktop] › frontend\tests\e2e\management.spec.js:35:1 › every management page opens and fits the screen
  ok 129 [desktop] › frontend\tests\e2e\optimisation.spec.js:8:1 › the office optimises a route, compares it on two maps and approves it from tomorrow
  ok 132 [desktop] › frontend\tests\e2e\management.spec.js:47:1 › the dashboard shows real figures, charts with tables, and what does not exist yet
  ok 131 [tablet] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok 133 [desktop] › frontend\tests\e2e\optimisation.spec.js:69:1 › the optimisation page fits every screen and shows the configured city
  ok 136 [desktop] › frontend\tests\e2e\optimisation.spec.js:78:1 › staff without the right to plan routes do not get the optimisation
  ok 135 [tablet] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  ok 134 [desktop] › frontend\tests\e2e\management.spec.js:58:1 › a bus is added, gets a driver, and goes to the workshop and back
  ok 139 [desktop] › frontend\tests\e2e\management.spec.js:112:1 › a registration number cannot be used twice
  ok 137 [desktop] › frontend\tests\e2e\parent.spec.js:62:1 › a parent follows the bus from before the start until the trip ends
  ok 138 [desktop] › frontend\tests\e2e\planning.spec.js:52:1 › every planning page opens and fits the screen
  ok 140 [desktop] › frontend\tests\e2e\management.spec.js:123:1 › a location is chosen on the map and used by a student, whose parent sees it
  ok 143 [desktop] › frontend\tests\e2e\management.spec.js:189:1 › students are imported from a file, changed together and exported
  ok 144 [desktop] › frontend\tests\e2e\management.spec.js:230:1 › a list is loaded once, not again and again
  ok 142 [desktop] › frontend\tests\e2e\planning.spec.js:67:1 › a route is drawn, checked and approved, then one seat is shared out fairly
  ok 145 [desktop] › frontend\tests\e2e\management.spec.js:239:1 › lists sort, page, search and recover from a lost connection
  ok 147 [desktop] › frontend\tests\e2e\management.spec.js:258:1 › parents and drivers cannot open management pages, and staff see only their duties
  ok 146 [desktop] › frontend\tests\e2e\planning.spec.js:143:1 › a published route changes only through a new version, which can be compared
  ok 149 [desktop] › frontend\tests\e2e\planning.spec.js:183:1 › without road routing a draft can be kept but not published
  ok 150 [desktop] › frontend\tests\e2e\planning.spec.js:199:1 › proposals for many students are shown first and then approved
  ok 151 [desktop] › frontend\tests\e2e\planning.spec.js:218:1 › the schedule of a day explains what does not run
  ok 152 [desktop] › frontend\tests\e2e\planning.spec.js:231:1 › a parent sees bus and time, a driver the own routes, and neither the planning pages
  ok 153 [desktop] › frontend\tests\e2e\tracking.spec.js:5:1 › a driver runs a trip on the phone, also through a lost connection
  ok 154 [desktop] › frontend\tests\e2e\tracking.spec.js:42:1 › a refused location is explained before the trip starts
  ok 155 [desktop] › frontend\tests\e2e\tracking.spec.js:55:1 › the office sees the bus move on the live map and the trip page
  ok 156 [desktop] › frontend\tests\e2e\tracking.spec.js:91:1 › the trips of the day are counted from the trips themselves
  ok 157 [desktop] › frontend\tests\e2e\tracking.spec.js:99:1 › parents and drivers cannot open the office pages of tracking
  ok 141 [desktop] › frontend\tests\e2e\parent.spec.js:111:1 › an old position is shown as old, and a lost connection is explained (1.1m)
  ok 158 [desktop] › frontend\tests\e2e\parent.spec.js:128:1 › two children share one bus, and switching between them is easy
  x  148 [desktop] › frontend\tests\e2e\simulator.spec.js:8:1 › the office starts, pauses and stops a simulation that drives a bus through the real checks
  ok 160 [desktop] › frontend\tests\e2e\simulator.spec.js:51:1 › the simulator page fits every screen
  ok 159 [desktop] › frontend\tests\e2e\parent.spec.js:145:1 › a deactivated parent is logged out, and nothing stays in the browser
  ok 161 [desktop] › frontend\tests\e2e\simulator.spec.js:58:1 › staff without the right do not get the simulator
  ok 162 [desktop] › frontend\tests\e2e\parent.spec.js:162:1 › the other pages of a parent explain the planned transport
  1 failed
  4 skipped
  157 passed (4.5m)
```

The one failure above is the simulator test: map tiles from openstreetmap.org timed out (`ERR_CONNECTION_TIMED_OUT`); run again, the simulator tests passed 7 of 7. After the last changes (city filter of the history, bus names in check messages), `optimisation.spec.js` and `accounts.spec.js` ran again: 55 passed.

## Rules broken on purpose

```text
noticed  Check: a bus may be over capacity
noticed  Check: claimed distances are believed
noticed  Comparison: other students still count as fair
noticed  Approval: changed data is not noticed
noticed  Approval: today is allowed
noticed  Approval: decided twice at once (missed at first: a clashing route name stopped it by chance; new test)
noticed  Approval: a route with other seats is stopped
noticed  Run: a timeout is reported as a failure
noticed  Proof: too few seats is not proven
noticed  Problem: unavailable buses are used
noticed  Routes in force: every student of a stop counted
noticed  Baseline: the morning starts at the nearest stop
noticed  Baseline: next stop read against the driving direction (missed at first; new test)
15 of 15 noticed after two new tests
noticed  Approval: a proposal publishing would refuse is approvable (new rule, new test)
```

## Through the application (simulated data, 30 s time limit)

### coimbatore-morning

```text
Schools: Neem Grove Demo School, Coral Bay Demo School
Options in 253 ms: 15 buses, 857 students (156 without a seat, 50 elsewhere)
Five simultaneous starts: 409 RUN_ACTIVE, 409 RUN_ACTIVE, 202, 409 RUN_ACTIVE, 409 RUN_ACTIVE
Run completed: FEASIBLE; wall 33.9 s
Timings (server): {"matrixMs":534,"matrixReused":false,"solveWallMs":30691,"solverMs":30044,"baselineMs":584,"totalMs":31969}
Proposal 370.8 km, checks true; baseline NOT_FOUND 1168.9 km; fair false: The baseline has no plan that keeps every rule; in force 368.7 km
Students 807, buses used 15, unplaced 0
Detail read in 92 ms, 1502 KiB
Reads during the run: 400, median 78 ms, 95th 143 ms, slowest 770 ms
backend: CPU 5.0 s over 33.9 s; memory 138 MB before, peak 260 MB, 383 MB after
ai: CPU 30.3 s over 33.9 s; memory 172 MB before, peak 195 MB, 186 MB after
```

### coimbatore-evening-final

```text
Schools: Neem Grove Demo School, Coral Bay Demo School
City Coimbatore, school Neem Grove Demo School
Options in 71 ms: 15 buses, 810 students (95 without a seat, 50 elsewhere)
Five simultaneous starts: 202, 409 RUN_ACTIVE, 409 RUN_ACTIVE, 409 RUN_ACTIVE, 409 RUN_ACTIVE
Run completed: FEASIBLE; wall 31.5 s
Timings (server): {"matrixMs":249,"matrixReused":false,"solveWallMs":30147,"solverMs":30019,"baselineMs":99,"totalMs":30716}
Proposal 329.3 km, checks true; baseline FEASIBLE 384.8 km; fair true, saving 14.4 %; in force 359.2 km
Students 760, buses used 15, unplaced 0
Detail read in 48 ms, 1008 KiB
Reads during the run: 460, median 49 ms, 95th 106 ms, slowest 332 ms
backend: CPU 3.8 s over 31.5 s; memory 164 MB before, peak 283 MB, 314 MB after
ai: CPU 29.8 s over 31.5 s; memory 179 MB before, peak 191 MB, 182 MB after
```

### chennai-evening-final

```text
Schools: Neem Grove Demo School, Coral Bay Demo School
City Chennai, school Coral Bay Demo School
Options in 49 ms: 15 buses, 809 students (140 without a seat, 37 elsewhere)
Five simultaneous starts: 202, 409 RUN_ACTIVE, 409 RUN_ACTIVE, 409 RUN_ACTIVE, 409 RUN_ACTIVE
Run completed: FEASIBLE; wall 33.5 s
Timings (server): {"matrixMs":321,"matrixReused":false,"solveWallMs":31264,"solverMs":30018,"baselineMs":1220,"totalMs":32058}
Proposal 384.5 km, checks true; baseline NOT_FOUND 1166.6 km; fair false: The baseline has no plan that keeps every rule; in force 390.2 km
Students 772, buses used 15, unplaced 0
Detail read in 47 ms, 1472 KiB
Reads during the run: 480, median 49 ms, 95th 83 ms, slowest 476 ms
backend: CPU 4.0 s over 33.5 s; memory 197 MB before, peak 268 MB, 392 MB after
ai: CPU 30.7 s over 33.5 s; memory 99 MB before, peak 118 MB, 110 MB after
```

## Diagnostics (not part of the registered evaluation)

```text
DIAGNOSTIC Coimbatore
  five-buses-morning, 120 s: FEASIBLE; optimiser 304.2 km; checks passed; longest route 164.51833333333335 min
  five-buses-morning, 6 buses: baseline FEASIBLE (sweep) 399.5 km
DIAGNOSTIC Chennai
  five-buses-morning, 120 s: NO_SOLUTION_FOUND; optimiser – km; checks –; longest route – min
  five-buses-morning, 6 buses: baseline FEASIBLE (sweep) 421.7 km
  five-buses-evening, 120 s: NO_SOLUTION_FOUND; optimiser – km; checks –; longest route – min
  five-buses-evening, 6 buses: baseline FEASIBLE (sweep) 393.9 km
Chennai five-buses-morning: lower bound 670 min of the 900 min that 5 buses have; not proven impossible
Chennai five-buses-evening: lower bound 671 min of the 900 min that 5 buses have; not proven impossible
```

## Records from before Phase 8

Snapshot of 19 December 15:55 (after Phase 7) compared by ID with the state after all tests:

```text
compared 67908 records by ID, missing 0
changed counts: live.auditLogs 131->146; live.rateLimits 13->0; simulation.auditLogs 21102->25554; simulation.sessions 6341->7586; simulation.optimisationRuns 0->8; simulation.locationAccessLogs 1440->1714; simulation.rateLimits 198->0
```
