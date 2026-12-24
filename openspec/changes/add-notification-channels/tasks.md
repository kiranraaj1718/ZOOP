# Tasks

## 1. Push (2 d)

- [ ] 1.1 FCM token registration for parents and students (own user only), reusing `deviceTokens`; tokens unused for 60 days expire
- [ ] 1.2 Dispatcher delivers by push with 3 retries; per-channel delivery state; an unregistered token is removed
- [ ] 1.3 Service worker shows the notification and opens the right page; no child name in the lock-screen text beyond what the in-app text has

## 2. Preferences (0.5 d)

- [ ] 2.1 Per-kind choices and quiet hours; safety kinds fixed on; tests that a muted kind still appears in the in-app list

## 3. Announcements (1 d)

- [ ] 3.1 Model, scope resolution (school, route, direction), schedule, limit 10 a day per school, audit
- [ ] 3.2 Office page; parent and student display

## 4. Optional channels (1 d, only after approval)

- [ ] 4.1 Email via SMTP for office roles: urgent alerts, daily summary, forgot-password with the existing one-time link rules
- [ ] 4.2 SMS adapter for `sos` and `unaccounted_student`, off by default

## 5. Offline views (0.5 d)

- [ ] 5.1 Cache last good responses for parent Home and Live and the office dashboard; "as of" label; "last seen" wording

## 6. Tests

- [ ] 6.1 Integration with a fake FCM transport: retries, dead subscription removal, one delivery per notification and channel
- [ ] 6.2 Browser: subscribe flow on Chrome; offline view shows "as of" and never "live"
- [ ] 6.3 Real phone delivery checked during the pilot (real-world evidence)
