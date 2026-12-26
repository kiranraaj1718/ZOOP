"""
Trains and evaluates the ETA model (Phase 9) as registered in ai-ml/evaluation/eta-method.json, which is written
and committed before the first training run.

- LightGBM learns the correction to the shared baseline (actual minus baseline seconds to a point).
- Tuning uses the validation days only (a small fixed grid, early stopping on validation MAE).
- The test days are used once, for the chosen model; their result is reported whatever it is.
- MAE and RMSE for model and baseline, each test trip weighted equally (and pooled over rows for information),
  by time remaining, and a 95 % range of the MAE difference from resampling whole test days.

    python -m training.train_eta <rows.csv> <dataset folder> <artifacts folder> <results.json>
"""

import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from prediction.eta_features import FEATURES

VERSION = "eta-lgbm 1.0.0"
GRID = [
    {"num_leaves": 15, "min_data_in_leaf": 100},
    {"num_leaves": 15, "min_data_in_leaf": 500},
    {"num_leaves": 63, "min_data_in_leaf": 100},
    {"num_leaves": 63, "min_data_in_leaf": 500},
]
BASE = {
    "objective": "l1",
    "learning_rate": 0.05,
    "feature_fraction": 0.8,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "seed": 42,
    "deterministic": True,
    "force_row_wise": True,
    "num_threads": 4,
    "verbose": -1,
}
BUCKETS = [("0-5 min", 0, 300), ("5-15 min", 300, 900), ("over 15 min", 900, np.inf)]
RESAMPLES = 2000


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def measures(frame, column):
    """MAE and RMSE: each trip weighted equally (the registered measure), and pooled over all rows."""
    error = frame[column] - frame["actual_seconds"]
    per_trip = error.abs().groupby(frame["trip_id"]).mean()
    per_trip_sq = (error**2).groupby(frame["trip_id"]).mean()
    return {
        "maeSeconds": round(float(per_trip.mean()), 1),
        "rmseSeconds": round(float(np.sqrt(per_trip_sq.mean())), 1),
        "pooledMaeSeconds": round(float(error.abs().mean()), 1),
        "pooledRmseSeconds": round(float(np.sqrt((error**2).mean())), 1),
        "biasSeconds": round(float(error.mean()), 1),
    }


def day_resampling(frame, rng):
    """95 % range of (baseline MAE - model MAE) from resampling whole test days, trips weighted equally."""
    per_trip = frame.assign(
        b=(frame["baseline_seconds"] - frame["actual_seconds"]).abs(),
        m=(frame["predicted_seconds"] - frame["actual_seconds"]).abs(),
    ).groupby(["date", "trip_id"])[["b", "m"]].mean()
    days = per_trip.index.get_level_values("date").unique().to_numpy()
    by_day = {day: per_trip.loc[day] for day in days}
    differences = []
    for _ in range(RESAMPLES):
        chosen = pd.concat([by_day[d] for d in rng.choice(days, size=len(days), replace=True)])
        differences.append(chosen["b"].mean() - chosen["m"].mean())
    low, high = np.percentile(differences, [2.5, 97.5])
    return {"days": len(days), "resamples": RESAMPLES, "differenceSeconds95": [round(float(low), 1), round(float(high), 1)]}


