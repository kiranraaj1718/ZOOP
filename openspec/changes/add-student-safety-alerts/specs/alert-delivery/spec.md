## ADDED Requirements

### Requirement: Delivery state per recipient and channel

For each urgent notification the system SHALL record, per recipient, whether it was stored, emitted to a live connection, sent or failed through FCM, and seen. The office alert list SHALL show these states. FCM tokens that the service reports as unregistered SHALL be removed.

#### Scenario: FCM failure is visible

- **WHEN** FCM rejects the send for a responder's token
- **THEN** the alert list shows "Phone alert failed" for that responder, and the in-app banner still appears for them

### Requirement: Fallback when nobody is reached

When no recipient has a live connection or a successful FCM send within 30 seconds, the system SHALL mark the incident not delivered, escalate it at once, and tell the driver "Office not reached – call now" with call buttons. The driver app SHALL show the same fallback when its SOS is not confirmed within 15 seconds.

#### Scenario: Office offline

- **WHEN** an SOS is raised while no responder or official has the app open and FCM is not configured
- **THEN** within 30 seconds the driver sees the call fallback, and the incident shows "Not delivered"

### Requirement: Push configured without paid services

The FCM sender SHALL use the HTTP v1 API with a service account from the environment and SHALL report "not configured" when it is missing, without affecting other channels. No credential SHALL be logged. SMS and email SHALL exist only as disabled adapter interfaces.

#### Scenario: No credentials

- **WHEN** the backend starts without FCM credentials
- **THEN** urgent alerts are delivered in-app and by socket, and the status shows FCM "not configured"
