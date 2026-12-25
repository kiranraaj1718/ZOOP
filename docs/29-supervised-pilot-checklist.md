# Supervised pilot checklist: real phones and a real bus

Written for the owner and the school's transport lead, who run the first real trips together. Nothing here has been
done yet: every item needs real phones, a real bus, real people and the deployed site. Automated tests on the
development computer do not replace any of it.

Record each result (date, phone model, Android version, who checked, pass or fail, notes) in
`docs/25-android-driver-app.md`, section 6. A failed item in sections 2 to 4 stops the pilot until it is fixed.

## 1. Before the first trip (office, one day before)

| # | Check | Done by |
| --- | --- | --- |
| P1 | The deployed site passes the runbook's smoke tests S1 to S20 (`docs/review/deployment-runbook.md`); S3 (client address) prints PASS | Owner |
| P2 | Atlas: fresh backup; the off-site backup ran once and its restore check passed | Owner |
| P3 | Second factor turned on for every Super Admin and Transport Admin; at least two Super Admins | Owner |
| P4 | The release app is built against the real `https` address and signed with the owner's key (`docs/25`, section 2); the key and its passwords are stored outside the project | Owner |
| P5 | One pilot school, one bus, one route, its stops checked on the map by someone who knows the roads | Transport lead |
| P6 | Driver, attendant, 2 or 3 consenting parents with their children, all with real accounts; no generated demo data in the live database | Transport lead |
| P7 | Parents told in writing what is shared (privacy notice in the app) and what to do if the app shows nothing | School |
| P8 | Phone alerts: only if Firebase is approved and set up; otherwise parents know that alerts appear only in the open app | Owner |
| P9 | A named person in the office watches the live map during every pilot trip, with the driver's and attendant's phone numbers | Transport lead |

## 2. Phones (driver and attendant, without children on board)

Run the device test plan **D1 to D14** of `docs/25-android-driver-app.md` section 5 on the driver's own phone, then
D1, D3, D8 and D9 on a second phone of another make. Also:

| # | Check | Expected |
| --- | --- | --- |
| P10 | Install from the signed release file; first start | Asks for precise location and notifications; no request for location "all the time" |
| P11 | Phone without network at app start, then network back | The trip page opens from the offline cache, or says it needs the network; queued points arrive once when it returns |
| P12 | Driver and attendant log in in Tamil | Every screen they use reads correctly to a native speaker; note any wrong safety word |

## 3. Empty bus on the real route (no children)

| # | Check | Expected |
| --- | --- | --- |
| P13 | Drive the whole morning route with the screen locked | Office live map follows the bus within about 10 s; no jumps backwards; stops reached in order |
| P14 | Through the area with the weakest signal | Office shows Offline after 60 s, then the bus continues without a gap in the replay |
| P15 | ETA at each stop | Note predicted and actual arrival; differences over 5 minutes are recorded for the model review |
| P16 | Delay alert | Stop the bus for 6 minutes before a stop: the test parent gets one delay notice, and one "back on time" notice afterwards if it recovers |
| P17 | SOS | Hold SOS: the office gets it at once; it escalates to Super Admin if nobody acknowledges it |
| P18 | Trip replay afterwards | Replay matches the route driven |
| P19 | Battery | Driver's phone battery used per hour (target under 8 %) |

## 4. First trips with children (supervised)

| # | Check | Expected |
| --- | --- | --- |
| P20 | Attendant marks boarding at each stop | Parent sees "on the bus" for their child only; no other child's data |
| P21 | Evening handover: parent, named adult, and "no adult at the stop" | The child stays on the bus in the third case, the office is alerted once and the trip cannot be completed normally |
| P22 | A child marked absent by the parent in the app | Not expected at the stop; attendant sees it |
| P23 | End of trip | Every child is either dropped off or handed over; the office closes the trip; nobody is unaccounted for |
| P24 | Office staff of another school (if there is one) | Cannot see this school's children, trips or positions |

Repeat section 4 for at least five school days before more buses join. Keep the office watcher (P9) for every trip of
the pilot.

## 5. Stop rules

Stop the pilot and use the school's usual procedure (phone calls) when: a child's status is wrong, the live map is
blank for more than 5 minutes while the bus is moving, an SOS or "no adult" alert does not reach the office, or the
site is down. Report the problem with the time, the phone and what was seen.
