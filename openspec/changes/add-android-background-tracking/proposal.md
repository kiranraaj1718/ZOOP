# Change: Android driver app with background tracking

## Why

Browser GPS stops when the driver's phone locks or another app opens (audit G-01; known limitation in `docs/final-report.md` §8). The wake lock in `frontend/src/stores/tracker.svelte.js` only keeps the screen on. Real operation cannot depend on that.

Two other gaps:

- **G-02:** No mock-location detection exists.
- **G-04:** Nothing has been tested on a real phone.

## Owner decisions (24 December 2026)

- **Android background tracking has priority.**
- **Confirm the drivers' actual devices before the mobile architecture is final.** A short device survey records make, model, Android version, RAM and the OEM battery saver of each pilot driver's phone. If a driver has an iPhone or Android 11 or older, the plan is reviewed with the owner before building.
- **Dedicated GPS devices later:** the architecture must support them. Every position carries a `source` (`phone_web`, `phone_android`, `vehicle_device`), and the ingestion rules are shared and source-independent, so a device adapter can be added without changing the tracking logic.

## What Changes

- **The app:**
  - A Capacitor Android shell around the existing driver pages, so there is one codebase and no new UI.
  - It uses the free `@capacitor-community/background-geolocation` plugin with an Android foreground service and its persistent "Bell is sharing the bus location" notification. Tracking runs only between trip start and completion.
- **Same rules as the PWA:** positions go through the existing endpoint and offline queue, with the same event IDs, deduplication, newest-wins and plausibility rules. No server rule is relaxed.
- **Permission and battery setup:** a setup card before each trip lists location (while using the app), precise location, notifications, battery "Unrestricted" and maker autostart, with an "Open app settings" button. Android does not let the app read all of these, so they are steps, not green or red checks. The trip cannot start until location is allowed; an approximate location gives a warning.
- **Mock locations:** Android's mock-location flag is sent with each point and stored. The office trip view says "Location may be simulated". Points are kept and marked, never silently dropped.
- **Distribution:** sideloaded APK for the pilot (no cost). Google Play (USD 25 once) and iOS (USD 99 a year) only with approval.
- **Dedicated GPS devices:** a `source` field on positions and a source-independent ingestion function now. A device endpoint with a per-bus key and protocol adapters (for example AIS-140) comes later, only when the owner chooses devices.
- **Real-device test plan:**
  - Android 12–15, locked screen, 2-hour trip, a tunnel or underpass, airplane mode for 5 minutes, low battery;
  - an OEM battery saver (Xiaomi, Oppo or Vivo);
  - battery use per hour recorded.

## Impact

- **Affected capabilities:** `background-tracking`, `location-integrity` (new).
- **New code:**
  - a `driver-app/` folder (Capacitor config, Android project, generated);
  - `frontend/src/stores/tracker.svelte.js` gains a native provider behind the same interface.
- **Backend:** `source` and optional `mock` on GPS points and latest positions, shown only to the office and the trip's driver.
- **Tools:**
  - Android Studio or the command-line SDK on the build machine, installed per project, not globally;
  - no paid service for the pilot.
- **Depends on:** nothing; works with or without `add-student-safety-alerts`.
