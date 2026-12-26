## ADDED Requirements

### Requirement: Buses wait at pickup stops until the pickup time

At every scheduled pickup stop the system SHALL treat the stop's planned arrival as the earliest normal departure, and SHALL refuse the driver's depart action before that time with `WAIT_UNTIL` unless an authorised exception exists. Drop-off stops SHALL have no waiting.

#### Scenario: Early at a pickup stop

- **WHEN** a morning bus arrives at a stop at 07:36 whose pickup time is 07:42 and the driver presses depart at 07:38
- **THEN** the action is refused with `WAIT_UNTIL` and the stop stays arrived

#### Scenario: Drop-off stop

- **WHEN** an evening bus arrives early at a drop-off stop and the driver presses depart
- **THEN** the departure is recorded at once

#### Scenario: An action at a later point while the bus waits

- **WHEN** the bus stands at a pickup stop before its pickup time and an arrival, departure or skip is recorded for a later point through the API, by the driver or the office, without an authorised exception for the waiting stop
- **THEN** the action is refused with `WAIT_UNTIL` naming the waiting stop, and nothing on the trip changes; with an authorised exception the waiting stop is recorded as left early and reported like any early departure

### Requirement: The driver sees the pickup time and the waiting time

The driver's stop card SHALL show the scheduled pickup time, the actual arrival time and the remaining waiting time on the trip's clock, and SHALL show "Wait until HH:MM" while the bus is early at a pickup stop.

#### Scenario: Countdown

- **WHEN** the bus has arrived at 07:36 at a stop with pickup time 07:42
- **THEN** the card shows pickup 07:42, arrived 07:36, "Wait until 07:42" and the minutes left

### Requirement: Early departure needs an authorised exception with a reason

An early departure from a pickup stop SHALL be allowed only when every student of that stop on the trip has boarded or is announced absent, or when an office user with `trips.manage` for the trip's school authorised it with a reason, on the driver's request or in advance. Requests and decisions SHALL be recorded on the trip and audited. A simple confirmation by the driver SHALL NOT be an exception.

#### Scenario: Everybody accounted for

- **WHEN** both students of a stop have boarded at 07:37, five minutes before the pickup time
- **THEN** the driver may depart, and the exception is recorded with the reason "all accounted for"

#### Scenario: Office approval

- **WHEN** the driver asks to leave early because of a road closure and an office user approves with a reason
- **THEN** the driver's app shows the approval, the departure is allowed, and both steps are in the audit log

#### Scenario: No answer

- **WHEN** the office has not answered
- **THEN** the depart action stays refused until the pickup time

#### Scenario: The office is told of a request

- **WHEN** a driver asks to leave a pickup stop early
- **THEN** the users with `trips.manage` for the trip's school receive one office-only notification `departure_exception_requested` (none for other schools or roles), asking again while the request is open adds nothing, and the bus keeps waiting until the request is approved or the pickup time comes

#### Scenario: The request alert ends at the pickup time

- **WHEN** a driver asks at 07:36 to leave a stop whose pickup time is 07:42
- **THEN** the office alert has normal priority (no SOS channel, email or text message), its phone alert lasts until 07:42 at the latest, and it is not sent to an open app or a phone after 07:42, after the office answered the request, or after the bus left the stop; it stays in the office user's list; a request made at or after the pickup time alerts nobody

#### Scenario: Waiting switched off

- **WHEN** `PICKUP_WAITING` is false and an early-departure request reaches the API
- **THEN** it is stored and audited as before the waiting rule, and nobody is notified

### Requirement: Early departures are recorded and reported

A departure from a pickup stop before the pickup time, detected by GPS or recorded otherwise, SHALL be stored with its real time and the seconds it was early and SHALL be reported to the trip's office once per stop. The families of students of that stop who are not accounted for (not boarded, not marked absent and not announced absent) SHALL be told that the bus left before the pickup time; the families of the others SHALL NOT.

#### Scenario: Bus leaves without an exception

- **WHEN** GPS records the departure from a pickup stop at 07:38, four minutes early, with one student not boarded
- **THEN** the trip shows the departure at 07:38 marked early by 240 seconds, the office receives `early_departure`, and that student's family is told

#### Scenario: Absent and boarded children's families are not told

- **WHEN** the bus leaves a pickup stop early where one child boarded, one was marked absent, one was announced absent and one is still waiting
- **THEN** only the family of the child still waiting receives `notice_early_departure`

### Requirement: Estimates account for waiting without changing the model

The estimate SHALL use a departure no earlier than the pickup time at each pending pickup stop and SHALL shift the later stops accordingly, after the baseline and the model have answered, and SHALL mark the changed points as held. The arrival at the stop itself SHALL NOT be floored. The model, the baseline formula and its shared vectors SHALL NOT change.

#### Scenario: Early bus with later stops

- **WHEN** the bus is predicted at stop 2 eight minutes before its 07:42 pickup time
- **THEN** stop 2 keeps its early arrival estimate, stops 3 onward are estimated from a departure no earlier than 07:42 (the later of the arrival plus the dwell and 07:42), and those points are marked held

#### Scenario: Bus standing at the stop

- **WHEN** the bus arrived at stop 2 at 07:34, eight minutes before its 07:42 pickup time, and estimates are made while it waits
- **THEN** every estimate during the wait gives stops 3 onward the same times, from a departure at 07:42; the waiting is counted once and no later stop is reported late

#### Scenario: No false delay

- **WHEN** a bus waits at a pickup stop until the pickup time and then follows the plan
- **THEN** no later stop is reported late because of the waiting

### Requirement: The simulator follows the waiting rule

The simulated driver SHALL wait at pickup stops until the pickup time, so that demonstrations, tests and new training data follow the policy.

#### Scenario: Simulated early bus

- **WHEN** a simulated morning bus reaches a stop early
- **THEN** its positions stay at the stop until the pickup time
