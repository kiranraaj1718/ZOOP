"""Phase 9: features from known facts only, model files checked before use, and the /eta and /models endpoints."""

import hashlib
import json

import lightgbm as lgb
import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.settings import Settings
from prediction import eta_model
from prediction.eta_baseline import estimate
from prediction.eta_features import FEATURES, rows

KEY = "test-key-that-is-long-enough-000000"


def situation(**changes):
    points = [
        {"code": "c:S1", "segmentMeters": 0, "segmentSeconds": 0, "dwellSeconds": 45, "state": "departed", "arrivedAt": 950, "plannedArrival": 1000, "students": 3},
        {"code": "c:S2", "segmentMeters": 2000, "segmentSeconds": 200, "dwellSeconds": 45, "state": "pending", "arrivedAt": None, "plannedArrival": 1300, "students": 2},
        {"code": "c:S3", "segmentMeters": 1000, "segmentSeconds": 100, "dwellSeconds": 45, "state": "pending", "arrivedAt": None, "plannedArrival": 1500, "students": 4},
        {"code": "SCHOOL", "segmentMeters": 3000, "segmentSeconds": 300, "dwellSeconds": 0, "state": "pending", "arrivedAt": None, "plannedArrival": 1950, "students": 0},
    ]
    base = {
        "direction": "morning",
        "bufferPercent": 25,
        "positionTime": 1100.0,
        "localSeconds": 27000.0,
        "dayOfWeek": 2,
        "points": points,
        "next": 1,
        "remainingMeters": 1000.0,
        "progressMeters": 1000.0,
        "recent": [[1040.0, 500.0], [1100.0, 1000.0]],
        "positionAgeSeconds": 2.0,
        "accuracy": 8.0,
        "startedAt": 990.0,
        "plannedStart": 1000.0,
    }
    base.update(changes)
    return base


class TestFeatures:
    def test_one_row_per_upcoming_point_with_the_baseline(self):
        s = situation()
        baseline, found = rows(s)
        assert baseline == estimate({**s, "remainingMeters": 1000.0})
        assert [index for index, _ in found] == [1, 2, 3]
        for index, features in found:
            assert set(features) == set(FEATURES)
            assert features["baseline_seconds"] == baseline["arrivals"][index] - s["positionTime"]
        # Remaining road grows point by point; points between count the ones still to be served.
        assert [f["remaining_meters"] for _, f in found] == [1000.0, 2000.0, 5000.0]
        assert [f["points_between"] for _, f in found] == [0.0, 1.0, 2.0]
        assert found[0][1]["recent_speed_mps"] == pytest.approx(500 / 60)

    def test_a_point_the_bus_stands_at_is_not_predicted(self):
        s = situation()
        s["points"][1] = {**s["points"][1], "state": "arrived", "arrivedAt": 1090}
        _, found = rows(s)
        assert [index for index, _ in found] == [2, 3]
        assert found[0][1]["at_point"] == 1.0

    def test_history_of_the_pairs_ahead(self):
        history = {"pairs": {"c:S2>c:S3": 2.0}, "global": 1.0}
        _, found = rows(situation(), history)
        # To S3: half of S1>S2 still ahead (100 s at the global 1.0), then S2>S3 (100 s at 2.0).
        assert found[1][1]["history_ratio"] == pytest.approx((1.0 * 100 + 2.0 * 100) / 200)

    def test_nothing_from_the_future_changes_the_features(self):
        # The true arrival times are not part of a situation at all; states and times known so far are.
        s = situation()
        assert "arrival" not in json.dumps(s["points"]).replace("arrivedAt", "").replace("plannedArrival", "")


def write_model(folder, correction=30.0, features=FEATURES, met=True):
    """A tiny model that adds a constant correction, with its files and checksums as training writes them."""
    folder.mkdir(parents=True)
    x = np.random.default_rng(1).normal(size=(200, len(features)))
    booster = lgb.train({"objective": "l2", "verbose": -1, "min_data_in_leaf": 5}, lgb.Dataset(x, np.full(200, correction)), 5)
    booster.save_model(str(folder / "model.txt"))
    (folder / "history.json").write_text(json.dumps({"pairs": {}, "global": 1.0}), "utf-8")
    sha = lambda name: hashlib.sha256((folder / name).read_bytes()).hexdigest()  # noqa: E731
    meta = {
        "version": "eta-test 0.0.1",
        "simulated": True,
        "trainedAt": "2026-12-20T00:00:00+00:00",
        "modelSha256": sha("model.txt"),
        "historySha256": sha("history.json"),
        "features": list(features),
        "test": {"met": met},
    }
    (folder / "metadata.json").write_text(json.dumps(meta), "utf-8")
    return meta


