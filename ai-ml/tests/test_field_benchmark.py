"""Field ETA benchmark (D11), on hand-made records whose answers are worked out by hand."""

import json

import pytest

from evaluation.field_benchmark import benchmark, lead_band, merge_observer_arrivals, paired_comparison, read_records, summarise

START = "2026-12-26T01:30:00+00:00"


def at(offset_seconds: float, day: str = "2026-12-26") -> str:
    from datetime import datetime, timedelta

    base = datetime.fromisoformat(START.replace("2026-12-26", day))
    return (base + timedelta(seconds=offset_seconds)).isoformat()


def observation(trip, stop_index, arrival, day="2026-12-26", label="synthetic", **extra):
    return {
        "schema": "zoop-eta-observation", "version": 1, "label": label, "trip": trip, "route": "route_a",
        "stopIndex": stop_index, "stop": f"stop_{stop_index}", "serviceDate": day, "timeBand": "morning_peak",
        "actualArrival": at(arrival, day), "actualSource": "gps", **extra,
    }


def prediction(trip, stop_index, position, predicted, method="baseline", day="2026-12-26", label="synthetic", made=None):
    return {
        "schema": "zoop-eta-prediction", "version": 1, "label": label, "trip": trip, "stopIndex": stop_index,
        "method": method, "methodVersion": "v1", "madeAt": at(position if made is None else made, day),
        "positionTime": at(position, day), "predictedArrival": at(predicted, day), "source": "live",
    }


def test_known_errors():
    # Errors -60, 0, 30, 90, 120 s: absolute 0, 30, 60, 90, 120.
    summary = summarise([-60, 0, 30, 90, 120])
    assert summary == {
        "count": 5, "maeSeconds": 60.0, "medianAbsoluteErrorSeconds": 60.0,
        "p90Seconds": 108.0, "p95Seconds": 114.0, "biasSeconds": 36.0, "rmseSeconds": 73.5,
    }
    assert summarise([]) is None


def test_pairs_estimates_with_arrivals_and_leaves_out_late_ones_and_training_days():
    observations = [observation("t1", 0, 600), observation("t2", 0, 600, day="2026-12-27")]
    predictions = [
        prediction("t1", 0, 0, 660),  # +60 s, made 10 minutes before
        prediction("t1", 0, 300, 570),  # -30 s, 5 minutes before
        prediction("t1", 0, 600, 600),  # at the arrival: not a prediction
        prediction("t2", 0, 0, 900, day="2026-12-27"),  # a training day
        prediction("t9", 0, 0, 10),  # no observation
    ]
    result = benchmark(observations, predictions, "synthetic", training_days=frozenset({"2026-12-27"}))
    assert result["methods"]["baseline"]["count"] == 2
    assert result["methods"]["baseline"]["biasSeconds"] == 15.0
    assert result["leftOutForTraining"] == 1
    assert result["leftOut"] == {"unpaired": 1, "afterArrival": 1, "missingTime": 0, "unknownMethod": 0, "leftOutForTraining": 1}
    assert result["estimates"] == 5
    assert result["byLookAhead"] == {
        "10-15 min": {"baseline": summarise([60])},
        "5-10 min": {"baseline": summarise([-30])},
    }
    assert result["evidence"] == "synthetic: not field evidence"


def test_an_estimate_made_after_the_arrival_is_left_out_even_from_an_earlier_position():
    # Release review finding 6: position 10:10, arrival 10:20, estimate made 10:25. It is not a prediction.
    observations = [observation("t1", 1, 1200)]
    predictions = [
        prediction("t1", 1, 600, 1260, made=1500),  # made after the arrival
        prediction("t1", 1, 600, 1260, made=1200),  # made exactly at the arrival
        prediction("t1", 1, 600, 1230, made=900),  # made 5 minutes before, from a position 10 minutes before
        {**prediction("t1", 1, 600, 1230), "madeAt": None},  # time made not recorded
        prediction("t1", 1, 600, 1230, method="unknown"),  # method per stop not known
    ]
    result = benchmark(observations, predictions, "synthetic")
    assert result["methods"] == {"baseline": summarise([30])}
    assert result["leftOut"] == {"unpaired": 0, "afterArrival": 2, "missingTime": 1, "unknownMethod": 1, "leftOutForTraining": 0}
    # The look-ahead runs from when the estimate was made, not from the position it used.
    assert result["byLookAhead"] == {"5-10 min": {"baseline": summarise([30])}}


def test_paired_comparison_on_identical_positions_with_a_day_bootstrap():
    rows = []
    for day_index, day in enumerate(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]):
        for position in (0, 60, 120):
            common = {"trip": f"t{day_index}", "stopIndex": 1, "position": position, "serviceDate": day}
            rows.append({**common, "method": "baseline", "error": 100})
            rows.append({**common, "method": "model", "error": -90})
    rows.append({"trip": "t9", "stopIndex": 1, "position": 5, "serviceDate": "2026-12-25", "method": "baseline", "error": 999})
    result = paired_comparison(rows, "baseline", "model", samples=500)
    assert result["pairs"] == 12 and result["serviceDays"] == 4
    assert result["meanDifferenceSeconds"] == 10.0
    assert result["ci95Seconds"] == [10.0, 10.0]
    assert result["verdict"] == "model is better"
    one_day = paired_comparison([row for row in rows if row["serviceDate"] == "2026-12-21"], "baseline", "model")
    assert one_day["ci95Seconds"] is None and one_day["verdict"] == "needs at least 2 service days"
    assert paired_comparison(rows, "baseline", "other") is None


def test_refuses_mixed_or_unlabelled_records_and_keeps_the_label():
    lines = [json.dumps(observation("t1", 0, 600)), json.dumps(prediction("t1", 0, 0, 660, label="field"))]
    with pytest.raises(ValueError, match="never mixed"):
        read_records(lines)
    with pytest.raises(ValueError, match="no label"):
        read_records([json.dumps({**observation("t1", 0, 600), "label": None})])
    trace_line = json.dumps({"format": "zoop-gps-trace", "version": 1})
    observations, predictions, label = read_records([trace_line, lines[0]])
    assert (len(observations), len(predictions), label) == (1, 0, "synthetic")


def test_observer_arrivals_replace_detected_ones_and_measure_detection():
    observations = [observation("t1", 0, 600), observation("t1", 1, 1200)]
    merged = merge_observer_arrivals(observations, [{"trip": "t1", "stopIndex": "0", "observedArrival": at(580)}])
    assert merged[0]["actualSource"] == "observer" and merged[0]["detectedArrival"] == at(600)
    assert merged[1] == observations[1]
    result = benchmark(merged, [prediction("t1", 0, 0, 600)], "synthetic")
    assert result["methods"]["baseline"]["biasSeconds"] == 20.0
    assert result["arrivalDetectionAgainstObserver"]["biasSeconds"] == 20.0


def test_look_ahead_bands():
    assert [lead_band(value) for value in (0, 4.9, 5, 14.9, 29.9, 30, 90)] == [
        "0-5 min", "0-5 min", "5-10 min", "10-15 min", "15-30 min", "over 30 min", "over 30 min",
    ]
