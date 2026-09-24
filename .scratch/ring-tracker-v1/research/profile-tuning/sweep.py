#!/usr/bin/env python3
"""Step 1: sweep the profile's window, trip minimum and fallback, and score both bars under each rule.

Usage (needs numpy; about 2 min on 8 cores):  python3 sweep.py > out/sweep.txt
Writes extract/sweep.pkl (per rule, line, semester status and split: the p90s below), which choose.py reads.

Rules (ptlib.py has what each means):
- W 15, 20, 30, 45, 60 or 90 min, MIN 4, 8, 12, 20 or 30 trips, fallback "all" (ticket 06) or "widen";
- the MIN nearest past trips in service time (W 0, widen), MIN 4..30;
- the whole status (no window);
- beyond the ticket's knobs: only the last D service days (D 14..182, with W 30 and MIN 4, 8 or 12, either
  fallback; and W 15 or 60 with MIN 8, widen), the N most recent trips within +-30 min (widening until N), and the
  same schedule first;
- added after the first run: the fallback widens over the last D days only (W 30 / MIN 8 and W 15 / MIN 30, D 42, 91
  or 182), and the last D days (if they hold 8 trips) under W 15 / MIN 30.
Under each rule every usable trip's profile is rebuilt walk-forward, and so is ticket 20's pace (its pairs are read
against each trip's own profile, and its prior from the 7 days before).

Scored per rule, on ticket 06's 6,256 scored trips (the same trips for every rule):
- ghost bus (sdlib, baseline.py): arrival error at every reached stop, issued at the departure time; along-route
  position error each minute. Bar: arrival p90 <= 4 min and position p90 <= 1.5 km.
- tracked (trlib, judge.py): every minute from the leave-event, at every usable stop ahead, anchored at the latest
  known stop passage, without and with ticket 20's pace. Bar: p90 <= 2 min up to 10 min ahead, <= 4 min beyond.
  The horizon is taken from ticket 06's own estimate (W 30, MIN 8, no pace), so every rule is scored on the same
  estimates in each band, as ticket 20 did.
Splits: tuning (odd ISO weeks) and test (even ISO weeks); "all" is both.
"""
import collections
import itertools
import multiprocessing as mp
import os
import pickle

import numpy as np
import ptlib as P

WS = (15, 20, 30, 45, 60, 90)
MINS = (4, 8, 12, 20, 30)
RULES = [dict(W=W, MIN=M, fb=fb) for fb, W, M in itertools.product(("all", "widen"), WS, MINS)]
RULES += [dict(W=0, MIN=M, fb="widen") for M in MINS]
RULES += [dict(W=None, MIN=8, fb="all")]
KNOBS = len(RULES)
# beyond the ticket's knobs: recency and the same schedule (ptlib.py)
RULES += [dict(W=30, MIN=M, fb=fb, days=D) for fb in ("all", "widen") for M in (4, 8, 12)
          for D in (14, 28, 42, 56, 91, 182)]
RULES += [dict(W=W, MIN=8, fb="widen", days=D) for W in (15, 60) for D in (28, 56, 91)]
RULES += [dict(W=30, MIN=N, fb="widen", recent=N) for N in (8, 12, 20, 30)]
RULES += [dict(W=30, MIN=8, fb=fb, label=True) for fb in ("all", "widen")]
# added after the first run and the diagnosis (gray_pool.py): recency only where the window is thin, and recency on top
# of the best knob rule
RULES += [dict(W=W, MIN=M, fb="recent", fdays=D) for W, M in ((30, 8), (15, 30)) for D in (42, 91, 182)]
RULES += [dict(W=15, MIN=30, fb="widen", days=D, days_min=8) for D in (42, 91, 182)]
SPLITS = ("tune", "test", "all")
G = {}


def init():
    G["Dt"], G["ref"], G["scored"] = P.reference()
    G["hor"] = {}
    for n in G["scored"]:
        C = P.L.case(G["Dt"], G["ref"], n)
        if C is not None:
            G["hor"][n] = C["hor"]


