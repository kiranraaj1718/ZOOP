## ADDED Requirements

### Requirement: Parent preferences per kind

A parent SHALL be able to turn push off for approaching, arrived, delay, trip started and trip completed messages, and set quiet hours. Safety messages and trip cancellations SHALL always be delivered and SHALL ignore quiet hours. A muted kind SHALL still appear in the in-app list.

#### Scenario: Approaching muted

- **WHEN** a parent turns off "The bus is close"
- **THEN** no push is sent for it, and it still appears under Notifications

#### Scenario: Quiet hours and cancellation

- **WHEN** a trip is cancelled during the parent's quiet hours
- **THEN** the push is sent anyway
