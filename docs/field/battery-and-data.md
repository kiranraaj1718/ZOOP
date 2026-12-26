# Battery and mobile data: measurement on real phones

The question: which GPS interval (5, 10, 15 or 30 s) gives the best balance of safety, battery and data. The
interval of real trips changes only after the owner's safety review: **no reduction of GPS frequency is made from
these measurements alone.** Design: D12 of the OpenSpec change.

## 1. What is needed

- The field-test build (`transport.bell.driver.fieldtest`, see android-test-plan.md). It is debuggable, so the
  queue size can be read.
- Two phones if possible (one budget, one mid-range), Android 12 or newer, charged to 100 %, the same SIM and
  network operator.
- The developer computer with this repository, and `adb` (`.tools/android-sdk/platform-tools`). USB debugging on.
- A fixed route (the empty-bus route of pilot stage 2) or a replay (gps-replay.md) for repeatable conditions.

## 2. One battery run (no cable during the run)

USB charges the phone, so a run with the cable connected measures nothing useful. Statistics are read only before
and after.

```sh
node scripts/field/android-measure.mjs start --run p1-10s-a --interval 10 --note "phone 1, route A, morning"
#   unplug; set the interval in the app; screen off; drive the route or let the replay run for at least 1 hour
node scripts/field/android-measure.mjs stop --run p1-10s-a
node scripts/field/android-measure.mjs report
```

The tool reports, per hour:
- the battery percentage used;
- the app's estimated charge in mAh (from `batterystats`);
- mobile and Wi-Fi data in MB (per app);
- the temperature rise;
- the location interval the app really asked for (`dumpsys location`), to confirm the setting took effect.

Data per trip = MB per hour × trip hours.

Resource sampling is a separate run **with** the cable:

```sh
node scripts/field/android-measure.mjs sample --run p1-10s-res --minutes 30 --every 60
```

It records CPU %, memory (PSS, MB) and the size of the offline queue database, once a minute.

## 3. Protocol

- The same phone, route or replay, screen brightness, screen off, network (mobile data, Wi-Fi off) and starting
  charge (100 %).
- Intervals 5, 10, 15 and 30 s in a random order, each run twice: 8 runs per phone, at least 1 hour each.
- Battery saver off. Battery optimisation exempted, as the app asks.
- Note the room or outdoor temperature, and anything unusual (calls, other apps).
- Reconnection overhead: one extra run at 10 s with 5 offline periods of 5 minutes (aeroplane mode on and off),
  compared with the plain 10 s run.

## 4. The safety side, offline

`node scripts/field/interval-thinning.mjs` thins a 5-second trace to 10, 15 and 30 s. For each interval it reports
how old the office's view of the bus gets (mean, P95, maximum) and how much later the bus is seen arriving at each
stop. Synthetic result on `datasets/gps/normal_urban.jsonl`, sending every 10 s
([full result](../test-results/interval-thinning-synthetic-2026-12-26.json)):

| GPS interval | Fixes per hour | Position age mean / P95 / max | Arrival seen later (mean / max) |
| --- | --- | --- | --- |
| 5 s | 303 | 4.5 / 9 / 9 s | 0 / 0 s |
| 10 s | 152 | 4.5 / 9 / 9 s | 2.2 / 5 s |
| 15 s | 101 | 7 / 14 / 14 s | 5 / 10 s |
| 30 s | 51 | 14.4 / 28 / 29 s | 10 / 20 s |

Reading (synthetic, not field evidence):
- With sending every 10 s, sampling at 5 s does not make the office's view fresher than 10 s. It only sees
  arrivals about 2 s sooner.
- At 30 s, the office's position can be almost 30 s old, which is the limit set in D12.

Run it on a recorded 5-second field trip for the real figures. ETA error per interval comes from replaying the
thinned traces.

## 5. Recommendation rule

Choose the shortest interval that meets the battery target, unless a longer interval is shown to keep the office's
position under 30 seconds old and the ETA and alert delays within the agreed limits. Battery target: the phone lasts
the longest working day (both trips plus 2 hours) from a full charge, with at least 20 % left. Write the decision
down with the measurements; it takes effect only after the owner's safety review.

## 6. Status

| Item | Status |
| --- | --- |
| Measurement tool and parsers | Implemented and tested on hand-written format samples (`scripts/tests/fixtures/android/`, labelled as not measurements) |
| Interval safety analysis | Implemented and tested; synthetic result above |
| Battery, data, CPU, memory and temperature on real phones | **Pending:** needs physical phones (this procedure) |
| Recommended interval | **Pending:** needs the measurements and the owner's safety review |
