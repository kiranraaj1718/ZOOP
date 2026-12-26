"""
Rows for the ETA model (Phase 9) from a simulated dataset: every 30 seconds of every trip, one row per upcoming
point, with the features of prediction/eta_features.py and the true arrival as target.

What a live system knows at the moment t, and nothing more:
- positions the phone reported and the backend received by t: positions lost, rejected jumps (the GPS checks),
  and positions still in the phone's offline queue or sent out of order are left out;
- the latest of them, projected on the road shape of the route (progress along it);
- which points were reached or left by t (the stop events up to t);
- the timetable of the route version.

Historical speeds (actual over road-network time of each pair of points) come from training days only; for a
training row its own day is left out, so a row never sees its own trip.

    python -m training.build_rows <dataset folder> <out.parquet-or-csv>
"""

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from prediction.eta_features import FEATURES, rows
from preprocessing.dataset import load

STEP_SECONDS = 30
NO_ESTIMATE_AFTER = 300  # shared baseline: no estimate from a position older than 5 minutes
TIME_ZONE_MINUTES = 330  # India
DWELL = {"school": 0, "stop": 45}
NOT_KNOWN_LIVE = ("jump", "sent_late", "out_of_order")
ROOT = Path(__file__).resolve().parents[2]


def seconds(value):
    if value is None or (isinstance(value, float) and math.isnan(value)) or value == "":
        return None
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()


class Shape:
    """A route's road shape in metres; projects a position to the distance along it near the last progress."""

    def __init__(self, coordinates, total_meters):
        c = np.asarray(coordinates, dtype=float)
        self.lat0 = math.radians(float(c[:, 1].mean()))
        self.xy = self._xy(c)
        d = np.hypot(*np.diff(self.xy, axis=0).T)
        self.cum = np.concatenate([[0.0], np.cumsum(d)])
        self.scale = total_meters / self.cum[-1] if self.cum[-1] > 0 else 1.0

    def _xy(self, lonlat):
        lonlat = np.atleast_2d(lonlat)
        return np.column_stack(
            [np.radians(lonlat[:, 0]) * 6_371_000 * math.cos(self.lat0), np.radians(lonlat[:, 1]) * 6_371_000]
        )

    def project(self, lon, lat, last=None):
        p = self._xy([[lon, lat]])[0]
        a, b = self.xy[:-1], self.xy[1:]
        ab = b - a
        length2 = (ab**2).sum(axis=1)
        t = np.clip(((p - a) * ab).sum(axis=1) / np.where(length2 > 0, length2, 1), 0, 1)
        nearest = a + ab * t[:, None]
        dist = np.hypot(*(nearest - p).T)
        along = (self.cum[:-1] + t * np.sqrt(length2)) * self.scale
        if last is not None:
            # A bus moves on: prefer the part of the shape just behind or ahead of the last progress.
            window = (along >= last - 300) & (along <= last + 4000)
            if window.any():
                dist = np.where(window, dist, np.inf)
        best = int(np.argmin(dist))
        return float(along[best]), float(dist[best])


def route_shapes(manifest):
    route_set = manifest["settings"].get("routeSet", "demo")
    name = {"demo": "routes", "optimised": "routes-optimised"}[route_set]
    shapes = {}
    for city in manifest["settings"]["cities"]:
        for route in json.loads((ROOT / "data" / "demo" / city / f"{name}.json").read_text("utf-8")):
            shapes[(city, route["name"])] = route["geometry"]["coordinates"]
    return shapes


def history_tables(stops, trips, days):
    """Sum and count of actual / road-network time per pair of points per training day."""
    merged = stops.merge(trips[["trip_id", "date"]], on="trip_id")
    merged = merged.sort_values(["trip_id", "order"])
    merged["prev_code"] = merged.groupby("trip_id")["stop_code"].shift()
    merged["prev_departure"] = merged.groupby("trip_id")["actual_departure"].shift()
    merged = merged[merged["date"].isin(days) & merged["prev_code"].notna() & (merged["segment_osrm_s"] > 0)].copy()
    merged["ratio"] = (
        merged["actual_arrival"].map(seconds) - merged["prev_departure"].map(seconds)
    ) / merged["segment_osrm_s"]
    merged = merged[np.isfinite(merged["ratio"]) & (merged["ratio"] > 0) & (merged["ratio"] < 10)]
    merged["pair"] = merged["prev_code"] + ">" + merged["stop_code"]
    return merged.groupby(["pair", "date"])["ratio"].agg(["sum", "count"]).reset_index()


def history_for(table, leave_out=None):
    use = table if leave_out is None else table[table["date"] != leave_out]
    pairs = use.groupby("pair")[["sum", "count"]].sum()
    total = use[["sum", "count"]].sum()
    return {
        "pairs": (pairs["sum"] / pairs["count"]).to_dict(),
        "global": float(total["sum"] / total["count"]) if total["count"] > 0 else math.nan,
    }


