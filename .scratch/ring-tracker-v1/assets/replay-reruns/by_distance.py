#!/usr/bin/env python3
"""Step 3: where a line's error comes from. Arrival error p90 (min) per line and semester status, all weeks, by how
far the estimate reaches:
- ghost bus: by how far into the trip the stop is (min after the departure time, from the profile);
- tracked bus: by how far ahead the paced estimate is (min).
Each cell is p90 with the share of that line's rows in the band. Lines with under 30 scored trips are marked '.'.

Then the bars a looser limit would change: on every night of the record (all history), the line and status verdicts
that fail at 4 min and would pass at 4.5 or 5 min.

Usage (needs numpy; a few seconds):  python3 by_distance.py > out/by_distance.txt
"""
import datetime as dt
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
Z = np.load(os.path.join(HERE, "extract", "rows.npz"))
SHORT = [str(s) for s in Z["short"]]
BANDS = ((0, 10), (10, 20), (20, 30), (30, 99))
MIN_TRIPS = 30


def p90(x):
    return float(np.percentile(x, 90)) if len(x) else float("nan")


def table(title, cell, x, err, n):
    print("\n## %s" % title)
    print("  %-16s %5s  %-6s %s" % ("", "trips", "all", " ".join("%-13s" % ("%d-%d min" % b if b[1] < 99 else "over %d min" % b[0])
                                                              for b in BANDS)))
    for c, name in enumerate(SHORT):
        m = cell == c
        trips = len(np.unique(n[m]))
        cols = []
        for lo, hi in BANDS:
            b = m & (x > lo) & (x <= hi)
            cols.append("%-13s" % ("%5.2f (%2.0f%%)" % (p90(err[b]), 100 * b.sum() / max(m.sum(), 1)) if b.sum() >= 50 else "-"))
        print("  %-16s %5d%s %-6.2f %s" % (name, trips, "." if trips < MIN_TRIPS else " ", p90(err[m]), " ".join(cols)))


def main():
    print("# by_distance.py: arrival error p90 (min) by how far the estimate reaches, all weeks; (share of the line's rows)")
    table("Ghost bus, by minutes into the trip", Z["g_cell"], Z["g_off"], Z["g_err"], Z["g_n"])
    table("Tracked bus, by minutes ahead (paced estimate)", Z["t_cell"], Z["t_ahead"], Z["t_err"], Z["t_n"])

    print("\n## Nights a verdict fails at 4 min but would pass at a looser bar (all history, rerun nightly, lines with"
          " at least 30 trips)")
    first, last = int(Z["g_day"].min()), int(Z["g_day"].max())
    for key, cell, day, err, n, pick in (
            ("ghost", Z["g_cell"], Z["g_day"], Z["g_err"], Z["g_n"], None),
            (">10", Z["t_cell"], Z["t_day"], Z["t_err"], Z["t_n"], Z["t_hz_own"] == 1)):
        for c, name in enumerate(SHORT):
            m = cell == c
            trip_days = np.sort(day[m][np.unique(n[m], return_index=True)[1]])
            if pick is not None:
                m = m & pick
            order = np.argsort(day[m], kind="stable")
            d, e = day[m][order], err[m][order]
            fails = {4.0: [], 4.5: [], 5.0: []}
            for night in range(first, last + 1):
                if np.searchsorted(trip_days, night, "right") < MIN_TRIPS:
                    continue
                v = p90(e[:np.searchsorted(d, night, "right")])
                for bar in fails:
                    if v > bar:
                        fails[bar].append((night, v))
            if fails[4.0]:
                f = fails[4.0]
                print("  %-16s %-5s fails at 4 min on %3d nights (%s .. %s, worst %.2f); at 4.5 min on %d, at 5 min on %d" % (
                    name, key, len(f), dt.date.fromordinal(f[0][0]), dt.date.fromordinal(f[-1][0]),
                    max(v for _, v in f), len(fails[4.5]), len(fails[5.0])))


if __name__ == "__main__":
    main()
