"""
ETA models (Phase 9) on disk: ai-ml/artifacts/<version>/ with model.txt, history.json and metadata.json, written
by training/train_eta.py. A model is loaded only if its files match the checksums in its metadata. Which model is
used live is decided by Node.js (an administrator activates it); this module only lists, loads and predicts.
"""

import hashlib
import json
import math
import threading
from pathlib import Path

import lightgbm as lgb
import numpy as np

from prediction.eta_features import FEATURES, rows

ARTIFACTS = Path(__file__).resolve().parents[1] / "artifacts"


class ModelError(Exception):
    pass


def _sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def available(root=None):
    """Metadata of every model on disk that this code can serve, newest first. Experiments trained on other
    features (for example eta-lgbm-weather 1.0.0, which needs the rain level) stay on disk but are not offered."""
    found = []
    for meta in sorted(Path(root or ARTIFACTS).glob("*/metadata.json")):
        try:
            data = json.loads(meta.read_text("utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if data.get("features") == FEATURES:
            found.append(data)
    return sorted(found, key=lambda m: m.get("trainedAt", ""), reverse=True)


class Loaded:
    def __init__(self, folder):
        meta = json.loads((folder / "metadata.json").read_text("utf-8"))
        if _sha256(folder / "model.txt") != meta["modelSha256"] or _sha256(folder / "history.json") != meta["historySha256"]:
            raise ModelError(f"The files of {meta['version']} do not match their checksums")
        if meta["features"] != FEATURES:
            raise ModelError(f"{meta['version']} was trained on other features than this code computes")
        self.meta = meta
        self.booster = lgb.Booster(model_file=str(folder / "model.txt"))
        self.history = json.loads((folder / "history.json").read_text("utf-8"))

    def predict(self, situation):
        baseline, feature_rows = rows(situation, self.history)
        arrivals = list(baseline["arrivals"])
        if feature_rows:
            matrix = np.array([[f[name] for name in FEATURES] for _, f in feature_rows], dtype=float)
            correction = self.booster.predict(matrix)
            now = situation["positionTime"]
            for (index, features), extra in zip(feature_rows, correction):
                seconds = max(0.0, features["baseline_seconds"] + float(extra))
                arrivals[index] = math.floor(now + seconds + 0.5)
        return {"baseline": baseline["arrivals"], "arrivals": arrivals}


_cache: dict[str, Loaded] = {}
_lock = threading.Lock()


def load(version, root=None):
    with _lock:
        if version not in _cache:
            folder = Path(root or ARTIFACTS) / version.replace(" ", "-")
            if not (folder / "metadata.json").exists():
                raise ModelError(f"There is no model {version}")
            _cache[version] = Loaded(folder)
        return _cache[version]


def loaded_versions():
    return sorted(_cache)


def forget():
    """Empties the cache of loaded models (tests, or after new files)."""
    with _lock:
        _cache.clear()
