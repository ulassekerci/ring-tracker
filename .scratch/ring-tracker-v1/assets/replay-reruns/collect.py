#!/usr/bin/env python3
"""Step 1: every error the replay scores, with its service day, for the predictor v1 uses (ticket 21's profile:
+-30 min, 8 trips, then widen, last 182 days; ticket 20's pace). The replay walks forward, so a trip's errors never
depend on later days: a rerun on any night is these same rows, cut at that night.

Rows kept:
- ghost bus: |arrival error| (min) at every reached stop, issued at the departure time, with how far into the trip
  the profile puts that stop (min after the departure time);
- tracked bus: |arrival error| (min) of every estimate, each minute from the leave-event, with how far ahead the
  paced estimate is (min) and its horizon band (0 = up to 10 min ahead, 1 = beyond) by ticket 06's unpaced estimate
  ("hz") and by the paced estimate the map shows ("hz_own").

Needs numpy and research/profile-tuning (commit 5abefec) checked out with its extract/ (see its ptlib.py).

Usage (about 10 s):  PT=<.../research/profile-tuning> python3 collect.py   (writes extract/rows.npz)
"""
import collections
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("PT", os.path.join(HERE, "..", "..", "research", "profile-tuning")))
import ptlib as P  # noqa: E402

R182 = dict(W=30, MIN=8, fb="widen", days=182)


def main():
    Dt, ref, scored = P.reference()
    prof = P.build(Dt, R182)
    E, ER = P.evidence(Dt, prof)
    G, T = collections.defaultdict(list), collections.defaultdict(list)
    for n in scored:
        tr, pa = Dt.trips[n], Dt.pas[n]
        cell = P.CELLS.index((tr["line"], tr["status"]))
        day = tr["day"].toordinal()
        arr, _ = P.ghost(Dt, prof, n)
        R = Dt.reached[tr["line"]] & np.isfinite(pa["t"])
        R[0] = False
        k = len(arr)
        G["err"].append(np.abs(arr)); G["off"].append(prof[n]["Om"][R] / 60.0)
        G["cell"].append(np.full(k, cell)); G["day"].append(np.full(k, day)); G["n"].append(np.full(k, n))
        C = P.L.case(Dt, prof, n)
        Cref = P.L.case(Dt, ref, n)
        if C is None or Cref is None:
            continue
        pend = C["pend"]
        pc, _ = P.J.pace(P.PACE, C, E, ER)
        est = P.L.estimate(C, pc)
        ahead = est - C["tk"][:, None]
        k = int(pend.sum())
        T["err"].append(np.abs(est - C["tq"][None, :])[pend] / 60.0)
        T["ahead"].append(ahead[pend] / 60.0)
        T["hz"].append(Cref["hor"][pend]); T["hz_own"].append((ahead > P.L.HOR)[pend].astype(np.int8))
        T["cell"].append(np.full(k, cell)); T["day"].append(np.full(k, day)); T["n"].append(np.full(k, n))
    G = {k: np.concatenate(v) for k, v in G.items()}
    T = {k: np.concatenate(v) for k, v in T.items()}
    os.makedirs(os.path.join(HERE, "extract"), exist_ok=True)
    np.savez_compressed(
        os.path.join(HERE, "extract", "rows.npz"),
        short=np.array(["%s %s" % (P.SHORT.get(c[0], c[0]), c[1]) for c in P.CELLS]),
        g_err=G["err"], g_off=G["off"], g_cell=G["cell"], g_day=G["day"], g_n=G["n"],
        t_err=T["err"], t_ahead=T["ahead"], t_cell=T["cell"], t_day=T["day"], t_n=T["n"], t_hz=T["hz"],
        t_hz_own=T["hz_own"])
    print("ghost rows %d, tracked rows %d, trips %d" % (len(G["err"]), len(T["err"]), len(scored)))


if __name__ == "__main__":
    main()
