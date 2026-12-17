# Phase 2 test output

Recorded on 17 December 2026 with the city set to Coimbatore.

## Code rules, scripts, backend, frontend and Python (npm run lint, npm test)

```text
Checking formatting...
All matched files use Prettier code style!

> school-transport-platform@0.2.0 test
> npm run test:scripts && npm run test:backend && npm run test:frontend && npm run test:ai


> school-transport-platform@0.2.0 test:scripts
> node --test "scripts/tests/*.test.mjs"

✔ exists for at least one city (0.9826ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.4507ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.3311ms)
  ✔ contains no contact details that could be real (1.5138ms)
  ✔ places stops inside the service area and apart from each other (7.6487ms)
  ✔ links students, parents and stops in both directions (2.9416ms)
  ✔ has enough seats for every student (0.4508ms)
✔ demo data for chennai (16.5237ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.277ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.7678ms)
  ✔ contains no contact details that could be real (0.696ms)
  ✔ places stops inside the service area and apart from each other (3.8861ms)
  ✔ links students, parents and stops in both directions (1.6007ms)
  ✔ has enough seats for every student (0.1674ms)
✔ demo data for coimbatore (7.9132ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (60.6504ms)
✔ downloads (61.8348ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.3863ms)
✔ database safety (0.5577ms)
▶ geography
  ✔ measures and moves points consistently (0.4432ms)
✔ geography (0.6101ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.4291ms)
✔ random numbers (0.6124ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 206.522

> school-transport-platform@0.2.0 test:backend
> npm test -w backend


> @bell/backend@0.1.0 test
> vitest run


 RUN  v5.1.2 ./backend


 Test Files  12 passed (12)
      Tests  260 passed | 1 skipped (261)
   Start at  07:46:22
   Duration  41.84s (tests 83%, import 16%, transform 1%)


> school-transport-platform@0.2.0 test:frontend
> npm test -w frontend


> @bell/frontend@0.1.0 test
> vitest run


 RUN  v5.1.2 ./frontend


 Test Files  5 passed (5)
      Tests  25 passed (25)
   Start at  07:47:06
   Duration  2.67s (environment 77%, tests 12%, transform 6%, import 5%)


> school-transport-platform@0.2.0 test:ai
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
======================= 14 passed, 4 warnings in 2.35s ========================
```

## Browser tests (npm run test:e2e)

