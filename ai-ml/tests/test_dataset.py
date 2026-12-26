"""Datasets of the simulator are read only when their checksums fit. Runs on the datasets that exist here."""

import json
import shutil

import pytest

from preprocessing.dataset import DATASETS, DatasetError, load

FOUND = sorted(path for path in DATASETS.glob("sim-*") if (path / "manifest.json").exists())


@pytest.mark.skipif(not FOUND, reason='No dataset yet. Run "npm run dataset"')
def test_reads_a_dataset_and_its_split_by_whole_days():
    manifest, tables = load(FOUND[0])
    trips, gps = tables["trips"], tables["gps"]
    assert len(trips) == manifest["counts"]["trips"]
    assert len(gps) == manifest["counts"]["gpsRows"]
    assert set(trips["part"]) == {"train", "validation", "test"}
    # A day belongs to one part only.
    assert trips.groupby("date")["part"].nunique().max() == 1
    assert gps["part"].notna().all()
    # Positions of a trip are 10 seconds apart.
    first = gps[gps["trip_id"] == trips["trip_id"].iloc[0]]
    gaps = first["recorded_at"].map(lambda value: value[:23]).pipe(lambda column: column.astype("datetime64[ms]").diff().dropna())
    assert set(gaps.dt.total_seconds()) == {10.0}


@pytest.mark.skipif(not FOUND, reason='No dataset yet. Run "npm run dataset"')
def test_refuses_a_changed_file(tmp_path):
    copy = tmp_path / "copy"
    shutil.copytree(FOUND[0], copy)
    with (copy / "trips.csv").open("a", encoding="utf-8") as handle:
        handle.write("changed\n")
    with pytest.raises(DatasetError, match="checksum"):
        load(copy)
    manifest = json.loads((copy / "manifest.json").read_text("utf-8"))
    manifest["simulated"] = False
    (copy / "manifest.json").write_text(json.dumps(manifest), "utf-8")
    with pytest.raises(DatasetError, match="simulated"):
        load(copy)
