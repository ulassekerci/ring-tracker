#!/usr/bin/env python3
"""Step 5: how the legacy logger cut Sarı-Kırmızı trip_ids, month by month.

For history SK trips that reached >= 1700 m from a2Metro:
- where the trip_id's last poll is: <= 100 m from a2Metro (terminal wait included in the trip),
  100-300 m (cut on approach), > 300 m
- whether the same vehicle's next / previous trip_id follows within 60 s, and whether that previous one
  is an archive fragment (never got 1500 m from a2Metro) or a trip that drove.
Usage: python3 05_segmentation_by_month.py > out/05_segmentation_by_month.txt
"""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_trips, local  # noqa: E402

trips = load_trips()
by = collections.defaultdict(list)
for t in trips:
    by[t["plates"][0]].append(t)
nxt, prv = {}, {}
for v in by.values():
    v.sort(key=lambda t: t["t0"])
    for a, b in zip(v, v[1:]):
        nxt[a["trip_id"]], prv[b["trip_id"]] = b, a

cols = [
    "n",
    "end<=100m",
    "end100-300m",
    "end>300m",
    "next<=60s",
    "prev<=60s archive fragment",
    "prev<=60s drove trip",
]
c = collections.defaultdict(collections.Counter)
for t in trips:
    if t["src"] != "history" or t["family"] != "SK" or t["far_a2Metro"] < 1700:
        continue
    m = local(t["t0"]).strftime("%Y-%m")
    c[m]["n"] += 1
    d1 = t["d1_a2Metro"]
    c[m]["end<=100m" if d1 <= 100 else "end100-300m" if d1 <= 300 else "end>300m"] += 1
    b = nxt.get(t["trip_id"])
    if b and b["t0"] - t["t1"] <= 60:
        c[m]["next<=60s"] += 1
    p = prv.get(t["trip_id"])
    if p and t["t0"] - p["t1"] <= 60:
        c[m]["prev<=60s archive fragment" if p["src"] == "archive" and p["far_a2Metro"] < 1500 else "prev<=60s drove trip"] += 1

print("| month | " + " | ".join(cols) + " |")
print("|---" * (len(cols) + 1) + "|")
for m in sorted(c):
    print(f"| {m} | " + " | ".join(str(c[m][k]) for k in cols) + " |")
