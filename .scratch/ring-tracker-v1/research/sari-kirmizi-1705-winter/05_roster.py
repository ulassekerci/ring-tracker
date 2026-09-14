#!/usr/bin/env python3
"""Step 5: vehicle rosters. What did 06 GE 5352 (the only vehicle that ever drove a ~17:00 trip) do across the year,
and on days with a missing slot, was that slot's usual vehicle tracked at all?
Usage: python3 05_roster.py > out/05_roster.txt

Trips: trips that drove (ticket 01 rule), history + archive, labelled by matched departure (group HH:MM) or
'SK ~17:00' / '<group> @HH:MM' when unmatched. "seen" = the plate has any trip_id (drove or not) that service day.
"""
import collections
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import hm, local, period, timetable  # noqa: E402
from match import build  # noqa: E402
from slots import WINDOW, bucket, secs, short, slot, sod  # noqa: E402

trips, res, dep_rows = build()
seen = collections.defaultdict(set)  # day -> plates with any trip_id
for t in trips:
    seen[t["day"]].add(t["plate"])
drove = collections.defaultdict(list)  # (plate, day) -> trips
for t in trips:
    if t["drove"] and t["period"] in ("default", "temporary"):
        drove[(t["plate"], t["day"])].append(t)
for v in drove.values():
    v.sort(key=lambda t: t["start"])


def label(t):
    if t["group"] == "SK" and slot(t["start"]) == "~17:00" and t["period"] == "default":
        return "SK~17:00"
    if t["m_dep"]:
        g = "" if t["group"] == "SK" else t["group"] + " "
        return "%s%s" % (g, local(t["m_dep"]).strftime("%H:%M"))
    return "%s @%s" % (t["group"], hm(t["start"])[:5])


days = sorted({t["day"] for t in trips if t["period"] in ("default", "temporary") and t["day"].weekday() < 5})

print("# 1. 06 GE 5352: every weekday it drove anything (default and temporary schedules). SK departures shown bare.")
for d in days:
    v = drove.get(("06 GE 5352", d))
    if v:
        tt = timetable(d)[0]
        print("  %s %s %-18s %2d trips: %s" % (d, d.strftime("%a"), tt, len(v), " ".join(label(t) for t in v)))
print()

print("# 1b. 06 GE 5352 by month: weekdays seen / weekdays it drove / its last trip of the day")
c = collections.defaultdict(collections.Counter)
for d in days:
    if period(d) != "default":
        continue
    mo = d.strftime("%Y-%m")
    c[mo]["weekdays"] += 1
    c[mo]["seen"] += "06 GE 5352" in seen[d]
    v = drove.get(("06 GE 5352", d))
    if v:
        c[mo]["drove"] += 1
        c[mo]["last=" + label(v[-1])] += 1
        c[mo]["first=" + label(v[0])] += 1
for mo in sorted(c):
    v = c[mo]
    rest = "  ".join("%s:%d" % kv for kv in sorted(v.items()) if kv[0].startswith(("last", "first")))
    print("  %s weekdays=%2d seen=%2d drove=%2d  %s" % (mo, v["weekdays"], v["seen"], v["drove"], rest))
print()

print("# 2. 2025-10-27..2026-01-17 default weekdays: late-afternoon duties of every plate driving SK 16:00-17:50")
print("  (per plate: all trips of that day from 15:00, '|' separates plates; '-' = plate seen but no trip after 15:00)")
for d in days:
    if not (dt.date(2025, 10, 27) <= d <= dt.date(2026, 1, 17)) or period(d) != "default":
        continue
    parts = []
    plates = sorted({p for (p, dd) in drove if dd == d})
    for p in plates:
        v = [t for t in drove[(p, d)] if sod(t["start"]) >= secs("15:00:00") or local(t["start"]).date() != d]
        if any(t["group"] == "SK" and secs("16:00:00") <= sod(t["start"]) < secs("17:50:00") for t in v):
            parts.append("%s: %s" % (short(p), " ".join(label(t) for t in v)))
    print("  %s %s | %s" % (d, d.strftime("%a"), " | ".join(parts)))
print()

print("# 3. Slot vehicles and visibility inside 2025-11-24..2026-01-09")
wd = [d for d in days if WINDOW[0] <= d <= WINDOW[1] and period(d) == "default"]
slot_plates = collections.defaultdict(collections.Counter)
for d in wd:
    for (p, dd), v in drove.items():
        if dd != d:
            continue
        for t in v:
            if t["group"] == "SK" and local(t["start"]).date() == d:
                s = slot(t["start"])
                if s in ("~17:00", "17:05", "~17:30", "17:35"):
                    slot_plates[s][p] += 1
for s in ("~17:00", "17:05", "~17:30", "17:35"):
    print("  %-7s %s" % (s, ", ".join("%s×%d" % kv for kv in slot_plates[s].most_common())))
print()
print("  per day: has ~17:00 / 17:05; GE5352 seen and its trips after 15:00; the 17:05 regulars (DF8064, GE5354) seen?")
for d in wd:
    s17 = {slot(t["start"]) for (p, dd), v in drove.items() if dd == d for t in v if t["group"] == "SK" and local(t["start"]).date() == d}
    g = drove.get(("06 GE 5352", d), [])
    print("  %s %s ~17:00=%-3s 17:05=%-3s | GE5352 seen=%-3s trips=%2d after15: %-28s | DF8064 seen=%-3s GE5354 seen=%-3s" % (
        d, d.strftime("%a"), "yes" if "~17:00" in s17 else "no", "yes" if "17:05" in s17 else "no",
        "yes" if "06 GE 5352" in seen[d] else "no", len(g), " ".join(label(t) for t in g if sod(t["start"]) >= secs("15:00:00")) or "-",
        "yes" if "06 DF 8064" in seen[d] else "no", "yes" if "06 GE 5354" in seen[d] else "no"))
print()

print("# 4. Who drove 17:05 and 17:35 by date bucket (default weekdays), and what GE 5352 drove in each bucket")
bp = collections.defaultdict(collections.Counter)
for (p, d), v in drove.items():
    if period(d) != "default" or d.weekday() >= 5:
        continue
    for t in v:
        if t["group"] == "SK" and local(t["start"]).date() == d and slot(t["start"]) in ("16:40", "~17:00", "17:05", "17:35"):
            bp[(bucket(d), slot(t["start"]))][short(p)] += 1
for k in sorted(bp):
    print("  %-44s %-7s %s" % (*k, ", ".join("%s×%d" % kv for kv in bp[k].most_common())))
