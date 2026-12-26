# Tasks

## 1. i18n foundation (1 d)

- [x] 1.1 `t()` helper (English text as key, `{name}` values), Tamil dictionary, language store, `user.language` and account setting; switch on the login page, in the top bar and the account page; a choice made before login is saved to the account
- [x] 1.2 Check that every literal `t()` text has a Tamil entry with the same `{names}` (`scripts/tests/tamil-coverage.test.mjs`). Shared components translate their titles, labels and status texts

## 2. Translate (2.5 d + review)

- [x] 2.1 Driver screens: home, trip page, SOS, phone setup, dialogs (server error messages still English)
- [x] 2.2 Parent and student screens (home, live tracking, children, schedule, history, records, concerns, preferences, notifications; shared time and delay texts)
- [x] 2.2a Office screens (Transport Staff, Transport Admin, Super Admin) and attendant screens Verified 26 Dec (final audit): `language.spec.js` opens every menu page of Super Admin, Transport Admin, Transport Staff and attendant in Tamil with no English left.
- [x] 2.3 Family notification texts by recipient language (trip events, boarding, drop-off, absence, incident message, concern replies); office notifications still English
- [ ] 2.4 Native-speaker review of every string; review status recorded per key (`npm run tamil-review` writes docs/26 from `ta.js` and `reviewed.json`; no review done yet)

## 3. Driver mode and moving guard (1.5 d)

- [x] 3.1 Large buttons on the driver trip page (`Button size="large"`, at least 56 px, checked in the browser test); preset problem reports were already a list
- [x] 3.2 Moving guard with hysteresis (10 km/h for 10 s on, 3 km/h for 10 s off); SOS never blocked; unit tests on the thresholds

## 4. Tests (1 d)

- [ ] 4.1 Browser: each translated page in Tamil at 390 px has no overflow and 0 axe violations. Done for login, driver home and trip, and every parent and student page (`language.spec.js`); office screens follow with 2.2a Office screens: translated (2.2a), but not yet checked at 390 px for overflow and axe.
- [x] 4.2 Notification created for a Tamil parent is in Tamil; for an English parent in English (`language.test.js`)
- [ ] 4.3 Moving guard: simulated speed 30 km/h blocks "Mark absent" and allows SOS Open: the guard is unit-tested (`movingGuard.test.js`); the browser test with a simulated 30 km/h is not written.
- [ ] 4.4 Usability sessions with drivers and parents during the pilot (real-world evidence)
