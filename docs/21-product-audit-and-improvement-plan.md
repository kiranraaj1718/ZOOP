# 21 Product audit and improvement plan (24 December 2026)

Status: **analysis and proposals only. Nothing in the application was changed.** Approval is needed before any implementation (see section 14).

Audited: branch `enhance/pilot-readiness` at `6ccb3ea`, which is `main` (`398a941`) plus the four approved pilot-readiness sections. Coimbatore is the only demonstration city.

Method: every finding below was checked in the code, the existing reports or a command run today. The file and line are given where it matters. Competitor and regulation statements come from public web sources (listed in section 15). They are marked "verify" where only secondary sources were found. No load test, device test or usability test was run for this audit, and figures from earlier runs carry their date.

## 1. Summary

Bell is a mature demonstration platform. It covers all six portals, route planning with approval, OR-Tools optimisation, a LightGBM ETA with a baseline fallback, live tracking with stale-position handling, attendance (manual, QR, offline queue), in-app notifications with deduplication, audit logging, sessions, privacy deletion and multi-city isolation. The suites show 1,694 backend tests, 214 browser tests and 70 Python tests, and `npm audit` reports 0 vulnerabilities (24 Dec).

It is **not ready for real students**. These are the gaps that matter most, in order:

1. **Safety alerts are passive.** A driver's "accident" or "medical" report is stored and audited, but nobody is notified (`tripService.js:505-523`, and `notificationService.js` has no incident kind). The office learns of it only when it next opens the Trips page.
2. **A trip can be completed with children still on board.** `complete` checks only the trip status (`tripService.js:403-412`), not whether every boarded child got off.
3. **Losing the bus's signal raises no alert.** `trackingState` already works out `gps_lost` and `offline` (`tripView.js:13-24`), but no event or notification follows.
4. **GPS stops when the driver's phone locks.** Browser geolocation stops in the background, as the known limitation in `final-report.md` records.
5. **Notifications are in-app only.** A parent whose app is closed gets no delay or emergency message.
6. **There is no Tamil** anywhere in the interface (no i18n at all).
7. **Recovery and security for a real pilot are not in place:**
   - Atlas M0 has no automatic backups; `npm run backup` is manual from this computer.
   - Super Admin has no second factor.
   - Behind Railway's proxy, client IPs are not trusted (`app.js:14`), so login limits would count everyone as one client.
   - The temporary Atlas `0.0.0.0/0` entry and the live `bell` role correction are still open.
8. **Nothing has been tested with real phones, vehicles or users.**

Proposed: eight OpenSpec changes (section 12), in four phases. The pilot-readiness change finishes first. Then come P0 safety and recovery (about 9 developer-days), P1 operations and experience (about 21), and P2 evidence and scale (about 5). A supervised one-bus pilot of 2–4 weeks follows. Running costs stay at **about USD 20–40 a month** on Railway Pro with Atlas M0. Every paid item is optional and listed in section 11.

## 2. What already works (kept, reused)

| Area | Evidence |
|---|---|
| Document expiry blocks trips (licence, insurance, fitness, registration) | `services/eligibility.js:19-34` |
| GPS plausibility: jump filter, accuracy limit, service area, duplicate and late points, conditional "newest wins" | `trackService.js:41-60`, Phase 5/14 tests |
| Stale positions are never shown as live (live < 20 s, delayed < 60 s, then gps_lost/offline; no ETA after 5 min) | `tripView.js:13-60` |
| Deviation events: missed stop, early arrival, route deviation, unexpected stop (180 s within 30 m away from points), with stable IDs | `tripWatch.js:1-80` |
| Delay detection over 5 min with recovery; approach and arrival notices; one per event and person | `notificationService.js`, Phase 10 |
| Attendance: boarded / got off / absent, QR card, offline queue, NOT_ON_TRIP refusal | `attendanceService.js:85-110,190-224` |
| Substitute bus and driver per trip (`reassign`, audited) | `tripService.js:571-613` |
| Holidays per school; trip cancellation per trip with family notice | `models/index.js:134`, `tripService.js:414` |
| Maintenance records with cost, one workshop visit at a time | `models/index.js:288-307` |
| AI fallbacks: ETA model 1.5 s then baseline; OSRM 5 s timeout; weather 2-min back-off; Redis optional | `aiClient.js`, `osrmClient.js`, final report |
| Security basics: helmet, CORS list, attempt limiter in MongoDB, 12-character passwords, one-time links, session revocation, token-reuse detection, audit with /24 network | `app.js`, `attemptLimiter.js`, `authService.js` |
| Privacy: parents only their children, live location only during the trip and until drop-off, location-access log, scoped deletion | Phase 13 |
| Parent absence notice, transport office contact, Super Admin-only audit and sessions, retention 90/30 days, storage report | `prepare-pilot-readiness` §1–4 |

## 3. Competitive comparison

Sources are vendor material and press, so the claims are the vendors' own. "Bell" means the code as of today.

| Capability | Transfinder (Routefinder + Stopfinder) | Edulog (routing, driver tablet, ridership) | Indian GPS/RFID products (CampusBox, Zeliot, TRAKOM and similar) | Bell today |
|---|---|---|---|---|
| Live tracking, multi-child | Yes | Yes | Yes (hardware GPS) | **Yes** |
| Background / hardware tracking | Telematics or tablets | Tablets/MDTs | Dedicated GPS units, often AIS-140 | **No** (browser only) |
| Stop geofence alerts to parents | Yes (GeoAlerts) | Yes | Yes, usually SMS | **Yes**, in-app only |
| Push or SMS | Push | Push | SMS is standard | **No** |
| Ridership (board/exit) | Driver tools | Yes, with wrong-bus and missed-stop flags | RFID card | **Yes** (manual, QR); wrong bus refused but not reported |
| SOS / emergency | Not in sources | Not in sources | SOS button is common | **No** (incident form, silent) |
| Route optimisation, what-if | Yes | Yes | Rare | **Yes** (OR-Tools, approval workflow, comparison) |
| ETA prediction | Schedule-based | Yes | Basic | **Yes** (baseline + ML, honest freshness) |
| Parent forms to the office | Yes | Yes | Rare | **Yes** (concerns, absence notice) |
| Local language | Spanish etc. | Multi-language | Varies | **No Tamil** |
| Turn-by-turn for substitutes | Yes | Yes | No | **Partial** (stop list and map, no voice) |
| Attendant / handover | Not in sources | Not in sources | Some | **No** |

Bell's advantages are its explainable, approval-gated optimisation, honest staleness, privacy controls and audit, and a much lower cost. Its competitive gaps are background or hardware GPS, push or SMS, a one-tap SOS, wrong-bus reporting, Tamil, and attendants with handover. Only these gaps are proposed. Features seen elsewhere are not adopted if they add little for 20 buses (for example vendor telematics integrations, stop-arm cameras or conduct reports).

## 4. Regulatory and privacy context (deployment region: Tamil Nadu, India)

These need a legal check before go-live; they are not legal advice.

- **TN Motor Vehicles (Regulation and Control of School Buses) Special Rules, 2012** and amendments (verify the current text):
  - an **attendant** on every school bus, with a female attendant on girls-only buses;
  - the attendant checks that an authorised person receives each child;
  - a speed governor (40 km/h within Corporation limits is reported);
  - reported later amendments add cameras and sensors.

  Bell today has no attendant role and no handover record.
- **DPDP Act 2023 and DPDP Rules 2025** (notified 13 Nov 2025; most obligations apply after 18 months, about May 2027):
  - verifiable parental consent for anyone under 18, with exemptions for educational institutions and real-time safety tracking whose exact scope must be checked;
  - the school is likely the data fiduciary and Bell its processor.

  Bell has deletion requests and minimal data, but no recorded privacy notice or consent, and no processor agreement template.
- **AIS-140** vehicle tracking devices are required for public service vehicles in many states (verify whether TN school buses fall under it). If they do, a dedicated device may be legally required anyway, which affects the GPS choice (section 6).

## 5. Drawback register

Short change names below map to section 12: safety-alerts = `add-student-safety-alerts`, security-recovery = `harden-security-and-recovery`, background-gps = `add-android-background-tracking`, notification-channels = `add-notification-channels`, tamil-driver-mode = `add-tamil-and-driver-mode`, fleet-compliance = `add-fleet-compliance-operations`, capacity = `verify-capacity-and-scale`, ai-real-trips = `evaluate-ai-on-real-trips`; "ops" and "pilot" are deployment-phase or pilot tasks, not code changes.

Severity: **P0** is critical safety, security, reliability or data integrity; **P1** is essential operations or experience; **P2** is competitive, automation or scale; **P3** is optional. Status: all are **Open** unless marked. "Change" names the OpenSpec proposal of section 12. The detailed solution, acceptance criteria and tests are in each proposal's `specs/` and `tasks.md`.

