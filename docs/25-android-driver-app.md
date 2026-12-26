# ZOOP Driver: Android app, build, installation and device test plan

Status on 25 December 2026: **built and tested locally only.** No phone or emulator has run the app yet. Nothing on this page counts as real-world evidence until the device test plan in section 5 has been run on a phone in a bus, and its results are recorded in section 6.

## 1. What it is

`driver-app/` is a Capacitor 9.2.1 Android app, "ZOOP Driver" (package `transport.bell.driver`, kept), around the existing driver pages. It does not contain a second copy of the user interface:

- It opens the deployed ZOOP site (`BELL_APP_URL`, HTTPS only). Login, cookies, the content security policy and the API stay the same as in the browser.
- **Native trip tracking** (infrastructure verification, 25 December 2026; it replaces `@capacitor-community/background-geolocation`): the app's own foreground location service (`driver-app/android/app/src/main/java/transport/bell/driver/tracking/`) takes a position every sampling interval with Google's fused location provider and keeps it in the phone's own SQLite queue (at most 2,000 per trip; nothing older than 48 hours). Every sending interval it wakes the trip page, which sends the queue with its login and removes only what the server answered for (`frontend/src/stores/nativeTracker.svelte.js`). Collecting and keeping positions therefore no longer depend on the page's JavaScript timers, which Android slows with the screen off (R-1). Both intervals are 10 s, today's rate; the field-test app may use test intervals on simulated trips only. While a trip runs, Android shows the notice **"ZOOP: trip running"**.
- Each position has its own event ID made on the phone; the server stores each once. Points from the app are marked `source: phone_android`, and `mock: true` when Android reports a mock-location provider. The office trip and live map show "Location may be simulated" for such points. Families never receive these two fields.
- Sharing starts only when the driver starts an authorised trip on the trip page, and stops when the trip is completed or cancelled, when the server says the trip is over, or when the driver logs out. If the app is swiped away, the service keeps taking positions and its notice says to open ZOOP Driver; they are sent when the trip page opens again. No position is taken outside a running trip.
- Phone alerts: `@capacitor/push-notifications` 9.0.2 with two channels, "Urgent alerts" and "Updates", once the owner adds `google-services.json` (`docs/field/firebase-setup.md`).

