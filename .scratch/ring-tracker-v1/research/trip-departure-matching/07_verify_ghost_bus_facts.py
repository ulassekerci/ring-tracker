#!/usr/bin/env python3
"""Step 7: independently check four facts reported by the ghost-bus-frequency research.

1. garage/terminal fragments open at departure - 8 min; real trips start at departure +0..2 min, thin tail to +7
2. no #737373 trips all summer; on temporary-schedule weekends gray departures come with Sarı-Kırmızı / Mor colors
3. logger downtime 2026-01-18..02-07, shaky restart to 02-15 (other poll cadence, a trip id ending in "test");
   2026-07-06..12 blank
4. Mor 00:30 logged on only 1 of 193 nights

Reads $RING_EXTRACT_DIR/{history,archive}.csv and trips.jsonl.
Usage: python3 07_verify_ghost_bus_facts.py > out/07_verify_ghost_bus_facts.txt
"""
import collections
import csv
import datetime as dt
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import EXTRACT, FIRST_STOP, LINE_FAMILY, TEMP_END, TEMP_START, departures, load_trips, local, period, service_day  # noqa: E402

trips = load_trips()

# ---------------------------------------------------------------------------------------------
print("# 1. start offsets vs nearest departure of the trip's color group (min), non-holiday, days with departures")


def nearest_off(t, when):
    ds = [e for e, n in departures(t["day"]) if LINE_FAMILY[n] == t["family"]]
    if not ds:
        return None
    e = min(ds, key=lambda e: abs(when - e))
    return (when - e) / 60


