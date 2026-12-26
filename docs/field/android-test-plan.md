# ZOOP Driver: Android field test plan (native trip tracking)

For the owner and the person who runs the tests on real phones. Status on 25 December 2026: **prepared, not run.**
No case below has been tried on a phone, so nothing here shows that background GPS works on any phone. A case
counts as passed only when its evidence (section 6) is recorded in `docs/25-android-driver-app.md` section 6.

All tests use **simulated data**: test accounts logged in with "Use simulated data", and simulated trips. No real
student, parent or school staff account takes part, and no real trip is used.

## 1. What changed, and what the phone still decides

The app no longer depends on the page's JavaScript timers to collect positions (risk R-1 of
`docs/30-infrastructure-and-field-verification-analysis.md`). Its own Android location service:

- takes a position every **sampling interval** (normally 10 s) with Google's fused location provider;
- keeps every position in the phone's own SQLite queue (at most 2,000 per trip, oldest dropped first and counted;
  nothing older than 48 hours is kept);
- wakes the trip page every **sending interval** (normally 10 s). The page sends the queue with its own login and
  removes only the positions the server answered for. Each position has its own event ID, so a batch sent twice
  is stored once.

| Situation | What the app does | What Android or the maker may still do |
| --- | --- | --- |
| Screen locked or off, other app in front | The service keeps taking positions; the notice "ZOOP: trip running" stays | A foreground location service is allowed to run; Doze should not stop it. The page's sending may be slowed: positions then arrive later, but none is lost |
| App swiped away from recent apps | The service keeps taking positions; the notice changes to "Open ZOOP Driver to send the bus location"; nothing is sent until the trip page is opened again | Stock Android keeps the service. Xiaomi, Oppo, Vivo, Realme and others often kill the whole app |
| App force-stopped, or killed by the system | Everything stops. The queue stays on the phone and is sent when the trip page is opened again | Makers' battery managers may kill it despite "Unrestricted" |
| Phone restarted | No automatic restart: the driver opens the trip page again. The queue survives | Android does not let an app start a location service from the background without "all the time" location, which ZOOP does not ask for |
| Location permission revoked | The driver sees "Location is blocked" when the page is back | Android ends the app's process at once |
| Device location (GPS) off | The app reports "unavailable" to the office | — |
| Battery saver on | The setup card warns | Some phones stop GPS with the screen off under battery saver |
| Battery "Optimised" or "Restricted" | The setup card asks for "Unrestricted" and opens the battery settings | "Restricted" can stop background work; "Optimised" can delay it |
| No network | Positions wait in the queue; sent in order when the network is back | — |

## 2. What you need

- Two Android phones: one Android 13 or newer, one of the drivers' actual budget models. Each with a SIM card with
  mobile data, charged above 80 %.
- A Windows computer with this repository, its `.tools` folder and a USB cable. USB debugging turned on on each
  phone (Settings → About phone → tap "Build number" 7 times → Developer options → USB debugging).
- The ZOOP site: the deployed https address for every case with mobile data (F11 to F14, F20). Before deployment,
  only the Wi-Fi cases can run, against the development computer on the same Wi-Fi.
- A simulated test driver account for each phone, and an office account with the live map open on a computer.
- A notebook or the record sheet (section 7), and a watch.

## 3. Build and install the field-test app

The field-test app is "ZOOP Driver (field test)" (`transport.bell.driver.fieldtest`). It installs next to the
normal app, is signed with the debug key and is never given to drivers for real trips.

```powershell
# In the repository folder. With the deployed site:
$env:BELL_APP_URL = 'https://<your site>'
npm run build:fieldtest --workspace driver-app
# Before deployment, Wi-Fi cases only (the computer's address on the Wi-Fi, and the frontend port of .env):
# $env:BELL_APP_URL = 'http://192.168.1.20:5690'

$apk = 'driver-app\android\app\build\outputs\apk\fieldtest\app-fieldtest.apk'
Get-FileHash $apk -Algorithm SHA256        # write the checksum on the record sheet
$adb = '.tools\android-sdk\platform-tools\adb.exe'
& $adb devices                              # the phone must be listed as "device"
& $adb install -r $apk
```

On the phone: open "ZOOP Driver (field test)", log in with "Use simulated data", and open a simulated trip of
today that is "scheduled".

## 4. Before every session

1. The phone setup card on the trip page shows ✓ for location (with precise location), device location,
   notifications and battery. Use "Open battery settings" and choose "Unrestricted" (or "Don't optimise").
   On Xiaomi, Redmi and Poco also turn on Autostart; on Oppo, Realme and Vivo allow background activity.
2. The field-test card shows the sending interval. Use **10 s / 10 s** unless the case says otherwise.
3. Write down: date, phone model, Android version (Settings → About phone), app checksum, battery % and the trip ID.
   The trip ID is the part after `#/trips/` in the address bar when the office computer opens the trip.
4. Press "The bus is ready", then "Start trip". Check that the notice "ZOOP: trip running" appears.

## 5. The cases

Run each on both phones. "Report" is the evidence command of section 6 with the values given; "Watch" is what the
tester checks on the phone and on the office map.

