## ADDED Requirements

### Requirement: Repeatable measurement on a phone

A measurement procedure and an `adb` collection script SHALL record, per run:

- battery used per hour and temperature;
- mobile data per hour and per trip;
- GPS update frequency and network request frequency;
- offline-queue storage;
- background CPU and memory;
- reconnection overhead.

Battery runs SHALL be made without a USB cable, which charges the phone. Resource sampling SHALL be a separate run.

#### Scenario: Battery run

- **WHEN** a one-hour battery run ends
- **THEN** the script reads the battery statistics and data use collected since the reset, and the report states that no cable was connected during the run

### Requirement: Fair comparison of sending intervals

The procedure SHALL compare 5, 10, 15 and 30 seconds under equal conditions:

- the same phone, route or replay, and network;
- the same brightness, screen-off state and starting charge;
- a random order and two repeats.

It SHALL record the temperature. It SHALL state that the plugin samples GPS every second whatever the sending interval is, so the comparison measures sending, not GPS sampling.

#### Scenario: Report of a comparison

- **WHEN** the four intervals have been measured twice on one phone
- **THEN** the report gives battery and data per hour for each interval, with both repeats and their spread

### Requirement: Safety before saving battery

The safety cost of each interval SHALL be evaluated by thinning recorded traces in the replay framework. It covers the position's age at the office, the ETA error and the delay in detecting alert conditions. The recommendation SHALL weigh safety, accuracy, battery and data. The interval of real trips SHALL NOT be lengthened without the owner's safety review, and SHALL NOT be changed on the strength of battery figures alone.

#### Scenario: 30 seconds saves battery

- **WHEN** 30 seconds uses less battery but positions at the office become older than 30 seconds
- **THEN** the recommendation does not propose 30 seconds for real trips, and says why
