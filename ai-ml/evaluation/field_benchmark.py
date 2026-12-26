"""Field ETA benchmark (infrastructure verification D11): estimates against the arrivals that really happened.

Input: JSON lines of `zoop-eta-observation` v1 (one per stop visit) and `zoop-eta-prediction` v1 (every stored
estimate: the one shown, `live`, and the other method's from the same position, `shadow`), as
scripts/field/export-field-data.mjs writes them into the encrypted field dataset. Output: `zoop-eta-benchmark-result`
v1 with, per method, the count, mean and median absolute error, P90, P95, bias and RMSE (seconds), the same by route,
stop, time of day and look-ahead, and a paired comparison of two methods on identical trip, stop and position time
with a 95 % bootstrap interval resampled by service day.

Rules:
- synthetic and field records are never mixed, and the result carries their label;
- an estimate made at or after the arrival, or from a position at or after it, is not a prediction and is left
  out; the look-ahead is measured from when the estimate was made;
- an estimate whose method is not known per stop (an older model record that may hold baseline fallbacks) is
  left out, never counted as the model;
- estimates with no arrival to compare against are counted as unpaired;
- the service days a model was trained on are left out for every method (no training-data leakage, identical
  inputs for the comparison);
- an observer's arrival times, when given, replace the detected ones (source "observer"), and the difference
  between the two is reported.

    node scripts/field/field-data.mjs read <name> --by <person> --reason <why> |
      node scripts/python.mjs -m evaluation.field_benchmark --input - --output result.json [--training-days days.txt]
      [--observer arrivals.csv]
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import sys
from datetime import datetime
from pathlib import Path

LEAD_BANDS = ((0, 5, "0-5 min"), (5, 10, "5-10 min"), (10, 15, "10-15 min"), (15, 30, "15-30 min"), (30, math.inf, "over 30 min"))
OBSERVATION = "zoop-eta-observation"
PREDICTION = "zoop-eta-prediction"


def seconds(value: str) -> float:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def quantile(sorted_values: list[float], share: float) -> float:
    """Linear between the closest ranks (NumPy's default), so results match a spreadsheet's PERCENTILE.INC."""
    position = (len(sorted_values) - 1) * share
    low = math.floor(position)
    high = min(low + 1, len(sorted_values) - 1)
    return sorted_values[low] + (sorted_values[high] - sorted_values[low]) * (position - low)


def summarise(errors: list[float]) -> dict | None:
    """Signed errors in seconds (estimate minus actual: positive means the bus came earlier than estimated)."""
    if not errors:
        return None
    absolute = sorted(abs(value) for value in errors)
    count = len(errors)
    one = lambda value: round(value, 1)  # noqa: E731
    return {
        "count": count,
        "maeSeconds": one(sum(absolute) / count),
        "medianAbsoluteErrorSeconds": one(quantile(absolute, 0.5)),
        "p90Seconds": one(quantile(absolute, 0.9)),
        "p95Seconds": one(quantile(absolute, 0.95)),
        "biasSeconds": one(sum(errors) / count),
        "rmseSeconds": one(math.sqrt(sum(value * value for value in errors) / count)),
    }


def read_records(lines) -> tuple[list[dict], list[dict], str]:
    observations, predictions, labels = [], [], set()
    for number, line in enumerate(lines, 1):
        if not line.strip():
            continue
        record = json.loads(line)
        schema = record.get("schema")
        if schema not in (OBSERVATION, PREDICTION) or record.get("version") != 1:
            continue  # GPS trace lines and other formats travel in other datasets
        if record.get("label") not in ("synthetic", "field"):
            raise ValueError(f"Line {number} has no label: synthetic or field.")
        labels.add(record["label"])
        (observations if schema == OBSERVATION else predictions).append(record)
    if len(labels) > 1:
        raise ValueError("Synthetic and field records are never mixed in one benchmark.")
    if not observations:
        raise ValueError("No zoop-eta-observation records.")
    return observations, predictions, labels.pop()


def merge_observer_arrivals(observations: list[dict], rows: list[dict]) -> list[dict]:
    """An observer's arrival times (CSV: trip, stopIndex, observedArrival) replace the detected ones."""
    observed = {(row["trip"], int(row["stopIndex"])): row["observedArrival"].strip() for row in rows if row.get("observedArrival", "").strip()}
    merged = []
    for item in observations:
        when = observed.get((item["trip"], item["stopIndex"]))
        if when is None:
            merged.append(item)
            continue
        merged.append({**item, "detectedArrival": item.get("actualArrival"), "actualArrival": when, "actualSource": "observer"})
    return merged


def pair(observations: list[dict], predictions: list[dict], training_days=frozenset()) -> tuple[list[dict], dict]:
    """Rows of (estimate, arrival), and how many estimates were left out and why.

    An estimate counts only when both the position it used and the moment it was made are before the arrival
    (an estimate made after the bus arrived is not a prediction, even from an older position); its look-ahead is
    the time from when it was made to the arrival. An estimate whose method is not known per stop is left out.
    """
    visits = {(item["trip"], item["stopIndex"]): item for item in observations if item.get("actualArrival")}
    rows = []
    counts = {"unpaired": 0, "afterArrival": 0, "missingTime": 0, "unknownMethod": 0, "leftOutForTraining": 0}
    for prediction in predictions:
        visit = visits.get((prediction["trip"], prediction["stopIndex"]))
        if visit is None:
            counts["unpaired"] += 1
            continue
        if not prediction.get("madeAt") or not prediction.get("positionTime"):
            counts["missingTime"] += 1
            continue
        actual = seconds(visit["actualArrival"])
        position = seconds(prediction["positionTime"])
        made = seconds(prediction["madeAt"])
        if position >= actual or made >= actual:
            counts["afterArrival"] += 1
            continue
        if prediction.get("method") not in ("baseline", "model"):
            counts["unknownMethod"] += 1
            continue
        if visit["serviceDate"] in training_days:
            counts["leftOutForTraining"] += 1
            continue
        rows.append(
            {
                "method": prediction["method"],
                "methodVersion": prediction.get("methodVersion"),
                "source": prediction.get("source", "live"),
                "trip": prediction["trip"],
                "stopIndex": prediction["stopIndex"],
                "route": visit.get("route"),
                "stop": visit.get("stop"),
                "serviceDate": visit["serviceDate"],
                "timeBand": visit.get("timeBand"),
                "position": position,
                "error": seconds(prediction["predictedArrival"]) - actual,
                "leadMinutes": (actual - made) / 60,
            }
        )
    return rows, counts


def lead_band(minutes: float) -> str:
    return next(name for low, high, name in LEAD_BANDS if low <= minutes < high)


def by_group(rows: list[dict], key) -> dict:
    groups: dict[str, dict[str, list[float]]] = {}
    for row in rows:
        groups.setdefault(str(key(row)), {}).setdefault(row["method"], []).append(row["error"])
    return {name: {method: summarise(errors) for method, errors in sorted(methods.items())} for name, methods in sorted(groups.items())}


def paired_comparison(rows: list[dict], first: str, second: str, samples: int = 2000, seed: int = 1) -> dict | None:
    """Absolute error of `first` minus that of `second` on identical trip, stop and position time."""
    estimates: dict[tuple, dict[str, tuple[str, float]]] = {}
    for row in rows:
        estimates.setdefault((row["trip"], row["stopIndex"], row["position"]), {})[row["method"]] = (row["serviceDate"], abs(row["error"]))
    by_day: dict[str, list[float]] = {}
    for methods in estimates.values():
        if first in methods and second in methods:
            day = methods[first][0]
            by_day.setdefault(day, []).append(methods[first][1] - methods[second][1])
    differences = [value for values in by_day.values() for value in values]
    if not differences:
        return None
    result = {
        "first": first,
        "second": second,
        "pairs": len(differences),
        "serviceDays": len(by_day),
        "meanDifferenceSeconds": round(sum(differences) / len(differences), 1),
        "ci95Seconds": None,
        "verdict": "needs at least 2 service days",
    }
    if len(by_day) < 2:
        return result
    generator = random.Random(seed)
    days = sorted(by_day)
    means = []
    for _ in range(samples):
        chosen = [value for day in generator.choices(days, k=len(days)) for value in by_day[day]]
        means.append(sum(chosen) / len(chosen))
    means.sort()
    low, high = round(quantile(means, 0.025), 1), round(quantile(means, 0.975), 1)
    result["ci95Seconds"] = [low, high]
    result["verdict"] = f"{second} is better" if low > 0 else f"{first} is better" if high < 0 else "no clear difference"
    return result


def benchmark(observations, predictions, label, *, training_days=frozenset(), first="baseline", second="model", samples=2000, seed=1) -> dict:
    rows, counts = pair(observations, predictions, training_days)
    methods: dict[str, list[float]] = {}
    for row in rows:
        methods.setdefault(row["method"], []).append(row["error"])
    observed = [item for item in observations if item.get("actualSource") == "observer" and item.get("detectedArrival")]
    detection = summarise([seconds(item["detectedArrival"]) - seconds(item["actualArrival"]) for item in observed])
    return {
        "format": "zoop-eta-benchmark-result",
        "version": 1,
        "label": label,
        "evidence": "real trips" if label == "field" else "synthetic: not field evidence",
        "stopVisits": len(observations),
        "serviceDays": sorted({item["serviceDate"] for item in observations}),
        "estimates": len(predictions),
        "leftOutForTraining": counts["leftOutForTraining"],
        "leftOut": counts,
        "methods": {method: summarise(errors) for method, errors in sorted(methods.items())},
        "versions": sorted({f"{row['method']} {row['methodVersion']}" for row in rows if row["methodVersion"]}),
        "byRoute": by_group(rows, lambda row: row["route"]),
        "byStop": by_group(rows, lambda row: row["stop"]),
        "byTimeOfDay": by_group(rows, lambda row: row["timeBand"]),
        "byLookAhead": by_group(rows, lambda row: lead_band(row["leadMinutes"])),
        "paired": paired_comparison(rows, first, second, samples, seed),
        "arrivalDetectionAgainstObserver": detection,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--input", required=True, help="JSON lines file, or - for standard input")
    parser.add_argument("--output", help="where to write the result (default: standard output)")
    parser.add_argument("--training-days", help="file with the service days the model was trained on, one per line")
    parser.add_argument("--observer", help="CSV of an observer's arrival times: trip, stopIndex, observedArrival")
    parser.add_argument("--samples", type=int, default=2000)
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args(argv)
    lines = sys.stdin if args.input == "-" else Path(args.input).read_text("utf-8").splitlines()
    observations, predictions, label = read_records(lines)
    if args.observer:
        with open(args.observer, newline="", encoding="utf-8") as handle:
            observations = merge_observer_arrivals(observations, list(csv.DictReader(handle)))
    days = frozenset(Path(args.training_days).read_text("utf-8").split()) if args.training_days else frozenset()
    result = benchmark(observations, predictions, label, training_days=days, samples=args.samples, seed=args.seed)
    text = json.dumps(result, indent=2)
    if args.output:
        Path(args.output).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output).write_text(text + "\n", "utf-8")
    else:
        print(text)
    for method, summary in result["methods"].items():
        print(f"{label} {method}: {summary['count']} estimates, MAE {summary['maeSeconds']} s, P90 {summary['p90Seconds']} s, bias {summary['biasSeconds']} s", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
