# Supervised bus pilot, Coimbatore

This is the plan for trying ZOOP on a real bus, in five stages. Each stage starts only after the previous one has
met its success criteria and the owner has signed its gate. **No stage creates an unsafe situation for anyone, and
children take part only in stage 5**, after written safety approval, the school's and parents' written permission,
and the lawyer's confirmation of the legal points in docs/22.

ZOOP assists the transport office; it does not replace it. Throughout the pilot, the school's existing procedures
(attendance, handover, phone calls) remain the safety system of record.

**Status: not started.** Nothing in this plan has been performed yet. A stage is complete only when its record
sheet is filled in and signed.

## 1. Stages

| Stage | What | Who | Children | Typical length |
| --- | --- | --- | --- | --- |
| 1 | Stationary vehicle and phone verification: the bus parked, engine on and off, the phone mounted | Owner, driver | None | Half a day |
| 2 | Empty-bus test drive on the planned route, at normal times, with an observer | Owner, driver, observer | None | 3–5 days, morning and evening |
| 3 | Simulated boarding and handover: adult volunteers play students and parents, using test accounts | Owner, driver, attendant, 4–6 adult volunteers | None | 2–3 days |
| 4 | Emergency and network-failure drills, announced in advance, with the bus parked or at walking pace in a closed area | Owner, driver, attendant, office | None | 1 day |
| 5 | Supervised limited student pilot: one route, one school, a few families who agreed in writing, with the existing procedures running alongside | School, owner, driver, attendant, office | Yes, after the gate | 2–4 weeks |

### Gate before each stage (the owner signs)

- The previous stage's success criteria are met, and its open incidents are closed or accepted in writing.
- The deployment is healthy: the Status page is green and the last backup is good. Before stage 5, the restore drill
  on Atlas has passed (database-verification.md, 4.3).
- Before stage 3, the test accounts are ready (section 4), covering all seven roles (`docs/field/seven-role-checklist.md`). Before stage 5, the permissions in section 3 are signed.
- Before stage 5: phone alert delivery is verified on the pilot phones (alert-delivery-test-plan.md); the Android
  background tests F1–F23 have passed on the pilot phone (android-test-plan.md); and simulated data and demo access
  are off in the pilot environment (`SIMULATION_ENABLED=false`, `SIMULATION_PHONE_ALERTS=false`).

## 2. Equipment

- **The driver's phone:**
  - Android 12 or newer, with the field-test build (stages 1 to 4) or the release build (stage 5);
  - a dashboard holder and a car charger;
  - battery optimisation exempted; a mobile data plan with at least 2 GB a month.