| ID | Sev | Drawback (root cause, evidence) | Affected | Existing fallback | Immediate step | Permanent solution | Change | Effort |
|---|---|---|---|---|---|---|---|---|
| S-01 | P0 | Incident reports (accident, medical, breakdown) notify nobody; there is no one-tap SOS. Root cause: `reportIncident` writes a record and audit only (`tripService.js:505-523`) | Driver, office, parents | Dashboard count `openIncidents`; driver may phone | Pilot rule: driver phones the office for any emergency | SOS button (one tap plus hold-to-confirm, works offline by queuing and showing a call button); urgent office notifications for SOS, accident and medical; escalation to Super Admin and the school contact if unacknowledged in 2 min; acknowledgement record | safety-alerts | 2 d |
| S-02 | P0 | A trip completes with boarded children not marked off. Root cause: `complete` checks status only (`tripService.js:403-412`) | Students, parents, office | None | Pilot rule: driver walks the bus before completing | End-of-trip check lists children "boarded, not off"; the driver must mark each one or confirm "bus checked empty"; an unaccounted child raises an urgent office alert; the office sees "unaccounted" until resolved | safety-alerts | 1.5 d |
| S-03 | P0 | No alert on GPS loss or phone offline. Root cause: the state is derived per view (`tripView.js:13-24`), with no event | Office, parents | Parents see "last seen" honestly | Office watches Live Tracking | `gps_lost` and `offline` events after 2 and 5 min (configurable) to the office, once per episode, with recovery; parents see the existing honest state and get no alarm | safety-alerts | 1 d |
| S-04 | P1 | No speeding alert: speed is stored but used only as a 120 km/h jump filter (`settingsService.js:23`) | Students, office | None | None | Sustained over the limit (default 40 km/h, school setting; 3 readings or 30 s) creates an office event once per episode, with no driver notification while moving; weekly report per driver | safety-alerts | 1 d |
| S-05 | P1 | A wrong-bus scan is refused (`attendanceService.js:89`) but not reported | Student, office, parents | Driver sees the refusal | None | `wrong_bus` office event with the child's correct bus; the driver gets the "Not on this bus: tell the office" screen | safety-alerts | 0.5 d |
| S-06 | P1 | No attendant role or handover record (TN rule) | Young students, office | None | Paper register | Attendant profile and per-trip assignment; the evening drop-off records "handed to parent / authorised person / brought back to school"; "no adult at stop" goes to the office | fleet-compliance | 2 d |
| S-07 | P1 | The driver can open every dialog while moving, and reporting needs typing (`DriverTripPage.svelte:256,335`) | Driver | Training | Pilot rule: only stationary use | Moving guard (speed > 10 km/h): only SOS and "I've stopped" stay active; reports become one-tap presets | tamil-driver-mode | 1 d |
| S-08 | P1 | "Complete anyway" discards unsent offline attendance (`DriverTripPage.svelte:328`) | Attendance integrity | A warning text | Train drivers to wait | Keep the queue after completion; the server accepts late marks for 24 h after completion with `source: offline_late`, audited | safety-alerts | 0.5 d |
| S-09 | P2 | A long stop at a planned stop is not reported (only stops away from points) | Office | Delay alert covers most cases | None | Prolonged dwell (over 3× planned dwell and at least 5 min) office event | safety-alerts | 0.5 d |
| S-10 | P1 | No emergency procedures or emergency numbers for the driver | Driver | None | Printed card | "Emergency" screen: 112/108/100, school transport office, steps; editable per school | safety-alerts | 0.5 d |
| S-11 | P1 | Document expiry shows on the dashboard only; there is no advance reminder | Office | Trips are blocked when expired (good) | None | Notifications at 30, 15, 7 and 1 days to the office | fleet-compliance | 0.5 d |
| G-01 | P0* | Browser GPS stops in the background or with the screen locked (final report §8) | All tracking | Wake lock keeps the screen on; offline queue | Driver keeps the screen on with the phone on a charger | Android app via Capacitor with a foreground-service background location plugin (section 6); the PWA remains for parents and office | background-gps | 6 d |
| G-02 | P1 | No mock-location detection | Integrity | Jump filter, service area | None | Android `isFromMockProvider` flag stored per point; the office sees "Location may be simulated"; the point is kept and marked, never silently dropped | background-gps | 0.5 d |
| G-03 | P2 | No ingestion from a dedicated GPS device | Reliability | — | — | Optional device ingestion endpoint (per-bus key, same validation) if AIS-140 is required | background-gps (design only) | 2 d if chosen |
| G-04 | P0* | Never tested on a real phone or vehicle | Everyone | Simulator | — | Real-device test plan: Android 12–15, locked screen, 2 h trips, tunnels, battery | background-gps, pilot | Pilot |
| X-01 | P0 | No second factor for Super Admin | System | 12-char passwords, rate limit | — | TOTP (RFC 6238, no paid service), 10 recovery codes, required for Super Admin, optional for Transport Admin | security-recovery | 2 d |
| X-02 | P0 | Proxy trust is `loopback` (`app.js:14`); on Railway every client looks like the proxy | Login limits, audit | — | — | `TRUST_PROXY` setting (hop count), tested; refuse to start in production without it | security-recovery | 0.5 d |
| X-03 | P0 | Atlas allows `0.0.0.0/0` (temporary); Hobby plan has no fixed IP | Database | Password and TLS | Remove the entry when not testing | Railway Pro static IPs as `/32`; least-privilege DB user per environment | security-recovery (ops) | Ops |
| X-04 | P1 | Live `bell` role: Transport Admin still holds `audit.read` | Privacy | No real users yet | — | Correct via the Roles page after the first real Super Admin (approval) | ops | Ops |
| X-05 | P1 | No self-service password recovery (office-issued link only) | All users | Office reset link | — | After email (N-01), "Forgot password" by email for office roles; parents and drivers keep office reset (no email assumed) | notification-channels | 0.5 d |
| X-06 | P1 | Production CSP not verified with map tiles and the served frontend (`helmet()` defaults) | Browser security | Helmet defaults | — | Explicit CSP for tiles, sockets and self; checked by the browser suite in production mode | security-recovery | 0.5 d |
| X-07 | P1 | No privacy notice or consent record (DPDP) and no processor agreement | Parents, school | Minimal data, deletion requests | — | Privacy notice versioned per school; parent acknowledgement at first login, stored; consent withdrawal path; DPA template (needs legal review) | security-recovery | 1.5 d |
| X-08 | P2 | Python dependencies not audited | AI service | Pinned `uv.lock` | — | `pip-audit` via `uv` in the test script | security-recovery | 0.2 d |
| B-01 | P0 | No automatic backups (M0 has none); manual from this PC | All data | Manual `npm run backup` with restore-check | Run backup daily by hand during pilot | Scheduled daily `mongodump` from a Railway cron service to owner-chosen storage, encrypted; weekly automated restore-check into a scratch database; alert on failure | security-recovery | 1.5 d |
| B-02 | P1 | Storage alert is manual (`storage-report`) | Database | Report script | Weekly manual report | Daily check; Super Admin alert at 70 % and 85 % of the configured quota | security-recovery | 0.5 d |
| B-03 | P1 | Atlas latency from Railway Singapore unmeasured; pages make 10–25 sequential queries | Office pages | Query reduction `b114e78` | — | Measure after deploy; if p95 > 1.5 s, move Atlas region or batch queries | capacity | in 3 d |
| B-04 | P3 | Test leftovers in `bell_sim` | Demo data | Analytics skip them | — | Owner decides | ops | — |
| R-01 | P1 | One backend instance only (no Socket.IO adapter; in-process dispatcher) | Scale, restarts | Railway restart; clients reconnect | Accept for 20 buses | Document; adapter only if more than one instance is needed (P2) | capacity | — |
| R-02 | P1 | No external monitoring or alerting | Operations | `/health/ready` | — | Free external uptime check (approval) plus an in-app "service status" for Super Admin with history | security-recovery | 0.5 d |
| R-03 | P1 | Official Redis on Linux unverified | Cache | `REDIS_ENABLED=false` works | Deploy with Redis off | Verify on Railway, keep the fallback test | ops | 0.3 d |
| R-04 | P2 | Offline, parent and office screens show no data | Parents | Offline notice | — | Cache the last view with an "as of" time; never shown as live | notification-channels | 1 d |
| N-01 | P1 | In-app notifications only (`ParentPreferences.svelte:12-14` shows "coming soon") | Parents, office | Next visit shows them | — | Web Push (VAPID, free) to installed PWA and browsers; email optional via a free tier; SMS only for SOS/unaccounted, optional and paid (approval) | notification-channels | 3 d |
| N-02 | P1 | Parents cannot choose kinds (all or nothing) | Parents | — | — | Per-kind preferences; safety kinds cannot be turned off | notification-channels | 0.5 d |
| N-03 | P1 | No announcements (e.g. rain holiday, route change) and no bulk day cancellation | Parents, office | Per-trip cancel | — | Announcements to a school, route or direction; "cancel all trips on a date" with one family notice each | notification-channels, fleet-compliance | 1.5 d |
| U-01 | P1 | No Tamil, no i18n | Drivers, parents | — | — | Dictionary-based i18n (no new dependency), English and Tamil for driver, parent and student screens and notification texts; office later | tamil-driver-mode | 4 d + review |
| U-02 | P1 | No dedicated driver mode (shared 16-px-icon buttons) | Drivers | Responsive layout | — | Driver mode: 56 px targets, one primary action, high contrast, icons with words | tamil-driver-mode | 1 d |
| U-03 | P1 | No usability testing with real people | All roles | axe-core 0 violations | — | Scripted sessions: 3 drivers, 5 parents, 2 office users; task success and time recorded | pilot | Pilot |
| O-01 | P2 | No fuel or odometer log (fuel is estimated) | Office | Estimate labelled | — | Fuel fill and odometer entries per bus; real km/litre in Analytics | fleet-compliance | 1 d |
| O-02 | P3 | No transport fees or general expenses | Accounts | — | — | Optional module later (schools often use their ERP) | — | — |
| A-01 | P2 | ETA advantage is not certain and simulated only | Parents | Baseline fallback, honest labels | Keep the baseline default | Shadow comparison on real pilot trips (predictions already stored in `etaPredictions`); switch only if the model beats the baseline on at least 12 real days | ai-real-trips | 1.5 d |
| A-02 | P2 | Optimiser judged on synthetic routes only | Office | Approval workflow, manual planning | — | Compare with the real current routes of the pilot school before any recommendation | ai-real-trips | 0.5 d |
| P-01 | P1 | Load evidence covers 20 buses, 200 parents and 5 office screens only (21 Dec) | Scale | — | — | Load tests at 20 buses / 1,000 parents, 50, and 100; 500 only modelled; measured on the deployed setup | capacity | 2 d |
| D-01 | P1 | Not deployed; OSRM Linux map build, AI image and rollback are unrehearsed | Everyone | Local setup | — | Deployment phase (already planned, docs/18 §9) | ops | 2 d |
| W-01 | P0* | No real-world operation | Everyone | Simulator | — | Supervised pilot: 1 bus, 1 route, 2–4 weeks, paper backup in parallel | pilot | 2–4 weeks |

