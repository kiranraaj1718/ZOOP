## ADDED Requirements

### Requirement: Push delivery with retries and status

Every stored notification for a user with a registered FCM token SHALL be sent through FCM, at most once for each notification and token. A failed send SHALL be retried up to 3 times with back-off. The delivery state for each channel SHALL be stored, and a token FCM reports as unregistered SHALL be removed. Urgent notifications SHALL be sent with high priority.

#### Scenario: Parent with app closed

- **WHEN** a delay notification is created for a parent whose phone has the PWA installed and closed
- **THEN** the phone shows the notification, and the delivery state is `sent`

#### Scenario: Unregistered token

- **WHEN** FCM reports a token as unregistered
- **THEN** the token is removed, and the notification stays in the in-app list

### Requirement: Optional paid channels stay off by default

SMS SHALL be disabled unless `SMS_ENABLED=true`. When it is enabled, it SHALL be used only for `sos` and `unaccounted_student` alerts to the school's escalation numbers.

#### Scenario: SMS disabled

- **WHEN** an SOS is raised with SMS disabled
- **THEN** no SMS request is made, and push and in-app delivery happen as usual
