## ADDED Requirements

### Requirement: Field-test APK

A field-test build SHALL install next to the release app, with its own application ID and the name "ZOOP Driver (field test)". It SHALL be debug-signed and SHALL never be given to drivers for real trips. The release build SHALL NOT change. A test sending interval of 5, 10, 15 or 30 seconds SHALL be honoured only in the field-test app and only on simulated trips.

#### Scenario: Interval chosen on a real trip

- **WHEN** the field-test app runs a trip of the live environment
- **THEN** the server's interval is used and the test interval is ignored

#### Scenario: Both apps on one phone

- **WHEN** the release app and the field-test app are installed on the same phone
- **THEN** both install and run separately

### Requirement: Server-side evidence per test case

A read-only GPS session report SHALL give, for one trip:

- the intervals between stored positions (median, P95 and maximum);
- gaps over 30 and 60 seconds;
- ingestion delay;
- answer types and out-of-order arrivals;
- source and mock flags, accuracy, and requests per minute;
- a pass or fail against the expected values of the test case.

It SHALL print no coordinates and no names.

#### Scenario: Screen locked for 20 minutes

- **WHEN** the tester runs case D1 and then the report for that trip
- **THEN** the report shows whether 95 % of intervals were at most 15 seconds and no gap exceeded 60 seconds, and gives pass or fail

### Requirement: Test plan format

The physical test plan SHALL give exact steps, expected results and the evidence to keep for every case. For each case it SHALL say whether the behaviour is supported by the app or restricted by Android or the phone's maker.

#### Scenario: Battery saver case

- **WHEN** the tester reads the battery saver case
- **THEN** it names the Android setting involved, says that some versions turn GPS off with the screen off as an Android restriction, and lists the evidence to keep

### Requirement: Test plan for tracking states

The physical test plan SHALL cover foreground and background tracking, the screen locked, the screen off, the app minimised, and a session of at least 4 hours.

#### Scenario: Four-hour session

- **WHEN** the tester runs morning and evening trips on one charge
- **THEN** the plan expects positions at the sending interval throughout, checked with the evidence report for both trips

### Requirement: Test plan for power and permissions

The physical test plan SHALL cover battery optimisation, battery saver and location permission changes, including revoking the permission during a trip.

#### Scenario: Permission revoked during a trip

- **WHEN** the tester revokes location in the phone's settings during a trip
- **THEN** the plan expects Android to end the app's process, the office to show the loss, and the driver to see the message on return

### Requirement: Test plan for network and process failures

The physical test plan SHALL cover:

- mobile data interruption, and switching from Wi-Fi to mobile data;
- the app swiped away, and the app killed by the system;
- device restart and GPS signal loss;
- offline queue persistence and automatic recovery where Android allows it;
- duplicate and missing positions.

#### Scenario: Wi-Fi to mobile data during a trip

- **WHEN** the tester leaves the Wi-Fi area while a trip runs on the deployed site
- **THEN** the plan expects positions to continue over mobile data, each event ID stored once, and no gap beyond the switch time, checked with the evidence report

#### Scenario: Phone restarted

- **WHEN** the phone restarts during a trip
- **THEN** the plan expects sharing to stop until the driver opens the trip again, records this as an Android restriction kept by design, and checks that the queued positions arrive after reopening

### Requirement: Completion only with physical evidence

The physical verification SHALL be reported as complete only when every case has a record with the date, phone model, Android version, app version, tester, result and server-side evidence. A case without evidence SHALL stay open, whatever the automated tests show.

#### Scenario: Automated tests green, no phone run

- **WHEN** all automated tracking tests pass and no phone record exists
- **THEN** the final report shows the physical verification as open

### Requirement: Optional event-driven queueing

Only if the owner approves it: in the Android app, positions SHALL also be queued from the plugin's position callback, at most once per sending interval. A slowed timer SHALL therefore not slow sending. The browser behaviour SHALL NOT change.

#### Scenario: Timer slowed with the screen off

- **WHEN** the WebView's timer fires only once a minute and the plugin still delivers positions
- **THEN** positions are queued and sent at the sending interval