def train(rows_file, dataset, artifacts, results, version=VERSION):
    started = time.perf_counter()
    rows = pd.read_csv(rows_file)
    rows["residual"] = rows["actual_seconds"] - rows["baseline_seconds"]
    train, valid, test = (rows[rows["split"] == name] for name in ("train", "validation", "test"))
    dtrain = lgb.Dataset(train[FEATURES], train["residual"], free_raw_data=False)
    dvalid = lgb.Dataset(valid[FEATURES], valid["residual"], reference=dtrain, free_raw_data=False)

    tuning = []
    best = None
    for grid in GRID:
        params = {**BASE, **grid, "metric": "l1"}
        model = lgb.train(
            params, dtrain, num_boost_round=3000, valid_sets=[dvalid], callbacks=[lgb.early_stopping(100, verbose=False)]
        )
        predicted = valid["baseline_seconds"] + model.predict(valid[FEATURES], num_iteration=model.best_iteration)
        score = measures(valid.assign(predicted=np.maximum(predicted, 0)), "predicted")["maeSeconds"]
        tuning.append({**grid, "bestIteration": model.best_iteration, "validationMaeSeconds": score})
        if best is None or score < best[0]:
            best = (score, grid, model)
    _, grid, model = best

    # The test days, once.
    test = test.copy()
    test["predicted_seconds"] = np.maximum(
        test["baseline_seconds"] + model.predict(test[FEATURES], num_iteration=model.best_iteration), 0
    )
    baseline = measures(test, "baseline_seconds")
    learned = measures(test, "predicted_seconds")
    buckets = []
    for label, low, high in BUCKETS:
        part = test[(test["actual_seconds"] >= low) & (test["actual_seconds"] < high)]
        buckets.append({"remaining": label, "rows": len(part), "baseline": measures(part, "baseline_seconds"), "model": measures(part, "predicted_seconds")})
    improvement = (baseline["maeSeconds"] - learned["maeSeconds"]) / baseline["maeSeconds"]

    manifest = json.loads((dataset / "manifest.json").read_text("utf-8"))
    dataset_hash = hashlib.sha256("".join(sorted(manifest["files"].values())).encode()).hexdigest()[:16]
    folder = artifacts / version.replace(" ", "-")
    folder.mkdir(parents=True, exist_ok=True)
    model.save_model(str(folder / "model.txt"), num_iteration=model.best_iteration)
    history_source = rows_file.parent / "history.json"
    (folder / "history.json").write_text(history_source.read_text("utf-8"), "utf-8")
    importance = dict(zip(FEATURES, model.feature_importance("gain").round(1).tolist()))
    metadata = {
        "version": version,
        "simulated": True,
        "notice": "Trained and tested on simulated trips only. Says nothing reliable about real roads.",
        "trainedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "modelSha256": sha256(folder / "model.txt"),
        "historySha256": sha256(folder / "history.json"),
        "dataset": {"name": dataset.name, "hash": dataset_hash, "split": manifest["split"], "routeSet": manifest["settings"].get("routeSet", "demo"), "cities": manifest["settings"]["cities"]},
        "features": FEATURES,
        "parameters": {**BASE, **grid, "bestIteration": model.best_iteration},
        "target": "actual seconds to the point minus the shared baseline (1.0.0); prediction = baseline + correction, at least 0",
        "rows": {name: int((rows["split"] == name).sum()) for name in ("train", "validation", "test")},
        "trips": {name: int(rows.loc[rows["split"] == name, "trip_id"].nunique()) for name in ("train", "validation", "test")},
        "tuning": tuning,
        "test": {
            "baseline": baseline,
            "model": learned,
            "improvementPercent": round(improvement * 100, 1),
            "byRemaining": buckets,
            "uncertainty": day_resampling(test, np.random.default_rng(42)),
            "criterion": "Model MAE (trips weighted equally) lower than the baseline's on the held-out test days",
            "met": learned["maeSeconds"] < baseline["maeSeconds"],
        },
        "featureImportanceGain": importance,
        "seconds": round(time.perf_counter() - started, 1),
    }
    (folder / "metadata.json").write_text(json.dumps(metadata, indent=1), "utf-8")
    results.parent.mkdir(parents=True, exist_ok=True)
    results.write_text(json.dumps(metadata, indent=1), "utf-8")
    print(json.dumps({"version": version, "baseline": baseline, "model": learned, "improvementPercent": metadata["test"]["improvementPercent"], "met": metadata["test"]["met"], "uncertainty": metadata["test"]["uncertainty"]}))


if __name__ == "__main__":
    train(*map(Path, sys.argv[1:5]))
