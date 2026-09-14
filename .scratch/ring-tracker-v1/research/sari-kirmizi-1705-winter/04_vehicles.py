#!/usr/bin/env python3
"""Step 4: which vehicle drove each late-afternoon Sarı-Kırmızı trip, where it came from, where it went, and
what its listing looked like. Usage: python3 04_vehicles.py > out/04_vehicles.txt

Inputs: extract/trips.jsonl (via match.build()) and the raw rows extract/{history,archive}.csv.
- listing: a plate's rows from BOTH tables split on gaps > 330 s, as in assets/logger-storage/check_1700.py
  (which used ring_history only). The legacy cleaner moves garage stays and short fragments to ring_archive,
  so history alone can cut a listing short.
- previous / next trip: the same plate's previous / next trip that drove (any line) on the same service day,
  with its matched departure. "b2b" = in the same listing (no gap > 330 s between them).
"""
import bisect
import collections
import csv
import datetime as dt
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, EXTRACT, STOPS, hm, local, period, service_day, timetable  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, bucket, secs, short, slot, sod  # noqa: E402

GAP = 330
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


def where(lat, lng):
    if in_garage(lat, lng):
        return "garage"
    d = dist((lat, lng), A2)
    return "a2Metro %dm" % d if d <= 350 else "%.1fkm out" % (d / 1000)


# ---- raw rows per plate ---------------------------------------------------------------------------------------
rows = collections.defaultdict(list)
garage_rows_month = collections.Counter()
rows_month = collections.Counter()
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            try:
                lat, lng = float(r["lat"]), float(r["lng"])
            except ValueError:
                continue
            ts = int(r["ts"])
            rows[r["plate"]].append((ts, lat, lng, src))
for plate in rows:
    rows[plate].sort()

segs = {}  # plate -> list of [t_start, t_end, lat0, lng0, n, n_history]
for plate, rs in rows.items():
    out = []
    cur = [rs[0][0], rs[0][0], rs[0][1], rs[0][2], 0, 0]
    prev = rs[0][0]
    for ts, lat, lng, src in rs:
        if ts - prev > GAP:
            out.append(cur)
            cur = [ts, ts, lat, lng, 0, 0]
        cur[1] = ts
        cur[4] += 1
        cur[5] += src == "history"
        prev = ts
        mo = local(ts).strftime("%Y-%m")
        rows_month[mo] += 1
        if in_garage(lat, lng):
            garage_rows_month[mo] += 1
    out.append(cur)
    segs[plate] = out
seg_starts = {p: [s[0] for s in v] for p, v in segs.items()}


def seg_of(plate, ts):
    i = bisect.bisect_right(seg_starts[plate], ts) - 1
    return segs[plate][i] if i >= 0 else None


def first_row_of_day(plate, day):
    for ts, lat, lng, src in rows[plate]:
        if service_day(ts) == day:
            return ts, lat, lng
    return None


def last_row_of_day(plate, day):
    last = None
    for ts, lat, lng, src in rows[plate]:
        if service_day(ts) == day:
            last = (ts, lat, lng)
    return last


# ---- trips ----------------------------------------------------------------------------------------------------
trips, res, dep_rows = build()
drove = [t for t in trips if t["drove"] and t["period"] in ("default", "temporary")]
by_plate_day = collections.defaultdict(list)
for t in drove:
    by_plate_day[(t["plate"], t["day"])].append(t)
for v in by_plate_day.values():
    v.sort(key=lambda t: t["start"])


def dep_label(t):
    if t["m_dep"]:
        return "%s %s" % (t["group"], local(t["m_dep"]).strftime("%H:%M"))
    return "%s unmatched@%s" % (t["group"], hm(t["start"])[:5])


