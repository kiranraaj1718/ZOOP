# ZOOP alert delivery test plan (SOS and unaccounted child)

For the owner and the testers. Status on 25 December 2026: **prepared, not run.** No Firebase project exists, and no
alert has been sent to any phone. A case passes only with its recorded evidence (section 5).

## 1. Rules for every session

1. Only simulated data: test accounts logged in with "Use simulated data", simulated trips, and the phones and
   computers of the test team. Before each session the owner confirms that the simulation database holds generated
   people only (nothing imported from real records).
2. No real student, parent or school staff member receives anything. The test sender refuses any address that is
   not on the owner's allow-list file, which is kept outside the repository.
3. Every alert in a test is raised on a simulated trip through the app itself (SOS button, a trip completed with a
   child not dropped off), so the real emergency workflow runs end to end.
4. Phone alerts are never the only channel: the office keeps the live map and the incident list open, and has a
   telephone ready (`docs/review/deployment-runbook.md` section 9, until the pilot plan replaces it).
5. Real delivery starts only in a session the owner approved, after Window 1's emergency workflow changes are final.

## 2. The four stages, kept apart

| Stage | What shows it | Where it is recorded |
| --- | --- | --- |
| Accepted | FCM took the message for a phone | `channelDeliveries.acceptedAt`, FCM code on refusal |
| Shown | A browser displayed it | `channelDeliveries.shownAt` (signed receipt from the service worker). Android shows pushes for a closed app itself: the tester writes down the time |
| Seen | The person's open app received it, or the person read it | `notifications.delivery.deliveredAt`, `readAt` |
| Acknowledged | Someone in the office acknowledged the incident | `tripIncidents.acknowledgedAt`; escalations in `escalations` |

The report prints each stage, with its delay after the alert, or "missing":

```powershell
node scripts/field/alert-delivery-report.mjs --since <session start, ISO time> --target atlas
node scripts/field/alert-delivery-report.mjs --incident <incident id> --target atlas
```

## 3. Before the first session

1. Firebase set up for the test project only (`docs/field/firebase-setup.md`).
2. Field-test app installed on two Android phones; one desktop browser (Chrome) for the office.
3. Test accounts in the simulation environment: one driver, one attendant, two office responders, one official, one
   Super Admin, one parent. The school's responders and officials set to these accounts.
4. Each account turns on phone alerts on its device (My account → Phone alerts).
5. Validate-only check passes for every device (`firebase-setup.md` section 6).

## 4. The cases

| # | Case | Expected |
| --- | --- | --- |
| N1 | Registration: turn alerts on, off and on again on each device | One token per device on the server; turning off removes it |
| N2 | SOS with the responder's app open | Seen within seconds; accepted; on Android also shown by the system |
| N3 | SOS with the responder's app in the background | Accepted; shown on the phone (tester's time); urgent channel sound |
| N4 | SOS with the responder's phone locked | Shown on the lock screen per the phone's setting (contents hidden if the phone hides them) |
| N5 | Notifications refused on the responder's phone | The app shows alerts are blocked; the office still sees the incident; escalation after the school's delay |
| N6 | Responder's phone off for 10 minutes, then on | Delivered when on (within its 1-hour lifetime); the incident escalated meanwhile if nobody acknowledged |
| N7 | Responder's phone off for more than an hour, then on | The SOS alert is not shown late (lifetime over); the incident is still visible in the app and has escalated |
| N8 | Acknowledge the SOS in the office | Acknowledged stage recorded; no further escalation |
| N9 | Nobody acknowledges | Escalated to the official after the school's delay, then to Super Admin after twice the delay |
| N10 | Resolve the SOS while a phone still shows it | That phone's alert changes to "Resolved: …" (same alert, replaced quietly) |
| N11 | Uninstall the app on one phone, then raise an alert | FCM answers UNREGISTERED; the server removes the token; the other devices still receive |
| N12 | Unaccounted child: complete a simulated trip with a child boarded and not dropped off | Completion refused; the alert reaches the responders; the case follows N2 to N9 |
| N13 | The same alert delivered twice (send again with the same notification) | One notification on the phone (same tag) |
| N14 | Provider failure: a wrong `FCM_SERVICE_ACCOUNT_JSON` on the test deployment | Credentials refused, not retried; the monitoring page shows the problem; the office screens still show the incident |
| N15 | Email fallback, if an SMTP provider is configured | Urgent alerts reach office roles by email; nothing goes to parents |

## 5. Evidence

For each case: the report output, screenshots of the phone (the notification and the lock screen), the tester's
written display time for Android, and the incident ID. Record them in a table like this:

| Case | Date and time | Devices | Incident or notification ID | Stages from the report | Tester's display time | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N2 | | | | | | | |