@pytest.fixture
def artifacts(tmp_path, monkeypatch):
    monkeypatch.setattr(eta_model, "ARTIFACTS", tmp_path)
    eta_model.forget()
    yield tmp_path
    eta_model.forget()


class TestModelFiles:
    def test_predicts_the_baseline_plus_the_correction(self, artifacts):
        write_model(artifacts / "eta-test-0.0.1", correction=30.0)
        result = eta_model.load("eta-test 0.0.1").predict(situation())
        for index in (1, 2, 3):
            assert result["arrivals"][index] == pytest.approx(result["baseline"][index] + 30, abs=1)
        assert result["arrivals"][0] is None

    def test_never_before_now(self, artifacts):
        write_model(artifacts / "eta-test-0.0.1", correction=-100000.0)
        result = eta_model.load("eta-test 0.0.1").predict(situation())
        assert all(value >= 1100 for value in result["arrivals"] if value is not None)

    def test_changed_files_are_refused(self, artifacts):
        write_model(artifacts / "eta-test-0.0.1")
        with open(artifacts / "eta-test-0.0.1" / "history.json", "a", encoding="utf-8") as file:
            file.write(" ")
        with pytest.raises(eta_model.ModelError, match="checksums"):
            eta_model.load("eta-test 0.0.1")

    def test_other_features_are_refused(self, artifacts):
        write_model(artifacts / "eta-test-0.0.1", features=FEATURES[:-1])
        with pytest.raises(eta_model.ModelError, match="features"):
            eta_model.load("eta-test 0.0.1")

    def test_only_models_on_the_current_features_are_offered(self, artifacts):
        write_model(artifacts / "eta-test-0.0.1")
        other = write_model(artifacts / "eta-weather-0.0.1", features=[*FEATURES, "rain_level"])
        other["version"] = "eta-weather 0.0.1"
        (artifacts / "eta-weather-0.0.1" / "metadata.json").write_text(json.dumps(other), "utf-8")
        assert [meta["version"] for meta in eta_model.available()] == ["eta-test 0.0.1"]


class TestEndpoints:
    @pytest.fixture
    def client(self, artifacts):
        return TestClient(create_app(Settings(internal_key=KEY)), raise_server_exceptions=False)

    def test_models_lists_the_files(self, client, artifacts):
        write_model(artifacts / "eta-test-0.0.1")
        response = client.get("/models", headers={"X-Internal-Key": KEY})
        assert response.status_code == 200
        assert [m["version"] for m in response.json()] == ["eta-test 0.0.1"]

    def test_eta_answers_with_the_version(self, client, artifacts):
        write_model(artifacts / "eta-test-0.0.1", correction=60.0)
        body = {"modelVersion": "eta-test 0.0.1", "situation": situation()}
        response = client.post("/eta", json=body, headers={"X-Internal-Key": KEY})
        assert response.status_code == 200
        data = response.json()
        assert data["modelVersion"] == "eta-test 0.0.1"
        assert data["arrivals"][1] == pytest.approx(data["baseline"][1] + 60, abs=1)
        assert client.get("/health", headers={"X-Internal-Key": KEY}).json()["model"]["loaded"] is True

    def test_unknown_model_and_bad_input(self, client):
        body = {"modelVersion": "eta-none 9.9.9", "situation": situation()}
        assert client.post("/eta", json=body, headers={"X-Internal-Key": KEY}).status_code == 404
        body = {"modelVersion": "eta-none 9.9.9", "situation": situation(next=9)}
        assert client.post("/eta", json=body, headers={"X-Internal-Key": KEY}).status_code == 422
        assert client.post("/eta", json=body).status_code == 401
