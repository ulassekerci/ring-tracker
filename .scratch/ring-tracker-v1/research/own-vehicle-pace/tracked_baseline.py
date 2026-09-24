#!/usr/bin/env python3
"""Step 1: ticket 06's arrival estimates for tracked trips, walked forward over the logged year, against its
tracked-bus bar: arrival p90 <= 2 min for stops up to 10 min ahead and <= 4 min beyond, per line and semester status.

Usage (needs numpy):  python3 tracked_baseline.py > out/tracked_baseline.txt

Input: extract/trips.pkl, extract/passages.pkl and extract/profiles.pkl, copied unchanged from ticket 11's extract
(branch research/same-day-adjustment: extract.sh, trips.py, passages.py, baseline.py). They hold the 6,387 tracked
trips of 2025-09-25..2026-09-13 under ticket 18's start rule, their stop passages under ticket 06's rules and ticket
17's projection, and each trip's ticket 06 profile from earlier service days only. To rebuild them, run that
branch's scripts in that order and copy the three files into extract/.

trlib.py's docstring has the estimate. Scored: trips whose profile rests on at least 8 past trips (6,256), every
minute from the leave-event, at every usable stop still ahead. Error = estimate - true time (positive: the bus came
earlier than estimated). Cells with fewer than 30 trips are shown but not held to the bar, as ticket 06 says. A trip
counts towards a horizon's cell if it has at least one estimate in that horizon.
"""
import collections

import numpy as np
import trlib as L

BANDS = [(0, 2), (2, 5), (5, 10), (10, 15), (15, 20), (20, 30), (30, 99)]


def main():
    Dt, prof, E, scored = L.load()
    err = {"passage": collections.defaultdict(list), "fix": collections.defaultdict(list)}
    trips = collections.defaultdict(set)
    band = collections.defaultdict(list)
    true_band = collections.defaultdict(list)
    floor = collections.Counter()
    n_issue = n_case = 0
    for n in scored:
        C = L.case(Dt, prof, n)
        if C is None:
            continue
        n_case += 1
        n_issue += len(C["tk"])
        pend = C["pend"]
        tq = C["tq"][None, :]
        for anchor in ("passage", "fix"):
            x = (L.estimate(C, None, anchor) - tq)[pend] / 60.0
            h = C["hor"][pend]
            for hz in (0, 1):
                for key in ((C["lid"], C["st"], hz), ("all", C["st"], hz), ("all", "all", hz)):
                    err[anchor][key].append(x[h == hz])
            if anchor == "passage":
                for hz in (0, 1):
                    if (h == hz).any():
                        for key in ((C["lid"], C["st"], hz), ("all", C["st"], hz), ("all", "all", hz)):
                            trips[key].add(n)
                ahead = ((C["base"] - C["tk"][:, None])[pend]) / 60.0
                truly = ((tq - C["tk"][:, None])[pend]) / 60.0
                for lo, hi in BANDS:
                    for lid in (C["lid"], "all"):
                        band[(lid, lo)].append(x[(ahead > lo) & (ahead <= hi)] if lo else x[ahead <= hi])
                        true_band[(lid, lo)].append(x[(truly > lo) & (truly <= hi)] if lo else x[truly <= hi])
                raw = (C["ta"][:, None] + C["Oq"][None, :] - C["Oa"][:, None])
                floor["floored"] += int(((raw < C["tk"][:, None]) & pend).sum())
                floor["all"] += int(pend.sum())
    print("# tracked_baseline.py: ticket 06's tracked-trip arrival estimates, walked forward, all weeks")
    print("scored trips %d, with a stop ahead to score %d; issue times %d; estimates %d" % (
        len(scored), n_case, n_issue, floor["all"]))
    print("estimates raised to the issue time (the bus is later than the profile says, so the estimate would be in")
    print("the past): %d (%.1f%%)" % (floor["floored"], 100.0 * floor["floored"] / floor["all"]))

    print("\n## Against ticket 06's tracked-bus bar (p90 <= 2 min up to 10 min ahead, <= 4 min beyond)")
    print("## Anchor: the latest known stop passage (ticket 06 as written). Error in min; bias = median of")
    print("## estimate - truth. The last column is the same p90 anchored at the latest fix instead.")
    print("  %-12s %-3s %-9s %6s %8s | %5s %5s %5s %6s | %-14s | %s" % (
        "line", "st", "horizon", "trips", "estim.", "p50", "p90", "p99", "bias", "bar", "p90 fix"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for hz in (0, 1):
                key = (lid, st, hz)
                if key not in err["passage"]:
                    continue
                x = np.concatenate(err["passage"][key])
                if not len(x):
                    continue
                xf = np.concatenate(err["fix"][key])
                a = np.abs(x)
                nt = len(trips[key])
                p90 = L.pct(a)
                verdict = ("passes" if p90 <= L.BAR[hz] else "FAILS") if nt >= L.MIN_CELL else "under 30 trips"
                print("  %-12s %-3s %-9s %6d %8d | %5.2f %5.2f %5.2f %6.2f | %-14s | %5.2f" % (
                    L.SHORT.get(lid, lid), st, L.HNAME[hz], nt, len(a), L.pct(a, 50), p90, L.pct(a, 99),
                    np.median(x), verdict, L.pct(np.abs(xf))))

    for title, B in (("how far ahead the estimate puts the stop", band), ("how far ahead the stop truly was", true_band)):
        print("\n## p90 (min) by %s, all semester statuses (estimates in brackets)" % title)
        print("  %-12s %s" % ("line", "  ".join("%11s" % ("%d-%d" % (lo, hi) if hi < 99 else "> %d" % lo)
                                                for lo, hi in BANDS)))
        for lid in L.LINES + ["all"]:
            cells = []
            for lo, hi in BANDS:
                x = np.concatenate(B[(lid, lo)]) if B[(lid, lo)] else np.zeros(0)
                cells.append("%4.2f (%5s)" % (L.pct(np.abs(x)), "%dk" % round(len(x) / 1000) if len(x) >= 1000
                                             else str(len(x))) if len(x) else "%11s" % "-")
            print("  %-12s %s" % (L.SHORT.get(lid, lid), "  ".join(cells)))


if __name__ == "__main__":
    main()
