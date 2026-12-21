import threading

from training import retraining


def test_repeated_training_requests_share_the_running_candidate(monkeypatch, tmp_path):
    (tmp_path / "manifest.json").write_text("{}", "utf-8")
    monkeypatch.setattr(retraining, "DATASET", tmp_path)
    monkeypatch.setattr(retraining, "_status", {"state": "idle", "version": None})
    jobs = []
    monkeypatch.setattr(threading.Thread, "start", lambda thread: jobs.append(thread))
    first = retraining.start()
    assert first == retraining.start() == retraining.status()
    assert first["state"] == "running"
    assert len(jobs) == 1


def test_failed_preparation_leaves_previous_models_available(monkeypatch, tmp_path):
    artifacts = tmp_path / "artifacts"
    artifacts.mkdir()
    original = artifacts / "old-model"
    original.mkdir()
    monkeypatch.setattr(retraining, "ROOT", tmp_path)
    monkeypatch.setattr(retraining, "_status", {"state": "running", "version": "candidate"})

    def unreadable(_dataset):
        raise ValueError("Invalid dataset")

    monkeypatch.setattr(retraining, "build", unreadable)
    retraining._run("candidate")
    assert retraining.status()["state"] == "failed"
    assert list(artifacts.iterdir()) == [original]
