# 24 — Data processing agreement: template

> **TEMPLATE. REQUIRES LEGAL REVIEW BEFORE USE. NOT LEGAL ADVICE.**
> Prepared on 24 December 2026 by the development team as a starting point for the school's and the operator's lawyers. It is based on the engineering reading of the Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025 in `docs/22-legal-verification.md`. Several of those sources are unofficial reproductions and some items are still open. Every clause, every number and the choice of roles below must be checked by a lawyer familiar with Indian data protection law and Tamil Nadu school transport rules. Text in [square brackets] is to be completed or decided.

Who is the Data Fiduciary is still an open legal question (docs/22 §3.2): the school, or the operator as a transport company. This template assumes the most common arrangement: **the school is the Data Fiduciary and the operator of Bell is its Data Processor**. If the lawyers decide otherwise, the agreement must be rewritten, not just renamed.

---

## Parties

1. **[School name]**, [address], represented by [name, title] (the "School", Data Fiduciary).
2. **[Operator name]**, [address], represented by [name, title] (the "Operator", Data Processor), which runs the Bell school transport system for the School.

Effective date: [date]. Term: [period], and until all personal data is returned or erased under clause 10.

## 1. Purpose and limits

1.1 The Operator processes personal data only to provide school transport management to the School: planning routes and seats, tracking the bus during a trip, recording boarding and drop-off, telling families about delays, absences and safety alerts, and the reports the School asks for.

1.2 Tracking of children is limited to the location of the bus during the child's travel to and from the School, in the interests of the child's safety, as described in the Fourth Schedule, Part A of the DPDP Rules [rows 3 and 5: lawyers to confirm which applies]. The Operator shall not use children's personal data for any other purpose, including advertising, profiling, behavioural monitoring beyond safety, or training models on identifiable children.

1.3 The Operator acts only on the School's documented instructions, including this agreement. It tells the School without delay if it believes an instruction breaks the law.

## 2. Personal data and people concerned (Schedule A)

| People | Data in Bell | Why |
|---|---|---|
| Students | Name, admission number, class and section, school, stop and seat, transport days, boarding and drop-off records, absence notices from parents, safety alerts (SOS, not dropped off) | Transport and safety |
| Parents and guardians | Name, email, phone, children linked to the account, sign-in history (time, shortened network, device type), notices read, privacy notice acknowledgements, deletion requests | Account, contact, consent records |
| Drivers and attendants | Name, contact, licence number and expiry, trips driven, GPS positions of the bus during their trips | Operations, safety, compliance |
| School and transport staff | Name, email, role, sign-in history, actions recorded in the audit log | Access control and accountability |

