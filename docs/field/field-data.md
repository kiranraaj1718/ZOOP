# Field data and the ETA benchmark

This page covers how recordings of trips are kept for ETA benchmarking and replay, apart from the operational data
and under a separate retention (DR-45), and how estimates are compared with the arrivals that really happened
(D11, DR-44). **Synthetic results are never field evidence:** every file and result carries the label `synthetic`
or `field`, the two are never mixed, and only `field` results from approved pilot trips count as real-world
evidence.

## 1. What is recorded

The operational data does not change: positions and ETA estimates still expire after the configured GPS retention
(30 days), and that is not extended for benchmarking.

- **Both estimates for the same position (DR-44).** When the trained model is in force, the server stores the
  model's estimate (`role: in_force`) and the baseline's estimate from the identical position and trip state
  (`role: shadow`, shown to nobody). Each comparison then rests on identical inputs. When the baseline is in force,
  only the baseline is stored. A shadow model needs a "shadow mode" from Window 1 (see section 6).
- **The field dataset.** Before the 30 days run out, the owner exports the approved trips into encrypted files under
  `.data/field/`, which Git ignores. The export holds:
  - `zoop-gps-trace` v1: positions with times relative to the trip start, delivery delay, accuracy, speed, the mock
    flag and quality. It has no event IDs and no names.
  - `zoop-eta-observation` v1, one line per stop visit:
    - pseudonymous trip, route and stop, direction, service date and stop index;
    - planned and actual arrival, and the actual arrival's source (`gps`, `driver`, `office`, or `observer` after
      merging);
    - departure, actual and planned dwell, and the time-of-day band;
    - for the ten minutes before the arrival: the share of 30-second slots with network contact, the median GPS
      accuracy and the longest GPS gap;
    - the mean speed on the segment.
  - `zoop-eta-prediction` v1: trip, stop index, method and version, time made, position time, predicted arrival,
    lead time, and source (`live` for the estimate shown, `shadow` for the other method).

Left out: names, phone numbers, children, the driver, the bus, the school's name, and database IDs. IDs become
pseudonyms (HMAC-SHA256 with a key derived from `FIELD_DATA_KEY`). They are stable within one key, so one route can
be followed across trips, but they cannot be traced back without the key.

**Still sensitive:** the positions of a real route show where its stops are, and so roughly where children live.
That is why the files are encrypted, short-lived and never committed. Under `datasets/gps/`, only synthetic traces
are allowed, and a test refuses any other file there.

## 2. Keeping and deleting it

| Rule | How |
| --- | --- |
| Encryption | AES-256-GCM with `FIELD_DATA_KEY` (32 random bytes, the owner's only, never on a server, different from the backup key). The name, kind, label and expiry are bound into the encryption, so a file cannot be renamed or given a longer life. |
| Retention | Chosen per dataset, **at most 90 days**, which the code refuses to exceed. `field-data.mjs expire` deletes what has expired; run it daily, for example as a Windows scheduled task. |
| Access | Only the owner's computer holds the files and the key. The folder is created for the current user only (on Windows: the user profile's permissions). Keep the disk encrypted (BitLocker). |
| Audit | `.data/field/audit.log` records every creation, reading (with the person and reason), deletion (with the person and reason) and automatic expiry. |
| Legal | Real pilot trips are exported only after the school's and parents' written permission (pilot plan, section 3), and the lawyer's confirmation on retention under the DPDP Act (docs/22). Until then, export only simulated trips (label `synthetic`). |

Create the key once, then put it into the computer's `.env` and into the password manager:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Commands:

```sh
# Simulated trips (always labelled synthetic), from the local project database:
node scripts/field/export-field-data.mjs --trip <id> --name sim-check-1 --purpose "ETA benchmark rehearsal" --by "<name>" --retention-days 30
# Approved real pilot trips (labelled field), read-only from Atlas with the read-only user:
node scripts/field/export-field-data.mjs --environment live --target atlas --trip <id>,<id> --name pilot-week-1 \
  --purpose "Supervised pilot ETA benchmark" --by "<name>" --approved "<approval reference>" --retention-days 90
node scripts/field/field-data.mjs list
node scripts/field/field-data.mjs log
node scripts/field/field-data.mjs delete pilot-week-1-gps --by "<name>" --reason "<why>"
node scripts/field/field-data.mjs expire
```

## 3. The ETA benchmark

