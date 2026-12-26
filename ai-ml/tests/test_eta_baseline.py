"""The Python baseline must give the same values as the hand-worked cases that Node.js is checked against."""

import json
from pathlib import Path

import pytest

from prediction.eta_baseline import BASELINE, estimate

VECTORS = json.loads((Path(__file__).resolve().parents[2] / "shared" / "eta-baseline-vectors.json").read_text("utf-8"))


def test_vectors_belong_to_this_baseline():
    assert VECTORS["baselineVersion"] == BASELINE["version"]


@pytest.mark.parametrize("case", VECTORS["cases"], ids=[case["name"] for case in VECTORS["cases"]])
def test_matches_the_shared_values(case):
    result = estimate(case["input"])
    tolerance = VECTORS["tolerance"]
    for got, wanted in zip(result["arrivals"], case["expected"]["arrivals"], strict=True):
        assert (got is None) == (wanted is None)
        if wanted is not None:
            assert abs(got - wanted) <= tolerance
    assert abs(result["end"] - case["expected"]["end"]) <= tolerance
