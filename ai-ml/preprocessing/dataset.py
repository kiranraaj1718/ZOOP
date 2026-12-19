"""Reads a simulated dataset written by the simulator (backend/src/simulation/dataset.js).

Every file is checked against the checksum in the manifest first, so a model is never trained on data that was
changed after it was made.
"""

import hashlib
import json
from pathlib import Path

import pandas as pd

DATASETS = Path(__file__).resolve().parents[1] / "datasets"
FILES = {"trips": "trips.csv", "stops": "stop_events.csv", "gps": "gps.csv"}


class DatasetError(Exception):
    pass


def checksum(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def load(folder):
    """The manifest and the three tables, with the day split as a column of each."""
    folder = Path(folder)
    manifest = json.loads((folder / "manifest.json").read_text("utf-8"))
    if manifest.get("simulated") is not True:
        raise DatasetError("Only simulated datasets are expected here")
    for name, file in FILES.items():
        if checksum(folder / file) != manifest["files"][file]:
            raise DatasetError(f"{file} does not match its checksum. It was changed after it was made")
    tables = {name: pd.read_csv(folder / file, keep_default_na=True) for name, file in FILES.items()}
    part = {day: name for name, days in manifest["split"].items() for day in days}
    tables["trips"]["part"] = tables["trips"]["date"].map(part)
    for name in ("stops", "gps"):
        tables[name] = tables[name].merge(tables["trips"][["trip_id", "part"]], on="trip_id", how="left")
    return manifest, tables