```sh
node scripts/field/field-data.mjs read pilot-week-1-eta --by "<name>" --reason "weekly ETA report" \
  | node scripts/python.mjs -m evaluation.field_benchmark --input - --output ../.data/field/results/pilot-week-1.json \
      [--training-days <file>] [--observer <arrivals.csv>]
```

The decrypted lines only pass through the pipe and are never written to disk. `--output` is relative to `ai-ml/`, so
the result lands in `.data/field/results/`. The result itself holds only aggregates and pseudonyms. Results of
synthetic runs may be kept in `docs/test-results/`; field results stay in `.data/field/results/` until the owner
decides otherwise.

The result `zoop-eta-benchmark-result` v1 holds:
- per method: count, MAE, median absolute error, P90, P95, bias and RMSE, in seconds;
- the same by route, by stop, by time of day (morning peak 07:00–09:30, school day, evening peak 15:00–18:30,
  other) and by look-ahead (0–5, 5–10, 10–15, 15–30, over 30 minutes before the arrival);
- a **paired comparison**, baseline against model, on identical trip, stop and position time. It gives the mean
  difference in absolute error and a 95 % bootstrap interval resampled by service day (2,000 samples, fixed seed).
  With fewer than 2 service days it gives no interval.

Rules of the module (`ai-ml/evaluation/field_benchmark.py`, tested with hand-worked answers):
- An estimate is a prediction only when both the position it used (`positionTime`) and the moment it was made
  (`madeAt`) are before the arrival. One made at or after the arrival is left out, even when its position was
  earlier (release review finding 6). The look-ahead runs from `madeAt` to the arrival. An estimate with no
  `madeAt` is left out.
- **The method is per stop** (`points[i].method` on the stored estimate, agreed with Window 1): a model estimate
  falls back to the baseline past the model's horizon, and those stops count as baseline. A record from before the
  per-stop field takes the record's method (the horizon did not exist then). A stop whose method is neither is left
  out by the export, which says how many.
- The result counts every estimate read (`estimates`) and every one left out, by reason (`leftOut`: unpaired, after
  the arrival, time made missing, method unknown, training day).
- **No training-data leakage:** the service days the model was trained on (`--training-days`, one date per line,
  from Window 1's training record) are left out for every method, so the comparison stays on identical
  observations.
- Synthetic and field lines in one input are refused, and the label is carried into the result.

### 3.1 Accurate arrival times: the observer's form

The detected arrival is the first position inside the stop's area, or the driver's button. It can be off by a GPS
interval or more. On pilot stages 2 to 4, an observer on the bus notes the moment the bus stands at each stop, from
a phone clock synchronised to network time, in [templates/observer-arrivals.csv](templates/observer-arrivals.csv):
`trip,stopIndex,observedArrival,observer,note`. Use the pseudonymous trip as `export-field-data` prints it, and the
time in ISO format with offset, for example `2027-01-11T07:42:10+05:30`. Keep the observer's name on paper and only
initials in the file.

With `--observer`, the observed times replace the detected ones (source `observer`). The result then also reports
how far detection is from the observer (`arrivalDetectionAgainstObserver`).

## 4. Replay of recorded trips

The `-gps` dataset is a `zoop-gps-trace` with the label `field`. It can be replayed into the **simulation**
environment without being decrypted to disk (gps-replay.md):

```sh
node scripts/field/field-data.mjs read pilot-week-1-gps --by "<name>" --reason "replay" | node scripts/replay/replay.mjs --trace - --part 1
```

One export can hold several trips: `--part` picks one, in the order they were exported.

## 5. What exists and what is pending

| Item | Status |
| --- | --- |
| Shadow baseline next to the model's estimate (DR-44) | Implemented and tested (`eta-models.test.js`) |
| Encrypted field dataset with a 90-day limit, audit log and expiry (DR-45) | Implemented and tested (`scripts/tests/field-data.test.mjs`) |
| Export and pseudonymisation | Implemented and tested on generated records; not yet run on a real trip |
| Benchmark module | Implemented and tested with known answers (`ai-ml/tests/test_field_benchmark.py`) |
| Real-world ETA accuracy | **Pending:** needs pilot stages 2 to 5 (pilot-plan.md) and the permissions in section 2 |

## 6. Interface with Window 1

Agreed formats: D11 of the OpenSpec change. Window 1 owns the model and its training. This side needs from it:
- the list of service days of each model's training data, for `--training-days`;
- if the model should be compared while the baseline stays in force, a **shadow mode** that asks the model on each
  position and stores its answer with `role: shadow`. The storage side is ready (`trackService.js` writes a list
  of estimates);
- notice of any change to `etaPredictions` (fields, `method` values).