frag = collections.Counter()
real = collections.Counter()
frag_n = real_n = 0
for t in trips:
    if t["period"] == "holiday":
        continue
    fs = FIRST_STOP[t["family"]]
    # fragment: never 1500 m from the first stop (the legacy cleaner's "did not leave departure" distance)
    if t["far_" + fs] < 1500:
        o = nearest_off(t, t["t0"])
        if o is not None:
            frag[(t["src"], int(round(o)))] += 1
            frag_n += 1
    elif t["d0_" + fs] <= 350:
        o = nearest_off(t, t["t0"])
        if o is not None:
            real[int(o // 1)] += 1
            real_n += 1
print("  fragments (far < 1500 m): t0 - nearest departure, rounded to the minute, top 12 by count:")
for (src, m), n in sorted(frag.items(), key=lambda x: -x[1])[:12]:
    print(f"    {src:8} {m:+d} min: {n}")
f8 = sum(n for (src, m), n in frag.items() if m == -8)
print(f"  fragments at -8 min: {f8}/{frag_n} ({100 * f8 / frag_n:.1f}%); of those in archive: {frag[('archive', -8)]}")
print("  trips that began within 350 m of their first stop and got >= 1500 m away: t0 - nearest departure, floor minute:")
print("   ", {k: real[k] for k in sorted(real) if -12 <= k <= 12})
in02 = sum(real[k] for k in (0, 1))
print(f"    share in [0, 2) min: {100 * in02 / real_n:.1f}% of {real_n}; share in [2, 8) min: {100 * sum(real[k] for k in range(2, 8)) / real_n:.1f}%")
print()

# ---------------------------------------------------------------------------------------------
print("# 2. gray color over the summer")
gray_days = sorted({t["day"] for t in trips if "GRAY" in t["families"]})
print("  last service day with any #737373 trip:", gray_days[-1], "; #737373 trips on/after 2026-07-13:",
      sum(1 for t in trips if "GRAY" in t["families"] and t["day"] >= TEMP_START))
print("  #737373 trips 2026-06-20..2026-07-12 by day:", dict(collections.Counter(str(t["day"]) for t in trips if "GRAY" in t["families"] and dt.date(2026, 6, 20) <= t["day"] <= dt.date(2026, 7, 12))))
wk = collections.defaultdict(collections.Counter)
for t in trips:
    if TEMP_START <= t["day"] <= TEMP_END and t["day"].weekday() >= 5 and t["period"] != "holiday":
        wk[t["day"]][t["family"]] += 1
print("  temporary-schedule weekend service days with any trip: %d" % len(wk))
for d in sorted(wk):
    print("    %s %s %s" % (d, d.strftime("%a"), dict(wk[d])))
wk_all = [TEMP_START + dt.timedelta(days=i) for i in range((TEMP_END - TEMP_START).days + 1)]
print("  weekend days in the temporary range up to 2026-09-12: %d" % sum(1 for d in wk_all if d.weekday() >= 5 and d <= dt.date(2026, 9, 12)))
print()

# ---------------------------------------------------------------------------------------------
print("# 3. rows per service day and median poll gap within trips, 2026-01-14..2026-02-18 and 2026-07-03..2026-07-15")
rows_day = collections.Counter()
gaps_day = collections.defaultdict(list)
test_ids = collections.Counter()
last_ts = {}
edge = {"before_0706": 0, "after_0712": None}
windows = [(dt.date(2026, 1, 14), dt.date(2026, 2, 18)), (dt.date(2026, 7, 3), dt.date(2026, 7, 15))]
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            ts = int(r["ts"])
            d = service_day(ts)
            if "test" in r["trip_id"].lower():
                test_ids[(src, r["trip_id"], str(d))] += 1
            if d < dt.date(2026, 7, 6):
                edge["before_0706"] = max(edge["before_0706"], ts)
            elif d > dt.date(2026, 7, 12):
                edge["after_0712"] = ts if edge["after_0712"] is None else min(edge["after_0712"], ts)
            if not any(a <= d <= b for a, b in windows):
                continue
            rows_day[(d, src)] += 1
            prev = last_ts.get((src, r["trip_id"]))
            if prev is not None:
                gaps_day[d].append(ts - prev)
            last_ts[(src, r["trip_id"])] = ts
for a, b in windows:
    d = a
    while d <= b:
        g = gaps_day.get(d, [])
        print("  %s %s history=%6d archive=%6d median_gap_s=%s" % (d, d.strftime("%a"), rows_day[(d, "history")], rows_day[(d, "archive")], statistics.median(g) if g else "-"))
        d += dt.timedelta(days=1)
print("  trip_ids containing 'test':", dict(test_ids))
print("  last poll before service day 2026-07-06:", local(edge["before_0706"]), "; first poll after service day 2026-07-12:", local(edge["after_0712"]))
print()

# ---------------------------------------------------------------------------------------------
print("# 4. Mor Ring 00:30 departure")
mor_nights = set()
late = []
for t in trips:
    if t["family"] != "MOR" or t["period"] == "holiday":
        continue
    mor_nights.add(t["day"])
    s = t["dep_a1Kapisi"]
    lt = local(s)
    if lt.hour == 0 and 20 <= lt.minute <= 59 and t["far_a1Kapisi"] >= 1500:
        late.append((t["day"], t["src"], t["trip_id"], lt.strftime("%H:%M:%S")))
    elif lt.hour == 0 and t["far_a1Kapisi"] < 1500:
        late.append((t["day"], t["src"], t["trip_id"], lt.strftime("%H:%M:%S") + " (fragment)"))
sched_nights = sorted({d for d in mor_nights if any(n == "Mor Ring" and local(e).hour == 0 for e, n in departures(d))})
print("  non-holiday service days with any Mor-colored trip: %d; of those with a scheduled 00:30 departure: %d" % (len(mor_nights), len(sched_nights)))
print("  Mor-colored trip_ids leaving a1Kapisi between 00:00 and 00:59:", late)
print("  latest Mor-colored poll of each service day, distribution of local hour:minute bucket:")
lastpoll = {}
for t in trips:
    if t["family"] == "MOR" and t["period"] != "holiday":
        lastpoll[t["day"]] = max(lastpoll.get(t["day"], 0), t["t1"])
buckets = collections.Counter()
for d, ts in lastpoll.items():
    lt = local(ts)
    h = (lt.hour + 24) if lt.hour < 6 else lt.hour
    buckets[f"{h:02d}:{(lt.minute // 30) * 30:02d}"] += 1
print("   ", dict(sorted(buckets.items())))
