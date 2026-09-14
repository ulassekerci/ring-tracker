#!/usr/bin/env python3
"""Step 10: what would it cost to drop ticket 01's 350 m first-poll allowance from the start rule?
Usage: python3 10_start_allowance.py > out/10_start_allowance.txt

Ticket 01's "drove" needs the trip to begin at its first stop: a poll within 150 m of the stop before the farthest
point (`nbf`), OR a first poll within 350 m (`d0 <= 350`, the allowance). The 17 ~17:00 positioning runs got in
only through the allowance (09_first_polls.py §1).

Allowance-only = drove, `nbf` false, `d0 <= 350`, judged on the legacy trip_id's own rows.
The new logger derives trips per plate, not per trip_id, so each allowance-only trip is re-checked on ALL rows of its
plate (history + archive) in the 15 min before its start, keeping only rows after the last poll inside the garage
polygon: does any come within 150 m of the first stop? If none does, "require a poll within 150 m of the first
stop" would reject it.

0. Garage-polygon rows by month (when pre-start garage rows exist at all).
1. Sarı-Kırmızı by month: trips that drove, allowance-only, of which the 17 runs, matched, arrived, and plate check.
2. Sarı-Kırmızı from 2026-02 on: every allowance-only trip the plate check would reject.
3. The other line groups by month, same columns.
4. The other line groups from 2026-02 on: every trip the plate check would reject.
"""
import collections
import csv
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, EXTRACT, FIRST_STOP, STOPS, hm, local  # noqa: E402
from match import START_RADIUS, build  # noqa: E402
from slots import WINDOW, short, slot  # noqa: E402

COS = math.cos(math.radians(39.9))
LOOKBACK = 900
NEAR = 150
GARAGE = json.load(open(os.path.join(DATA, "geojson/polygons/garage.geojson")))["geometry"]["coordinates"][0]
FEB = "2026-02"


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


trips, res, dep_rows = build()

drove = [t for t in trips if t["period"] in ("default", "temporary") and t["fallback"] is not None and t["drove"]]
for t in drove:
    fs = FIRST_STOP[t["group"]]
    t["allow"] = (not t["nbf_" + fs]) and t["d0_" + fs] <= START_RADIUS
    t["month"] = t["day"].strftime("%Y-%m")
    t["run"] = (t["group"] == "SK" and t["period"] == "default" and t["day"].weekday() < 5
                and WINDOW[0] <= t["day"] <= WINDOW[1] and slot(t["start"]) == "~17:00")
allow = [t for t in drove if t["allow"]]
need = {(t["plate"], t["day"]) for t in allow}

rows = collections.defaultdict(list)
garage_by_month = collections.Counter()
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            try:
                ts, lat, lng = int(r["ts"]), float(r["lat"]), float(r["lng"])
            except ValueError:
                continue
            g = in_garage(lat, lng)
            if g:
                garage_by_month[local(ts).strftime("%Y-%m")] += 1
            day = (local(ts) - __import__("datetime").timedelta(hours=6)).date()
            if (r["plate"], day) in need:
                rows[(r["plate"], day)].append((ts, lat, lng, g))
for v in rows.values():
    v.sort()

for t in allow:
    fs = STOPS[FIRST_STOP[t["group"]]]
    stop = (fs["lat"], fs["lng"])
    pr = [r for r in rows[(t["plate"], t["day"])] if t["start"] - LOOKBACK <= r[0] < t["start"]]
    gi = [i for i, r in enumerate(pr) if r[3]]
    t["lb_garage"] = bool(gi)
    after = pr[gi[-1] + 1:] if gi else pr
    t["lb_near"] = min((dist((r[1], r[2]), stop) for r in after), default=None)
    t["reject"] = t["lb_near"] is None or t["lb_near"] > NEAR

print("# 0. Garage-polygon rows by month (history + archive)")
print("  " + "  ".join("%s %d" % (m, garage_by_month[m]) for m in sorted({t["month"] for t in drove})))
print()

HDR = "  %-7s %6s %7s %5s %6s %6s %8s %8s %7s %7s" % (
    "month", "drove", "allow", "runs", "match", "arriv", "garageLB", "plateOK", "reject", "rej-run")


def table(ts):
    by = collections.defaultdict(list)
    for t in ts:
        by[t["month"]].append(t)
    print(HDR)
    tot = collections.Counter()
    for m in sorted(by):
        v = by[m]
        a = [t for t in v if t["allow"]]
        c = collections.Counter(
            drove=len(v), allow=len(a), runs=sum(t["run"] for t in a), match=sum(1 for t in a if t["m_dep"]),
            arriv=sum(1 for t in a if t["arrive"]), glb=sum(t["lb_garage"] for t in a),
            ok=sum(1 for t in a if not t["reject"]), rej=sum(t["reject"] for t in a),
            rejrun=sum(1 for t in a if t["reject"] and t["run"]))
        tot.update(c)
        print("  %-7s %6d %7d %5d %6d %6d %8d %8d %7d %7d" % (
            m, c["drove"], c["allow"], c["runs"], c["match"], c["arriv"], c["glb"], c["ok"], c["rej"], c["rejrun"]))
    print("  %-7s %6d %7d %5d %6d %6d %8d %8d %7d %7d" % (
        "total", tot["drove"], tot["allow"], tot["runs"], tot["match"], tot["arriv"], tot["glb"], tot["ok"], tot["rej"], tot["rejrun"]))
    print("  columns: drove = trips that drove (default + temporary); allow = start only via the 350 m allowance;")
    print("  runs = of allow, the ~17:00 positioning runs; match = matched a departure; arriv = arrived back;")
    print("  garageLB = plate had a garage poll in the 15 min before start; plateOK = plate came within 150 m of the")
    print("  first stop in that lookback (after the last garage poll); reject = would fail a 150 m rule; rej-run = of reject, runs")


def rejects(ts, label):
    late = sorted((t for t in ts if t["allow"] and t["reject"] and t["month"] >= FEB), key=lambda t: t["start"])
    print("  %s: %d" % (label, len(late)))
    for t in late[:60]:
        print("  %s %-5s %-9s %-4s start %s d0 %3d m  matched %-5s arrived %-3s garageLB %-3s closest in lookback %s  src %s" % (
            t["day"], t["group"], short(t["plate"]), t["period"][:4], hm(t["start"]), t["d0_" + FIRST_STOP[t["group"]]],
            hm(t["m_dep"])[:5] if t["m_dep"] else "-", "yes" if t["arrive"] else "no", "yes" if t["lb_garage"] else "no",
            "none" if t["lb_near"] is None else "%.0f m" % t["lb_near"], t["src"]))
    if len(late) > 60:
        print("  ... %d more" % (len(late) - 60))


sk = [t for t in drove if t["group"] == "SK"]
print("# 1. Sarı-Kırmızı (first stop a2Metro) by service-day month")
table(sk)
print("  the 17 runs: allowance-only %d, plate check rejects %d" % (sum(t["run"] for t in sk if t["allow"]), sum(t["run"] for t in sk if t["allow"] and t["reject"])))
print()
print("# 2. Sarı-Kırmızı from %s on, allowance-only trips the plate check would reject" % FEB)
rejects(sk, "count")
print()
for g in ("GRAY", "KAH", "MOR", "LAC"):
    print("# 3.%s %s (first stop %s) by service-day month" % (g, g, FIRST_STOP[g]))
    table([t for t in drove if t["group"] == g])
    print()
print("# 4. Other groups from %s on, allowance-only trips the plate check would reject" % FEB)
rejects([t for t in drove if t["group"] != "SK"], "count")
