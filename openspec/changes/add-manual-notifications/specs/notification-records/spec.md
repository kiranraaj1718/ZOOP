## ADDED Requirements

### Requirement: Notices and their delivery are recorded

The system SHALL keep for each notice its kind, text, source (driver or office), sender, bus, route and trip, the recipients, the created and sent times, the delivery counts and any failure reason, and SHALL record the source and notice on each notification it caused. Automatic notifications SHALL be read as source "automatic".

#### Scenario: History after a failed phone alert

- **WHEN** a notice was delivered to two open apps and its phone alert failed for a third family
- **THEN** its record shows 2 delivered and 1 phone alert failed with the reason, and the audit log has `notice.sent`

### Requirement: Notice history and audit are restricted

Sending and refusals SHALL be audited in the existing audit log. The notice history SHALL be visible only to users with `notifications.send` or `audit.read` for their own schools, and to Super Admin for the city.

#### Scenario: Another school's history

- **WHEN** a Transport Admin of one school opens the notice history
- **THEN** notices of other schools are not listed

### Requirement: Recipients are checked again on every channel

Every notification caused by a notice SHALL carry the audience it was chosen for, and the existing delivery-time check SHALL withdraw it on every channel (open app, phone, email, SMS, resolved replacement) for a recipient who no longer qualifies.

#### Scenario: Child unlinked after sending

- **WHEN** a parent's child is unlinked after a notice was stored but before it was delivered
- **THEN** the parent receives it on no channel, and the notice counts it as withdrawn

### Requirement: Test and simulated notices never reach real families

The system SHALL send no phone alerts for notices of the simulation environment, and tests SHALL use only the test databases and fake channels.

#### Scenario: Simulated trip

- **WHEN** a notice is sent for a simulated trip
- **THEN** it is stored for the simulated accounts and no phone alert is sent
