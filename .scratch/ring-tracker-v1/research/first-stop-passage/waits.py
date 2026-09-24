#!/usr/bin/env python3
"""Step 3: where buses wait before departing, relative to the first stop's point.

Usage (after first.py; needs numpy):  python3 waits.py > out/waits.txt

Reads extract/first.pkl. first.py finds runs of fixes each under 5 m from the previous one spanning at least 20 s
(turnlib.stationary_clusters, ticket 17's dwell rule), among the fixes within 150 m of the first stop before the
leave-event (first.py's dwell run). A single fix repeated over one ordinary fix interval (22-31 s) already spans
20 s, so a 20 s run is often just the bus's last fix before it moved off. Here a wait is a run of at least 60 s
(fslib.WAIT_MIN); the 20-60 s runs are counted on their own. Per era, first stop and line:
- the share of trips with no wait (the bus did not stand within 150 m for a minute before departing);
- the last wait before the leave-event, and the longest one: straight-line distance from the stop's point (m),
  along-route position on the extended path (m, negative = before the stop's point, on the road in), side (m from the
  route, positive = to its right), how long it lasted (s, first row of its first fix to last row of its last fix);
- when the bus moved off: the last wait's end to the leave-event (s), and the gap from its last fix's first row to the
  next fix (s), which is the gap the stop's point and departed mark are bracketed across when the bus waits at the
  point;
- the 20-60 s runs after the last wait: how many trips have one, where they sit, and how many are a single fix;
- where along the route the last wait sits, in bins.
"""
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fslib as F  # noqa: E402

ERAS = ("Sep 2025-Jan 2026", "from 2026-02-08")
LINES_AT = {s: [l for l in F.LINES if F.FIRST[l] == s] for s in F.STOPS}
BINS = [-1e9, -20, -10, 0, 10, 20, 40, 1e9]
BIN_NAMES = ["< -20", "-20..-10", "-10..0", "0..10", "10..20", "20..40", "> 40"]


def era(r):
    return ERAS[1] if r["day"] >= F.FROM else ERAS[0]


def groups(res, e):
    for s in F.STOPS:
        rs = [r for r in res if r["stop"] == s and era(r) == e]
        yield s, rs
        if len(LINES_AT[s]) > 1:
            for l in LINES_AT[s]:
                yield "  " + F.SHORT[l], [r for r in rs if r["line"] == l]


def q(a, ps=(10, 50, 90), fmt="%5.1f"):
    a = np.asarray(a, float)
    a = a[np.isfinite(a)]
    if not len(a):
        return " / ".join(["    -"] * len(ps))
    return " / ".join(fmt % v for v in np.percentile(a, ps))


def main():
    res = pickle.load(open(os.path.join(F.EXTRACT, "first.pkl"), "rb"))
    print("# waits.py: where buses wait before departing, relative to the first stop's point")
    print("# a wait is a run of fixes each under 5 m from the previous one spanning at least %.0f s" % F.WAIT_MIN)
    for e in ERAS:
        print("\n# ================ %s" % e)
        print("\n## The last wait before the leave-event: trips | no wait within 150 m | distance from the stop's point")
        print("## p10 / p50 / p90 (m) | along the route (m, - = before the point) | side (m, + = right of the route)")
        for lab, rs in groups(res, e):
            W = [F.waits(r)[-1] for r in rs if F.waits(r)]
            print("  %-13s %5d | %5.1f%% | %s | %s | %s" % (
                lab, len(rs), 100 * np.mean([not F.waits(r) for r in rs]), q([w["d"] for w in W]),
                q([w["u"] for w in W], fmt="%+5.1f"), q([w["off"] for w in W], fmt="%+5.1f")))
        print("\n## The last wait: how long p10 / p50 / p90 (s) | its end to the leave-event p10 / p50 / p90 (s) |")
        print("## its last fix to the next fix p50 / p90 / max (s) | waits per trip p50 / p90")
        for lab, rs in groups(res, e):
            W = [(r, F.waits(r)[-1]) for r in rs if F.waits(r)]
            print("  %-13s %s | %s | %s | %s" % (
                lab, q([w["span"] for _, w in W], fmt="%4.0f"), q([r["leave"] - w["t1"] for r, w in W], fmt="%4.0f"),
                q([w["next"] - w["tlast"] for _, w in W], (50, 90, 100), "%4.0f"),
                q([len(F.waits(r)) for r in rs], (50, 90), "%2.0f")))
        print("\n## The longest wait: distance p10 / p50 / p90 (m) | along the route (m) | how long p10 / p50 / p90 (s) |")
        print("## the same wait as the last one")
        for lab, rs in groups(res, e):
            W = [(r, max(F.waits(r), key=lambda w: w["span"])) for r in rs if F.waits(r)]
            print("  %-13s %s | %s | %s | %5.1f%%" % (
                lab, q([w["d"] for _, w in W]), q([w["u"] for _, w in W], fmt="%+5.1f"),
                q([w["span"] for _, w in W], fmt="%4.0f"), 100 * np.mean([w is F.waits(r)[-1] for r, w in W])))
        print("\n## 20-60 s runs after the last wait (or anywhere, with no wait): trips with one | the last one along")
        print("## the route p10 / p50 / p90 (m) | a single fix | how long p50 / p90 (s)")
        for lab, rs in groups(res, e):
            S = []
            for r in rs:
                wl = F.waits(r)
                t_after = wl[-1]["t1"] if wl else -np.inf
                short = [w for w in r["waits"] if w["span"] < F.WAIT_MIN and w["t0"] > t_after]
                if short:
                    S.append(short[-1])
            print("  %-13s %5.1f%% | %s | %5.1f%% | %s" % (
                lab, 100 * len(S) / max(len(rs), 1), q([w["u"] for w in S], fmt="%+5.1f"),
                100 * np.mean([w["nfix"] == 1 for w in S]) if S else np.nan, q([w["span"] for w in S], (50, 90),
                                                                              "%3.0f")))
        print("\n## Along the route, the last wait's position in bins (m; share of trips with a wait)")
        print("  %-13s %s" % ("", " ".join("%8s" % b for b in BIN_NAMES)))
        for lab, rs in groups(res, e):
            u = np.array([F.waits(r)[-1]["u"] for r in rs if F.waits(r)])
            u = u[np.isfinite(u)]
            h = np.histogram(u, BINS)[0] / max(len(u), 1)
            print("  %-13s %s" % (lab, " ".join("%7.1f%%" % (100 * x) for x in h)))


if __name__ == "__main__":
    main()
