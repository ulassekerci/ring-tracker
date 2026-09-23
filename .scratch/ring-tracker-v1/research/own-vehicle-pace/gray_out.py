#!/usr/bin/env python3
"""Side check: why Gri Sabah and Gri Akşam out of semester miss the tracked-bus bar beyond 10 min.

Usage (needs numpy and the extract, see tracked_baseline.py):  python3 gray_out.py > out/gray_out.txt

Per gray line, semester status, month and schedule label, over the scored tracked trips: how long the trips took
from the leave-event to the arrival (median, arrived trips only), how long their ticket 06 profiles said (median),
which of ticket 06's fallbacks answered, and how many trips were lost before arriving.
"""
import collections

import numpy as np
import trlib as L


def main():
    Dt, prof, _, scored = L.load()
    print("# gray_out.py: gray trips against their profiles, per semester status and month (scored tracked trips)")
    for lid in ("gray-day", "gray-night"):
        print("\n## %s" % L.SHORT[lid])
        print("  %-3s %-7s %-20s %5s %5s | %9s %9s | %s" % ("st", "month", "label", "trips", "lost", "took p50",
                                                          "profile", "profile from"))
        by = collections.defaultdict(list)
        for n in scored:
            tr = Dt.trips[n]
            if tr["line"] != lid:
                continue
            by[(tr["status"], tr["day"].strftime("%Y-%m"), tr["label"])].append(n)
        for k in sorted(by):
            ns = by[k]
            took = [(Dt.trips[n]["arrive"] - Dt.trips[n]["leave"]) / 60 for n in ns if Dt.trips[n]["arrive"]]
            pro = [(prof[n]["Om"][-1] - prof[n]["Om"][0]) / 60 for n in ns]
            rungs = collections.Counter(prof[n]["rung"] for n in ns)
            print("  %-3s %-7s %-20s %5d %5d | %9s %9.1f | %s" % (
                k[0], k[1], k[2], len(ns), len(ns) - len(took),
                "%.1f" % np.median(took) if took else "-", np.median(pro),
                ", ".join("%s %d" % (r, c) for r, c in rungs.most_common())))


if __name__ == "__main__":
    main()