| # | Case and steps | Expected | Report |
| --- | --- | --- | --- |
| F1 | Foreground: trip page open, screen on, 15 minutes | Office shows Live throughout | `--interval 10 --max-gap 30 --max-delay 15 --min-completeness 0.95 --source phone_android --no-mock` |
| F2 | Screen locked with the power button, 30 minutes | As F1; the notice stays | as F1 |
| F3 | Screen turned off by its own timeout, not locked, 30 minutes | As F1 | as F1 |
| F4 | Home button, then another app in front (maps, video) for 15 minutes | As F1 | as F1 |
| F5 | A phone call of 5 minutes during the trip | As F1 | as F1 |
| F6 | Battery set to "Optimised" (not "Unrestricted"), screen off 30 minutes | Record what happens | `--interval 10 --max-gap 30`; record PASS or FAIL as observed |
| F7 | Battery saver on, screen off 30 minutes | Record what happens | as F6 |
| F8 | During the trip, in Settings → Apps → ZOOP Driver (field test) → Permissions, set Location to "Don't allow"; wait 2 minutes; set it back to "Allow only while using the app"; open the trip page | Office shows GPS lost or Offline after about 2 minutes; the page shows "Location is blocked" and then shares again after the start | `--interval 10`; positions before and after, none during |
| F9 | Precise location off (approximate only), 10 minutes | Warning on the trip page; accuracy of a kilometre or more | measure only; note the accuracy median |
| F10 | Device location (quick settings "Location") off for 3 minutes, then on | Office shows GPS lost; contacts with "unavailable" keep the phone "in contact" | gap about 3 minutes; no position during it |
| F11 | Walking or driving, Wi-Fi off: mobile data off for 5 minutes, then on | Office shows Offline after 60 s; queue count rises, then goes to 0; positions arrive once each | `--interval 10 --max-gap 30 --min-completeness 0.95` (no gap in the taken times; a delay of up to 5 minutes is expected) |
| F12 | Flight mode for 15 minutes with the screen locked, then off | As F11 | as F11 |
| F13 | Move out of Wi-Fi range so the phone switches to mobile data while sharing | No pause | `--interval 10 --max-gap 30 --min-completeness 0.95` |
| F14 | Weak or no GPS signal: a basement, a lift or a covered depot for 5 minutes | GPS state shown; office shows GPS lost if no position for 2 minutes | measure only; note the gap and the accuracy |
| F15 | Swipe the app away from recent apps; wait 10 minutes; open the app and the trip page | Stock Android: notice changes to "Open ZOOP Driver to send…" and positions keep being taken; after reopening they all arrive with their own times. A maker that kills the app: a gap until reopening | `--interval 10 --max-gap 30` (stock Android); record the gap on other makers |
| F16 | Settings → Apps → ZOOP Driver (field test) → Force stop; wait 5 minutes; open the trip page | Notice disappears; office shows Offline; sharing starts again from the trip page; positions taken before the stop arrive | gap equal to the stopped time; `--min-points` of the positions before the stop |
| F17 | App in the background, then `& $adb shell am kill transport.bell.driver.fieldtest` | Record whether Android ended it (a foreground service usually protects it) | measure only |
| F18 | Restart the phone during the trip; after the restart open the app and the trip page | No automatic restart (by design); positions taken before the restart arrive; sharing starts again | gap equal to the restart time; nothing lost before it |
| F19 | Two hours with no network (flight mode), screen locked, then back online | All positions arrive once each; the queue count goes to 0 | `--interval 10 --max-gap 30 --min-completeness 0.95` |
| F20 | Extended session: 4 hours (a morning and an evening trip), screen locked, mixed Wi-Fi and mobile data | No gap over 60 s except in known dead zones; note the battery used per hour | `--interval 10 --max-gap 60 --min-completeness 0.95` |
| F21 | A mock-location app (Developer options → Select mock location app), 5 minutes | Office shows "Location may be simulated" | the report shows `mock {"true": …}` |
| F22 | Complete the trip | The notice disappears at once; no position after completion | no position with a time after the completion |
| F23 | Log out during a trip | The notice disappears; nothing more is sent | no position after the logout time |

Duplicates cannot be stored: the server keeps one position per event ID (unique index). A missing position shows
as completeness below 1.0, and a pause as a gap.

## 6. Evidence

On the computer, after each case (simulated data is the default):

```powershell
node scripts/field/gps-session-report.mjs --trip <trip id> --target atlas <the case's values>
```

`--target atlas` reads the deployed database, `--target local` the development one. The command only reads, prints no
coordinates and no names, and ends with `Result: PASS` or `Result: FAIL` (exit code 1). Copy its output to the
record sheet.

On the phone, while the case runs (with USB):

```powershell
& $adb shell dumpsys activity services transport.bell.driver.fieldtest | Select-String 'TrackingService|isForeground'
& $adb shell dumpsys deviceidle get deep           # whether Doze is active
& $adb shell dumpsys battery                       # level and temperature
```

Also take a screenshot of the trip page and of the notice for each case.

## 7. Record sheet

Copy this table for each phone.

| Case | Date and time | Phone and Android version | App checksum | Trip ID | Result (PASS/FAIL/observed) | Report output saved | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | | | | | | | |

## 8. What is verified here, and what is not

Verified on the development computer on 25 December 2026, without a phone:

- the field-test APK builds (Gradle `assembleFieldtest`), and its merged manifest has the service of type
  "location", not exported, and no background-location permission (aapt2);
- 18 JUnit tests of the native rules (settings, filtering, queue order, limit, acknowledgement, clean-up, wake-up
  timing); the SQLite queue's own test compiles and needs a phone or emulator
  (`.\gradlew connectedDebugAndroidTest`);
- the page's side with a fake plugin: offline queueing, resending with the same event IDs, the trip ending,
  permission refusals, recovery after the app was killed (`frontend/tests/unit/androidTracking.test.js`).

Not verified, and only a phone can show: every case in section 5, the service on any maker's phone, Doze, battery
saver, the makers' battery managers, a swiped or killed app, a restarted phone, and the battery and data used.
