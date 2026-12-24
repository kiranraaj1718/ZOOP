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

SMS SHALL be disabled unless `SMS_ENABLED=true`. When it is enabled, it SHALL be used only for `sos` and `unaccounted_student` alerts, to the phone numbers of the office accounts that receive the alert (the school's responders and, on escalation, its officials).

#### Scenario: SMS disabled

- **WHEN** an SOS is raised with SMS disabled
- **THEN** no SMS request is made, and push and in-app delivery happen as usual

### Requirement: Delivery stages kept apart

Each notification SHALL record, separately for each channel and target, whether it was queued, accepted by the provider, failed, expired or skipped by the person's choice. Acceptance by a provider SHALL NOT be shown or counted as read. Device delivery SHALL be the open app's acknowledgement, and acknowledgement SHALL be a person's read or incident acknowledgement.

#### Scenario: Accepted but not read

- **WHEN** FCM accepts a push for a parent who has not opened it
- **THEN** the push delivery is `accepted`, and the notification stays unread

### Requirement: Self-service password recovery for office accounts

"Forgot password" SHALL give the same answer for every address, and SHALL email a 30-minute one-time link only to an active office account other than Super Admin, and only when email is configured. The old password SHALL keep working until the link is used. An office-issued link SHALL NOT be replaced. Each request SHALL be audited without the token.

#### Scenario: Parent asks

- **WHEN** a parent's address is entered under "Forgot password"
- **THEN** the answer is the same as for an office account, no email is sent, and the parent is told to ask the transport office