- **A second phone** (the attendant's), with the same app, as a spare.
- **An independent phone for emergencies:** an ordinary phone with credit, carried by the attendant, with the
  numbers in section 5 saved. It never depends on ZOOP.
- **The office:** a laptop with the Status page and the live map open, and a phone.
- **The observer (stages 2 to 4):** the observer's form (templates/observer-arrivals.csv, printed or on a phone),
  with a phone clock set to network time.
- **Paper:** the manual attendance sheet (section 6) and the incident form (section 8), printed for every trip.
- **First-aid kit and fire extinguisher**, as the bus already carries under the school's rules.

## 3. Permissions (before stage 5; stages 1–4 need the bus owner's and driver's consent)

- **The school:** a written agreement naming the route, the dates, the people involved, what ZOOP records (bus
  positions, attendance taps, handover confirmations), who can see it, how long it is kept (positions 30 days; field
  dataset at most 90 days, encrypted), and that the school's own procedures stay in force.
- **Parents:** written, informed consent from each family, in Tamil and English, that can be withdrawn at any time
  without consequence. Children of families who do not agree travel as usual, recorded on paper only.
- **The driver and the attendant:** written consent to the location of the phone being recorded during trips, and a
  briefing (section 7).
- **The lawyer:** confirmation of the points in docs/22 (DPDP Act: children's data, consent, retention), in writing.

## 4. Test accounts (stages 2 to 4)

- Make a dedicated pilot school in the **live** environment with clearly fake names ("Pilot Test School",
  "Volunteer 1") and the volunteers' own consenting phones. No real student or parent record is used before
  stage 5.
- Make one account per role: Transport Admin, Driver, Attendant, School Admin and 2–4 Parents. Use e-mail addresses
  the owner controls (for example plus addresses of the owner's own mailbox).
- Before stage 5, delete the test school's people and trips, or keep them clearly marked. Keep test results apart in
  every report: they are not real-world evidence of the student pilot.
- Simulated (demo) data is never used for the pilot, and the pilot environment does not offer it.

## 5. Emergency communication and escalation (independent of ZOOP)

Fill this in before stage 2, and print it for the bus and the office.

| Order | Who | When | Number |
| --- | --- | --- | --- |
| 1 | Police / ambulance / fire: **112** (India's emergency number; 108 for ambulance in Tamil Nadu) | Any danger to life | 112 / 108 |
| 2 | Transport office (pilot contact) | Any incident, delay over 15 minutes, a child not handed over | _______ |
| 3 | School head (or deputy) | After the office, for anything involving a child | _______ |
| 4 | Owner (ZOOP) | Any app problem, data loss, a wrong alert | _______ |
| 5 | Bus owner or operator | Breakdown, accident | _______ |

The driver or attendant calls first and taps in the app second. An SOS in the app is an extra signal, never the only
one.

## 6. Manual attendance fallback

For every trip the attendant fills in the paper sheet: date, route, trip (morning or evening), and for each child
(first name and initial only on the sheet in stage 5) boarded, the time, dropped off, the time, and who received
them. If the app is down or the phone is lost, the paper sheet is the record of the trip. The office enters it
afterwards, with a note, using the normal correction screens. After stage 5 the sheets go to the school, which keeps
them under its own rules.

## 7. Instructions

### 7.1 The driver (one page, kept in the bus)

1. Before the trip: phone in the holder, charger in, mobile data on, location on, the app open. Press "Ready" in the
   app.
2. Start the trip in the app only when the bus is about to move. Do not touch the phone while driving.
3. The app keeps sending the bus position with the screen off. Leave the app running; do not swipe it away.
4. Emergency: stop safely, call 112 if anyone is in danger, then call the office. Press the SOS button (hold 2
   seconds) only when stopped, or ask the attendant to.
5. If the app shows "offline", keep driving normally. Positions are kept and sent when the network is back.
6. At the end: press "Complete" only when every child is off the bus. The attendant confirms.

**Tamil draft** (to be checked by a native Tamil speaker before it is printed):

1. பயணத்திற்கு முன்: தொலைபேசியைத் தாங்கியில் வைத்து, சார்ஜரை இணைத்து, மொபைல் டேட்டா மற்றும் இருப்பிடத்தை
   இயக்கி, செயலியைத் திறந்து வையுங்கள். செயலியில் "தயார்" என்பதை அழுத்துங்கள்.
2. பேருந்து புறப்படும்போது மட்டும் செயலியில் பயணத்தைத் தொடங்குங்கள். ஓட்டும்போது தொலைபேசியைத் தொடாதீர்கள்.
3. திரை அணைந்திருந்தாலும் செயலி பேருந்தின் இருப்பிடத்தை அனுப்பிக்கொண்டே இருக்கும். செயலியை மூடாதீர்கள்.
4. அவசரநிலை: பாதுகாப்பாக நிறுத்துங்கள்; யாருக்காவது ஆபத்து இருந்தால் 112-ஐ அழையுங்கள்; பிறகு அலுவலகத்தை
   அழையுங்கள். நிறுத்திய பிறகு மட்டுமே SOS பொத்தானை (2 விநாடிகள் அழுத்திப் பிடித்து) அழுத்துங்கள், அல்லது
   உதவியாளரிடம் கேளுங்கள்.
5. செயலியில் "இணைப்பு இல்லை" எனக் காட்டினால், வழக்கம்போல ஓட்டுங்கள். இருப்பிடங்கள் சேமிக்கப்பட்டு, இணைப்பு
   வந்ததும் அனுப்பப்படும்.
6. முடிவில்: எல்லாக் குழந்தைகளும் இறங்கிய பிறகு மட்டுமே "முடிந்தது" என்பதை அழுத்துங்கள். உதவியாளர் உறுதி
   செய்வார்.

### 7.2 The attendant

1. Carry the independent emergency phone and the paper sheet on every trip.
2. At each stop: mark each child boarded on paper and in the app. If a child expected at a stop is not there, tell
   the office by phone. The bus does not wait longer than the school's rule.
3. At drop-off: hand each child only to an authorised adult. Mark it on paper and in the app. If nobody is there,
   the child stays on the bus and the office is called. Follow the school's procedure, never the app's suggestion
   alone.
4. Before "Complete": walk the bus to the back and check every seat. Then confirm in the app.
5. In an emergency, help the driver call, then press SOS in the app if it has not been pressed.

**Tamil draft** (to be checked by a native Tamil speaker before it is printed):

1. ஒவ்வொரு பயணத்திலும் தனி அவசரத் தொலைபேசியையும் காகிதப் பட்டியலையும் எடுத்துச் செல்லுங்கள்.
2. ஒவ்வொரு நிறுத்தத்திலும்: ஏறிய ஒவ்வொரு குழந்தையையும் காகிதத்திலும் செயலியிலும் குறியுங்கள். எதிர்பார்த்த
   குழந்தை இல்லையென்றால், அலுவலகத்திற்குத் தொலைபேசியில் தெரிவியுங்கள்.
3. இறக்கும்போது: ஒவ்வொரு குழந்தையையும் அனுமதிக்கப்பட்ட பெரியவரிடம் மட்டுமே ஒப்படையுங்கள். யாரும் இல்லையென்றால்,
   குழந்தை பேருந்திலேயே இருக்கும்; அலுவலகத்தை அழையுங்கள்.
4. "முடிந்தது" அழுத்தும் முன்: பேருந்தின் கடைசி வரை நடந்து ஒவ்வொரு இருக்கையையும் சரிபாருங்கள்.
5. அவசரநிலையில்: ஓட்டுநர் அழைக்க உதவுங்கள்; SOS அழுத்தப்படவில்லையென்றால் செயலியில் அழுத்துங்கள்.

### 7.3 The office

- During trips, keep the live map and the Status page open. Acknowledge every urgent alert in the app, and call the
  bus at once.
- An urgent alert not acknowledged escalates as configured, but the office does not wait for it: a missing position
  for more than 2 minutes on a running trip is a reason to call the driver.
- Keep the escalation table (section 5) at hand.

## 8. Incident recording

Use one form per incident, on paper at the time and typed into `docs/test-results/pilot/` afterwards, **without
children's names**:
- date, time and stage;
- route and bus;
- what happened, in plain words;
- what the app showed, and what it should have shown;
- who was called, and when;
- outcome;
- whether a stop condition was met;
- the follow-up, and who owns it.

Defects found go into the defect register (docs/review/defect-register.md), appended at the end.

## 9. Stop conditions (the pilot stops at once; the existing procedures continue)

- Any injury, or any child unaccounted for. That is handled by the school's procedure first. The pilot stays stopped
  until the review.
- The app shows a child as handed over who was not, or a wrong child's information to a parent.
- An SOS or urgent alert that did not reach the office within 2 minutes, when the phone had a network.
- Positions missing for more than 5 minutes on a running trip when the phone had a network, twice in one week.
- A data breach or suspected exposure of personal data.
- The driver or attendant is distracted by the phone while driving.
- The school, a parent or the driver withdraws consent. That family or person leaves the pilot at once.

Restart only after the cause is understood, fixed or accepted in writing, and the owner signs a new gate.

## 10. Success criteria

| Stage | Criteria |
| --- | --- |
| 1 | The app starts, tracks and sends with the screen off for 60 minutes parked: at least 95 % of the expected positions arrive, none duplicated; the queue survives an app restart; the SOS reaches the office test account |
| 2 | 6 or more trips: positions arrive with a median delay under 15 s; no gap over 2 minutes with a network; every stop arrival detected or marked; ETA error measured (field-data.md) and recorded, whatever it is |
| 3 | Every boarding and handover the volunteers play is recorded correctly; the paper and the app agree; the close-out check works; parents' test phones receive the right alerts, and no one else does |
| 4 | Each drill (SOS, network off for 10 minutes, phone restart, battery saver, a missed handover) gives the expected result from the alert delivery and Android test plans; acknowledgement and escalation times recorded |
| 5 | Two weeks without a stop condition; attendance and handovers on paper and in the app agree on every trip; the school and families give feedback; ETA and alert delivery figures recorded |

## 11. Rollback and recovery

- **App problem during a trip:** continue on paper and by phone (section 6). The office notes the time.
- **Bad release:** move the `production` branch back to the previous good commit (deployment guide 11). The
  database needs no change for this branch (database-verification.md, 2).
- **Data loss:** restore under new names (database-verification.md, 4.3), and fill the gap from the paper sheets.
- **Phone lost or broken:** use the spare phone with the driver's account, then end the driver's sessions on the
  lost phone from the office (Sessions page).
- **End of the pilot:** export the approved trips into the field dataset (at most 90 days), write the pilot report
  (ETA accuracy, alert delivery, battery and data, incidents), and decide with the school whether to continue.

## 12. Record sheet per trip (stages 2–5)

Date, stage, route, direction, bus, driver, attendant, observer. Start and end time. Network problems, with times.
Phone battery at the start and at the end. Alerts received in the office (time). Incidents (form numbers). Paper and
app agree: yes or no (if no, explain). Signature of the attendant and the owner.
