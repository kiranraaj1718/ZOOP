"""
The weather experiment, as registered in ai-ml/evaluation/eta-method-weather.json (committed before this file ran):
the rows of eta-lgbm 1.0.0 plus rain_level, trained and tested exactly as eta-lgbm 1.0.0. The test days are used
once. eta-lgbm 1.0.0 and its files are only read.

    python -m training.train_eta_weather <rows.csv> <dataset folder> <artifacts folder> <results.json>
"""

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from prediction.eta_features import FEATURES
from training.train_eta import BASE, BUCKETS, GRID, day_resampling, measures, sha256

VERSION = "eta-lgbm-weather 1.0.0"
RAIN_LEVEL = {"clear": 0, "rain": 1, "heavy_rain": 2}
WEATHER_FEATURES = [*FEATURES, "rain_level"]


def with_weather(rows, dataset):
    """Adds the trip's weather of the day: the weather at the position's time, constant over a simulated day."""
    trips = pd.read_csv(dataset / "trips.csv", usecols=["trip_id", "weather"])
    unknown = set(trips["weather"]) - set(RAIN_LEVEL)
    if unknown:
        raise SystemExit(f"Unknown weather values {unknown}")
    joined = rows.merge(trips.assign(rain_level=trips["weather"].map(RAIN_LEVEL))[["trip_id", "rain_level"]], on="trip_id", how="left")
    if joined["rain_level"].isna().any():
        raise SystemExit("Some rows have no weather")
    return joined


def main():
    rows_file, dataset, artifacts, results = map(Path, sys.argv[1:5])
    started = time.perf_counter()
    rows = with_weather(pd.read_csv(rows_file), dataset)
    rows["residual"] = rows["actual_seconds"] - rows["baseline_seconds"]
    train, valid, test = (rows[rows["split"] == name] for name in ("train", "validation", "test"))
    dtrain = lgb.Dataset(train[WEATHER_FEATURES], train["residual"], free_raw_data=False)
    dvalid = lgb.Dataset(valid[WEATHER_FEATURES], valid["residual"], reference=dtrain, free_raw_data=False)

    tuning, best = [], None
    for grid in GRID:
        params = {**BASE, **grid, "metric": "l1"}
        model = lgb.train(params, dtrain, num_boost_round=3000, valid_sets=[dvalid], callbacks=[lgb.early_stopping(100, verbose=False)])
        predicted = valid["baseline_seconds"] + model.predict(valid[WEATHER_FEATURES], num_iteration=model.best_iteration)
        score = measures(valid.assign(predicted=np.maximum(predicted, 0)), "predicted")["maeSeconds"]
        tuning.append({**grid, "bestIteration": model.best_iteration, "validationMaeSeconds": score})
        if best is None or score < best[0]:
            best = (score, grid, model)
    _, grid, model = best

    # The test days, once.
    test = test.copy()
    test["predicted_seconds"] = np.maximum(test["baseline_seconds"] + model.predict(test[WEATHER_FEATURES], num_iteration=model.best_iteration), 0)
    baseline = measures(test, "baseline_seconds")
    learned = measures(test, "predicted_seconds")
    previous = json.loads((artifacts / "eta-lgbm-1.0.0" / "metadata.json").read_text("utf-8"))["test"]
    buckets = []
    for label, low, high in BUCKETS:
        part = test[(test["actual_seconds"] >= low) & (test["actual_seconds"] < high)]
        buckets.append({"remaining": label, "rows": len(part), "baseline": measures(part, "baseline_seconds"), "model": measures(part, "predicted_seconds")})
    test_trips = test.drop_duplicates("trip_id")
    weather_of_test = {name: int((test_trips["rain_level"] == level).sum()) for name, level in RAIN_LEVEL.items()}

    folder = artifacts / VERSION.replace(" ", "-")
    folder.mkdir(parents=True, exist_ok=True)
    model.save_model(str(folder / "model.txt"), num_iteration=model.best_iteration)
    metadata = {
        "version": VERSION,
        "method": "ai-ml/evaluation/eta-method-weather.json",
        "simulated": True,
        "notice": "Trained and tested on simulated trips whose speed depends on simulated weather. Says nothing reliable about real roads or real weather.",
        "trainedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "modelSha256": sha256(folder / "model.txt"),
        "rowsSha256": sha256(rows_file),
        "features": WEATHER_FEATURES,
        "parameters": {**BASE, **grid, "bestIteration": model.best_iteration},
        "rows": {name: int((rows["split"] == name).sum()) for name in ("train", "validation", "test")},
        "testTripsByWeather": weather_of_test,
        "tuning": tuning,
        "test": {
            "baseline": baseline,
            "model": learned,
            "previousModel": {"version": "eta-lgbm 1.0.0", **previous["model"]},
            "improvementOverBaselinePercent": round((baseline["maeSeconds"] - learned["maeSeconds"]) / baseline["maeSeconds"] * 100, 1),
            "improvementOverPreviousPercent": round((previous["model"]["maeSeconds"] - learned["maeSeconds"]) / previous["model"]["maeSeconds"] * 100, 1),
            "byRemaining": buckets,
            "uncertaintyAgainstBaseline": day_resampling(test, np.random.default_rng(42)),
            "criterion": "MAE (trips weighted equally) lower than eta-lgbm 1.0.0's on the same held-out test days",
            "met": learned["maeSeconds"] < previous["model"]["maeSeconds"],
        },
        "featureImportanceGain": dict(zip(WEATHER_FEATURES, model.feature_importance("gain").round(1).tolist())),
        "seconds": round(time.perf_counter() - started, 1),
    }
    (folder / "metadata.json").write_text(json.dumps(metadata, indent=1), "utf-8")
    results.parent.mkdir(parents=True, exist_ok=True)
    results.write_text(json.dumps(metadata, indent=1), "utf-8")
    print(json.dumps({k: metadata[k] for k in ("version", "testTripsByWeather")} | {"test": {k: metadata["test"][k] for k in ("baseline", "model", "previousModel", "improvementOverPreviousPercent", "met", "uncertaintyAgainstBaseline")}}))


if __name__ == "__main__":
    main()