def run(r):
    Dt, scored = G["Dt"], G["scored"]
    prof = P.build(Dt, r)
    E, ER = P.evidence(Dt, prof)
    acc = P.Acc()
    trips = collections.Counter()
    rungs = collections.Counter()
    for n in scored:
        tr = Dt.trips[n]
        lid, st = tr["line"], tr["status"]
        sp = "tune" if P.S.tuning_day(tr["day"]) else "test"
        rungs[(lid, st, prof[n]["rung"].split(", ")[-1])] += 1
        arr, pos = P.ghost(Dt, prof, n)
        C = P.L.case(Dt, prof, n)
        te = None
        if C is not None:
            pend = C["pend"]
            tq = C["tq"][None, :]
            hz = G["hor"][n][pend]
            pc, _ = P.J.pace(P.PACE, C, E, ER)
            base = np.abs(C["base"] - tq)[pend] / 60.0
            paced = np.abs(P.L.estimate(C, pc) - tq)[pend] / 60.0
            te = (hz, base, paced)
        for c in P.cells_of(lid, st):
            for s in (sp, "all"):
                k = c + (s,)
                trips[k + ("ghost",)] += 1
                acc.add(k + ("arr",), np.abs(arr))
                acc.add(k + ("sarr",), arr)
                acc.add(k + ("pos",), pos)
                if te is not None:
                    hz, base, paced = te
                    for z in (0, 1):
                        sel = hz == z
                        if sel.any():
                            trips[k + ("trk", z)] += 1
                            acc.add(k + ("base", z), base[sel])
                            acc.add(k + ("pace", z), paced[sel])
    summ = {}
    for (lid, st) in P.cell_rows():
        for s in SPLITS:
            k = (lid, st, s)
            if not trips[k + ("ghost",)]:
                continue
            d = {"ghost_trips": trips[k + ("ghost",)],
                 "arr90": P.pct(acc.get(k + ("arr",))), "bias": float(np.median(acc.get(k + ("sarr",)))),
                 "pos90": P.pct(acc.get(k + ("pos",)))}
            for z in (0, 1):
                d["trk_trips", z] = trips[k + ("trk", z)]
                d["base90", z] = P.pct(acc.get(k + ("base", z)))
                d["pace90", z] = P.pct(acc.get(k + ("pace", z)))
            summ[k] = d
    return P.rule_name(r), r, summ, rungs


def main():
    with mp.Pool(8, initializer=init) as pool:
        res = pool.map(run, RULES, chunksize=1)
    pickle.dump(res, open(os.path.join(P.EXTRACT, "sweep.pkl"), "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    print("# sweep.py: %d profile rules, both bars, walked forward; ticket 20's pace rebuilt under each rule" % len(res))
    print("# p90s in min (position in m). ghost: arrival p90 / position p90. tracked: p90 with the pace, up to 10 min /")
    print("# beyond 10 min ahead. Held cells: at least 30 trips in that split.")
    for s in SPLITS:
        print("\n## %s weeks" % {"tune": "Tuning (odd)", "test": "Test (even)", "all": "All"}[s])
        cols = [(lid, st) for lid, st in P.cell_rows() if lid != "all" or st == "all"]
        head = "  %-58s" % "rule"
        for lid, st in cols:
            head += " | %-24s" % ("%s %s" % (P.SHORT.get(lid, lid), st))
        print(head)
        for i, (name, r, summ, _) in enumerate(res):
            if i == KNOBS:
                print("  -- beyond the ticket's knobs: recency and the same schedule --")
            line = "  %-58s" % name
            for lid, st in cols:
                d = summ.get((lid, st, s))
                if d is None:
                    line += " | %-24s" % "-"
                    continue
                line += " | %3.1f %4.0f %4.2f %4.2f %3d" % (d["arr90"], d["pos90"], d["pace90", 0], d["pace90", 1],
                                                           min(d["ghost_trips"], 999))
            print(line)
    print("\n## Gri Sabah and Gri Akşam out of semester: which rung answered, per rule (scored trips, all weeks)")
    for name, r, summ, rungs in res:
        out = []
        for lid in ("gray-day", "gray-night"):
            c = {k[2]: v for k, v in rungs.items() if k[0] == lid and k[1] == "out"}
            out.append("%s: %s" % (P.SHORT[lid], ", ".join("%s %d" % kv for kv in sorted(c.items()))))
        print("  %-58s %s" % (name, " | ".join(out)))


if __name__ == "__main__":
    main()