Bell does not process video, biometrics, health data or payment details. [Lawyers: confirm whether any other category applies, for example a student's photograph if added later.]

## 3. Retention (Schedule B)

The current settings of Bell are listed below. docs/22 §4 records where the Rules may require longer periods. **The retention periods are a decision for the School with its lawyers. The Operator changes them only on written instruction.**

| Data | Kept today | Note |
|---|---|---|
| Bus GPS readings | 30 days (`gpsRetentionDays`) | Rule 8(3) may require 1 year of logs of processing: legal question |
| Audit log | 90 days (`AUDIT_RETENTION_DAYS`) | Rule 6(1)(e) and 8(3) suggest 1 year; CERT-In 180 days |
| Ended sign-in sessions | 90 days | Same question |
| Notifications, absence notices | 90 days | Same question |
| Location access log | 180 days | Same question |
| Backups | 14 daily and 8 weekly copies, encrypted | Erased data stays in backups until they expire: state this in the privacy notice |
| Privacy notice acknowledgements | Kept while the account exists [lawyers: confirm] | Proof of notice |

## 4. Security measures (Schedule C)

The Operator maintains at least the following, which exist in Bell today:

- Encrypted connections to the database (TLS) and between the browser and the server (HTTPS).
- Passwords stored only as salted hashes; one-time links for activation and password reset.
- A second factor (authenticator app) required for Super Admin accounts; idle time-out for office accounts; at most 5 sessions per person; all sessions end when a password or second factor changes.
- Role-based access with permissions per role; school and city separation; parents see only their own children, and the bus only during their child's trip.
- An audit log of sign-ins (successful and failed), administrative changes, data exports, privacy notice publishing and acceptance, and deletion requests; network addresses stored shortened.
- Login attempt limits per account and network.
- Daily encrypted backups (AES-256-GCM), stored off-site with a read-back check, with the encryption key kept apart from the backups; a weekly automatic restore check into a separate, temporary database; alerts when a backup or restore check fails or is missing.
- Least-privilege database account for the backup job.
- Dependency vulnerability checks (`npm audit`, `npm run audit:python`).

[Lawyers and Operator: add organisational measures such as staff confidentiality, access reviews and training.]

## 5. Sub-processors (Schedule D)

The School authorises the following sub-processors. The Operator informs the School [30] days before adding or replacing one, and the School may object.

| Sub-processor | Service | Data it receives | Location |
|---|---|---|---|
| MongoDB, Inc. (Atlas) | Database | All data in Schedule A | Mumbai, India [confirm the cluster region in the Atlas project] |
| Railway Corporation | Application hosting | All data in Schedule A passes through it; application logs | Singapore (Railway's only Asia region) |
| Cloudflare, Inc. (R2) [if chosen] | Encrypted backup storage | Encrypted backups only; Cloudflare holds no key | [Location hint: Asia-Pacific] |
| Google LLC (Firebase Cloud Messaging) [only if push messages are switched on] | Push messages to the Bell app | Device token and the text of the message | [Lawyers: check] |
| Open-Meteo | Weather forecasts | Coordinates of the city area, no personal data | [EU] |
| TomTom [only if a key is set] | Live traffic | Road coordinates, no personal data | [Check] |
| OpenStreetMap Foundation (Nominatim) | Address search by office staff | The address text typed by staff | [UK/EU] |

Cross-border transfer is allowed under the DPDP Act unless the Government restricts a country [lawyers: confirm no restriction applies]. CERT-In directions require some logs within India: see docs/22 §4 (Hosting location) for the options.

## 6. Confidentiality

The Operator ensures that everyone who can access personal data is bound by confidentiality, and that access is limited to what their task needs.

## 7. Requests from parents and others

7.1 Parents can ask for their child's data to be deleted in the Bell app; the request goes to the School's office, which decides. The Operator helps the School answer any other request (access, correction, grievance) within [7] days of being asked.

7.2 The School remains responsible for answering the person and for its grievance officer or contact [name, contact].

## 8. Personal data breach

8.1 The Operator tells the School **without undue delay, and within [12] hours** of becoming aware of a breach, with what is known: what happened, the data and people affected, the likely consequences, the measures taken, and a contact. The Operator lists the affected accounts from the audit log where possible.

8.2 This gives the School the time to inform each affected person without delay and the Data Protection Board, with a detailed report within 72 hours (DPDP Rule 7). [Lawyers: check whether CERT-In's 6-hour reporting applies to the Operator or the School.]

## 9. Audits

The Operator provides the information the School reasonably needs to check compliance, and allows an audit [once a year, with [30] days' notice, at the School's cost], or accepts an independent report instead.

## 10. End of the agreement

Within [30] days after the end, the Operator, at the School's choice, returns the School's data in a common format, or erases it and confirms this in writing. Backups expire on their normal schedule (Schedule B) and are not restored for any other purpose. Data that the law requires to be kept is kept only for that purpose and period.

## 11. Liability, law and disputes

[Lawyers to draft: liability, indemnity, governing law (India), courts or arbitration (for example Coimbatore).]

## Signatures

For the School: [name, title, date]

For the Operator: [name, title, date]

---

*Maintenance note for the development team:* when Bell's data, retention settings, security measures or sub-processors change, update Schedules A–D in this template and tell the owner, so the signed agreement can be updated.
