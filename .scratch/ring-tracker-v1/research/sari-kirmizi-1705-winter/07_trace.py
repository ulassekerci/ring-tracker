#!/usr/bin/env python3
"""Step 7: where do the ~17:00 trips go? Row-level traces. Usage: python3 07_trace.py > out/07_trace.txt

For each trip below, the stops it passed (nearest Sarı-Kırmızı stop within 60 m, in order, with the time) and its
last polls (distance to a2Metro, nearest stop, distance to the garage polygon, color).
- every SK trip that drove starting 16:55-17:03:30 on a default weekday (the ~17:00 trips)
- comparators: 06 GE 5352's 16:40 trips in 2025-10; Sarı-Kırmızı trips matched to a temporary schedule's last
  departure (17:00); every default-weekday 17:05 / 17:35 trip in 2025-11-24..2026-01-09
Summary tables: where the last poll is, per group of trips.
"""
import collections
import csv
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, EXTRACT, LINES, STOPS, hm, local, timetable  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, secs, short, slot, sod  # noqa: E402

COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


GARAGE = json.load(open(os.path.join(DATA, "geojson/polygons/garage.geojson")))["geometry"]["coordinates"][0]
GCEN = (sum(p[1] for p in GARAGE) / len(GARAGE), sum(p[0] for p in GARAGE) / len(GARAGE))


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


def garage_dist(lat, lng):
    if in_garage(lat, lng):
        return 0
    return min(dist((lat, lng), (p[1], p[0])) for p in GARAGE)


sk = next(l for l in LINES if l["id"] == "yellow-red")
SEQ = [(sec["name"], s) for sec in sk["sections"] for s in sec["stops"]]
SK_STOPS = sorted({s for _, s in SEQ})
A2 = (STOPS["a2Metro"]["lat"], STOPS["a2Metro"]["lng"])


def nearest(lat, lng, pool=SK_STOPS):
    s = min(pool, key=lambda k: dist((lat, lng), (STOPS[k]["lat"], STOPS[k]["lng"])))
    return s, dist((lat, lng), (STOPS[s]["lat"], STOPS[s]["lng"]))


ALL_STOPS = list(STOPS)

print("# 0. Reference points")
print("  garage polygon centroid: %.0f m from a2Metro; nearest stop of any line %s (%.0f m)" % (dist(GCEN, A2), *nearest(*GCEN, ALL_STOPS)))
print("  Sarı-Kırmızı stop order with distance from a2Metro:")
print("   " + ", ".join("%s%s %dm" % ("K:" if sec == "Kırmızı" else "", s, dist(A2, (STOPS[s]["lat"], STOPS[s]["lng"]))) for sec, s in SEQ))
print()

trips, res, dep_rows = build()
chosen = []  # (group label, trip)
for t in trips:
    if t["group"] != "SK" or not t["drove"]:
        continue
    same_day = local(t["start"]).date() == t["day"]
    if t["period"] == "default" and t["day"].weekday() < 5 and same_day:
        s = slot(t["start"])
        if s == "~17:00":
            chosen.append(("~17:00 default weekday", t))
        elif s in ("17:05", "17:35", "~17:30") and WINDOW[0] <= t["day"] <= WINDOW[1]:
            chosen.append(("%s in 2025-11-24..01-09" % s, t))
        elif t["plate"] == "06 GE 5352" and s == "16:40" and t["day"].strftime("%Y-%m") == "2025-10":
            chosen.append(("GE 5352 16:40 in 2025-10", t))
    if t["period"] == "temporary" and t["m_dep"] and local(t["m_dep"]).strftime("%H:%M") == "17:00":
        chosen.append(("17:00 last departure, %s" % timetable(t["day"])[0], t))
ids = {t["trip_id"] for _, t in chosen}

rows = collections.defaultdict(list)
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            if r["trip_id"] in ids:
                try:
                    rows[r["trip_id"]].append((int(r["ts"]), float(r["lat"]), float(r["lng"]), r["color"], r["state"]))
                except ValueError:
                    pass
for v in rows.values():
    v.sort()

# all polls of the same plate right after the trip's last poll (next 40 min), from any trip_id
plate_rows = collections.defaultdict(list)
need = {(t["plate"]) for _, t in chosen if not t["arrive"]}
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            if r["plate"] in need:
                try:
                    plate_rows[r["plate"]].append((int(r["ts"]), float(r["lat"]), float(r["lng"]), r["trip_id"]))
                except ValueError:
                    pass
for v in plate_rows.values():
    v.sort()

summary = collections.defaultdict(collections.Counter)
detail_printed = collections.Counter()
print("# 1. Traces (start -> stops passed -> last polls)")
for grp, t in sorted(chosen, key=lambda x: (x[0], x[1]["start"])):
    rs = [r for r in rows[t["trip_id"]] if r[0] >= t["start"] - 60]
    passed = []
    for ts, lat, lng, color, state in rs:
        s, d = nearest(lat, lng)
        if d <= 60 and (not passed or passed[-1][0] != s):
            passed.append((s, ts))
    last = rs[-1] if rs else None
    ls, ld = nearest(last[1], last[2]) if last else ("-", 0)
    gd = garage_dist(last[1], last[2]) if last else 0
    # was the vehicle still moving at the end? distance covered by the last 5 polls
    tail_move = dist((rs[-5][1], rs[-5][2]), (last[1], last[2])) if len(rs) >= 5 else 0
    after = [r for r in plate_rows.get(t["plate"], []) if last and last[0] < r[0] <= last[0] + 40 * 60]
    ended = "arrived a2Metro %s" % hm(t["arrive"]) if t["arrive"] else "last poll %.1f km from a2Metro, %s %dm, garage %dm" % (
        dist((last[1], last[2]), A2) / 1000, ls, ld, gd)
    summary[grp]["arrived" if t["arrive"] else "no arrival; last poll nearest stop %s, garage <= 300 m: %s" % (ls, gd <= 300)] += 1
    if detail_printed[grp] >= (40 if grp.startswith("~17:00") else 4):
        continue
    detail_printed[grp] += 1
    print("  [%s] %s %s %s start %s rows %d | %s | last 5 polls moved %dm | polls of this plate in the next 40 min: %d" % (
        grp, t["day"], short(t["plate"]), t["src"], hm(t["start"]), len(rs), ended, tail_move, len(after)))
    print("      stops: " + " ".join("%s@%s" % (s, local(ts).strftime("%H:%M")) for s, ts in passed))
    if not t["arrive"]:
        for ts, lat, lng, color, state in rs[-3:]:
            s, d = nearest(lat, lng, ALL_STOPS)
            print("      tail %s %.0fm from a2Metro, nearest stop %s %.0fm, garage %dm, %s, state '%s'" % (
                hm(ts), dist((lat, lng), A2), s, d, garage_dist(lat, lng), color, state))
print()
print("# 2. How each group of trips ends")
for grp in sorted(summary):
    print("  %-48s %s" % (grp, "; ".join("%s: %d" % kv for kv in summary[grp].most_common())))
