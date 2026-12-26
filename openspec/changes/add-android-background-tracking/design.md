# Design: Android background tracking

## Options considered

See `docs/21-product-audit-and-improvement-plan.md` §6. Native Kotlin would double the codebase. iOS needs a paid account and "Always" permission review. AIS-140 devices are best if the law requires them. Capacitor Android reuses everything and costs nothing for the pilot.

## Decisions taken during the build (24 December 2026)

- **Loading:** the app opens the deployed Bell site (`server.url`, HTTPS only; `allowNavigation` limited to that host). Same origin, so login cookies, CSP and the API are unchanged and drivers always get the current pages. `driver-app/www` is only an offline notice for a first start without a network; the GPS queue works offline as before.
- **Plugin:** `@capacitor-community/background-geolocation` 2.0.1 on Capacitor 9.2.1. It runs a foreground service of type `location` with the notice "Bell: trip running" while a watcher exists. It needs only "while using the app" location, because a foreground service started from the app keeps that access; `ACCESS_BACKGROUND_LOCATION` is not requested, so `background_denied` was dropped.
- **Manifest:** the plugin's service is not exported (F-27); `allowBackup` off and data extraction rules exclude everything, so a login cannot be copied off the phone by a backup.
- **Integrity fields:** `source` and `mock` are shown only to those who see the location (the office and the trip's driver); families get `null`.
- **Termination:** if the driver swipes the app away, Android ends the service. After 60 seconds without contact the office sees the existing "Phone offline" state; the setup guide tells drivers not to close the app.

## Provider interface

`tracker.svelte.js` already wraps `navigator.geolocation`. A provider object `{ start(options, onPoint, onState), stop() }` gets two implementations:

- web: unchanged;
- native: the plugin with `distanceFilter: 10 m` and a 10 s interval, at high accuracy.

The queue, retry, event-ID and upload code is shared and unchanged.

## Battery

Interval is 10 s while moving. When the speed is below 1 m/s for 2 minutes the plugin's distance filter suppresses duplicates, and a heartbeat contact is still sent every 30 s so the office sees "in contact". The target is under 8 % battery an hour on a mid-range phone, measured in the test plan, not assumed.

## Security

- The app loads only the configured HTTPS origin.
- Tokens use the same storage as the PWA.
- Cleartext traffic is off.
- The APK is signed with a key kept outside Git.