```text
Running 66 tests using 6 workers

  ok  1 [tablet] › frontend\tests\e2e\accounts.spec.js:13:1 › the login page explains a wrong password without saying what was wrong (6.0s)
  ok  3 [mobile] › frontend\tests\e2e\accounts.spec.js:13:1 › the login page explains a wrong password without saying what was wrong (6.1s)
  ok  5 [desktop] › frontend\tests\e2e\accounts.spec.js:13:1 › the login page explains a wrong password without saying what was wrong (5.9s)
  ok  2 [mobile] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.3s)
  ok  4 [tablet] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.5s)
  ok  6 [desktop] › frontend\tests\e2e\foundation.spec.js:3:1 › every service is running (6.6s)
  ok  7 [tablet] › frontend\tests\e2e\accounts.spec.js:20:1 › simulated accounts cannot log in to real data (2.5s)
  ok  8 [mobile] › frontend\tests\e2e\accounts.spec.js:20:1 › simulated accounts cannot log in to real data (2.5s)
  ok  9 [desktop] › frontend\tests\e2e\accounts.spec.js:20:1 › simulated accounts cannot log in to real data (2.7s)
  ok 10 [mobile] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the city, the stops and a route along real roads (4.9s)
  ok 11 [tablet] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the city, the stops and a route along real roads (4.8s)
  ok 12 [desktop] › frontend\tests\e2e\foundation.spec.js:11:1 › the map shows the city, the stops and a route along real roads (4.9s)
  ok 14 [mobile] › frontend\tests\e2e\accounts.spec.js:35:3 › superAdmin sees the home page and menu of that role (3.9s)
  ok 15 [desktop] › frontend\tests\e2e\accounts.spec.js:35:3 › superAdmin sees the home page and menu of that role (3.6s)
  ok 13 [tablet] › frontend\tests\e2e\accounts.spec.js:35:3 › superAdmin sees the home page and menu of that role (4.3s)
  ok 16 [mobile] › frontend\tests\e2e\foundation.spec.js:24:1 › the menu works with the keyboard at every screen size (2.5s)
  ok 17 [tablet] › frontend\tests\e2e\foundation.spec.js:24:1 › the menu works with the keyboard at every screen size (2.5s)
  ok 18 [desktop] › frontend\tests\e2e\foundation.spec.js:24:1 › the menu works with the keyboard at every screen size (2.6s)
  ok 19 [mobile] › frontend\tests\e2e\accounts.spec.js:35:3 › admin sees the home page and menu of that role (3.1s)
  ok 20 [desktop] › frontend\tests\e2e\accounts.spec.js:35:3 › admin sees the home page and menu of that role (3.1s)
  ok 21 [tablet] › frontend\tests\e2e\accounts.spec.js:35:3 › admin sees the home page and menu of that role (3.1s)
  ok 22 [mobile] › frontend\tests\e2e\foundation.spec.js:39:1 › an unknown address offers a way back (2.0s)
  ok 23 [tablet] › frontend\tests\e2e\foundation.spec.js:39:1 › an unknown address offers a way back (2.0s)
  ok 24 [desktop] › frontend\tests\e2e\foundation.spec.js:39:1 › an unknown address offers a way back (2.2s)
  ok 29 [tablet] › frontend\tests\e2e\foundation.spec.js:45:1 › a server that cannot be reached is explained (3.0s)
  ok 28 [mobile] › frontend\tests\e2e\foundation.spec.js:45:1 › a server that cannot be reached is explained (3.1s)
  ok 25 [mobile] › frontend\tests\e2e\accounts.spec.js:35:3 › driver sees the home page and menu of that role (3.4s)
  ok 30 [desktop] › frontend\tests\e2e\foundation.spec.js:45:1 › a server that cannot be reached is explained (2.7s)
  ok 26 [desktop] › frontend\tests\e2e\accounts.spec.js:35:3 › driver sees the home page and menu of that role (3.6s)
  ok 27 [tablet] › frontend\tests\e2e\accounts.spec.js:35:3 › driver sees the home page and menu of that role (3.7s)
  ok 32 [mobile] › frontend\tests\e2e\foundation.spec.js:56:1 › real-time connections are refused before login (765ms)
  ok 31 [tablet] › frontend\tests\e2e\foundation.spec.js:56:1 › real-time connections are refused before login (840ms)
  ok 34 [desktop] › frontend\tests\e2e\foundation.spec.js:56:1 › real-time connections are refused before login (916ms)
  ok 33 [mobile] › frontend\tests\e2e\accounts.spec.js:35:3 › parent sees the home page and menu of that role (2.8s)
  ok 35 [desktop] › frontend\tests\e2e\accounts.spec.js:35:3 › parent sees the home page and menu of that role (2.7s)
  ok 36 [tablet] › frontend\tests\e2e\accounts.spec.js:35:3 › parent sees the home page and menu of that role (2.6s)
  ok 37 [mobile] › frontend\tests\e2e\accounts.spec.js:44:1 › a typed address does not open a page that the role may not see (2.2s)
  ok 38 [desktop] › frontend\tests\e2e\accounts.spec.js:44:1 › a typed address does not open a page that the role may not see (2.3s)
  ok 39 [tablet] › frontend\tests\e2e\accounts.spec.js:44:1 › a typed address does not open a page that the role may not see (2.3s)
  ok 40 [mobile] › frontend\tests\e2e\accounts.spec.js:50:1 › a login survives a reload, and a logout does not (2.2s)
  ok 41 [desktop] › frontend\tests\e2e\accounts.spec.js:50:1 › a login survives a reload, and a logout does not (2.2s)
  ok 42 [tablet] › frontend\tests\e2e\accounts.spec.js:50:1 › a login survives a reload, and a logout does not (2.2s)
  ok 43 [mobile] › frontend\tests\e2e\accounts.spec.js:62:1 › a logout in one tab logs out the other tab (2.1s)
  ok 44 [desktop] › frontend\tests\e2e\accounts.spec.js:62:1 › a logout in one tab logs out the other tab (2.2s)
  ok 45 [tablet] › frontend\tests\e2e\accounts.spec.js:62:1 › a logout in one tab logs out the other tab (2.2s)
  ok 46 [mobile] › frontend\tests\e2e\accounts.spec.js:73:1 › an ended session leads to the login page and back to the same place (2.7s)
  ok 47 [desktop] › frontend\tests\e2e\accounts.spec.js:73:1 › an ended session leads to the login page and back to the same place (2.6s)
  ok 48 [tablet] › frontend\tests\e2e\accounts.spec.js:73:1 › an ended session leads to the login page and back to the same place (2.6s)
  ok 49 [mobile] › frontend\tests\e2e\accounts.spec.js:85:1 › an administrator registers a driver, who activates the account and is later deactivated (8.0s)
  ok 50 [desktop] › frontend\tests\e2e\accounts.spec.js:85:1 › an administrator registers a driver, who activates the account and is later deactivated (8.3s)
  ok 51 [tablet] › frontend\tests\e2e\accounts.spec.js:85:1 › an administrator registers a driver, who activates the account and is later deactivated (8.3s)
  ok 52 [mobile] › frontend\tests\e2e\accounts.spec.js:135:1 › search and filters find people (2.8s)
  ok 53 [desktop] › frontend\tests\e2e\accounts.spec.js:135:1 › search and filters find people (2.8s)
  ok 54 [tablet] › frontend\tests\e2e\accounts.spec.js:135:1 › search and filters find people (2.9s)
  ok 55 [mobile] › frontend\tests\e2e\accounts.spec.js:147:1 › the account page shows sessions, activity and a checked password form (2.6s)
  ok 56 [desktop] › frontend\tests\e2e\accounts.spec.js:147:1 › the account page shows sessions, activity and a checked password form (2.7s)
  ok 57 [tablet] › frontend\tests\e2e\accounts.spec.js:147:1 › the account page shows sessions, activity and a checked password form (2.9s)
  ok 58 [mobile] › frontend\tests\e2e\accounts.spec.js:159:1 › a Super Admin adds and deletes a role (3.5s)
  ok 59 [desktop] › frontend\tests\e2e\accounts.spec.js:159:1 › a Super Admin adds and deletes a role (3.9s)
  ok 60 [tablet] › frontend\tests\e2e\accounts.spec.js:159:1 › a Super Admin adds and deletes a role (3.9s)
  ok 61 [mobile] › frontend\tests\e2e\accounts.spec.js:176:1 › the audit log can be filtered (2.7s)
  ok 62 [desktop] › frontend\tests\e2e\accounts.spec.js:176:1 › the audit log can be filtered (2.7s)
  ok 63 [tablet] › frontend\tests\e2e\accounts.spec.js:176:1 › the audit log can be filtered (2.6s)
  ok 64 [mobile] › frontend\tests\e2e\accounts.spec.js:184:1 › the notification panel and account menu work with the keyboard (2.4s)
  ok 65 [desktop] › frontend\tests\e2e\accounts.spec.js:184:1 › the notification panel and account menu work with the keyboard (2.4s)
  ok 66 [tablet] › frontend\tests\e2e\accounts.spec.js:184:1 › the notification panel and account menu work with the keyboard (2.5s)

  66 passed (57.0s)
```