\* G-01, G-04 and W-01 are **P0 for real operation** and P1 for demonstrations.

**Pilot-readiness change, section 5** (regression, Atlas smoke test, documentation) is still open. It is Phase 0.

## 6. GPS architecture options

| Option | Background and locked screen | Cost | Reliability | Effort | Verdict |
|---|---|---|---|---|---|
| PWA (today) | **No.** Stops when the screen is locked or the app is switched | 0 | Depends on the driver keeping the screen on | 0 | Demo only |
| **Capacitor Android app**, `@capacitor-community/background-geolocation` (free, foreground service) | Yes on Android (persistent notification); `useLegacyBridge` needed against the 5-minute stop | Google Play one-time USD 25, or sideload for the pilot at 0 | Good once tuned; OEM battery killers (Xiaomi, Oppo, Vivo) need a "don't optimise" step in setup | 6 d | **Recommended** for the pilot |
| Capacitor iOS | Possible with "Always" permission | Apple Developer USD 99 a year | Reviews and permission prompts are harder | +4 d | Only if drivers use iPhones |
| Native Kotlin app | Yes | USD 25 | Best control | 15+ d, second codebase | Not justified |
| Dedicated GPS device (AIS-140) | Yes, independent of the driver | About ₹3,000–8,000 a bus plus a data SIM (estimate, verify) | Highest; also covers a possible legal requirement | 2 d ingestion | **Recommended if AIS-140 applies**, with the phone kept for attendance |

The same server rules apply in every case:

- The point is validated, deduplicated and accepted only if newer.
- Mock locations are flagged.
- No artificial coordinates are ever created, and positions older than 20 s are not shown as live.

## 7. Student safety plan

Principle: Bell **assists** the transport office. It does not guarantee safety. The app says so on the driver's Emergency screen, in the parent help and in the office alert list. The attendant and driver stay responsible.

- **Phase 1 (P0):**
  - SOS and urgent incident alerts with escalation (S-01);
  - end-of-trip "no child left" check (S-02);
  - GPS-loss and offline alerts (S-03);
  - offline attendance kept after completion (S-08);
  - Emergency screen (S-10).
- **Phase 2 (P1):** speeding (S-04), wrong bus (S-05), attendants and handover (S-06), the moving guard (S-07), expiry reminders (S-11).
- **Phase 3 (P2):** prolonged dwell (S-09).

False alarms are controlled by episodes with stable IDs (as today). Each alert fires once until its condition clears, with a minimum duration and configurable thresholds. Office alerts are separated into **urgent** (SOS, accident, medical, unaccounted child, wrong bus) and **attention** (speeding, GPS loss, deviation, unexpected or long stop). Parents get only events about their own child's bus, and never speeding or GPS-loss alarms (they see the honest "last seen" state).

## 8. Role-wise experience

| Role | Today | Main gaps | Proposed |
|---|---|---|---|
| Super Admin | Audit, sessions, roles, health, storage report | No 2FA, no service history, no backup status | 2FA, service status with history, backup and storage status on one "System" page |
| Transport Admin | Simplified dashboard with "Needs attention", fleet, routes, attendance, maintenance | Alerts not urgent-tiered; no attendants, fuel or announcements; English only | Urgent alert banner with acknowledgement, attendants, fuel log, announcements, day cancellation |
| Driver | Trip start/end, stops, attendance, QR, offline queue, delay and problem reports | No SOS, typing in reports, no moving guard, normal-size buttons, no Tamil, no background GPS | Driver mode (large, Tamil), SOS, presets, moving guard, end-of-trip check, Android app |
| Attendant | — | Role missing | Attendant role: attendance and handover only |
| Parent | Live map, ETA, history, absence notice, concerns, office contact, two-child support | No push, no per-kind preferences, no Tamil, blank offline | Push, preferences, Tamil, last-known view offline |
| Student | Bus, stop, times, live (authorised), attendance | No Tamil, no announcements | Tamil, announcements |
| School staff (Transport Staff) | Role-scoped pages | Fine for the pilot | Attendance verification of handover records |

Usability testing (U-03) uses scripted tasks per role, such as "report that your child won't travel tomorrow" and "complete the trip". Task success, time and errors are recorded. It needs real participants and is part of the pilot.

## 9. Fallback architecture (verified today in code; new items marked ●)

| Dependency | When it fails | Behaviour | Never |
|---|---|---|---|
| MongoDB Atlas | Writes fail | API 503 with a clear message; driver GPS and attendance queue on the phone and sync with idempotent IDs; ● the office sees "Database unreachable" on the status page | Accept writes without storing them |
| Redis | Down | Reads fall back to MongoDB (tested) | — |
| OSRM | Down or slow | 5 s timeout; route editing shows "Road routing not running"; live tracking uses the stored route shape | Invent a road distance |
| AI (Python) | Down or slow | ETA uses the baseline after 1.5 s; optimisation unavailable with a message; manual planning stays | Show a model ETA as available |
| Weather, traffic | Down | 2-min back-off; card says unavailable | — |
| WebSocket | Disconnected | Automatic reconnect plus `resync`; REST refresh on the parent and office pages | Show old positions as live |
| Internet (driver) | Lost | GPS and attendance queue; offline bar; ● SOS shows a phone-call button | Drop queued safety records silently (● S-08) |
| GPS | Weak or denied | `gpsState` sent; parents see "last seen"; ● office alert (S-03) | Interpolate or fake positions |
| Notifications | Dispatcher error | Stored first (outbox), retried; ● push failures retried 3× with back-off, then marked failed and visible | Lose an urgent alert silently |
| Railway | Restart | Clients reconnect; ● external uptime alert | — |
| Backups | Job fails | ● Super Admin alert | Report success without a restore check |

A full circuit-breaker library is not proposed. The timeouts plus back-off already isolate each dependency, and more machinery would add complexity without benefit at this size.

## 10. Database, performance and scale

- **Storage** (measured 23 Dec, read-only): GPS 0.45 KB a point, about 5.4 MB a school day for 32 trips; audit 0.86 KB an entry. With the approved retention (GPS 30, audit 90, sessions 90 days), the steady state is about 275 MB plus `bell_sim` (87 MB), within 512 MB. **The free tier is enough for 20 buses, but not for 50.** At 50 buses GPS alone is about 300 MB at 30 days; plan M10 (about USD 57 a month, with backups) before growing.
- **Indexes:** every list in the audit uses an index (`tracking.js`, `index.js`), and the TTL indexes are in place. No missing index was found. A `explain()` check on the 10 slowest Atlas requests runs after deployment.
- **Performance evidence today:**
  - Load test of 21 December, 10 minutes on local test databases: 20 buses, 200 parents, 5 office screens. Storing p95 90 ms, parents p95 72 ms, 0 failures, 6.2 % CPU, 238 MB of memory.
  - Atlas from this PC: 80–150 ms a round trip.
  - **No evidence yet** for 1,000 concurrent parents, 50 or 100 buses, or the deployed setup.
