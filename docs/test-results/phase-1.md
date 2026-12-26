# Phase 1 test output

Recorded on 16 December 2026, on a Ryzen 7 laptop with 15 GB of memory running all services and the tests together.

## Code rules, scripts, backend, frontend and Python (npm run lint, npm test)

```text
Checking formatting...
All matched files use Prettier code style!
✔ exists for at least one city (0.5639ms)
▶ demo data for chennai
  ✔ meets the sizes in the specification (0.2516ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (1.0528ms)
  ✔ contains no contact details that could be real (1.186ms)
  ✔ places stops inside the service area and apart from each other (4.4518ms)
  ✔ links students, parents and stops in both directions (1.4982ms)
  ✔ has enough seats for every student (0.3359ms)
✔ demo data for chennai (9.9286ms)
▶ demo data for coimbatore
  ✔ meets the sizes in the specification (0.2141ms)
  ✔ labels every record as simulated and gives it a unique code and name where needed (0.5324ms)
  ✔ contains no contact details that could be real (0.2802ms)
  ✔ places stops inside the service area and apart from each other (1.7581ms)
  ✔ links students, parents and stops in both directions (0.8588ms)
  ✔ has enough seats for every student (0.1078ms)
✔ demo data for coimbatore (4.0833ms)
▶ downloads
  ✔ keeps a file that matches its checksum and deletes one that does not (40.0061ms)
✔ downloads (40.6304ms)
▶ database safety
  ✔ refuses the computer's own MongoDB (0.2138ms)
✔ database safety (0.299ms)
▶ geography
  ✔ measures and moves points consistently (0.2301ms)
✔ geography (0.3179ms)
▶ random numbers
  ✔ repeat for the same seed and differ for another (0.2141ms)
✔ random numbers (0.2903ms)
ℹ tests 17
ℹ suites 6
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 137.7347

 RUN  v5.1.2 C:/project/bell/backend


 Test Files  8 passed (8)
      Tests  54 passed (54)
   Start at  23:17:04
   Duration  4.04s (tests 59%, import 35%, transform 6%, worker 1%)


 RUN  v5.1.2 C:/project/bell/frontend


 Test Files  4 passed (4)
      Tests  18 passed (18)
   Start at  23:17:10
   Duration  2.60s (environment 65%, transform 26%, import 6%, tests 3%)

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
======================= 14 passed, 4 warnings in 1.74s ========================
```

## Browser tests, Coimbatore (npm run test:e2e)

```text

Running 18 tests using 3 workers

  ok  1 [tablet] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.2s)
  ok  3 [desktop] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.3s)
  ok  2 [mobile] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.5s)
  ok  4 [tablet] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (2.0s)
  ok  5 [desktop] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (2.1s)
  ok  6 [mobile] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (2.0s)
  ok  7 [tablet] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (801ms)
  ok  8 [desktop] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (894ms)
  ok  9 [mobile] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (913ms)
  ok 10 [tablet] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (814ms)
  ok 11 [desktop] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (718ms)
  ok 12 [mobile] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (718ms)
  ok 13 [tablet] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (769ms)
  ok 14 [desktop] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (722ms)
  ok 15 [mobile] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (740ms)
  ok 16 [tablet] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (354ms)
  ok 17 [desktop] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (354ms)
  ok 18 [mobile] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (357ms)

  18 passed (8.2s)
```

## Browser tests, Chennai (npm run test:e2e)

```text

Running 18 tests using 3 workers

  ok  1 [tablet] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.2s)
  ok  3 [desktop] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.2s)
  ok  2 [mobile] › frontend\tests\e2e\foundation.spec.js:22:1 › every service is running (2.6s)
  ok  4 [tablet] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (2.0s)
  ok  5 [desktop] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (2.0s)
  ok  6 [mobile] › frontend\tests\e2e\foundation.spec.js:31:1 › the map shows the city, the stops and a route along real roads (1.9s)
  ok  7 [tablet] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (889ms)
  ok  8 [desktop] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (897ms)
  ok  9 [mobile] › frontend\tests\e2e\foundation.spec.js:46:1 › the menu works with the keyboard at every screen size (987ms)
  ok 10 [tablet] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (819ms)
  ok 11 [desktop] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (830ms)
  ok 12 [mobile] › frontend\tests\e2e\foundation.spec.js:60:1 › an unknown address offers a way back (747ms)
  ok 13 [tablet] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (802ms)
  ok 14 [desktop] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (788ms)
  ok 15 [mobile] › frontend\tests\e2e\foundation.spec.js:66:1 › a server that cannot be reached is explained (756ms)
  ok 16 [tablet] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (391ms)
  ok 17 [desktop] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (386ms)
  ok 18 [mobile] › frontend\tests\e2e\foundation.spec.js:75:1 › real-time connections are refused before login (352ms)

  18 passed (8.4s)
```

## Load check, 10 users for 15 seconds (npm run test:load)

```text


  █ THRESHOLDS 

    checks
    ✓ 'rate==1' rate=100.00%

    http_req_duration
    ✓ 'p(95)<250' p(95)=1.49ms

    http_req_failed
    ✓ 'rate==0' rate=0.00%


  █ TOTAL RESULTS 

    checks_total.......: 242630  16174.180114/s
    checks_succeeded...: 100.00% 242630 out of 242630
    checks_failed......: 0.00%   0 out of 242630

    ✓ backend answers
    ✓ every service is up

    HTTP
    http_req_duration..............: avg=569.18µs min=0s med=520.5µs max=29.4ms  p(90)=1.37ms p(95)=1.49ms
      { expected_response:true }...: avg=569.18µs min=0s med=520.5µs max=29.4ms  p(90)=1.37ms p(95)=1.49ms
    http_req_failed................: 0.00%  0 out of 242630
    http_reqs......................: 242630 16174.180114/s

    EXECUTION
    iteration_duration.............: avg=1.22ms   min=0s med=1.04ms  max=33.43ms p(90)=2.09ms p(95)=2.5ms 
    iterations.....................: 121315 8087.090057/s
    vus............................: 10     min=10          max=10
    vus_max........................: 10     min=10          max=10

    NETWORK
    data_received..................: 315 MB 21 MB/s
    data_sent......................: 21 MB  1.4 MB/s



```
