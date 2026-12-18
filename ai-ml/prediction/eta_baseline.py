"""The shared ETA baseline, the same formula as backend/src/services/etaBaseline.js (decision M2).

Distances are metres and times seconds on a common clock. The input holds only what is known at the time of
the position, so the baseline can be used to judge a model without looking into the future.
"""

import json
import math
from pathlib import Path

BASELINE = json.loads((Path(__file__).resolve().parents[2] / "shared" / "eta-baseline.json").read_text("utf-8"))
MINIMUM_SPEED = BASELINE["minimumSpeedMps"]
PASSED = {"skipped", "passed", "departed"}


def round_second(value):
    """Nearest whole second, halves upwards, as in JavaScript."""
    return math.floor(value + 0.5)


def factor_of(data):
    if data.get("factor") is not None:
        return data["factor"]
    return 1 / (1 + data["bufferPercent"] / 100)


def drive_seconds(meters, osrm_seconds, factor):
    if not meters or meters <= 0:
        return 0.0
    if not osrm_seconds or osrm_seconds <= 0:
        return meters / MINIMUM_SPEED
    speed = max(MINIMUM_SPEED, (meters / osrm_seconds) * factor)
    return meters / speed


def estimate(data):
    """Estimated arrival at every point from "next" on; earlier and skipped points get None."""
    factor = factor_of(data)
    points, upcoming, position_time = data["points"], data["next"], data["positionTime"]
    arrivals = [None] * len(points)
    current = points[upcoming]
    if current["state"] == "arrived":
        arrivals[upcoming] = current["arrivedAt"]
        clock = max(position_time, current["arrivedAt"] + current["dwellSeconds"])
    else:
        remaining = max(0, data.get("remainingMeters") or 0)
        osrm_seconds = data.get("remainingSeconds")
        if osrm_seconds is None:
            osrm_seconds = (
                remaining * current["segmentSeconds"] / current["segmentMeters"] if current["segmentMeters"] > 0 else 0
            )
        arrival = position_time + drive_seconds(remaining, osrm_seconds, factor)
        arrivals[upcoming] = arrival
        clock = arrival + current["dwellSeconds"]
    for index in range(upcoming + 1, len(points)):
        point = points[index]
        clock += drive_seconds(point["segmentMeters"], point["segmentSeconds"], factor)
        if point["state"] in PASSED:
            continue
        arrivals[index] = clock
        clock += point["dwellSeconds"]
    return {
        "arrivals": [None if value is None else round_second(value) for value in arrivals],
        "end": round_second(clock),
    }
