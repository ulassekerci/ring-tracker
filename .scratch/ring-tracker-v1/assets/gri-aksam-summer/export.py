#!/usr/bin/env python3
"""Gri Akşam trips in Summer School 2026, for inspecting why every one loses its listing before arriving.

Usage: python3 export.py <same-day-adjustment extract dir>  > gri-aksam-summer.geojson

Reads trips.pkl and rows.csv from research/same-day-adjustment's extract (the union of ring_history, ring_archive
and the 2026-01-18 backup, as rows). Writes, in simplestyle properties so geojson.io colours them:
- the Gri Akşam path from data/geojson and its stops
- per Summer School trip: its rows as a line (red), the vehicle's rows in the 45 min after the trip's last row as a
  second line (blue), starting at the first row after the gap, not joined to the trip, and the trip's last row as a point
- the 2026-06-27 trips, which arrived, as grey reference lines
"""
import csv
import datetime as dt
import json
import os
import pickle
import sys
from zoneinfo import ZoneInfo

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
IST = ZoneInfo("Europe/Istanbul")
AFTER = 45 * 60


def hms(ts):
    return dt.datetime.fromtimestamp(ts, IST).strftime("%H:%M:%S")


def main(extract):
    data = pickle.load(open(os.path.join(extract, "trips.pkl"), "rb"))
    deps = data["deps"]
    trips = [t for t in data["trips"] if t["line"] == "gray-night"
             and (t["label"] == "Summer School 2026" or t["day"] == dt.date(2026, 6, 27))]
    plates = {t["plate"] for t in trips}

    rows = {}
    with open(os.path.join(extract, "rows.csv")) as f:
        for r in csv.DictReader(f):
            if r["plate"] in plates:
                rows.setdefault(r["plate"], []).append((int(r["ts"]), float(r["lng"]), float(r["lat"])))
    for p in rows:
        rows[p].sort()

    features = []
    path = json.load(open(os.path.join(REPO, "data", "geojson", "gray-night-ring.geojson")))
    path["properties"] = {"name": "Gri Akşam path", "stroke": "#000000", "stroke-width": 1, "stroke-opacity": 0.6}
    features.append(path)
    stops = json.load(open(os.path.join(REPO, "data", "stops.json")))
    line = next(l for l in json.load(open(os.path.join(REPO, "data", "lines.json")))["lines"] if l["id"] == "gray-night")
    for i, sid in enumerate(dict.fromkeys(line["sections"][0]["stops"])):
        s = stops[sid]
        features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [s["lng"], s["lat"]]},
                         "properties": {"name": s["name"], "stop": sid, "marker-size": "small",
                                        "marker-color": "#555555"}})

    for t in sorted(trips, key=lambda t: t["T"]):
        dep = deps[t["dep"]]
        summer = t["label"] == "Summer School 2026"
        name = "%s %s %s" % (t["day"], dep["hhmm"], t["plate"])
        ts, lat, lng = t["ts"], t["lat"], t["lng"]
        coords = [[x, y] for x, y in zip(lng, lat)]
        features.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": coords},
                         "properties": {"name": name, "part": "trip",
                                        "outcome": t["lost"] or "arrived",
                                        "departed": hms(t["leave"]), "last row": hms(ts[-1]),
                                        "minutes": round((ts[-1] - t["leave"]) / 60, 1), "rows": len(ts),
                                        "stroke": "#d62728" if summer else "#999999",
                                        "stroke-width": 3 if summer else 2}})
        if not summer:
            continue
        features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": coords[-1]},
                         "properties": {"name": name + " last row", "time": hms(ts[-1]),
                                        "marker-color": "#d62728", "marker-symbol": "x"}})
        later = [r for r in rows.get(t["plate"], []) if ts[-1] < r[0] <= ts[-1] + AFTER]
        if later:
            gap = later[0][0] - ts[-1]
            features.append({"type": "Feature",
                             "geometry": {"type": "LineString", "coordinates": [[x, y] for _, x, y in later]},
                             "properties": {"name": name + " after", "part": "45 min after the trip's last row",
                                            "next row": hms(later[0][0]), "gap to next row s": gap,
                                            "rows": len(later), "stroke": "#1f77b4", "stroke-width": 2,
                                            "stroke-dasharray": "4 4"}})
        print("%s  departed %s  last row %s (%4.1f min, %3d rows)  next row %s" % (
            name, hms(t["leave"]), hms(ts[-1]), (ts[-1] - t["leave"]) / 60, len(ts),
            ("+%ds, %d rows in 45 min" % (later[0][0] - ts[-1], len(later))) if later else "none in 45 min"),
            file=sys.stderr)

    json.dump({"type": "FeatureCollection", "features": features}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1])
