# Tasks

## 1. i18n foundation (1 d)

- [ ] 1.1 `t()` helper, dictionaries, language store, `user.language` and account setting
- [ ] 1.2 Lint check: no literal user-facing strings in translated components (simple script in `scripts/tests`)

## 2. Translate (2.5 d + review)

- [ ] 2.1 Driver screens and errors
- [ ] 2.2 Parent and student screens
- [ ] 2.2a Office screens (Transport Staff, Transport Admin, Super Admin) and attendant screens
- [ ] 2.3 Server notification texts by recipient language
- [ ] 2.4 Native-speaker review of every string; review status recorded per key

## 3. Driver mode and moving guard (1.5 d)

- [ ] 3.1 Large buttons, one primary action, preset problem reports
- [ ] 3.2 Moving guard with hysteresis; SOS never blocked; unit tests on the thresholds

## 4. Tests (1 d)

- [ ] 4.1 Browser: each translated page in Tamil at 390 px has no overflow and 0 axe violations
- [ ] 4.2 Notification created for a Tamil parent is in Tamil; for an English parent in English
- [ ] 4.3 Moving guard: simulated speed 30 km/h blocks "Mark absent" and allows SOS
- [ ] 4.4 Usability sessions with drivers and parents during the pilot (real-world evidence)