- **Scale plan:**
  - 20 buses / 1,000 parents and 50 buses are tested on the deployed setup.
  - 100 buses are tested if 50 passes.
  - 500 buses are only modelled. They would need a second backend instance with a Socket.IO Redis adapter and Atlas M10+, and that is not proposed now.

## 11. Costs (monthly, USD unless stated; verify before buying)

| Item | Required | Cost |
|---|---|---|
| Railway Pro (static IPs for Atlas) | Yes for real use | about 20–40 |
| Atlas M0 | Yes (20 buses) | 0; M10 about 57 if GPS history is kept longer or the fleet grows past about 40 buses |
| Web Push (VAPID), TOTP, Capacitor, OSRM, Open-Meteo | — | 0 |
| Google Play developer account | Only to publish the driver app (sideload is fine for the pilot) | USD 25 once |
| Apple Developer | Only for iPhone drivers | USD 99 a year |
| Email (free tiers of common providers, about 100–300 a day) | Optional | 0 at pilot volume |
| SMS for SOS and unaccounted alerts only | Optional, approval | about ₹0.16–0.25 an SMS plus DLT registration about ₹5,900 a year |
| External uptime monitor (free tier) | Recommended | 0 |
| Backup storage (owner's cloud drive or object storage) | Yes | 0–1 |
| AIS-140 GPS devices | Only if required by law or chosen | about ₹3,000–8,000 a bus plus a data SIM a month (estimate) |

**Pilot total:** about USD 20–40 a month, plus optional SMS. No paid service is introduced without approval.

## 12. OpenSpec proposals (validated with `openspec validate --strict`)

| Phase | Change | Covers | Effort |
|---|---|---|---|
| 0 | `prepare-pilot-readiness` §5 (existing) | Regression, Atlas smoke, docs | 1 d |
| 1 (P0) | `add-student-safety-alerts` | S-01, S-02, S-03, S-04, S-05, S-08, S-09, S-10 | 5 d |
| 1 (P0) | `harden-security-and-recovery` | X-01, X-02, X-06, X-07, X-08, B-01, B-02, R-02 | 4.5 d |
| 2 (P1) | `add-android-background-tracking` | G-01, G-02, G-03 (design), G-04 test plan | 6 d |
| 2 (P1) | `add-notification-channels` | N-01, N-02, N-03 announcements, X-05, R-04 | 5 d |
| 2 (P1) | `add-tamil-and-driver-mode` | U-01, U-02, S-07 | 6 d + Tamil review |
| 2 (P1) | `add-fleet-compliance-operations` | S-06, S-11, O-01, N-03 day cancellation | 4 d |
| 3 (P2) | `verify-capacity-and-scale` | P-01, B-03, R-01 | 3 d |
| 3 (P2) | `evaluate-ai-on-real-trips` | A-01, A-02 (after at least 12 real service days) | 2 d |
| 4 | Supervised pilot (not a code change) | W-01, G-04, U-03 | 2–4 weeks |

Total development is about **37 developer-days**, plus Tamil review, plus the pilot. Phases 1 and 2 can overlap after Phase 1's safety change. Optional P3 items, not proposed: transport fees, expenses, demand forecasting, maintenance prediction (too little data), and voice navigation.

## 13. Quality ratings (1–10, evidence-based)

"Before" is today. "After" is the target once the changes and the pilot pass their acceptance criteria. It is not a promise.

| Dimension | Before | Why | After (target) |
|---|---|---|---|
| Feature completeness | 7 | Broad portals; no SOS, push, attendants or fuel | 8.5 |
| Student safety | 4 | Good deviation and delay rules; silent incidents, no end-of-trip check, no GPS-loss alert | 8 |
| Driver experience | 5 | Works offline; English only, typing, small targets, foreground-only GPS | 8 |
| Parent experience | 6.5 | Honest live view, absence notice, contact; no push, no Tamil | 8.5 |
| Administrative experience | 7 | Simplified dashboard; alerts not urgent-tiered | 8 |
| User-friendliness | 6 | Plain words; no Tamil, no user testing | 8 |
| Mobile usability | 6.5 | Responsive and tested at 390 px; no driver mode | 8 |
| Accessibility | 7 | axe 0 violations on 84 checks; no screen-reader user test, no Tamil | 8 |
| Security | 6.5 | Strong basics; no 2FA, proxy trust, open Atlas entry | 8.5 |
| Privacy | 7 | Strong scoping and deletion; no consent record or DPA | 8.5 |
| GPS reliability | 3.5 | Robust server; the browser stops in the background; no real test | 7.5 (after pilot) |
| AI accuracy | 5 | Honest evaluation; synthetic only; ETA gain uncertain | 6.5 (needs real data) |
| Performance | 6.5 | Good local load results; Atlas latency and 1,000 parents untested | 8 |
| Scalability | 5 | Single instance; no tests beyond 20 buses | 7 |
| Data integrity | 8 | Transactions, validators, idempotent GPS, audit | 8.5 |
| Failure recovery | 5 | Good fallbacks; no automatic backup or monitoring | 8 |
| Maintainability | 8 | 1,694 + 214 + 70 tests, docs, OpenSpec | 8 |
| Deployment readiness | 3 | Not deployed; plan ready | 7.5 |
| Operating costs | 9 | About USD 20–40 a month | 8.5 (optional SMS) |
| Real-world readiness | 2 | Nothing tested on real roads | 7 after a passed pilot |

## 14. Decisions needed from the owner

1. Approve the plan and the order of the phases (section 12). Should Phase 1 start with `add-student-safety-alerts`?
2. **GPS:** Capacitor Android app (recommended) and/or AIS-140 devices. Do the pilot drivers use Android?
3. **SMS** for SOS and unaccounted-child alerts only: yes or no (paid, about ₹0.2 an SMS plus about ₹5,900 a year for DLT).
4. **Email** for office password recovery: yes (free tier; which provider) or later.
5. **Speed limit default** of 40 km/h, and the GPS-loss alert after 2 min (gps_lost) and 5 min (offline).
6. **Escalation contacts:** who gets an unacknowledged SOS after 2 minutes (Super Admin plus the school's emergency phone?).
7. **Backup storage location** for the daily encrypted dump.
8. **Tamil review:** who checks the translations (a native speaker from the school is recommended).
9. **Legal check** of the TN school bus rules and DPDP obligations before the pilot.
10. Whether to finish `prepare-pilot-readiness` §5 first (recommended).

## 15. Sources

- Transfinder Stopfinder: https://www.transfinder.com/solutions/Stopfinder, https://www.schoolbusfleet.com/articles/school-bus-tracking-apps-aim-to-give-parents-peace-of-mind
- Edulog ridership and tablets: https://platform.softwareone.com/product/student-ridership/PCP-8602-1185, https://stnonline.com/partner-updates/connect-your-operations-and-support-your-school-bus-drivers/
- Indian products: https://www.slideshare.net/coderobotics/campusbox, https://medium.com/zeliot/5-technological-innovations-for-the-next-gen-school-bus-de053ad48da4, https://www.capterra.in/software/1095629/School-Bus-Tracking-System
- TN school bus rules: https://www.stationeryprinting.tn.gov.in/extraordinary/2012/243-Ex-III-1a.pdf, https://www.dtnext.in/amp/story/news/tamilnadu/cameras-mandatory-in-school-vehicles-tn-govt-orders
- DPDP Rules 2025: https://www.livelaw.in/amp/top-stories/digital-personal-data-protection-rules-2025-notified-309928, https://www.dsci.in/article/content/indias-framework-processing-childrens-data-and-disability-related-information
- Capacitor background location: https://www.github.com/capacitor-community/background-geolocation, https://dev.to/szymonwalczak/background-location-permissions-in-capacitor-the-complete-guide-260b
- SMS prices: https://fast2sms.com/pricing, https://www.fast2sms.com/help/?p=16670

## 16. Owner decisions (24 December 2026)

The plan was approved with these decisions. The proposals were updated to match and validated again with `openspec validate --all --strict`.

1. **GPS:**
   - Android background tracking has priority.
   - The architecture supports dedicated GPS devices later: positions carry a `source`, and ingestion does not depend on the source.
   - The drivers' actual phones are surveyed before the mobile architecture is final.
2. **Safety:** SOS, incident notifications, GPS loss and offline alerts, and the student safety checks are implemented.
3. **Trip completion:**
   - Normal completion is blocked while a boarded child has no drop-off.
   - A strictly authorised exception (`trips.close_exception`) needs a reason for each child, escalates, and is audited.
4. **Attendants and authorised handover** are essential operations, built first in Phase 2.
5. **Push** uses Firebase Cloud Messaging. SMS and email are adapters only; nothing paid is bought or activated.
6. **Thresholds** are configurable:
   - 2 min signal loss and 5 min offline as provisional defaults;
   - **no speed limit is preset** until the regulation is verified.
7. **SOS** goes to the designated transport responders, with acknowledgement and escalation to the school officials and then Super Admin. Failed delivery is visible, with a call fallback for the driver.
8. **Backups:** daily encrypted backups, storage monitoring and restore verification. The storage option is recommended before any cloud resource is configured (`harden-security-and-recovery/design.md`).
9. **Tamil** is added throughout every interface, with a native-speaker check before real use.
10. **Security:** Super Admin 2FA, secure password recovery, session controls, secure Atlas connectivity and Railway-compatible rate limiting.
11. **Legal:** the TN school transport rules and Indian data protection law are checked from authoritative sources before pilot readiness.

**Isolation:**

- The work happens on branch `enhance/safety-security` in the worktree `.claude/worktrees/safety`, based on `4c6f185`.
- It has its own MongoDB instance (port 27038, its own data folder and credentials) and its own backend and frontend ports.
- The other session's branch, files and test databases are not touched.

## 17. Register status

Updated after each phase. All items are Open until their phase reports them.

### Phase P0-a: student safety alerts (24 Dec 2026, branch `enhance/safety-security`)

All evidence is automated or simulated on the isolated databases of this worktree. Real phones, locked screens and alerts to real people are not verified and belong to the supervised pilot.

| ID | Status | Implementation | Verification |
|---|---|---|---|
| S-01 | Done (automated) | SOS held 2 s, kept on the phone and retried with one request key; urgent alerts to the school's responders (fallback: office users who track buses); acknowledgement; escalation to the officials, then Super Admin; "nobody reached" after 30 s with an immediate escalation and "call now" on the driver's screen | `safety.test.js`, `safety.spec.js` |
| S-02 | Done (automated) | Completion refused with `UNACCOUNTED` for the driver and the office; per child "Got off" or "Still on the bus" (urgent alert); closure by exception only with `trips.close_exception`, a reason per child, the attendance left unchanged, audit and escalation | `safety.test.js`, `safety.spec.js` |
| S-03 | Done (automated) | Sweep every 30 s: `gps_lost` and `offline` once per episode, recovery events, office only; thresholds per school (2 and 5 min provisional) | `safety.test.js` |
| S-04 | Done (automated), no limit set | Speeding only when the school sets a limit (owner decision: no preset until the rules are verified); 3 readings or 30 s, once per episode; nothing shown to the driver | `safety-rules.test.js`, `safety.test.js` |
| S-05 | Done (automated) | A valid card of a child not on the trip answers `WRONG_BUS`, names the assigned bus and alerts the office once | `safety.test.js` |
| S-08 | Done (automated) | Attendance is never discarded at completion; late offline marks accepted for 24 h with `offline_late`; a late boarding without a drop-off raises the urgent alert | `safety.test.js` |
| S-09 | Done (automated) | Prolonged wait at a planned stop (3× dwell, at least 5 min, not the school) | `safety-rules.test.js` |
| S-10 | Done (automated) | Driver "Emergency numbers": 112, 108, 100, the transport office and the school's steps, kept on the phone for offline use; steps edited on the school page | `safety.test.js` (API), build |

Found and fixed during this phase (F = found during implementation):

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-01 | P0 | The first sweep version failed on every round (`tripNow` returns a number), and the failure also stopped the incident checks of the same round | Fixed. GPS checks and incident checks now run independently; covered by the escalation tests |
| F-02 | P1 | An escalation recorded before its notice was written would never be sent if writing failed | The step is removed again on failure, so the next sweep retries |
| F-03 | P1 | A responder who later left would make every later save of the school fail | Only people being added are checked; earlier choices are listed so they can be removed |
| F-04 | P2 | Speeding judged only on the newest reading of an upload | Kept on purpose: an old offline batch is history; documented |

Open from this phase:

- Existing databases: Transport Admin gets `trips.close_exception` only through the Roles page (roles are created once). Owner approval needed for the live `bell` database.
- FCM is inactive until a Firebase service account is configured. The web push client is part of add-notification-channels.
- Office watchers are not school-scoped (all users with `tracking.view_all` in the city). This is existing behaviour. It is used only when a school has no responders.
- Tamil text for the new screens follows in add-tamil-and-driver-mode.

### Phase P0-a follow-up: incident scoping, delivery stages and verification (24 Dec 2026)

Owner requests 1–8 of 24 Dec. Automated or simulated on the isolated databases (port 27038) only.

| ID | Status | Implementation | Verification |
|---|---|---|---|
| S-11 (request 1) | Done (automated) | Office users get school duties (`schoolIds`, set on the user's page, audited). Routing of a child safety alert: the school's responders, then the staff assigned to that school with tracking or trip rights, then Super Admin. Office users assigned only to other schools are never told, including for GPS loss. A designated responder assigned only to another school is refused when saving the school. | `safety-scope.test.js` (routing, Super Admin fallback, refusal) |
| S-12 (request 2) | Done (automated) | Direct API checks: another school's staff get 404 for the incident list, the trip, acknowledge, tell families, resolve and close by exception. Another city's staff get 404 for the trip and its incidents. | `safety-scope.test.js` (8 API tests) |
| S-13 (request 3) | Done (automated) | The SOS screen shows four stages: saved on the phone or sending, received by Bell (time), reached N of M office people (or "nobody reached"), and who is handling it (acknowledgement). A person counts as reached when the phone alert was delivered or they opened the alert in Bell. | `safety-scope.test.js` (reach), `safety.spec.js` |
| S-14 (request 4) | Done (automated) | Offline SOS: "SOS NOT SENT. Nobody has been contacted yet", with the emergency numbers, until the server confirms receipt | `safety.spec.js` (offline test) |
| S-15 (request 5) | Done (automated) | Escalation retried after a failed notice; two concurrent sweeps produce one escalation; after a restart, an incident with no notices is raised again; a retried SOS with the same key raises it again but creates one incident; failed delivery → `not_delivered` → immediate escalation → `delivered` once someone opens it | `safety-scope.test.js` (5 tests) |
| S-16 (requests 6, 7) | Done (automated) | After closure by exception the attendance is unchanged (deep-equal), no `dropped_off` is written, the unaccounted family gets no "trip completed", and the incident stays in the active list until resolved. Resolving an urgent incident needs a written resolution of at least 10 characters and records who resolved it. | `safety-scope.test.js` |
| S-17 (request 8) | Done (automated); live not changed | Controlled migration on the Roles page: the "New in this version, not granted yet" notice lists defaults a stored role lacks; granting `trips.close_exception` requires a reason of at least 10 characters, which is audited with the added permission. Live Atlas roles are not changed (owner instruction). | `safety-scope.test.js` (role test), build |

Found and fixed during the follow-up:

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-05 | P0 | Existing gap: office staff could open another city's trip by ID (`visible()` checked only schools for some roles) | Cross-city trips answer 404; tested |
| F-06 | P0 | Existing gap: resolving an incident did not check the city or school of the office user | `reportOfOffice` checks both; tested |
| F-07 | P0 | "Trip completed" was sent to the families of unaccounted children after a closure by exception, falsely suggesting a safe drop-off | Sent only to accounted children; tested |
| F-08 | P1 | An urgent incident saved just before a restart, without notices, would never alert anyone | The sweep raises incidents that have no notices; tested |
| F-09 | P1 | An urgent incident could be resolved with no explanation | Resolution text required (10+ characters); `resolvedById` recorded |
| F-10 | P2 | The mobile parent map test failed once in a cold, parallel first run (5 s wait). 28 timed reruns showed the marker in 1.5–2.6 s. | First-marker waits raised to 15 s with a comment; cause: CPU contention in the cold first run, not a product defect |
| F-11 | Legal | Retention conflicts: DPDP Rules 2025 r.6(1)(e)/8(3) suggest 1 year of logs, CERT-In 180 days in India, against Bell's 90-day audit and session history; Railway Asia is Singapore | Not changed (needs owner approval). See docs/22 §4 |
| F-12 | Legal | TN Rule 6(16): speed governor 40 km/h within Corporation limits, 50 km/h elsewhere. Bell has one limit per school | Proposal: per-zone limit. Needs approval. See docs/22 §1 |
| F-13 | Product | Bell's SOS is not the statutory AIS-140 panic button and does not reach the State control centre | Wording on the SOS screen and in documents; dedicated-device adapter later. See docs/22 §2 |

Still open after the follow-up:

- Live `bell` roles: grant through the Roles page once a real Super Admin exists (approved, not done).
- Office users in existing databases have no school duties yet (`schoolIds` empty). Until the Super Admin assigns schools on each user's page or names responders on each school's page, child safety alerts go to Super Admin only. A user with no school duties can still open and handle incidents of their own city, which is the existing access. GPS-loss notices still reach them. Action before a pilot: name responders and officials for every school.
- FCM inactive until a Firebase service account is configured.

### Owner-reported drawback: no safe closure of abandoned trips (24 Dec 2026)

| ID | Status | Implementation | Verification |
|---|---|---|---|
| S-18 | Done (automated) | Administrative closure: status `closed`, distinct from completed; `trips.close_admin` (Super Admin by default; granting needs a reason); reason required; only abandoned trips (earlier day or no activity for an hour, real time; refused while its simulation runs); the closure-by-exception safety rules reused (outcome per child, urgent incident raised and escalated, open incidents confirmed and kept open); notifications held back only in the simulation data; attendance, GPS and history kept; bus and driver released; audit with person, time, reason and notification decision; school scoping | `admin-closure.test.js` (13), `safety.spec.js` |

Found while building it:

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-14 | P1 | A closure by exception is stored as `completed`, so reports count it as a normal completion | Kept as it is (the trip did end, with unaccounted children recorded); administrative closures use `closed`. Owner decision whether exception closures should also leave the on-time figures |
| F-15 | P1 | The restart recovery of the safety sweep would have alerted for incidents recorded deliberately without alerts | The sweep skips `notificationsSuppressed` incidents, and raise/escalate refuse them, so no path sends them |
| F-16 | P2 | A paused simulated clock never reaches the next day, so "abandoned" cannot use trip time | Real time is used: the last real change of the trip or of its position |
| F-17 | P2 | Browser test of the route order dragged from the middle of the row (a number field) and failed once under a full parallel run | Drags from the grip after the arrival times appear; 6 of 6 parallel repeats pass |

The two unfinished simulation trips on Atlas are not touched; they are to be handled after this feature is integrated (owner).

### Phase P0-b: security and recovery (24 Dec 2026)

| ID | Status | Implementation | Verification |
|---|---|---|---|
| X-01 | Done (automated) | Second factor (authenticator app, RFC 6238): encrypted secret (`MFA_ENCRYPTION_KEY`), codes refused when replayed, 10 hashed recovery codes shown once; login challenge then `POST /auth/mfa` with its own attempt limits; Super Admin required in production (`MFA_REQUIRED_ROLES` adds others) and limited to the set-up screen until done; reset of another person's factor only by a Super Admin with a reason | `totp.test.js` (15), `mfa.test.js` (10), `accounts.spec.js` (set-up, code login, recovery code, reset; 3 screen sizes) |
| X-01 (sessions) | Done (automated) | Sessions: office idle limit 2 h and 12 h maximum; at most 5 sessions in production (oldest ended); all sessions end on a second-factor change or reset; notice for an office sign-in from a new device | `mfa.test.js` |
| X-02 | Done (automated) | `TRUST_PROXY` (production refuses to start without it, and refuses "true"); limits and audit networks use the address the proxy added | `env.test.js`, `proxy.test.js` (2) |
| X-06 | Done (automated) | One content security policy (`shared/csp.js`) for `vite preview`, the Caddyfile in docs/18 (kept equal by a test) and a strict data-only policy on every API answer | `app.test.js`; `csp.spec.js` on the production build: pages of all five roles, 3 sizes, 0 violations, with a control that a blocked inline script is reported |
| X-03 | Partly done | Production start refuses a database address without TLS (except the same server) and a database user with administrative roles; the message names the problem, never the address; recommendations in docs/23. The Atlas IP list itself is the owner's step | `env.test.js`, `database.test.js` |
| B-01, B-02 | B-02 done, B-01 partly | Encrypted backups with signed manifest and restore check (B-01); storage alerts at 70 %/85 % and backup alerts (failed, overdue, never checked) to Super Admin, once a day per problem, on a Status page card (B-02) | `backup.test.mjs` (6), `recovery.test.js` (5); weekly schedule and off-site storage open |
| Decision 11 (legal) | Researched and documented; legal review open | `docs/22-legal-verification.md`, `docs/23-secure-atlas-access.md`; nothing changed in Atlas | Review by the owner and a lawyer |

Found while building it:

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-18 | P1 | A session limit of 5 outside production would end sessions of the parallel browser tests | 5 in production, 100 elsewhere (`SESSION_LIMIT`) |
| F-19 | P2 | The new-device notice would go to parents and drivers on every new phone, which is noise | Office accounts only, and only for a device not seen in the last 20 sessions |
| F-20 | P1 | The API documentation page needs scripts, so a strict policy for every answer would break it | Strict policy everywhere except `/api/v1/docs`, which exists outside production only |
| F-21 | P2 | The browser check of the policy needs the production build, but the backend accepts only its configured origin | The built app is served by `vite preview` on the same port, with the same policy |
| F-22 | P2 | A role chosen on the Add user page was once shown as "Choose a role" again on a phone-sized screen (not reproduced in 4 later runs) | Investigated 24 Dec: not reproduced in 120 tries on a phone-sized screen, and the page never rebuilt by itself. One real cause with exactly this symptom was found: a login in another tab of the same browser rebuilt every tab, so a half-filled form came back as "Choose a role". Fixed: a tab now stays as it is when the same person logged in, and follows only another person or an ended session. The new browser test fails on the old code (role "" instead of the choice). Whether this was the trigger of the single failed run cannot be proven: tests normally run in separate browser contexts. The check of the chosen value stays |

Still open in this phase: X-07 (privacy notice with parent acknowledgement, DPA template), X-08 (`pip-audit`), X-05 (self-service recovery, needs SMS or email), the s3 backup adapter (needs the owner's storage choice), the weekly restore schedule on the server and the stored health history.

*Update, 24 December 2026 evening:* that list is now closed except X-05. Details follow.

### Phase P0-b completed: backups off-site, restore, privacy, client address (24 Dec 2026, commits 6d9f004 and 5d72cc0)

| ID | Status | Implementation | Verification |
|---|---|---|---|
| B-01 | Done (automated, not yet against a real bucket) | S3-compatible off-site copy (provider-independent; Cloudflare R2 preferred by the owner): SigV4 without an SDK, upload checked by the storage (SHA-256) and read back, manifest last, `daily/` and `weekly/`, retention that never removes the newest verified backup; `npm run backup-job` for a Railway cron (daily backup, weekly restore check into a temporary mongod); every run in `backupRuns` (now with an expiry index) with alerts when failed or missing | `s3.test.mjs` (AWS SigV4 test vectors), `backup-offsite.test.mjs`, `backup-drill.test.mjs` (real mongodump and restore on the isolated MongoDB, fake S3) |
| B-01 (restore) | Done (automated) | `npm run restore -- --suffix`: a real restore into new databases only; never over an existing database; after a failure only what it created is removed | `backup-drill.test.mjs` |
| B-01 (least privilege) | Done on the isolated MongoDB | `bellBackupJob` role: read both databases, insert into `bell.backupRuns` only; every other write refused (code 13). Atlas steps in docs/18 | `backup-drill.test.mjs` |
| R-02 | Done (automated) | Health of every part sampled each minute into `healthChecks` (7 days); history with share running, changes and gaps on the Super Admin Status page | `health-history.test.js` (4) |
| X-07 | Done (automated); texts need legal review | Versioned privacy notice per school; each parent of a child there reads and accepts each version once before using the app (API `403 PRIVACY_NOTICE_DUE`); deletion requests stay open; acknowledgements stored and audited; publishing needs `settings.manage` for the school. DPA template `docs/24`, marked for legal review | `privacy-notice.test.js` (4); `parent.spec.js` on 3 screen sizes |
| X-08 | Done | `npm audit`: 0. `npm run audit:python` (pip-audit 2.10.1 on the hashed `uv.lock` export): lightgbm 4.7.0 CVE-2026-92786, no fix released; not reachable (no SHAP, models only from checksum-verified own files): reviewed exception until 31 Jan 2027, guarded by a test | `audit-python.test.mjs`, `test_audit_exception.py` |
| X-02 (Railway) | Done (automated); to check after deploying | Railway documents only `X-Real-IP`. `CLIENT_IP_HEADER=x-real-ip`: the address only from that header, `X-Forwarded-For` ignored. `npm run check-client-address` for the deployed site (prints FAIL against a local backend that trusts loopback, as it should) | `client-ip-header.test.js` (4), `env.test.js`, `client-address.test.mjs` |
| X-01 (only one Super Admin) | Done (automated) | `npm run create-admin -- --reset-second-factor --reason`: refused while another active Super Admin exists; ends the sessions; audited as "Server console" | `mfa.test.js` (2) |
| X-05 | Open | Self-service password recovery needs an SMS or email channel | Phase 2, `add-notification-channels` |

Found while building it:

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F-23 | P1 | `backupRuns` had no expiry index: the run history would grow without limit | TTL index on `expireAt` (400 days) |
| F-24 | P1 | Recovering from a disaster needed hand-written decryption code: there was no real restore command | `npm run restore` (above) |
| F-25 | P2 | A login in another tab of the same browser rebuilt every tab, so a half-filled form was lost (same symptom as F-22) | A tab stays as it is when the same person logged in; it follows another person or an ended session. `accounts.spec.js`: the new test fails on the old code |
| F-26 | P2 | `vite preview` without `BACKEND_URL` proxies to port 4100, the main checkout's demo backend on Atlas. Found before any browser test ran: only a health read and one anonymous request to an unknown route went there (no data written) | The preview for the production-build run is started with `BACKEND_URL` of this worktree; recorded here so the procedure of F-21 names it |
| F-27 | P1 | The background location plugin declares its foreground service `exported="true"`, so another app on the phone could start or bind to it | The app manifest overrides it to `exported="false"` (`tools:replace`); checked in the merged manifest of the built APK |
| F-28 | P3 | Commit 7fcf215 left one lint error (`preserve-caught-error` in `frontend/tests/e2e/guard.js`): lint was not run after the last change. After the Android build, lint and Prettier also read Gradle's generated files | The error is fixed with `cause`; `driver-app/android/` is excluded from ESLint and Prettier. Lint is run before every commit |
| F-29 | P2 | In the Android app the driver page told a driver with refused location to change "browser settings", and an approximate location (Android 12+) was accepted silently, which gives the office positions kilometres off | App-specific text with an "Open app settings" button; a fix with an accuracy worse than 1 km gives a warning to turn on precise location, in the app and the browser |
| F-30 | P3 | Browser test "driver sees the home page and menu" failed once on the phone layout in a full run (266 passed); it passed 12 of 12 alone. `allInnerTexts()` does not wait, so the menu was read before its links appeared after the tap | The test waits for the first menu link before reading them; the expected menu is unchanged. Accounts suite after the fix: 89 passed, 4 skipped by design |
| F-31 | P1 | A phone alert was tried once. A temporary FCM refusal (503, timeout) left an urgent alert without a phone alert for good, and only urgent kinds were pushed at all | Each notification and phone has its own delivery record, tried up to 4 times (at once, then after 10 s, 1 min and 5 min); every kind is pushed, following the parent's choices; a phone FCM no longer knows is removed |
| F-32 | P2 | Open: the incident "reach" and the not-delivered escalation count an alert as reached when FCM *accepted* it, which is not proof that a phone showed it | Kept, because it is the only signal for a closed app, and the acknowledgement escalation still fires when nobody acts. The delivery records now keep acceptance apart from the app's acknowledgement and from reading. To be reviewed with real phones in the pilot |
| F-33 | P2 | Office staff had no way to reset a forgotten password themselves | "Forgot password" emails a 30-minute link to active office accounts other than Super Admin, with the same answer for every address and the old password kept until the link is used. Off until an SMTP account is configured |
| F-34 | P2 | The driver page hid reports and the student list from one GPS reading above 14 km/h and showed them again on the next slower one, so in stop-and-go traffic the screen jumped while the driver drove | A moving guard with hysteresis: on after 10 s above 10 km/h, off after 10 s below 3 km/h (unit tests); SOS and the emergency numbers are never behind it |
| F-35 | P2 | The sign-in page of the Android app and the driver page said "browser" and had only English; a Tamil-speaking driver had no way to read them | English and Tamil switch on the login page, top bar and account; driver, login and account screens in Tamil (draft, marked as such until reviewed); family notifications in the parent's language |
| F-36 | P2 | In Tamil, parents and students still saw English on their own screens: trip status, absence notices, the map, records, concerns, notifications, "s ago", "min early" and the welcome line | Parent and student screens, notifications, the menu button and shared time texts in Tamil (draft); a browser test covers parent and student pages at phone, tablet and desktop sizes |
| F-37 | P1 | **Resolved 25 Dec 2026, a product defect (F-51), not a test problem.** Browser test "an SOS without a connection…" failed on the mobile profile only. Logging the events showed why. The mouse pointer left from the login click rested over the SOS button on the phone layout. About 1.3 s into the keyboard hold the page shifted, the button moved away from the resting pointer, and its "pointer left" handler cancelled the keyboard hold. On the tablet the pointer rested elsewhere. It never depended on the time of day | See F-51. The test passes unchanged on all three screen sizes |
| F-38 | P2 | Nobody was reminded before a licence, insurance, fitness or registration expired; on the day, the bus or driver was simply blocked | Reminders to the school's fleet managers 30, 15, 7 and 1 days ahead, each threshold once, in their language |
| F-39 | P2 | A rain holiday meant cancelling every trip one by one, and each parent got one cancellation per trip | "Cancel a day" for a school or chosen routes with one reason; one notice per child; undo until the first planned start; audited |
| F-40 | P1 | Attendance marks saved offline were synced without "offline" and the time they were made: one that arrived after the trip ended was refused, and the others took the time of syncing | The driver screen now sends the mark as offline with its own time; the server already keeps such marks up to 24 h after the trip |
| F-41 | P1 | At an evening drop-off nobody recorded who received the child, and a child with no adult at the stop had no defined path | Evening "Got off" asks: parent or guardian, another adult the family allowed (name, remembered per child), or "no adult at the stop", which keeps the child on the bus and alerts the office. Browser test added on 25 Dec 2026 (`operations.spec.js`, "the attendant hands children over in the evening"): an evening trip leaving in about 25 minutes, so it runs at any hour except the last 10 minutes before midnight; parent, named adult (remembered), and "no adult" with the office alert and the refused completion |
| F-42 | P3 | Test race: the channel retry test failed 2 of 3 times. The test system's own dispatcher claimed the same due deliveries every second with the real, unconfigured providers | The channel tests stop the system's background loops and drive delivery themselves; 4 of 4 runs pass. No product change |
| F-43 | P2 | **Resolved 25 Dec 2026: two real races, not load.** "escalates once to the officials…" failed once in a full run. (1) The notification dispatcher waited up to 3 s for an open app to acknowledge, then wrote its answer unconditionally, so a delivery recorded meanwhile (by the test, or by another server) went back to "pending" and the safety sweep escalated early. (2) A direct round of the dispatcher, safety sweep, compliance or recovery returned at once while the timer's round was busy, so a test could check before the work was done. A deterministic test showed (1): state "delivered" overwritten with "pending" (`docs/test-results/f43-dispatcher-race-before-fix.txt`) | The dispatcher's final write is conditional on its own claim. A shared `serialRounds` helper: the timer skips while a round runs; a direct call waits for it and then runs its own. New tests `dispatcher-race.test.js` (fails before, passes after) and `rounds.test.js` (3). The safety file and the race test passed 5 of 5 runs in a row (`f43-repeat-runs-after-fix.txt`). The tablet browser test "the schedule of a day explains what does not run" did not fail again in the final runs; no cause was found for its single failure |
| F-44 | P1 | There was no attendant: a child's attendance and handover could be recorded only by the driver, who has to drive | A new **Attendant** account (own portal; profile: gender, optional ID number; no photo). A bus has a default attendant; the office can choose another, or none, for one trip, with a reason (audited `bus.attendant_changed`, `trip.attendant_changed`). The attendant is fixed when the trip starts. Attendants see only their own trips (other trips answer 404) and record attendance and handover only: no GPS, no start or end. A school setting decides whether a trip without an attendant only warns (default) or cannot start (`409 NO_ATTENDANT`). **Deployment note:** the first start on Atlas adds the system role `attendant` and the `attendants` collection; no existing record changes |
| F-45 | P3 | Browser test cleanup deleted test users but left their driver, staff and parent profiles | Cleanup now also deletes the profiles of the test users it removes. Profiles left by earlier runs in the isolated dev database were not inventoried or removed |
| F-46 | P2 | **Operational, cause found.** On 25 Dec 2026 all Bell programs had stopped without a restart of the computer, including the main checkout's Atlas demo; Bell's logs showed nothing | The Windows System log (read only) has event 1074 at 01:21:47: a power off started from the desktop (Explorer), reason "Other (Unplanned)", followed by the sign-out and sleep; Fast Startup kept the boot time unchanged, which is why it looked like no restart. Not a Bell fault. Added for a development computer, without Windows services or setting changes: `npm run watch` restarts a stopped or hanging service (at most 3 times an hour) and journals each change with the log tail; `npm start` notes services that ended without `npm stop`, with the Windows shutdown and sleep events of that time; the local MongoDB log no longer writes a line per connection (it had reached 977 MB). Checked: a killed frontend was found within 30 s and answered again 4 s later. A production server needs its own supervisor (Railway restarts crashed services) |
| F-47 | P1 | **Test coverage lost by mistake in commit e073f40.** Adding the day cancellation and fuel tests replaced `operations.spec.js` instead of extending it, which removed 7 existing browser tests (21 runs over 3 screen sizes): attendance and drop-off, transport card, deletion request, concern, office figures, offline attendance sync, not-travelling notice. The run after that commit had 300 tests instead of 312 + new ones, which revealed it | The 7 tests were restored unchanged from the commit before; all 30 runs of the file pass (25 Dec 2026). Every commit since 398a941 was checked for removed tests: the only other two were renames |
| F-48 | P2 | "Forgot password" checked for a recent link and saved the new one in two steps: requests for one address at the same moment all passed the check, each sent an email, and only the last link worked. Found when the full suite showed the audit entries in an unexpected order | The link is claimed in one database step; the others are recorded as "recently sent". New test: 3 simultaneous requests send exactly one link, and the stored link is the one sent. It fails 3 of 3 on the old code and passes 3 of 3 on the new. The existing test no longer assumes an order of audit entries that the code never promised |
| F-49 | P2 | The GPS load script never renewed access: in a 30-minute run 1,428 of 2,160 positions were refused and every socket was cut off after 15 minutes. Without this check a load run would have looked like a backend failure, or a short run like a pass | The script now behaves like the app: it renews on a 401, and reconnects and subscribes again when the server ends a socket at expiry. It records failure and disconnection reasons. Checked with 1-minute access tokens, then a full 30-minute rerun: 2,160 of 2,160 positions stored (`docs/test-results/capacity-2026-12-25.md`) |
| F-50 | P2 | **Resolved for the local check.** The demo data can run only 12 buses at once: its 16 routes per direction share buses and drivers. A capacity check of 20 or 50 buses needs separate test data | `gps-load-test.mjs --synthetic` (owner approval of 25 Dec 2026) adds, in the local test database `bell_test_sim` only, a bus, driver and account per trip and synthetic second guardians, and refuses any other database. Full scenario A (20 buses, 1,000 parents, 10 office screens, 30 min) then ran and passed. Never added to Atlas or the demo databases |
| F-51 | P1 | An SOS held with the keyboard or a switch device could be cancelled by any pointer leaving the button, for example a resting mouse when the page shifted. A pointer that slid off was meant to cancel only its own press | The hold now remembers what started it (the key, or the pointer's id); only that one can let go. New browser test: a mouse press slid off before 2 s sends nothing, a full mouse hold sends exactly one SOS. The safety tests pass on all three screen sizes (18 of 18) |
| F-52 | P3 | Long choice lists (stops, buses, routes) are read 100 at a time. A record added by someone else between two pages moved the list, so one record came twice: a duplicate choice and a Svelte "duplicate key" error. Found by the full browser run of 25 Dec, where parallel tests added records | Each record is kept once by its id (`frontend/src/utils/options.js`, unit tests `readAll.test.js`). A record added meanwhile may still be missing until the list is read again; documented |
| F-53 | P3 | A morning drop-off recorded no handover, although the record and the screen know "handed over at the school": the morning "Got off" button sent none | The morning "Got off" records the handover at the school. The morning drop-off browser test checks "handed over at the school" |
| F-54 | P1 | Planning a day was shared between requests only after two database reads, so requests arriving together each planned the whole day. After a backend restart about 1,000 parents reconnected in the same second: the recovery run measured 1,135 MB of memory (limit 717 MB) and delays of up to 17 s after the restart | The shared planning is kept before the first wait; a failed planning is dropped so that the next request plans again. New test `day-planning.test.js`: 25 simultaneous requests plan once (it measured 25 plannings on the old code), and a failure is not kept. The recovery run was repeated after the fix (`docs/test-results/capacity-2026-12-25.md`) |
| F-55 | P2 | Office screens were in English only; Tamil covered the parent, student and driver screens | All office screen texts go through the translation: 1,983 Tamil texts in all (502 before), including sentences with values, plural forms, table headings and screen-reader labels. Still English: messages from the server and names typed by people. Draft until a native speaker checks them (`docs/26-tamil-review.md`). New browser test: Super Admin, Transport Admin, Staff and Attendant open every page of their menu in Tamil with no English dictionary text left, then switch back to English |
| F-56 | P3 | Every backend start re-stamped `updatedAt` on all system roles (Mongoose timestamps on `updateOne`), so the database preparation was not repeatable and the roles' history showed changes nobody made. Found by the migration test on isolated copies of the Atlas snapshot | Existing roles are not touched at all; Super Admin's permissions are written only when they differ. A second run on the copies changes nothing (`docs/test-results/migration-test-2026-12-25.txt`); new test in `database.test.js` fails on the old code |
| F-57 | P3 | `npm run setup` could not build the maps on a new computer: Geofabrik removed the pinned extract (Codex's DR-32), and every city needed it | Coimbatore's road map and places are kept in the project (`deploy/osrm/coimbatore.osm.pbf`, `config/maps/coimbatore-places.json`) and used while extract, area and margin are unchanged and both checksums match; clipping that map again gives the same bytes, and a new build answers 25 of 25 routes and a 12 × 12 table exactly as the original (`docs/test-results/dr32-map-2026-12-25.txt`). Another city whose extract is unavailable is skipped with a message (its road service starts only when built); the selected city still stops the setup. Tests in `scripts/tests/setup-map.test.mjs` |

### Phase B regression (24 Dec 2026 evening, isolated MongoDB on 27038)

| Check | Result |
|---|---|
| Backend (Vitest, all files) | 1,947 passed, 3 skipped (57 files) |
| Frontend (Vitest) | 75 passed; production build succeeds |
| Scripts (node:test) | 67 passed |
| Python (pytest) | 70 passed, 2 skipped (no generated dataset in this worktree) |
| Browser, production build with the security policy (`E2E_CSP=true`, `vite preview` proxied to this worktree's backend), 3 screen sizes, 4 workers | **285 passed, 0 failed, 12 skipped** (7.4 min). The skips are tests limited to one screen size by design. Policy check: 0 violations on the pages of all six demo roles |
| Lint (ESLint, Prettier), OpenSpec | Clean; 10 of 10 changes valid (`--strict`) |
| Administrative trip closure | Notifications can be held back only in the simulation database (`403 SUPPRESSION_NOT_ALLOWED` on live data); a child who boarded without a drop-off needs an outcome and becomes an urgent incident; open urgent incidents stay open and must be confirmed as reviewed (`admin-closure.test.js`) |
| Leftovers after the browser run | None: no e2e users, E2E schools, notices or acknowledgements in either database |

All of this is automated testing on one computer. None of it is a real-world check: no real bucket, Railway deployment, phone or vehicle was involved.

### Phase C4 part 2 and C5 regression (25 Dec 2026, isolated MongoDB on 27038)

| Check | Result |
|---|---|
| Backend (Vitest, all files) | 2,246 passed, 1 failed, 3 skipped. The failure was the audit order in the password recovery test, which led to F-48. After the fix that file passes 7 of 7, three times |
| Frontend (Vitest) | 86 passed |
| Scripts (node:test) | 75 passed |
| Browser, dev server, 3 screen sizes, 4 workers | 324 tests: 293 passed, 1 failed, 30 skipped (limited to one screen size by design). The failure led to F-52; after the fix the planning file passes 21 of 21. The safety file, with F-51 fixed and the new pointer test, passes 18 of 18 |
| Capacity, reduced scenario A (12 buses, 589 parents, 10 office screens, 30 min, local) | Passed every criterion; see `docs/test-results/capacity-2026-12-25.md`. 20 buses or 1,000 parents were not run: the demo data does not have them (F-50) |
| Lint (ESLint, Prettier), Tamil coverage, OpenSpec | Clean; pass; 10 of 10 valid (`--strict`) |
| LightGBM exception | Still valid: no new advisory, no use of the affected function, model checksum checked before loading |

All of this is automated testing on one computer. None of it is a real-world check.

### Final local phase regression (25 Dec 2026 evening, isolated MongoDB on 27038)

| Check | Result |
|---|---|
| Backend (Vitest, all files) | 66 files passed, 1 skipped; 2,250 passed, 3 skipped, 0 failed (after the F-54 fix) |
| Frontend (Vitest) | 86 passed |
| Scripts (node:test) | 75 passed |
| Python AI/ML (pytest) | 70 passed, 2 skipped (no generated dataset in this worktree) |
| Browser, **production build** with the security policy (`vite preview`, `E2E_CSP=true`), 3 screen sizes | 330 tests: 318 passed, 12 skipped (6 tests that run on one screen size only), 0 failed. No test records left afterwards |
| Capacity, full target (20 buses, 1,000 parent accounts, 10 office screens, GPS every 10 s, 30 min, local) | Passed every criterion; recovery after a backend restart passed after F-54; see `docs/test-results/capacity-2026-12-25.md` |
| Android | `assembleDebug` up to date; `testDebugUnitTest` 1 of 1 (template example only) |
| Audits | npm: 0 vulnerabilities; Python: only the documented LightGBM exception, mitigation still valid |
| Lint (ESLint, Prettier), Tamil coverage, OpenSpec | Clean; pass (1,983 screen texts); 10 of 10 valid (`--strict`) |
| Tests removed or weakened since `398a941` | None removed: every test name of `398a941` still exists. Test declarations: 659 at `398a941`, 922 now (backend 441 → 620, frontend 126 → 168, scripts 32 → 72, Python 60 → 62) |

All of this is automated testing on one computer. None of it is a real-world check.
