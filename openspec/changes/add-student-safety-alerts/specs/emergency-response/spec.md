## ADDED Requirements

### Requirement: Emergency screen and honest limits

The driver app SHALL provide an Emergency screen, reachable in one tap from the trip screen and available offline from a cached copy. It SHALL show call buttons for 112, 108 and 100, the school transport office number, and the school's emergency steps, which office users with `schools.manage` can edit. The driver Emergency screen, the parent help and the office alert list SHALL state that Bell assists the transport office and does not guarantee student safety.

#### Scenario: Driver opens Emergency offline

- **WHEN** a driver taps Emergency without a connection
- **THEN** the numbers and the last cached steps are shown

### Requirement: Family message only after office confirmation

For urgent incidents the system SHALL NOT notify parents automatically. An office user SHALL be able to send a prepared message to the families of children on the bus. The message says only "The school is handling an incident on your child's bus" and gives the office number. Sending SHALL be audited.

#### Scenario: Office informs families

- **WHEN** an office user confirms "Tell families" on an acknowledged accident
- **THEN** only parents of children recorded on that trip receive the message, once each
