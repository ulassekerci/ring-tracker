#!/usr/bin/env python3
"""Step 3: ticket 06's baseline predictor, walked forward over the logged year, scored on every tracked trip as if
its tracker died at departure. Per line and semester status, against ticket 06's ghost-bus bar.

Usage (after passages.py; needs numpy):  python3 baseline.py > out/baseline.txt
Writes extract/profiles.pkl (the baseline profile of every trip, from earlier days only).

- Arrival error: estimate issued at the departure time, at every stop the trip reached (the last stop is the
  arrival), in minutes.
- Position error: along-route metres, each minute from the departure time until the trip arrived or was lost.
- Scored: trips whose profile rests on at least 8 past trips. Cells with fewer than 30 scored trips are shown but
  not held to the bar, as ticket 06 says.
"""
import collections
import numpy as np
import sdlib as S


def main():
    Dt = S.Data()
    prof = S.profiles(Dt)
    print("# baseline.py: ticket 06's predictor, walked forward, as a ghost bus from the departure time")
    rungs = collections.Counter((Dt.trips[n]["line"], Dt.trips[n]["status"], p["rung"] if p else "none")
                                for n, p in prof.items())
    thin = sum(1 for p in prof.values() if p is None or p["ntrips"] < S.MIN_TRIPS)
    print("usable trips %d; profile from fewer than 8 past trips (not scored) %d" % (len(prof), thin))
    print("\n## Which past trips the profile used (all usable trips)")
    for (lid, st, rung), c in sorted(rungs.items()):
        print("  %-12s %-3s %-28s %5d" % (S.SHORT[lid], st, rung, c))
    cells = collections.defaultdict(lambda: {"trips": 0, "arr": [], "sarr": [], "pos": []})
    for n, p in prof.items():
        if p is None or p["ntrips"] < S.MIN_TRIPS:
            continue
        tr, pa = Dt.trips[n], Dt.pas[n]
        lid = tr["line"]
        Om = p["Om"]
        R = Dt.reached[lid] & np.isfinite(pa["t"])
        R[0] = False
        err = (tr["T"] + Om[R] - pa["t"][R]) / 60.0
        m, tm, s_true = S.truth_positions(Dt, n)
        s_pred = S.pred_position(Om, Dt.key_s[lid], tm - tr["T"], Dt.lengths[lid])
        for c in ((lid, tr["status"]), ("all", tr["status"]), ("all", "all")):
            C = cells[c]
            C["trips"] += 1
            C["arr"].extend(np.abs(err))
            C["sarr"].extend(err)
            C["pos"].extend(np.abs(s_pred - s_true))
    print("\n## Ghost-bus accuracy of the baseline (bar: arrival p90 <= 4 min and position p90 <= 1.5 km)")
    print("  %-12s %-3s %6s %8s | %6s %6s %6s %8s | %6s %6s %6s | %s" % (
        "line", "st", "trips", "stops", "arr50", "arr90", "arr99", "bias50", "pos50", "pos90", "pos99", "bar"))
    for lid in S.LINES + ["all"]:
        for st in ("in", "out", "all"):
            C = cells.get((lid, st))
            if not C:
                continue
            a, pz = np.array(C["arr"]), np.array(C["pos"])
            held = C["trips"] >= S.MIN_CELL
            ok = S.pct(a) <= S.BAR_ARR and S.pct(pz) <= S.BAR_POS
            print("  %-12s %-3s %6d %8d | %6.1f %6.1f %6.1f %8.1f | %6.0f %6.0f %6.0f | %s" % (
                S.SHORT.get(lid, lid), st, C["trips"], len(a), S.pct(a, 50), S.pct(a), S.pct(a, 99),
                np.median(C["sarr"]), S.pct(pz, 50), S.pct(pz), S.pct(pz, 99),
                ("passes" if ok else "fails") if held else "under 30 trips"))


if __name__ == "__main__":
    main()
