#!/usr/bin/env python3
"""Step 8: the spot where every ~17:00 run parks, and what a stricter "drove" rule would cost.
Usage: python3 08_spot.py > out/08_spot.txt

1. P = median last poll of the ~17:00 runs. Every stay of >= 3 min within 100 m of P by any plate, all year
   (rows from both tables, per plate, consecutive polls inside the radius, gaps <= 330 s), by month and hour,
   and every stay starting 16:30-18:00 in detail.
2. SK trips that drove (ticket 01 rule): how many never come within 200 m of doguYurtlar (the Sarı end, the SK
   farthest stop) and never show #FF0000, split by matched / unmatched and arrival seen. That is the cost of
   requiring "reached doguYurtlar or turned red" before a trip counts.
"""
import collections
import csv
import datetime as dt
import math
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import EXTRACT, STOPS, hm, local, period, service_day  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, short, slot  # noqa: E402

COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


trips, res, dep_rows = build()
runs = [t for t in trips if t["group"] == "SK" and t["drove"] and t["period"] == "default" and t["day"].weekday() < 5
        and local(t["start"]).date() == t["day"] and slot(t["start"]) == "~17:00"]
P = (statistics.median(t["last"][0] for t in runs), statistics.median(t["last"][1] for t in runs))
DY = (STOPS["doguYurtlar"]["lat"], STOPS["doguYurtlar"]["lng"])
print("# 0. Parking spot P = median last poll of the %d ~17:00 runs: %.6f, %.6f; %.0f m from a2Metro, %.0f m from rektorluk; spread of last polls: max %.0f m from P"
      % (len(runs), P[0], P[1], dist(P, (STOPS["a2Metro"]["lat"], STOPS["a2Metro"]["lng"])), dist(P, (STOPS["rektorluk"]["lat"], STOPS["rektorluk"]["lng"])),
         max(dist(P, tuple(t["last"])) for t in runs)))
print()

rows = collections.defaultdict(list)
trip_min_dy = {}
trip_red = set()
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            try:
                lat, lng = float(r["lat"]), float(r["lng"])
            except ValueError:
                continue
            ts = int(r["ts"])
            rows[r["plate"]].append((ts, lat, lng, r["trip_id"]))
            d = dist((lat, lng), DY)
            if d < trip_min_dy.get(r["trip_id"], 1e9):
                trip_min_dy[r["trip_id"]] = d
            if r["color"] == "#FF0000":
                trip_red.add(r["trip_id"])

stays = []
for plate, rs in rows.items():
    rs.sort()
    cur = None
    for ts, lat, lng, tid in rs:
        inside = dist((lat, lng), P) <= 100
        if inside and cur and ts - cur[1] <= 330:
            cur[1] = ts
        elif inside:
            if cur:
                stays.append((plate, *cur))
            cur = [ts, ts]
        elif cur:
            stays.append((plate, *cur))
            cur = None
    if cur:
        stays.append((plate, *cur))
long_stays = [s for s in stays if s[2] - s[1] >= 180]

print("# 1. Stays >= 3 min within 100 m of P, all plates, both tables")
print("  by month (weekday / weekend) and start hour:")
c = collections.defaultdict(collections.Counter)
for plate, a, b in long_stays:
    x = local(a)
    c[x.strftime("%Y-%m") + (" wkday" if x.weekday() < 5 else " wkend")][x.hour] += 1
for k in sorted(c):
    print("    %s  %s" % (k, " ".join("%02dh×%d" % kv for kv in sorted(c[k].items()))))
print("  by plate: %s" % ", ".join("%s×%d" % kv for kv in collections.Counter(short(s[0]) for s in long_stays).most_common()))
print()
print("  every stay starting 16:30-18:00 (local), with what the plate did right after (next poll > 100 m away):")
for plate, a, b in sorted(long_stays, key=lambda s: s[1]):
    x = local(a)
    if not (16 * 60 + 30 <= x.hour * 60 + x.minute < 18 * 60):
        continue
    rs = rows[plate]
    nxt = next((r for r in rs if r[0] > b and dist((r[1], r[2]), P) > 100), None)
    after = "next poll away %s (%s later)" % (hm(nxt[0]), "%.0f min" % ((nxt[0] - b) / 60)) if nxt and service_day(nxt[0]) == service_day(a) else "no later poll that service day"
    print("    %s %s %-10s %-10s stay %s-%s (%4.1f min) | %s" % (x.date(), x.strftime("%a"), period(service_day(a)), plate, hm(a), hm(b), (b - a) / 60, after))
print()

print("# 2. Cost of a stricter 'drove' rule for SK: reached within 200 m of doguYurtlar, or showed #FF0000")
c = collections.Counter()
ex = collections.defaultdict(list)
for t in trips:
    if t["group"] != "SK" or not t["drove"] or t["period"] not in ("default", "temporary"):
        continue
    ok = trip_min_dy.get(t["trip_id"], 1e9) <= 200 or t["trip_id"] in trip_red
    k = (t["period"], "matched" if t["m_dep"] else "unmatched", "arrival seen" if t["arrive"] else "no arrival", "passes" if ok else "FAILS")
    c[k] += 1
    if not ok and len(ex[k]) < 30:
        ex[k].append("%s %s %s" % (t["day"], short(t["plate"]), hm(t["start"])[:5]))
for k in sorted(c):
    print("  %-9s %-9s %-12s %-6s %5d" % (*k, c[k]))
print("  trips that fail:")
for k in sorted(ex):
    print("   %s: %s" % (" / ".join(k), ", ".join(ex[k])))