def build(folder, limit=None):
    manifest, tables = load(folder)
    trips, stops, gps = tables["trips"], tables["stops"], tables["gps"]
    split = manifest["split"]
    if limit:
        trips = trips.head(limit)
    day_of = {day: name for name, days in split.items() for day in days}
    shapes = route_shapes(manifest)
    table = history_tables(stops, trips, split["train"])
    history_all = history_for(table)
    history_without = {day: history_for(table, day) for day in split["train"]}

    gps = gps[gps["lon"].notna()].copy()
    flags = gps["flags"].fillna("").astype(str)
    gps = gps[~flags.str.contains("|".join(NOT_KNOWN_LIVE))]
    gps["t"] = gps["recorded_at"].map(seconds)
    gps = gps.drop_duplicates(["trip_id", "t"]).sort_values(["trip_id", "t"])
    by_trip_gps = dict(tuple(gps.groupby("trip_id")))
    by_trip_stops = dict(tuple(stops.sort_values("order").groupby("trip_id")))

    out = []
    for trip in trips.itertuples(index=False):
        events = by_trip_stops.get(trip.trip_id)
        positions = by_trip_gps.get(trip.trip_id)
        if events is None or positions is None or len(positions) == 0:
            continue
        points = [
            {
                "code": e.stop_code,
                "segmentMeters": float(e.segment_m),
                "segmentSeconds": float(e.segment_osrm_s),
                "dwellSeconds": DWELL[e.kind],
                "plannedArrival": seconds(e.planned_arrival),
                "arrival": seconds(e.actual_arrival),
                "departure": seconds(e.actual_departure),
                "students": float(e.students),
            }
            for e in events.itertuples(index=False)
        ]
        boundaries = np.cumsum([p["segmentMeters"] for p in points])
        shape = Shape(shapes[(trip.city, trip.route)], float(boundaries[-1]))
        times = positions["t"].to_numpy()
        progress, last = [], None
        for lon, lat in zip(positions["lon"].to_numpy(), positions["lat"].to_numpy()):
            along, _ = shape.project(lon, lat, last)
            last = along if last is None else max(last - 300, along)
            progress.append(along)
        progress = np.asarray(progress)
        start, end = seconds(trip.actual_start), points[-1]["arrival"]
        planned_start = seconds(trip.planned_start)
        history = history_without.get(trip.date, history_all) if day_of[trip.date] == "train" else history_all
        local_offset = TIME_ZONE_MINUTES * 60
        for t in np.arange(start + STEP_SECONDS, end, STEP_SECONDS):
            k = int(np.searchsorted(times, t, side="right")) - 1
            if k < 0 or t - times[k] > NO_ESTIMATE_AFTER:
                continue
            states = []
            for p in points:
                if p["departure"] is not None and p["departure"] <= t:
                    states.append(("departed", p["arrival"]))
                elif p["arrival"] is not None and p["arrival"] <= t:
                    states.append(("arrived", p["arrival"]))
                else:
                    states.append(("pending", None))
            nxt = next((i for i, (s, _) in enumerate(states) if s != "departed"), None)
            if nxt is None:
                continue
            here = progress[k]
            remaining = 0.0 if states[nxt][0] == "arrived" else float(np.clip(boundaries[nxt] - here, 0, points[nxt]["segmentMeters"]))
            recent = [[float(times[i]), float(progress[i])] for i in range(k + 1) if t - times[i] <= 180]
            situation = {
                "direction": trip.direction,
                "bufferPercent": 25,
                "positionTime": float(t),
                "localSeconds": float((t + local_offset) % 86400),
                "dayOfWeek": int(datetime.fromtimestamp(t + local_offset, timezone.utc).strftime("%w")),
                "points": [{**p, "state": s, "arrivedAt": a} for p, (s, a) in zip(points, states)],
                "next": nxt,
                "remainingMeters": remaining,
                "progressMeters": float(here),
                "recent": recent,
                "positionAgeSeconds": float(t - times[k]),
                "accuracy": float(positions["accuracy_m"].iloc[k]),
                "startedAt": start,
                "plannedStart": planned_start,
            }
            _, feature_rows = rows(situation, history)
            for index, features in feature_rows:
                actual = points[index]["arrival"]
                if actual is None or actual <= t:
                    continue
                out.append(
                    {
                        "trip_id": trip.trip_id,
                        "date": trip.date,
                        "split": day_of[trip.date],
                        "t": float(t),
                        "point": index,
                        "actual_seconds": actual - t,
                        **features,
                    }
                )
    frame = pd.DataFrame(out)
    return frame, history_all


def main():
    folder, target = Path(sys.argv[1]), Path(sys.argv[2])
    frame, history = build(folder, int(sys.argv[3]) if len(sys.argv) > 3 else None)
    target.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(target, index=False)
    (target.parent / "history.json").write_text(json.dumps(history), "utf-8")
    print(json.dumps({"rows": len(frame), "trips": int(frame["trip_id"].nunique()), "bySplit": frame["split"].value_counts().to_dict(), "features": FEATURES}))


if __name__ == "__main__":
    main()
