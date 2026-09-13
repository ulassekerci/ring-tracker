#!/usr/bin/env python3
"""Step 3: profile trips: sources, families, weekdays per family, start offsets vs nearest departure."""
import collections
import sys

sys.path.insert(0, __import__("os").path.dirname(__file__))
from common import FAMILY, FIRST_STOP, LINE_FAMILY, departures, load_trips, local  # noqa: E402

trips = load_trips()
print("trips", len(trips), collections.Counter(t["src"] for t in trips))
print("multi-plate trips", sum(1 for t in trips if len(t["plates"]) > 1))
print("multi-family trips", collections.Counter((t["src"], tuple(sorted(t["families"]))) for t in trips if len(t["families"]) > 1))
print()

print("== trips per family x period x src")
c = collections.Counter((t["family"], t["period"], t["src"]) for t in trips)
for k in sorted(c):
    print(" ", k, c[k])
print()

print("== weekday (0=Mon) x family, history+archive, by period")
for per in ("default", "temporary", "holiday"):
    c = collections.Counter((t["family"], t["day"].weekday()) for t in trips if t["period"] == per)
    for fam in ("SK", "KAH", "LAC", "MOR", "GRAY"):
        print(f"  {per:9} {fam:4}", [c[(fam, d)] for d in range(7)])
print()

print("== start offset (t0 - nearest same-family departure, weekend rule ignored), minutes, history only")
for per in ("default", "temporary"):
    for fam in ("SK", "KAH", "LAC", "MOR", "GRAY"):
        offs = []
        for t in trips:
            if t["src"] != "history" or t["period"] != per or t["family"] != fam:
                continue
            deps = [e for e, n in departures(t["day"], weekend_rule=False) if LINE_FAMILY[n] == fam]
            if not deps:
                continue
            e = min(deps, key=lambda e: abs(t["t0"] - e))
            offs.append((t["t0"] - e) / 60)
        if not offs:
            continue
        offs.sort()
        q = lambda p: round(offs[min(len(offs) - 1, int(p * len(offs)))], 1)
        hist = collections.Counter(int(o // 1) for o in offs)
        print(f"  {per:9} {fam:4} n={len(offs)} p1={q(.01)} p5={q(.05)} p50={q(.5)} p95={q(.95)} p99={q(.99)} min={round(offs[0],1)} max={round(offs[-1],1)}")
        print("     hist(min):", {k: hist[k] for k in sorted(hist)})
