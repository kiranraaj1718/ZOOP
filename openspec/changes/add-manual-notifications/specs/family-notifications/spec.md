## ADDED Requirements

### Requirement: Families receive every relevant notification without choosing

The system SHALL store and deliver every family notification kind to the parents of the students concerned without per-kind choices or quiet hours. Saved choices SHALL stay stored and accepted by the API, and SHALL stop being applied only when the owner switches the saved-choices setting after the consent conditions are met.

#### Scenario: A choice saved earlier, after the switch

- **WHEN** the saved-choices setting is "ignore" and a parent who had muted "The bus is close" and set quiet hours waits at a stop at night
- **THEN** the "close" notification is stored and its phone alert is sent to the parent's registered devices

#### Scenario: Before the switch

- **WHEN** the saved-choices setting is "honour"
- **THEN** the muted kind's phone alert is skipped as today, and the notification is still stored in the app

#### Scenario: An older app sends the old fields

- **WHEN** a client saves the second contact together with `mutedKinds` and `quietHours`
- **THEN** the request succeeds, the second contact is saved, and the stored choices are not changed

### Requirement: Parent settings show a simple notification status

The parent settings SHALL NOT show per-kind choices, quiet hours or a channel selection. They SHALL show that in-app notifications are always on, and SHALL show this device's phone-notification state (on, off, blocked in the device settings, or not available) with the existing turn-on and turn-off. The second contact and its save action SHALL remain.

#### Scenario: Settings page

- **WHEN** a parent opens the settings on a phone whose browser blocks notifications
- **THEN** the page shows "In-app notifications: always on" and phone notifications as blocked in the device settings, with no kind choices, and the second contact can still be saved

### Requirement: Running early is told without asking anyone to come earlier for a pickup

The system SHALL start an early episode for a stop when the existing estimate predicts the bus more than 5 minutes before the planned time, SHALL end it at 4 minutes early or less, and SHALL start a new episode if the stop becomes early again. The ETA calculation SHALL NOT be changed.

#### Scenario: Estimate around the boundary

- **WHEN** successive estimates of one drop-off stop are 6, 4.5, 6 and 3 minutes early
- **THEN** its families are told "running early" once and "back on time" once

### Requirement: Early notices never ask for an earlier pickup

A notice about a pickup stop SHALL state that the pickup time stays unchanged and that the bus waits until then. A notice about a drop-off stop SHALL give the new expected time so the family can receive the child.

#### Scenario: Pickup stop

- **WHEN** a pickup stop planned for 07:42 is predicted 8 minutes early
- **THEN** its families are told the bus is ahead of schedule and the pickup time stays 07:42

#### Scenario: Drop-off stop

- **WHEN** an evening drop-off stop planned for 16:12 is predicted at 16:05
- **THEN** its families are told the bus is expected about 7 minutes early, at 16:05

### Requirement: Students receive notifications about themselves only

The system SHALL store a family notification or notice also for each student with an account who is themselves concerned, SHALL record only that student on it, and SHALL show a student only notifications about themselves and their own transport.

#### Scenario: Boarding

- **WHEN** a student with an account boards
- **THEN** the student and their parents each receive "boarded", and no other student of the trip does

#### Scenario: Stop of another student

- **WHEN** the bus approaches the stop of one student
- **THEN** a student of a different stop on the same trip receives nothing
