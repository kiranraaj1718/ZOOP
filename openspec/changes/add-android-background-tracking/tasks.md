# Tasks

## 0. Device confirmation (before building)

- [ ] 0.1 Device survey of the pilot drivers' phones; review with the owner if any is iPhone or Android 11 or older
- [ ] 0.2 `source` on positions (`phone_web`, `phone_android`, `vehicle_device`); ingestion refactored into one source-independent function

## 1. Shell and provider (3 d)

- [ ] 1.1 Capacitor Android project in `driver-app/`; build scripts; signing key outside Git
- [ ] 1.2 Native provider behind the tracker interface; shared queue and upload unchanged
- [ ] 1.3 Foreground service notification only during a trip; stops on completion, cancellation or logout

## 2. Permissions and integrity (1.5 d)

- [ ] 2.1 Setup screen: precise location, all the time, notifications, battery exemption, OEM guidance
- [ ] 2.2 `mock` flag stored on points and latest positions; office "Location may be simulated"
- [ ] 2.3 `gpsState: background_denied`

## 3. Tests (1.5 d + devices)

- [ ] 3.1 Unit: provider contract with a fake plugin; queue unchanged
- [ ] 3.2 Integration: mock flag stored and shown only to office roles
- [ ] 3.3 Real-device test plan executed during the pilot; results recorded as real-world evidence, separate from simulated results

## 4. Optional (only if chosen)

- [ ] 4.1 Device ingestion endpoint with per-bus key (AIS-140)
