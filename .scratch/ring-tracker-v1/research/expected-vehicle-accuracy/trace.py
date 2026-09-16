#!/usr/bin/env python3
"""Spot check: where a plate was around a departure (rows every ~2 min), to verify a replay error by eye.

Usage: python3 trace.py "06 DN 6789" 2026-04-29 10:30 11:00 [first stop id]
"""
import bisect
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rule  # noqa: E402
from common import TZ, hm, in_garage, stop_dist  # noqa: E402

S = rule.load()
plate, day, a, b = sys.argv[1:5]
fs = sys.argv[5] if len(sys.argv) > 5 else "a2Metro"
d = dt.date.fromisoformat(day)
ta = int(dt.datetime.combine(d, dt.time.fromisoformat(a), TZ).timestamp())
tb = int(dt.datetime.combine(d, dt.time.fromisoformat(b), TZ).timestamp())
P = S["plates"][plate]
i = bisect.bisect_left(P["ts"], ta)
last = None
while i < len(P["ts"]) and P["ts"][i] <= tb:
    t = P["ts"][i]
    if last is None or t - last >= 60 or i + 1 == len(P["ts"]) or P["ts"][i + 1] - t > 330:
        print("  %s %-4s listing %3d  %5.0f m from %s  %s %s" % (hm(t), P["src"][i], P["lid"][i], stop_dist(fs, P["lat"][i], P["lng"][i]), fs,
                                                                "GARAGE" if P["gar"][i] else "", P["fam"][i]))
        last = t
    i += 1
for s in S["trips_by_plate"].get(plate, []):
    if ta - 3600 <= s["ts"] <= tb + 3600:
        print("  trip start %s -> %s %s, arrive %s" % (hm(s["ts"]), s["dep"]["line"], s["dep"]["hhmm"], hm(s["arrive"])))
