## ADDED Requirements

### Requirement: Drivers notify the families of their own running trip

A driver SHALL be able to send a notice (running late or early by 5, 10, 15, 20 or 30 minutes, back on time, heavy traffic, vehicle breakdown, announcement) only for a trip assigned to them that is in progress or interrupted, and only to the parents and students of that trip. Before sending, the driver SHALL see the text and the number of recipients and SHALL confirm.

#### Scenario: Delay to the own trip

- **WHEN** a stationary driver sends "running late, 10 minutes" for their running trip
- **THEN** the parents and students of that trip receive it once, and families of other trips receive nothing

#### Scenario: Another driver's trip

- **WHEN** a driver sends a notice for a trip assigned to another driver
- **THEN** the request is refused with 403 and nothing is stored or sent

### Requirement: Drivers send notices only when the bus is proven stationary

The server SHALL accept a driver's notice only with two fixes from the phone at least 10 seconds apart, each at most 15 seconds old, accurate to 50 metres, not a mock location and plausible against the trip's last trusted position. They SHALL show at most 2 km/h where a speed is reported and at most 15 metres between them. Missing, stale or inaccurate fixes SHALL refuse the notice.

#### Scenario: Moving bus

- **WHEN** the fixes show 4 km/h and 25 metres apart over 12 seconds
- **THEN** the request is refused with 409 `NOT_STATIONARY` and nothing is sent

#### Scenario: No GPS (fixes)

- **WHEN** the phone sends no fix, or a fix 40 seconds old
- **THEN** the request is refused with 409 `NOT_STATIONARY`, and the driver is told to stop safely or call the office

### Requirement: The stationary check is no safety guarantee

The driver's sheet and the documentation SHALL state that the stationary check is no guarantee of safe vehicle operation, and SOS SHALL stay available whatever the GPS state.

#### Scenario: SOS without GPS

- **WHEN** the driver's phone has no GPS fix and the driver presses SOS
- **THEN** the SOS incident is raised as today

### Requirement: The stored track can refuse a driver notice

The server SHALL refuse a driver's notice when the trip is in an untrusted GPS episode, or when its last stored trusted position is younger than 30 seconds and shows more than 2 km/h.

#### Scenario: Recent movement in the track

- **WHEN** the phone's fixes look still but the trip's stored trusted position of 10 seconds ago shows 25 km/h
- **THEN** the request is refused with 409 `NOT_STATIONARY`

### Requirement: Emergencies keep the existing SOS workflow

The driver's emergency action SHALL raise the existing SOS incident to the school's responders with its escalation, SHALL NOT send a notice to families directly, and SHALL NOT be blocked by notice rate limits or the stationary rule. Families SHALL be told of an emergency only through the office's existing decision.

#### Scenario: Emergency while moving and over the limit

- **WHEN** a driver who has used all notices of the trip presses Emergency while the bus moves
- **THEN** the SOS incident is raised and escalates as today, and no family notice is sent until the office tells the families

### Requirement: Operational notices use the existing actions

"Bus arrived" SHALL record the arrival at the stop through the existing action, and "Trip cancelled" SHALL cancel the trip through the existing action, so that every message matches the trip and stop status.

#### Scenario: Arrived by GPS and by the driver

- **WHEN** GPS records the arrival at a stop and the driver then presses "Bus arrived" there
- **THEN** the families of that stop are told "arrived" once

#### Scenario: Cancelled from the notice page

- **WHEN** an office user chooses "Trip cancelled" for a trip
- **THEN** the trip's status is cancelled and its families are told by the cancellation, once

### Requirement: The office notifies a chosen scope

A user with `notifications.send` SHALL be able to send a notice to a bus, a route, a trip, chosen students, or all students and parents of the schools they may manage, and SHALL see the text and the number of recipients first. A notice to all SHALL need a typed confirmation. A student outside the sender's schools SHALL fail the whole request.

#### Scenario: One route

- **WHEN** a Transport Admin sends an announcement to one route
- **THEN** the parents and students with a seat on that route that day receive it, and no other route's families do

#### Scenario: Another school

- **WHEN** the chosen students include one of a school the sender may not manage
- **THEN** the request is refused with 403 and nothing is sent

### Requirement: Sending permission by role

Transport Admin SHALL have `notifications.send` by default, Transport Staff SHALL have it only by explicit assignment, and Super Admin SHALL have it through all permissions and see every notice of the city.

#### Scenario: Transport Staff without the grant

- **WHEN** a Transport Staff user without `notifications.send` opens or posts a notice
- **THEN** the page is not offered and the request is refused with 403

### Requirement: A notice is sent once and state changes are always told

The system SHALL send a notice once for each request ID of a sender. It SHALL skip a late, early or on-time message for a recipient only when the last timeliness message they received about the same trip, automatic or manual, was less than 10 minutes ago, said the same state and gave minutes within 5 of the new ones. A change of state SHALL always be told.

#### Scenario: Double press and retry

- **WHEN** the same request ID is sent three times
- **THEN** one notice and one notification per recipient exist

#### Scenario: Automatic and manual delay

- **WHEN** a family was told "running late, 7 minutes" automatically 4 minutes ago and the driver now sends "running late, 10 minutes"
- **THEN** that family is not told again, and the notice counts it as already told

#### Scenario: Late, on time, late again

- **WHEN** within 10 minutes a family is told late, then on time, and the bus becomes late again
- **THEN** the second "late" is told

### Requirement: Notices are rate limited, emergencies are not

The system SHALL limit a driver to 3 notices per trip in 10 minutes and 10 per trip, an office user to 20 an hour, and a school to 10 notices to all a day, SHALL answer 429 with the time sending is possible again, SHALL audit the refusal, and SHALL NOT count or limit SOS incidents.

#### Scenario: Fourth driver notice in 10 minutes

- **WHEN** a driver sends a fourth notice for the same trip within 10 minutes
- **THEN** it is refused with 429, audited, and an SOS from that driver still goes through

### Requirement: Custom messages are plain text

The system SHALL accept an optional message of at most 300 characters as plain text, SHALL remove control characters, SHALL refuse links, and SHALL keep the message in the notice record and its audit entry.

#### Scenario: A link

- **WHEN** a message contains "www.example.com"
- **THEN** the request is refused with a field error and nothing is sent