def describe(t):
    seq = by_plate_day[(t["plate"], t["day"])]
    i = seq.index(t)
    seg = seg_of(t["plate"], t["start"])
    lead = (t["start"] - seg[0]) / 60
    info = {"plate": t["plate"], "start": t["start"], "slot": t.get("slot") or slot(t["start"]),
            "seg_start": seg[0], "seg_where": where(seg[2], seg[3]), "lead": lead}
    if i > 0:
        p = seq[i - 1]
        end = p["arrive"] or p["t1"]
        same = seg_of(t["plate"], p["start"]) is seg
        info["prev"] = "%s back %s%s" % (dep_label(p), hm(end)[:5], " b2b" if same else " then unlisted")
        info["prev_class"] = ("after " + dep_label(p)) + (" (b2b)" if same else " (relisted)")
        info["prev_gap"] = (t["start"] - end) / 60
    else:
        fr = first_row_of_day(t["plate"], t["day"])
        info["prev"] = "first trip; first row %s %s" % (hm(fr[0])[:5], where(fr[1], fr[2]))
        info["prev_class"] = "first trip of the day"
        info["prev_gap"] = None
    if i + 1 < len(seq):
        n = seq[i + 1]
        same = seg_of(t["plate"], n["start"]) is seg
        info["next"] = "%s start %s%s" % (dep_label(n), hm(n["start"])[:5], " b2b" if same else " relisted")
        info["next_class"] = dep_label(n) + (" (b2b)" if same else " (relisted)")
    else:
        lr = last_row_of_day(t["plate"], t["day"])
        info["next"] = "none; last row %s %s" % (hm(lr[0])[:5], where(lr[1], lr[2]))
        info["next_class"] = "none"
    ls = local(seg[0])
    m = ls.hour * 60 + ls.minute
    info["listing"] = ("listed ~16:52" if 16 * 60 + 51 <= m <= 16 * 60 + 53 else "listed ~16:57" if 16 * 60 + 56 <= m <= 16 * 60 + 58
                       else "rows start at pull-out (<1 min)" if lead < 1 else "listed %s" % ls.strftime("%H:%M"))
    return info


sk_late = [t for t in drove if t["group"] == "SK" and t["period"] == "default" and t["day"].weekday() < 5
           and local(t["start"]).date() == t["day"] and sod(t["start"]) >= secs("16:35:00") and sod(t["start"]) < secs("17:50:00")]
for t in sk_late:
    t["slot"] = slot(t["start"])

# ---------------------------------------------------------------------------------------------------------------
print("# 1. Can the legacy logs show a listing before the pull-out? By month, all SK trips that drove on default or")
print("     temporary weekdays and are the first trip of their listing (not back-to-back):")
print("     lead = trip start - listing start. A listing that opens ~8 min ahead in the garage shows as lead >= 5.")
c = collections.defaultdict(collections.Counter)
for t in drove:
    if t["group"] != "SK" or t["day"].weekday() >= 5:
        continue
    seq = by_plate_day[(t["plate"], t["day"])]
    i = seq.index(t)
    seg = seg_of(t["plate"], t["start"])
    if i > 0 and seg_of(t["plate"], seq[i - 1]["start"]) is seg:
        continue
    lead = (t["start"] - seg[0]) / 60
    mo = t["day"].strftime("%Y-%m")
    c[mo]["n"] += 1
    c[mo]["lead<1"] += lead < 1
    c[mo]["lead 1-5"] += 1 <= lead < 5
    c[mo]["lead>=5"] += lead >= 5
    c[mo]["listing starts in garage"] += in_garage(seg[2], seg[3])
for mo in sorted(c):
    v = c[mo]
    print("  %s n=%4d  lead<1: %4d  1-5: %4d  >=5: %4d  listing starts in garage: %4d   | garage rows %6d of %7d rows"
          % (mo, v["n"], v["lead<1"], v["lead 1-5"], v["lead>=5"], v["listing starts in garage"], garage_rows_month[mo], rows_month[mo]))
print()

# ---------------------------------------------------------------------------------------------------------------
print("# 2. Per trip, default weekdays up to 2026-01-17 (slots 16:40 .. 17:35) and later days with a ~17:00 or ~17:30 trip")
print("  day        slot     plate      start     listing                          previous                              next")
late_days = {t["day"] for t in sk_late if t["slot"] in ("~17:00", "~17:30")}
for t in sorted(sk_late, key=lambda t: t["start"]):
    if t["slot"] == "other" or not (t["day"] <= dt.date(2026, 1, 17) or t["day"] in late_days):
        continue
    i = describe(t)
    lst = "%s (%s)" % (i["listing"], i["seg_where"]) if i["lead"] >= 1 else i["listing"]
    print("  %s %-8s %-10s %s  %-32s %-37s %s" % (t["day"], i["slot"], t["plate"], hm(t["start"]), lst, i["prev"], i["next"]))
