# Design: Android background tracking

## Options considered

See `docs/21-product-audit-and-improvement-plan.md` §6. Native Kotlin would double the codebase. iOS needs a paid account and "Always" permission review. AIS-140 devices are best if the law requires them. Capacitor Android reuses everything and costs nothing for the pilot.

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
