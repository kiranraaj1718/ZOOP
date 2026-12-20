"""Features of the ETA model (Phase 9), one row per upcoming point, from what is known at the position's time.

The same function serves training (rows built from a simulated dataset) and the live service (a situation sent
by Node.js during a trip), so the model sees the same features in both. Nothing here looks into the future.

A situation:

    direction           "morning" or "evening"
    bufferPercent       of the route version (the baseline's factor comes from it)
    positionTime        seconds on a common clock (epoch seconds)
    localSeconds        seconds since local midnight at positionTime; dayOfWeek 0 (Sunday) to 6
    points              [{code, segmentMeters, segmentSeconds, dwellSeconds, state, arrivedAt, plannedArrival, students}]
    next                index of the point the bus drives to, or stands at ("arrived")
    remainingMeters     road still ahead to "next" along the route's shape
    progressMeters      road already driven along the shape; recent: [[time, progressMeters], ...] of the last minutes
    positionAgeSeconds, accuracy
    startedAt, plannedStart   of the trip
"""

import math

from prediction.eta_baseline import estimate

FEATURES = [
    "baseline_seconds",
    "remaining_meters",
    "remaining_osrm_seconds",
    "points_between",
    "dwell_between",
    "students_between",
    "at_point",
    "lateness_seconds",
    "last_delay_seconds",
    "recent_speed_mps",
    "recent_speed_ratio",
    "history_ratio",
    "local_hour",
    "day_of_week",
    "evening",
    "position_age_seconds",
    "accuracy_m",
    "elapsed_seconds",
    "start_delay_seconds",
    "share_done",
]

PASSED = {"skipped", "passed", "departed"}


def _recent_speed(situation):
    recent = situation.get("recent") or []
    if len(recent) < 2:
        return math.nan
    (t0, m0), (t1, m1) = recent[0], recent[-1]
    return (m1 - m0) / (t1 - t0) if t1 > t0 else math.nan


def rows(situation, history=None):
    """
    Baseline arrivals and one feature row per upcoming point. Returns (baseline, [(index, features)]).
    history: {"pairs": {"FROM>TO": ratio}, "global": ratio} from training days only; None means unknown.
    """
    points = situation["points"]
    nxt = situation["next"]
    now = situation["positionTime"]
    baseline = estimate(
        {
            "points": points,
            "next": nxt,
            "positionTime": now,
            "remainingMeters": situation.get("remainingMeters"),
            "bufferPercent": situation.get("bufferPercent", 25),
        }
    )
    arrivals = baseline["arrivals"]
    current = points[nxt]
    at_point = current["state"] == "arrived"
    remaining_first = 0.0 if at_point else max(0.0, situation.get("remainingMeters") or 0.0)
    first_share = remaining_first / current["segmentMeters"] if current["segmentMeters"] > 0 else 0.0
    remaining_first_osrm = current["segmentSeconds"] * first_share
    speed = _recent_speed(situation)
    segment_speed = current["segmentMeters"] / current["segmentSeconds"] if current["segmentSeconds"] > 0 else math.nan
    lateness = (arrivals[nxt] - current["plannedArrival"]) if current.get("plannedArrival") is not None else math.nan
    last_delay = math.nan
    for point in reversed(points[:nxt]):
        if point.get("arrivedAt") is not None and point.get("plannedArrival") is not None:
            last_delay = point["arrivedAt"] - point["plannedArrival"]
            break
    total_meters = sum(p["segmentMeters"] for p in points)
    pairs = (history or {}).get("pairs", {})
    global_ratio = (history or {}).get("global", math.nan)
    common = {
        "at_point": 1.0 if at_point else 0.0,
        "lateness_seconds": lateness,
        "last_delay_seconds": last_delay,
        "recent_speed_mps": speed,
        "recent_speed_ratio": speed / segment_speed if segment_speed and not math.isnan(speed) else math.nan,
        "local_hour": situation["localSeconds"] / 3600,
        "day_of_week": float(situation["dayOfWeek"]),
        "evening": 1.0 if situation["direction"] == "evening" else 0.0,
        "position_age_seconds": float(situation.get("positionAgeSeconds") or 0),
        "accuracy_m": float(situation.get("accuracy") or math.nan),
        "elapsed_seconds": now - situation["startedAt"] if situation.get("startedAt") is not None else math.nan,
        "start_delay_seconds": (situation["startedAt"] - situation["plannedStart"])
        if situation.get("startedAt") is not None and situation.get("plannedStart") is not None
        else math.nan,
        "share_done": (situation.get("progressMeters") or 0) / total_meters if total_meters > 0 else math.nan,
    }
    out = []
    meters, osrm, dwell, students, between = remaining_first, remaining_first_osrm, 0.0, 0.0, 0
    weighted, weight = 0.0, 0.0
    for index in range(nxt, len(points)):
        point = points[index]
        if index > nxt:
            meters += point["segmentMeters"]
            osrm += point["segmentSeconds"]
        key = f"{points[index - 1]['code']}>{point['code']}" if index > 0 else None
        ratio = pairs.get(key, global_ratio) if key else global_ratio
        seconds = point["segmentSeconds"] if index > nxt else remaining_first_osrm
        if seconds > 0 and ratio == ratio:  # not NaN
            weighted += ratio * seconds
            weight += seconds
        # A point the bus stands at is already reached: nothing to predict for it.
        if arrivals[index] is not None and point["state"] not in PASSED and not (index == nxt and at_point):
            out.append(
                (
                    index,
                    {
                        **common,
                        "baseline_seconds": arrivals[index] - now,
                        "remaining_meters": meters,
                        "remaining_osrm_seconds": osrm,
                        "points_between": float(between),
                        "dwell_between": dwell,
                        "students_between": students,
                        "history_ratio": weighted / weight if weight > 0 else global_ratio,
                    },
                )
            )
        if index > nxt or not at_point:
            if point["state"] not in PASSED:
                between += 1
                dwell += point["dwellSeconds"]
                students += point.get("students") or 0
    return baseline, out
