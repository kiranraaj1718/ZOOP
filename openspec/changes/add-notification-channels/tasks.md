# Tasks

## 1. Push (2 d)

- [x] 1.1 Client registration is implemented for browsers and Android. Local tests cover the provider contract. Real token delivery remains open in 6.2 and 6.3.
- [x] 1.2 Dispatcher delivers by push with 3 retries (10 s, 1 min, 5 min); per-channel delivery records (`channelDeliveries`: queued, accepted, failed, expired, skipped); an unregistered token is removed; one delivery per notification and device
- [x] 1.3 Service worker shows the notification and opens the right page; no child name in the lock-screen text beyond what the in-app text has Verified 26 Dec (final audit): `frontend/public/sw.js` (notificationclick); fixed lock-screen titles (`PLAIN_TITLE_KINDS`).

## 2. Preferences (0.5 d)

- [x] 2.1 Per-kind choices and quiet hours (school time, may pass midnight); safety kinds, cancellations and absences fixed on; a muted kind still appears in the in-app list. A registered phone is the consent to push

## 3. Announcements (1 d)

- [ ] 3.1 Model, scope resolution (school, route, direction), schedule, limit 10 a day per school, audit Deferred until after the pilot (owner, 26 Dec): notices are sent at once (add-manual-notifications).
- [ ] 3.2 Office page; parent and student display Deferred until after the pilot (owner, 26 Dec).

## 4. Optional channels (1 d, only after approval)

- [x] 4.1 Email via SMTP for office roles (built-in client, STARTTLS or TLS, no new package): urgent alerts and "Forgot password" (30-minute link, same answer for every address, limits, audited without the token, old password kept until used). Daily summary emails are deferred. Not activated: needs the owner's SMTP account
- [x] 4.2 SMS adapter (provider-independent HTTP) for `sos` and `unaccounted_student` to the office accounts that receive the alert, off by default; not activated (paid, DLT)

## 5. Offline views (0.5 d)

- [x] 5.1 Keep last successful views in session memory on Parent Home, Parent Live Tracking and the office dashboard. Show the receipt time, freeze the last known position, hide the countdown and revalidate on reconnect. See docs/17-pwa-and-offline.md.

## 6. Tests

- [x] 6.1 Integration with fake FCM, SMTP and SMS transports: retries, dead subscription removal, one delivery per notification and channel, preferences, office-only email (`channels.test.js`, `password-recovery.test.js`, unit `channels.test.js`)
- [x] 6.2a Browser offline and recovery tests on Chrome, including English and Tamil at 390, 820 and 1440 px. See offline-views.spec.js.
- [ ] 6.2b Verify browser subscription with the owner’s Firebase project on a test account.
- [ ] 6.3 Real phone delivery checked during the pilot (real-world evidence)
