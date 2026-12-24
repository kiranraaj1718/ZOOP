## ADDED Requirements

### Requirement: Advance document expiry reminders

The system SHALL notify office users of the school 30, 15, 7 and 1 days before a driver's licence or a bus's insurance, fitness or registration expires. Each reminder SHALL be sent once and link to the record. Expired documents SHALL keep blocking trips as today.

#### Scenario: Insurance in 7 days

- **WHEN** a bus's insurance expires in 7 days
- **THEN** office users receive one 7-day reminder, and running the sweep again sends nothing
