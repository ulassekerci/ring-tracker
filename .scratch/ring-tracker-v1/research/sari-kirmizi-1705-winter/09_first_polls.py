#!/usr/bin/env python3
"""Step 9: did the ~17:00 runs start at a2Metro, or come straight out of the garage?
Usage: python3 09_first_polls.py > out/09_first_polls.txt

The fall 2025 logger stored no rows inside the garage polygon (04_vehicles.py §1), so a vehicle leaving the garage
shows up first wherever it leaves the polygon. Ticket 01's start rule accepts a first poll within 350 m of a2Metro
as "began at the first stop".
1. First 4 polls (distance to a2Metro, distance to the garage polygon) of the ~17:00 runs and of the 17:05 / 17:35
   trips in 2025-11-24..2026-01-09, plus whether any poll before the farthest point came within 150 m of a2Metro.
2. Spring 2026 (garage rows logged): for SK trips whose listing starts in the garage, the closest the vehicle came to
   a2Metro between leaving the garage and its start, and where it first appeared outside the garage.
"""
import collections
import csv
import json
import math
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, EXTRACT, STOPS, hm, local  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, short, slot  # noqa: E402

COS = math.cos(math.radians(39.9))
A2 = (STOPS["a2Metro"]["lat"], STOPS["a2Metro"]["lng"])
GARAGE = json.load(open(os.path.join(DATA, "geojson/polygons/garage.geojson")))["geometry"]["coordinates"][0]


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


def in_garage(lat, lng):
    c = False
    j = len(GARAGE) - 1
    for i in range(len(GARAGE)):
        xi, yi = GARAGE[i]
        xj, yj = GARAGE[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def gdist(lat, lng):
    return 0 if in_garage(lat, lng) else min(dist((lat, lng), (p[1], p[0])) for p in GARAGE)


trips, res, dep_rows = build()
chosen = {}
for t in trips:
    if t["group"] == "SK" and t["drove"] and t["period"] == "default" and t["day"].weekday() < 5 and local(t["start"]).date() == t["day"]:
        s = slot(t["start"])
        if (s == "~17:00") or (s in ("17:05", "17:35") and WINDOW[0] <= t["day"] <= WINDOW[1]):
            chosen[t["trip_id"]] = (s, t)

rows = collections.defaultdict(list)
plate_rows = collections.defaultdict(list)
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            try:
                x = (int(r["ts"]), float(r["lat"]), float(r["lng"]))
            except ValueError:
                continue
            if r["trip_id"] in chosen:
                rows[r["trip_id"]].append(x)
            if local(x[0]).strftime("%Y-%m") in ("2026-03", "2026-04"):
                plate_rows[r["plate"]].append(x)

print("# 1. First 4 polls: (time, m from a2Metro, m from garage polygon)")
agg = collections.defaultdict(list)
for tid, (s, t) in sorted(chosen.items(), key=lambda kv: (kv[1][0], kv[1][1]["start"])):
    rs = sorted(rows[tid])
    first = rs[:4]
    near_a2 = any(dist((r[1], r[2]), A2) <= 150 for r in rs[:20])
    agg[s].append((dist((rs[0][1], rs[0][2]), A2), gdist(rs[0][1], rs[0][2]), near_a2))
    print("  %-6s %s %-9s %s | %s | any of first 20 polls within 150 m of a2Metro: %s" % (
        s, t["day"], short(t["plate"]), hm(rs[0][0]), "  ".join("%s %4.0f %4.0f" % (hm(r[0])[3:], dist((r[1], r[2]), A2), gdist(r[1], r[2])) for r in first), near_a2))
print()
for s, v in agg.items():
    print("  %-6s n=%2d first poll: median %.0f m from a2Metro (min %.0f, max %.0f), median %.0f m from garage; within 150 m of a2Metro early: %d"
          % (s, len(v), statistics.median(x[0] for x in v), min(x[0] for x in v), max(x[0] for x in v), statistics.median(x[1] for x in v), sum(1 for x in v if x[2])))
print()

print("# 2. Spring 2026 (Mar-Apr), SK trips whose same-plate polls in the 15 min before the start include the garage:")
print("   closest approach to a2Metro between the last garage poll and the start; first poll outside the garage")
closest, first_out = [], []
for t in trips:
    if not (t["group"] == "SK" and t["drove"] and t["m_dep"] and local(t["start"]).strftime("%Y-%m") in ("2026-03", "2026-04")):
        continue
    pr = [r for r in plate_rows.get(t["plate"], []) if t["start"] - 900 <= r[0] < t["start"]]
    gi = [i for i, r in enumerate(pr) if in_garage(r[1], r[2])]
    if not gi:
        continue
    after = pr[gi[-1] + 1:]
    if not after:
        continue
    closest.append(min(dist((r[1], r[2]), A2) for r in after))
    first_out.append((dist((after[0][1], after[0][2]), A2), gdist(after[0][1], after[0][2])))
closest.sort()
print("  n=%d; closest approach to a2Metro before start: p10 %.0f m, p50 %.0f m, p90 %.0f m, share <= 150 m: %.1f%%" % (
    len(closest), closest[len(closest) // 10], closest[len(closest) // 2], closest[9 * len(closest) // 10], 100 * sum(1 for c in closest if c <= 150) / len(closest)))
print("  first poll outside the garage: median %.0f m from a2Metro, median %.0f m from the garage polygon" % (
    statistics.median(x[0] for x in first_out), statistics.median(x[1] for x in first_out)))
