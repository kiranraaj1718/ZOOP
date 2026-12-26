# Tasks

## 0. Device confirmation (before building)

- [ ] 0.1 Device survey of the pilot drivers' phones; review with the owner if any is iPhone or Android 11 or older
- [x] 0.2 `source` on positions (`phone_web`, `phone_android`, `vehicle_device`); ingestion refactored into one source-independent function

## 1. Shell and provider (3 d)

- [x] 1.1 Capacitor Android project in `driver-app/`; build scripts; debug APK built locally. Release signing key: created at deployment, kept outside Git
- [x] 1.2 Native provider behind the tracker interface; shared queue and upload unchanged
- [x] 1.3 Foreground service notification only during a trip; stops on completion, cancellation or logout

## 2. Permissions and integrity (1.5 d)

- [x] 2.1 Setup screen: location, precise location warning, notifications, battery unrestricted, OEM guidance, Open app settings
- [x] 2.2 `mock` flag stored on points and latest positions; office "Location may be simulated"
- [x] 2.3 ~~`gpsState: background_denied`~~ dropped: the foreground service needs no "all the time" permission, so that state cannot occur (see design)

## 3. Tests (1.5 d + devices)

- [x] 3.1 Unit: provider contract with a fake plugin; queue unchanged
- [x] 3.2 Integration: mock flag stored and shown only to office roles
- [ ] 3.3 Real-device test plan executed during the pilot; results recorded as real-world evidence, separate from simulated results

## 4. Optional (only if chosen)

- [ ] 4.1 Device ingestion endpoint with per-bus key (AIS-140) Deferred until after the pilot (owner, 26 Dec).
