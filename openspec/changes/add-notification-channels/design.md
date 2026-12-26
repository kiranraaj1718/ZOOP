# Design: notification channels

## Scope built locally (Phase C2, 24 December 2026)

Built and tested with fake transports. No provider account is created or activated:

- channel adapters for push (FCM), email (SMTP) and SMS (HTTP), each off until configured;
- delivery stages for each notification and channel;
- push for every kind, following the person's preferences;
- parent preferences and quiet hours;
- self-service password recovery by email for office roles.

Scheduled announcements (3.x) remain deferred. For 5.x the family store retains its last authorized response and the dashboard retains its last successful figures in memory. This covers temporary loss of service within the same tab. There is no disk cache of personal data and a new page load requires authentication. School changes invalidate the displayed figures. The socket must supply a fresh position before animation resumes.

## Delivery stages

One notification can travel several ways. Each way is recorded separately, never merged into one "sent":

| Stage           | Meaning                                                                                                                  | Where it is recorded                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| submitted       | stored and queued for the channel                                                                                        | `deliveries[].state = queued`                            |
| accepted        | the provider accepted it (FCM message name, SMTP 250, SMS provider id)                                                   | `accepted`, with `acceptedAt` and the provider id        |
| device delivery | the person's open app acknowledged it over the socket; FCM reports no device delivery for web, so push stops at accepted | `delivery.state = delivered` (in-app, existing)          |
| acknowledged    | a person read it, or acknowledged an urgent alert                                                                        | `readAt` (existing), incident acknowledgement (existing) |
| failed          | refused after the last retry, or the token is no longer registered                                                       | `failed` or `expired`, with the reason                   |

## Channels

- **Interface:** `{ name, configured, send(target, message) → { ok, id?, error?, permanent?, unregistered? } }`. The dispatcher knows only this interface; FCM, SMTP and SMS are three implementations, and tests use fakes.
- **Push (FCM):** client registration of tokens in the PWA and the Android app needs the owner's Firebase project (web config and VAPID key) and is not built; the server side is. The existing `fcmService.js`. Every kind is now sent, not only urgent ones, to every registered device of the person, once per notification and device (a unique key of notification, channel and target). There are 3 attempts with back-off of 10 s, 60 s and 5 min. Urgent alerts are sent with high priority. A token FCM reports as unregistered is removed.
- **Email (SMTP):** a small built-in client (STARTTLS on 587 or TLS on 465; AUTH PLAIN; plain-text body). There is no new package: the most used SMTP package had four major releases in two days on 22 December 2026, so a pinned dependency was not taken on during a freeze. The client is used only for office roles: urgent alerts and password recovery.
- **SMS (HTTP):** a provider-independent JSON POST to `SMS_API_URL`, with `SMS_API_KEY` in a header. It is off unless `SMS_ENABLED=true`. It is used only for `sos` and `unaccounted_student`, to the phone numbers of the office accounts that receive the alert. Indian SMS needs DLT template registration with the provider; this is not done.

## Preferences

A registered phone is the consent to push (the old `notifyBy: ['app']` of every parent dates from when push was "coming soon", so it is not read as a refusal). The new `parent.mutedKinds` and `parent.quietHours {from,to}` (school time). The safety kinds, `trip_cancelled`, `sos` and `unaccounted_student` always go and ignore quiet hours. A muted kind still appears in the in-app list. The rules are checked when the push delivery is created, so a later change of preferences does not stop one already queued.

## Password recovery

- `POST /auth/forgot-password { email }` always answers 202 with the same body. It is limited per address and per client address.
- A link is sent only when all hold:
  - the email channel is configured;
  - the account is active and is an office role other than Super Admin;
  - no other link was issued in the last 15 minutes.
- The link is the existing one-time reset link: hash stored, but valid for 30 minutes instead of the 24 hours of an office-issued link. Using it ends every session, as an office-issued link does. The old password keeps working until the link is used, so a stranger cannot lock someone out by asking.
- Every request is audited (`auth.recovery_requested` with the outcome: sent, not eligible or not configured), without the token or the link.
- Parents, students and drivers keep the office-issued link, because an email address is not assumed for them. Super Admin keeps the console reset and the reset by another Super Admin.

## Not verified

None of these can be tested without accounts the owner has not created:

- real FCM delivery to a phone;
- real SMTP delivery;
- real SMS.

They are recorded as open in the tasks, and never as passed.
