# Tasks

## 1. Push (2 d)

- [ ] 1.1 (server side exists from add-student-safety-alerts: `POST /devices` for the own account) Client token registration in the PWA and the Android app: **blocked**, needs the owner's Firebase project and its web config. FCM token registration for parents and students (own user only), reusing `deviceTokens`; tokens unused for 60 days expire
- [x] 1.2 Dispatcher delivers by push with 3 retries (10 s, 1 min, 5 min); per-channel delivery records (`channelDeliveries`: queued, accepted, failed, expired, skipped); an unregistered token is removed; one delivery per notification and device
- [ ] 1.3 Service worker shows the notification and opens the right page; no child name in the lock-screen text beyond what the in-app text has

## 2. Preferences (0.5 d)

- [x] 2.1 Per-kind choices and quiet hours (school time, may pass midnight); safety kinds, cancellations and absences fixed on; a muted kind still appears in the in-app list. A registered phone is the consent to push

## 3. Announcements (1 d)

- [ ] 3.1 Model, scope resolution (school, route, direction), schedule, limit 10 a day per school, audit
- [ ] 3.2 Office page; parent and student display

## 4. Optional channels (1 d, only after approval)

- [x] 4.1 Email via SMTP for office roles (built-in client, STARTTLS or TLS, no new package): urgent alerts and "Forgot password" (30-minute link, same answer for every address, limits, audited without the token, old password kept until used). Daily summary not built. Not activated: needs the owner's SMTP account
- [x] 4.2 SMS adapter (provider-independent HTTP) for `sos` and `unaccounted_student` to the office accounts that receive the alert, off by default; not activated (paid, DLT)

## 5. Offline views (0.5 d)

- [ ] 5.1 Cache last good responses for parent Home and Live and the office dashboard; "as of" label; "last seen" wording

## 6. Tests

- [x] 6.1 Integration with fake FCM, SMTP and SMS transports: retries, dead subscription removal, one delivery per notification and channel, preferences, office-only email (`channels.test.js`, `password-recovery.test.js`, unit `channels.test.js`)
- [ ] 6.2 Browser: subscribe flow on Chrome; offline view shows "as of" and never "live"
- [ ] 6.3 Real phone delivery checked during the pilot (real-world evidence)
