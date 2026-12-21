# Phase 14 test results (21 December 2026, branch phase-10-13)

## GPS load test (npm run test:gps-load), current code with delay detection and notifications

Test databases only (bell_test, bell_test_sim). The script fills them with the demonstration data of both cities, as in Phases 5 and 6; the 20 buses and 200 parents are its standard set.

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
    "median": 50,
    "p95": 90,
    "p99": 221,
    "max": 271
  },
  "officeDeliveryMs": {
    "median": 37,
    "p95": 65,
    "p99": 114,
    "max": 152
  },
  "messagesReceived": 6000,
  "expectedMessages": 6000,
  "parentDeliveryMs": {
    "median": 38,
    "p95": 72,
    "p99": 126,
    "max": 166
  },
  "parentPositionsReceived": 12000,
  "parentPositionsExpected": 12000,
  "parentMessagesAboutOtherBuses": 0,
  "parentsOver5Seconds": 0,
  "socketDisconnects": 0,
  "positionsStoredInTestDatabase": 1200,
  "backendCpuPercentOfOneCore": {
    "average": 6.2,
    "highest10s": 26.5
  },
  "databaseCpuPercentOfOneCore": 11.4,
  "backendMemoryMb": {
    "start": 220,
    "highest": 238,
    "end": 179
  },
  "backendErrorOutput": 0
}
exit 0
```

A first attempt the same day failed after the start, because an integration test was run against the same test databases at the same time and cleared them. It is not counted.