Permissions in the built APK (checked in the merged manifest): `INTERNET`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`. **Not** `ACCESS_BACKGROUND_LOCATION`: a foreground service started from the app keeps "while using the app" access. The location service is not exported (F-27) and has the type "location". App backup is off, so a login cannot be copied off the phone.

## 2. Building

Tools live in `.tools/` (not in Git): Temurin JDK 21.0.13.1, the Android command-line tools, platform `android-37.0` and build tools 37.0.0. The Android SDK licence was accepted for this project on 24 December 2026, with the owner's approval.

```sh
# Debug build for a phone on the same Wi-Fi as a development computer (http is allowed only in debug):
BELL_APP_URL=http://192.168.1.20:5383 npm run build:debug --workspace driver-app
# Release build against the deployed site:
BELL_APP_URL=https://<name>.up.railway.app node driver-app/build.mjs release
```

Output: `driver-app/android/app/build/outputs/apk/debug/app-debug.apk` (about 5.3 MB). A debug build also allows inspecting the pages from a computer (WebView debugging); a release build does not. A release APK needs a signing key. Create it at deployment, keep it and its password outside Git (for example in the owner's password manager), and back it up: losing it means drivers have to uninstall and reinstall to get updates.

## 3. Installing on a driver's phone

1. Android 8.0 (API 26) or newer. Android 13 or newer is recommended, because older versions show the notice differently.
2. Allow installing from this source once (Settings → Apps → Special access → Install unknown apps), then open the APK. Distribution through Google Play needs a developer account (one-time 25 USD) and is not set up.
3. Open ZOOP Driver and log in with the driver's own account.
4. On the trip page, follow the card "Phone setup for sharing the bus location":
   - location **while using the app**, with **precise location** on;
   - notifications allowed;
   - battery **Unrestricted**; on Xiaomi, Redmi and Poco also **Autostart**; on Oppo, Realme and Vivo **background activity**;
   - do not close the app from the recent apps list during a trip (positions are then sent only when it is opened again).

## 4. What was verified, and how

| Check | How | Result |
| --- | --- | --- |
| Native tracking rules (settings, filtering, queue order, limit, acknowledgement, clean-up, wake-up timing) | JUnit `TrackingLogicTest` (`.\gradlew testDebugUnitTest`) | 18/18 (25 Dec) |
| SQLite queue on a phone, survives a new instance | `androidTest/SqlitePositionQueueTest` | compiles; needs a phone or emulator |
| Page side of native tracking (offline queue, resending with the same IDs, trip over, permission refused, recovery after a kill, earlier app version's queue) | `frontend/tests/unit/androidTracking.test.js`, `nativeLocation.test.js` with a fake plugin | 21/21 (25 Dec) |
| App configuration (HTTPS only, navigation limited to one host, debug exception) | `scripts/tests/driver-app.test.mjs` | 3/3 |
| `source` and `mock` stored, shown to the office, never to families; `vehicle_device` refused from phones | `backend/tests/integration/tracking.test.js` | passed |
| Queue, retry and deduplication | unchanged code, existing unit and browser tests | passed |
| APK builds; merged manifest permissions, service not exported, backup off | Gradle `assembleDebug`, manifest read | built in 6 min |
| Field-test APK (`transport.bell.driver.fieldtest`, "ZOOP Driver (field test)"): service of type location, not exported, no background location | Gradle `assembleFieldtest`, aapt2; `docs/test-results/android-fieldtest-apk-2026-12-26.txt` | built 26 Dec, 6.9 MB |
| Screen locked, app minimised, network lost, permission revoked, GPS off, app swiped away, battery saver, phone restart | **not verified**: needs a phone (section 5) | open |

## 5. Device test plan (to run before the pilot)

Superseded on 25 December 2026 by `docs/field/android-test-plan.md` (cases F1 to F23, for the native tracking, with
the evidence command `scripts/field/gps-session-report.mjs`). The table below is the earlier list, kept for the record.

Use two phones if possible: one recent Android (13 or newer) and one of the drivers' actual budget models. Run each case on a real route trip in the simulation environment, with the office live map open on a computer.

| # | Case | Expected |
| --- | --- | --- |
| D1 | Start a trip, lock the screen for 20 minutes | Positions about every 10 s; office shows Live; notice visible |
| D2 | Start a trip, open another app (maps, phone call) for 10 minutes | Same as D1 |
| D3 | Turn on flight mode for 5 minutes while moving, then off | Office shows Offline after 60 s; on reconnect the queued points arrive once each, the bus moves only forward |
| D4 | Refuse location at the first start | Start refused; "Open app settings" opens Bell Driver's settings |
| D5 | Give approximate location only | Warning to turn on precise location |
| D6 | Revoke location in settings during a trip | Office shows GPS signal lost or Offline; the driver sees the location message on return |
| D7 | Turn device location off during a trip | Office shows GPS signal lost; the driver sees the GPS message |
| D8 | Swipe the app away during a trip | Notice disappears; office shows Offline after 60 s; reopening the trip page resumes sharing |
| D9 | Complete the trip | Notice disappears at once; no further points |
| D10 | Battery: one-hour trip with the screen locked | Record the battery used; target under 8 % an hour |
| D11 | Battery saver on, and battery "Optimised" instead of "Unrestricted" | Record whether sharing pauses, and after how long |
| D12 | Mock-location app turned on (developer options) | Office shows "Location may be simulated" |
| D13 | Restart the phone during a trip | Sharing stops until the driver opens the trip again (expected: no automatic restart) |
| D14 | Log out during a trip | Notice disappears; no further points |

## 6. Recorded device results

None yet. Record for each case: the date, the phone model, the Android version, the app version, the result, and the evidence (the server's positions for the trip, screenshots).

## 7. Known limitations

- Not tested on any phone yet; everything in section 5 is open.
- Restarting the phone ends sharing until the driver opens the trip page again; Android gives no reliable way to restart it without an "all the time" permission, which the design avoids. Swiping the app away keeps the service on stock Android, but many makers kill the app (`docs/field/android-test-plan.md` F15).
- Some makers' battery managers can still stop the service despite the setup steps. D10 and D11 show how much.
- No iPhone app: it would need an Apple developer account (99 USD a year) and "Always" location review.
- On a first start without a network, the app shows only an offline notice. Once the pages are cached, the trip page and the GPS queue work offline as in the browser.
- Release signing and distribution (APK or Google Play) are not set up.
