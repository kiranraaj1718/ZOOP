## ADDED Requirements

### Requirement: Dead tokens removed

The phone-alert sender SHALL remove the device token and expire the delivery, without a retry, when FCM answers `UNREGISTERED` or 404, `INVALID_ARGUMENT` about the token, or `SENDER_ID_MISMATCH`.

#### Scenario: Token from another Firebase project

- **WHEN** FCM answers 403 `SENDER_ID_MISMATCH`
- **THEN** the token is removed and the delivery is expired, without a retry

### Requirement: Permanent refusals not retried

The sender SHALL fail the delivery without retrying when FCM answers any other `INVALID_ARGUMENT`, `THIRD_PARTY_AUTH_ERROR` or `THIRD_PARTY_PERMISSION_DENIED`, or when the access-token request is refused. A refused server key or refused credentials SHALL raise one system alert to Super Admin.

#### Scenario: Server key revoked

- **WHEN** the access-token request is refused
- **THEN** the delivery fails, and Super Admin gets one alert that phone-alert credentials were refused

### Requirement: Retries follow the provider's delay

Within the existing four attempts, the sender SHALL retry `QUOTA_EXCEEDED` after at least 60 seconds, and `INTERNAL`, `UNAVAILABLE`, time-outs and network errors after the schedule. Every retry SHALL wait at least as long as any `Retry-After` the provider sent.

#### Scenario: FCM overloaded

- **WHEN** FCM answers 503 with `Retry-After: 120`
- **THEN** the next attempt is not before 120 seconds

### Requirement: Urgent alerts expire and are shown once

Every phone alert SHALL carry a lifetime by kind: 1 hour for urgent kinds and 24 hours for the others, both settings confirmed by the owner. It SHALL carry the notification ID as its Android tag and collapse key, and the Android channel `urgent_alerts` or `updates`. The lock-screen text SHALL be the in-app title and text, never more.

#### Scenario: Retry after a time-out

- **WHEN** FCM accepted an SOS but the sender timed out and sent it again
- **THEN** the phone shows one notification for that SOS

#### Scenario: Phone switched off for a day

- **WHEN** a phone comes back online 3 hours after an SOS
- **THEN** the expired SOS is not shown on the lock screen, and it is still in the app's notification list

### Requirement: Delivery tests never reach a real person

Delivery tests SHALL run only in the simulation environment, with synthetic accounts on an allow-list kept outside Git. The test sender SHALL refuse any account outside the allow-list, any live-environment account and any parent linked to a real student. It SHALL use FCM's validate-only mode unless `--send` is given during a session the owner approved.

#### Scenario: Real parent on the list by mistake

- **WHEN** the allow-list contains an account of the live environment
- **THEN** the test sender stops before sending anything and names the refused entry

#### Scenario: Dry run

- **WHEN** the test sender runs without `--send`
- **THEN** FCM validates each message and token, and no phone receives anything

### Requirement: Four delivery stages kept apart

The delivery report SHALL show, per alert, when it was queued, accepted by FCM (with the FCM code), shown on the device, seen and acknowledged, and any escalation, each with its delay from the event. Provider acceptance SHALL never be reported as device receipt or as acknowledgement.

#### Scenario: Accepted but never shown

- **WHEN** FCM accepted an alert and no receipt or tester record exists
- **THEN** the report shows "accepted" with the stage "shown" missing, and the alert does not count as delivered to the device

### Requirement: Device receipt recorded

A browser's service worker SHALL report each push it displays, and the server SHALL store the first display time on the delivery. For Android, the report SHALL take the display time from the tester's sheet and mark it as manually recorded.

#### Scenario: Push displayed by a closed browser tab

- **WHEN** the service worker displays a push while no app window is open
- **THEN** the delivery shows the time it was displayed

### Requirement: Test plan for registration and tokens

The delivery test plan SHALL cover:

- FCM registration;
- the device token lifecycle: a new token, a replaced token, logout, 60 days unused;
- notification permission refused;
- invalid and expired tokens.

#### Scenario: Permission refused

- **WHEN** the tester refuses notifications on the test phone
- **THEN** the app shows "blocked in the phone's settings", and the SOS still reaches the office and escalates as designed

### Requirement: Test plan for delivery conditions

The delivery test plan SHALL cover:

- alerts in the foreground and in the background;
- alerts on a locked screen;
- an offline device;
- retries, duplicate prevention and provider failure.

#### Scenario: Phone offline during an SOS

- **WHEN** the test phone is in flight mode when an SOS is raised and goes online 10 minutes later
- **THEN** the plan expects the alert once, within its lifetime, and the escalation by the office path meanwhile

### Requirement: Test plan for response and fallback

The delivery test plan SHALL cover acknowledgement, escalation, and the email or configured fallback. The tests SHALL start only after Window 1's final emergency workflow is merged, and each real session SHALL be approved by the owner.

#### Scenario: Nobody acknowledges

- **WHEN** no responder acknowledges a test SOS
- **THEN** the plan expects escalation to the school officials and then Super Admin at the configured times, and the email fallback if it is configured
