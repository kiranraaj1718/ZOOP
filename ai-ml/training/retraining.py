"""One candidate at a time on the registered simulated dataset, using the single AI service process."""
import json
import logging
import tempfile
import threading
import uuid
from pathlib import Path

from training.build_rows import build
from training.train_eta import train

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "datasets/sim-coimbatore-s42-2026-10-05-28d-mixed-optimised"
LOCK = threading.Lock()
_status = {"state": "idle", "version": None}


def status():
    with LOCK:
        return dict(_status)


def _run(version):
    try:
        artifacts = ROOT / "artifacts"
        with tempfile.TemporaryDirectory(dir=artifacts) as temp:
            stage = Path(temp)
            rows, history = build(DATASET)
            rows_file = stage / "rows.csv"
            rows.to_csv(rows_file, index=False)
            del rows
            (stage / "history.json").write_text(json.dumps(history), "utf-8")
            train(rows_file, DATASET, stage, stage / "results.json", version)
            folder = version.replace(" ", "-")
            (stage / folder).rename(artifacts / folder)
        state = "completed"
    except Exception:
        logging.getLogger("ai").exception("ETA candidate training failed")
        state = "failed"
    with LOCK:
        _status["state"] = state


def start():
    with LOCK:
        if _status["state"] != "running":
            if not (DATASET / "manifest.json").is_file():
                raise FileNotFoundError("Registered Coimbatore dataset is missing")
            version = "eta-lgbm " + uuid.uuid4().hex
            _status.update(state="running", version=version)
            threading.Thread(target=_run, args=(version,), daemon=True).start()
        return dict(_status)
