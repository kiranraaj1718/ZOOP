## ADDED Requirements

### Requirement: Tracking continues with the screen locked

The Android driver app SHALL keep sending positions every 10 seconds while a trip is running, also with the screen locked or another app in front, using a foreground service with a visible notification. Tracking SHALL stop when the trip is completed or cancelled, or the driver logs out.

#### Scenario: Screen locked during a trip

- **WHEN** the driver locks the phone for 20 minutes on a running trip
- **THEN** positions keep arriving at the server at about 10-second intervals

#### Scenario: Trip completed

- **WHEN** the trip is completed
- **THEN** the notification disappears and no further positions are sent

### Requirement: Same server rules for every source

Positions from the Android app SHALL use the existing endpoint, offline queue, event IDs, deduplication, newest-wins and plausibility rules. No rule SHALL be relaxed for any source.

#### Scenario: Queued positions after a tunnel

- **WHEN** the phone loses the network for 5 minutes and then reconnects
- **THEN** the queued positions are stored once each, and the latest position moves only forward

### Requirement: Permission setup before the first trip

The app SHALL refuse to start a trip while location is not allowed, and SHALL warn when the location is only approximate. Before a trip it SHALL list the phone settings that sharing needs (location, notifications, battery unrestricted, maker autostart) with a way into the app's settings. Because the foreground service shares while the app is not in front, the app SHALL NOT ask for location "all the time".

#### Scenario: Location refused

- **WHEN** a driver refuses the location permission and taps Start
- **THEN** the trip does not start and the driver is told to allow location in the app settings, with a button that opens them

#### Scenario: Approximate location

- **WHEN** the phone gives a position with an accuracy worse than 1 km
- **THEN** the driver is told to turn on precise location
