# 22 — Legal and regulatory verification (Tamil Nadu school transport, Indian data protection)

Date of this review: 24 December 2026. Branch: `enhance/safety-security`.

**This is an engineering reading of public texts, not legal advice.** Several sources are unofficial reproductions. Before a pilot, a lawyer familiar with Tamil Nadu motor vehicle rules and the DPDP Act must confirm every item marked *needs confirmation*, against the official gazettes.

Status words used below:

- **Verified (text):** the rule's wording was read in a full-text source. The official gazette copy was not compared.
- **Secondary:** reported by law firms, news or summaries. The rule text was not read.
- **Open:** not found yet.

## 1. Tamil Nadu Motor Vehicles (Regulation and Control of School Buses) Special Rules, 2012

Sources:

- the draft in the Tamil Nadu Government Gazette, Extraordinary No. 243, Part III Section 1(a), August 2012 ([stationeryprinting.tn.gov.in](https://www.stationeryprinting.tn.gov.in/extraordinary/2012/243-Ex-III-1a.pdf));
- the reproduction on Indian Kanoon ([doc 116190513](https://indiankanoon.org/doc/116190513/) and related pages). Indian Kanoon notes that it could not verify that copy against the original publication.

| Rule | Requirement (short) | Status | What Bell does | Gap |
|---|---|---|---|---|
| 6(16) | Speed governor limited to **40 km/h within Corporation limits and 50 km/h elsewhere** | Verified (text) | One optional speed limit per school (`safety.speedLimitKmh`, off by default). Alerts only after sustained readings. | Coimbatore is a Corporation, so 40 km/h applies inside its limits and 50 km/h outside. One limit per school can't express both. **Proposed:** a per-zone limit (inside or outside the city boundary), defaulting to 40. Needs approval, because it changes behaviour. |
| 6 (other) | Grilled partition behind the driver, emergency exit, first aid box, two 2 kg ABC fire extinguishers, reflective tape, "SCHOOL BUS" markings and others | Verified (text) | Not tracked | Needs fleet compliance checklist items per bus. Planned for the fleet compliance phase. |
| 5 | An **attendant on every school bus** while transporting students. Duties include getting down first and helping children board and alight. | Secondary (draft gazette + Indian Kanoon) | Attendants are not modelled yet (approved as essential, decision 4) | Planned for the fleet compliance phase: attendant per trip, handover by attendant. |
| 5 | **Female attendant** when the bus carries only girls; attendant aged 21–50; trained to handle young children | Secondary (Indian Kanoon only) | Not modelled | Store the attendant's gender, date of birth and training date. Warn (don't block) when a girls-only trip has no female attendant. *Needs confirmation.* |
| 5 | The attendant makes sure a parent or authorised person is present at drop-off | Secondary | Drop-off is recorded, and the authorised handover is approved but not built | Handover to an authorised person is in the fleet compliance phase. |
| 2022 amendment | Cameras (reported: CCTV in buses) | Secondary (gazette 2022 Part III 1(b), not read) | None | Bell does not process video. Record only "camera fitted / last checked" in compliance. **Open.** |

## 2. Vehicle Location Tracking Devices (AIS-140) in Tamil Nadu

Source: the Expression of Interest of the Commissionerate of Transport and Road Safety, ref. 8067/S3/VLTD/2020, with the opening date 23.10.2025 (tnsta.gov.in; the text layer was read locally).

- §2.1 lists **school buses** among the public service vehicles to be fitted with AIS-140 vehicle location tracking devices (VLTD) with panic buttons. The devices report to the State's Command and Control Centre (CCC). **Verified (text of the EOI).** An EOI is a procurement step, not the rule itself. The mandate comes from the central rules (CMVR rule 125H). The fitment deadline for existing school buses in Tamil Nadu is **open**.
- **Effect on Bell:**
  1. Buses will probably carry an AIS-140 device whether or not Bell is used. The architecture decision to support dedicated devices later (decision 1) fits this. A future adapter could read the device's position (via the vendor's backend) instead of the driver's phone.
  2. Bell's SOS **does not replace** the statutory panic button. It alerts the school's own transport office and doesn't reach the State CCC. Bell's screens and documents must say so.
  3. The AIS-140 panic button is pressed once and cleared from the server. Bell's 2-second hold, with acknowledgement and resolution, is compatible.

## 3. Digital Personal Data Protection Act, 2023 and DPDP Rules, 2025

The Rules were notified as G.S.R. 846(E) on 13 November 2025. They were read as reproduced rule by rule on dpdpa.com. The official MeitY/egazette PDF was not readable here (the PIB document is image-only), so rule numbers must be checked against the gazette.

### 3.1 Commencement (Rule 1)

- Rules 1, 2 and 17–21 apply from publication (13 Nov 2025).
- Rule 4 (consent managers) applies from 13 Nov 2026.
- **Rules 3 and 5–16 apply from about 13 May 2027.** These cover notice, security, breach reporting, retention and children.
- **Verified (text), reproduction.**

A pilot in 2027 falls inside these obligations. Bell should be compliant before then.

### 3.2 Children's data and the transport exemption (Rule 12, Fourth Schedule Part A)

Section 9(1) of the Act requires verifiable parental consent for children's data. Section 9(3) bars tracking and behavioural monitoring of children. The Fourth Schedule exempts:

- **Row 3:** an educational institution, where "processing is restricted to tracking and behavioural monitoring … in the interests of safety of children enrolled with such institution" (or for its educational activities).
- **Row 5:** a Data Fiduciary "engaged by an educational institution … for transport of children", where "processing is restricted to tracking the location of such children, in the interests of their safety, during the course of their travel to and from such institution".

**Effect on Bell:**

- The exemption covers **location during travel, for safety**. Bell already limits tracking to active trips. Parents see the bus only during their child's trip, and the GPS readings of the bus are kept for 30 days (`gpsRetentionDays`).
- Using the same data for other purposes — AI training on identifiable children, marketing, analytics beyond operations — is **not** covered by this exemption. Bell's ETA and route models use bus positions, not child identities. Keep it that way and record it in the privacy notice.
- Who is the Data Fiduciary is a contract question: the school, or Bell's operator as a transport company or processor. **Needs confirmation** before the pilot. It decides who answers parents' requests.

### 3.3 Security safeguards (Rule 6)

The minimum safeguards are:

- (a) encryption, masking or tokens;
- (b) access control;
- (c) logs and monitoring;
- (d) continued processing after a compromise, "such as by way of data-backups";
- (e) **"retain such logs and personal data for a period of one year"** unless another law requires otherwise;
- (f) a security clause in the contract with every Data Processor (Atlas, Railway, Firebase and others);
- (g) organisational measures.

**Verified (text), reproduction.**

### 3.4 Breach reporting (Rule 7)

Tell each affected person "without delay": what happened, the likely consequences, the measures taken, what they can do and a contact. Tell the Data Protection Board without delay, and give a detailed report **within 72 hours**. **Verified (text), reproduction.**

Bell needs a written breach procedure, owned by the operator, and a way to list affected accounts from the audit log. Planned in the security phase as a document plus an audit query.

### 3.5 Retention (Rule 8)

- **Rule 8(3):** keep "personal data, associated traffic data and other logs of the processing for a minimum period of **one year** from the date of such processing" for the Seventh Schedule purposes.
- **Rule 8(1)–(2):** erasure applies to the Third Schedule classes, with 48 hours' notice before erasure. The Third and Seventh Schedules were **not read** (open). The large e-commerce, gaming and social media classes probably don't include Bell, but this needs confirmation.

### 3.6 CERT-In Directions, 28 April 2022

Service providers must keep ICT system logs for **180 days within Indian jurisdiction**, and report cyber incidents within 6 hours. **Secondary** (Internet Society brief, CERT-In FAQ not read).

## 4. Conflicts with Bell's current settings (not changed — needs owner approval)

| Data | Bell today (code) | What the texts above suggest | Decision needed |
|---|---|---|---|
| Audit log | 90 days (`AUDIT_RETENTION_DAYS`, default 90, allowed 30–3650) | 1 year (DPDP Rule 6(1)(e), 8(3)); 180 days (CERT-In) | Raise to 365 days by setting the variable to 365. No code change. Audit storage grows about 4 times (0.86 KB an entry, measured 23 Dec, docs/21 §storage). Measure the daily entry count on Atlas before deciding. |
| Sign-in / session history | 90 days (`SESSION_HISTORY_DAYS`, fixed in code) | 1 year | Make it configurable, defaulting to 365. |
| Notifications | 90 days (fixed) | Probably personal data of processing, 1 year | Owner and legal decision. |
| Absence notices | 90 days after the date (fixed) | Same | Owner and legal decision. |
| Location access log | 180 days | 1 year | Owner and legal decision. |
| Bus GPS readings | 30 days (setting `gpsRetentionDays`, 1–3650) | Minimisation favours short; Rule 8(3) may require 1 year of logs of processing | **Legal question:** are raw positions "personal data of processing", or are the access logs enough? Raising GPS to 1 year is about 5.4 MB a school day × about 220 school days, roughly 1.2 GB at the measured 32 trips. That exceeds the 512 MB Atlas free tier, so it needs a paid tier. |
| Hosting location | Railway's only Asia region is Singapore (docs/18 §Railway). Atlas is in Mumbai. | CERT-In: logs within Indian jurisdiction. DPDP: cross-border transfer is allowed unless the Government restricts a country. | Application logs would be in Singapore on Railway. Options: keep the audit trail in Atlas (Mumbai), which already holds Bell's audit log, and treat Railway logs as transient; or host the backend in India (docs/18 recommends Lightsail Mumbai). Owner decision. |

Per the standing rule, no retention value has been changed.

## 5. Other items to check before a pilot

- **Speed governor vs alert:** Rule 6(16) requires a governor fitted to the bus. Bell's speeding alert is assistance only and must not be described as compliance.
- **Driver licence and badge:** a heavy vehicle licence and 5 years' experience are reported under Supreme Court guidelines and Rule 7. *Open.* Bell's planned document expiry reminders should store the licence class and expiry date.
- **Parents' consent and notice:** even under the exemption, a privacy notice (DPDP Act s.5) is still required. A notice text in English and Tamil is needed before a pilot.
- **Native-speaker check** of all Tamil safety texts (decision 9).

## 6. Sources

Read for this review:

- TN School Bus Rules 2012, draft gazette: https://www.stationeryprinting.tn.gov.in/extraordinary/2012/243-Ex-III-1a.pdf
- Rule 6 text (reproduction): https://indiankanoon.org/doc/116190513/
- TN VLTD EOI 8067/S3/VLTD/2020: tnsta.gov.in (PDF)
- DPDP Rules 2025, rule by rule (reproduction):
  - https://dpdpa.com/dpdparules/rule1.html
  - https://dpdpa.com/dpdparules/rule6.html
  - https://dpdpa.com/dpdparules/rule7.html
  - https://dpdpa.com/dpdparules/rule8.html
  - https://dpdpa.com/dpdparules/rule12.html
  - https://dpdpa.com/schedule/schedule4.html
- G.S.R. 846(E) dated 13 Nov 2025: PwC India alert https://www.pwc.in/research-insights/news_alert/regulatory-insights/meity-notifies-digital-personal-data-protection-rules-2025.html
- CERT-In directions 2022: Internet Society brief (secondary).

Not yet read and still needed:

- the official G.S.R. 846(E) PDF (MeitY/egazette);
- DPDP Third and Seventh Schedules;
- the 2022 TN amendment on cameras;
- the CERT-In FAQ;
- the current TN fitment deadline for VLTDs.
