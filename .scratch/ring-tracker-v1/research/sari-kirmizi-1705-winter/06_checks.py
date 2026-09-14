#!/usr/bin/env python3
"""Step 6: checks behind the vehicle story. Usage: python3 06_checks.py > out/06_checks.txt

1. Are the ~17:00 trips full Sarı-Kırmızı trips? Shape of ~17:00 vs 17:05 / 17:35 trips on default weekdays in
   2025-11-24..2026-01-09: start -> arrival, share of route rows off the SK geometry, color sequence, farthest
   distance, rows in garage / off campus, table.
2. 06 GE 5352 on those weekdays: every trip_id it has (drove or not), first and last poll.
3. Full-day rosters (every plate, every trip that drove) on window weekdays with a ~17:00 trip and no 17:05.
4. Spring and summer listings opening 16:45-17:03 (check_1700 buckets): which plates, both tables vs history only.
"""
import bisect
import collections
import csv
import datetime as dt
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import EXTRACT, STOPS, hm, local, period, service_day, timetable  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, bucket, secs, short, slot, sod  # noqa: E402

trips, res, dep_rows = build()
wd_trips = [t for t in trips if t["period"] == "default" and t["day"].weekday() < 5 and WINDOW[0] <= t["day"] <= WINDOW[1]]


def colors(t):
    end = t["arrive"] or t["t1"]
    seq = []
    for color, n, a, b in t["runs"]:
        if b < t["start"] or a > end or n < 3:
            continue
        ch = {"#FFFF57": "Y", "#FF0000": "R"}.get(color, "?")
        if not seq or seq[-1] != ch:
            seq.append(ch)
    return "".join(seq)


def label(t):
    if t["group"] == "SK" and t["period"] == "default" and slot(t["start"]) == "~17:00":
        return "SK~17:00"
    if t["m_dep"]:
        return "%s%s" % ("" if t["group"] == "SK" else t["group"] + " ", local(t["m_dep"]).strftime("%H:%M"))
    return "%s @%s" % (t["group"], hm(t["start"])[:5])


print("# 1. Trip shape, default weekdays 2025-11-24..2026-01-09 (trips that drove)")
shape = collections.defaultdict(list)
for t in wd_trips:
    if t["group"] != "SK" or not t["drove"] or local(t["start"]).date() != t["day"]:
        continue
    s = slot(t["start"])
    if s not in ("~17:00", "17:05", "~17:30", "17:35"):
        continue
    dur = (t["arrive"] - t["start"]) / 60 if t["arrive"] else None
    shape[s].append(t)
    print("  %s %-7s %-10s %s start %s arrive %s dur %5s off_SK %.3f colors %-4s far %4dm garage_rows %d offcampus %d" % (
        t["day"], s, t["plate"], t["src"], hm(t["start"]), hm(t["arrive"]), "%.1f" % dur if dur else "-", t["off_SK"] or 0,
        colors(t), t["far"], t["garage_rows"], t["offcampus_rows"]))