print()

# ---------------------------------------------------------------------------------------------------------------
print("# 3. Summary per date bucket and slot: plates, previous, next, listing")
groups = collections.defaultdict(list)
for t in sk_late:
    if t["slot"] in ("16:40", "~17:00", "17:05", "~17:30", "17:35"):
        groups[(bucket(t["day"]), t["slot"])].append(describe(t))
for k in sorted(groups):
    v = groups[k]
    print("  == %s  slot %s  trips=%d" % (k[0], k[1], len(v)))
    for field in ("plate", "prev_class", "next_class", "listing"):
        cc = collections.Counter(x[field] for x in v)
        print("     %-10s %s" % (field, "; ".join("%s: %d" % kv for kv in cc.most_common())))
    gaps = sorted(x["prev_gap"] for x in v if x["prev_gap"] is not None)
    if gaps:
        print("     %-10s arrival of previous trip -> this start (min): %s" % ("gap", " ".join("%.0f" % g for g in gaps)))
print()

# ---------------------------------------------------------------------------------------------------------------
print("# 4. Days in 2025-11-24..2026-01-09 with a ~17:00 trip: every plate with rows that day, its SK/other trips 15:30-19:30")
wdays = sorted({t["day"] for t in sk_late if t["slot"] == "~17:00" and WINDOW[0] <= t["day"] <= WINDOW[1]})
for d in wdays:
    s = {t["slot"] for t in sk_late if t["day"] == d}
    print("  %s %s  slots seen: %s" % (d, d.strftime("%a"), " ".join(sorted(s))))
    for p in sorted({p for (p, dd) in by_plate_day if dd == d}):
        seq = [x for x in by_plate_day[(p, d)] if secs("15:30:00") <= sod(x["start"]) < secs("19:30:00")]
        allday = by_plate_day[(p, d)]
        print("     %-10s trips that day %2d; 15:30-19:30: %s" % (p, len(allday), ", ".join("%s@%s" % (dep_label(x), hm(x["start"])[:5]) for x in seq) or "-"))
print()

# ---------------------------------------------------------------------------------------------------------------
print("# 5. check_1700.py re-run on every default and temporary weekday: listings opening 16:45-17:03 and what the vehicle did")
print("     start rule as check_1700: leave 150 m of a2Metro after being within it, and reach 1200 m. Both tables unless noted.")


def outcome(plate, seg):
    near = False
    rs = [r for r in rows[plate] if seg[0] <= r[0] <= seg[1]]
    for i, r in enumerate(rs):
        d = dist((r[1], r[2]), A2)
        if d <= 150:
            near = True
        elif near:
            if max(dist((x[1], x[2]), A2) for x in rs[i:]) >= 1200:
                s = r[0]
                m = sod(s)
                return "left ~17:00" if m < secs("17:03:00") else "left ~17:05" if m < secs("17:15:00") else "left later"
            near = False
    return "never left a2Metro"


summary = collections.Counter()
for plate, v in segs.items():
    for seg in v:
        t0 = local(seg[0])
        if t0.weekday() >= 5 or not (16 * 60 + 45 <= t0.hour * 60 + t0.minute <= 17 * 60 + 3):
            continue
        day = service_day(seg[0])
        per = period(day)
        if per in ("holiday", "unknown"):
            continue
        m = t0.hour * 60 + t0.minute
        lb = "listed ~16:52" if 16 * 60 + 51 <= m <= 16 * 60 + 53 else "listed ~16:57" if 16 * 60 + 56 <= m <= 16 * 60 + 58 else "listed other"
        b = bucket(day) if per == "default" else timetable(day)[0]
        summary[(b, lb, outcome(plate, seg))] += 1
for k in sorted(summary):
    print("  %4d  %-44s %-14s %s" % (summary[k], *k))