print()
for s, v in shape.items():
    ds = sorted((t["arrive"] - t["start"]) / 60 for t in v if t["arrive"])
    rows_span = sorted((t["t1"] - t["start"]) / 60 for t in v)
    print("  %-7s n=%2d arrival seen %2d  duration p50 %s  start->last poll p50 %.1f min  median far %dm  median off_SK %.3f  Y->R %d, Y only %d" % (
        s, len(v), len(ds), "%.1f" % ds[len(ds) // 2] if ds else "-", rows_span[len(v) // 2], sorted(t["far"] for t in v)[len(v) // 2],
        sorted(t["off_SK"] or 0 for t in v)[len(v) // 2], sum(1 for t in v if colors(t) == "YR"), sum(1 for t in v if colors(t) == "Y")))
allsk = sorted((t["arrive"] - t["start"]) / 60 for t, e, n in res if t["group"] == "SK" and e and t["arrive"] and t["period"] == "default"
               and WINDOW[0] <= t["day"] <= WINDOW[1] and t["arrive"] - t["start"] < 7200)
print("  all matched SK trips in the window: n=%d duration p10 %.1f p50 %.1f p90 %.1f" % (len(allsk), allsk[len(allsk) // 10], allsk[len(allsk) // 2], allsk[9 * len(allsk) // 10]))
print()

print("# 2. 06 GE 5352 trip_ids on default weekdays 2025-11-24..2026-01-17 (drove or not)")
for t in sorted((t for t in trips if t["plate"] == "06 GE 5352" and dt.date(2025, 11, 24) <= t["day"] <= dt.date(2026, 1, 17)), key=lambda t: t["t0"]):
    print("  %s %s %-7s rows %4d first %s last %s drove=%-5s %s" % (t["day"], t["day"].strftime("%a"), t["src"], t["n"], hm(t["t0"]), hm(t["t1"]),
                                                             t["drove"], label(t) if t["drove"] else "far %sm from %s" % (t["far"], "a2Metro")))
print()

print("# 3. Full-day rosters on window weekdays with a ~17:00 trip and no 17:05 trip (every plate seen; '(no trip)' = trip_ids that never drove)")
drove = collections.defaultdict(list)
seen = collections.defaultdict(set)
for t in trips:
    if t["period"] == "default":
        seen[t["day"]].add(t["plate"])
    if t["drove"] and t["period"] == "default":
        drove[(t["plate"], t["day"])].append(t)
for v in drove.values():
    v.sort(key=lambda t: t["start"])
days = sorted({t["day"] for t in wd_trips})
for d in days:
    sl = {slot(t["start"]) for (p, dd), v in drove.items() if dd == d for t in v if t["group"] == "SK" and local(t["start"]).date() == d}
    if "~17:00" in sl and "17:05" not in sl:
        print("  %s %s" % (d, d.strftime("%a")))
        for p in sorted(seen[d]):
            v = drove.get((p, d), [])
            print("     %-10s %s" % (p, " ".join(label(t) for t in v) or "(no trip)"))
print()

print("# 4. Listings opening 16:45-17:03 on weekdays (rows split per plate on gaps > 330 s), by timetable/bucket, listing time, outcome and plate")
A2 = (STOPS["a2Metro"]["lat"], STOPS["a2Metro"]["lng"])
COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


for label_src, srcs in (("both tables", ("history", "archive")), ("ring_history only (as check_1700.py)", ("history",))):
    rows = collections.defaultdict(list)
    for src in srcs:
        with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
            for r in csv.DictReader(f):
                try:
                    rows[r["plate"]].append((int(r["ts"]), float(r["lat"]), float(r["lng"])))
                except ValueError:
                    pass
    summ = collections.Counter()
    plates = collections.defaultdict(collections.Counter)
    for plate, rs in rows.items():
        rs.sort()
        segs, cur = [], [rs[0]]
        for p, r in zip(rs, rs[1:]):
            if r[0] - p[0] > 330:
                segs.append(cur)
                cur = []
            cur.append(r)
        segs.append(cur)
        for seg in segs:
            t0 = local(seg[0][0])
            m = t0.hour * 60 + t0.minute
            if t0.weekday() >= 5 or not (16 * 60 + 45 <= m <= 17 * 60 + 3):
                continue
            day = service_day(seg[0][0])
            per = period(day)
            if per in ("holiday", "unknown"):
                continue
            b = bucket(day) if per == "default" else timetable(day)[0]
            lb = "~16:52" if 16 * 60 + 51 <= m <= 16 * 60 + 53 else "~16:57" if 16 * 60 + 56 <= m <= 16 * 60 + 58 else "other"
            near, out = False, "never left"
            for i, r in enumerate(seg):
                dd = dist((r[1], r[2]), A2)
                if dd <= 150:
                    near = True
                elif near:
                    if max(dist((x[1], x[2]), A2) for x in seg[i:]) >= 1200:
                        s = sod(r[0])
                        out = "left ~17:00" if s < secs("17:03:00") else "left ~17:05" if s < secs("17:15:00") else "left later"
                        break
                    near = False
            summ[(b, lb, out)] += 1
            plates[(b, lb, out)][short(plate)] += 1
    print("  -- %s" % label_src)
    for k in sorted(summ):
        print("    %4d  %-44s %-7s %-12s %s" % (summ[k], *k, ", ".join("%s×%d" % kv for kv in plates[k].most_common())))
