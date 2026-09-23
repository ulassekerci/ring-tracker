#!/usr/bin/env python3
"""Step 2: choose a profile rule on tuning weeks (odd ISO weeks) and show how every rule does on test weeks.

Usage (after sweep.py):  python3 choose.py > out/choose.txt

Reads extract/sweep.pkl. For each rule and split, over the cells held in that split (at least 30 trips) other than
Gri Sabah out of semester:
- mean: the mean change of p90 against ticket 06 (W 30, MIN 8, then all), over the cells and the four bar numbers
  (ghost-bus arrival, ghost-bus position, tracked with the pace up to 10 min and beyond), as exp(mean log ratio) - 1;
- worst: the largest single increase;
- new fails: bar numbers that fail where ticket 06 passes.
Gri Sabah out of semester is shown on its own: its four p90s and "gap", the largest p90 / bar (at most 1.00 passes).

Choice, on tuning weeks only:
1. no new fails on the other cells;
2. Gri Sabah out of semester passes (gap <= 1.00), if any rule does;
3. the lowest mean on the other cells.
It is made twice: among the ticket's knobs only (window, minimum, fallback), and among all rules.
"""
import math
import os
import pickle

import numpy as np
import ptlib as P

MET = [("arr90", None, 4.0), ("pos90", None, 1500.0), ("pace90", 0, 2.0), ("pace90", 1, 4.0)]
GSO = ("gray-day", "out")
KNOB_KEYS = {"W", "MIN", "fb"}


def v(d, m):
    return d[m[0]] if m[1] is None else d[m[0], m[1]]


def score(summ, ref, s):
    held = [c for c in P.cell_rows() if c[0] != "all" and (c + (s,)) in ref and ref[c + (s,)]["ghost_trips"] >= 30]
    logs, worst, fails = [], -1.0, []
    for c in held:
        if c == GSO:
            continue
        d, d0 = summ[c + (s,)], ref[c + (s,)]
        for m in MET:
            x, x0 = v(d, m), v(d0, m)
            logs.append(math.log(x / x0))
            worst = max(worst, x / x0 - 1)
            if x > m[2] and x0 <= m[2]:
                fails.append("%s %s %s" % (P.SHORT[c[0]], c[1], m[0] if m[1] is None else "tracked %s" %
                                           ("<=10" if m[1] == 0 else ">10")))
    g = summ[GSO + (s,)]
    gap = max(v(g, m) / m[2] for m in MET)
    return {"mean": math.exp(np.mean(logs)) - 1, "worst": worst, "fails": fails, "gso": g, "gap": gap,
            "held": held, "n_gso": g["ghost_trips"]}


def main():
    res = pickle.load(open(os.path.join(P.EXTRACT, "sweep.pkl"), "rb"))
    ref = [x for x in res if x[1] == P.REF][0][2]
    rows = []
    for name, r, summ, _ in res:
        knobs = set(r) <= KNOB_KEYS
        rows.append((name, r, knobs, {s: score(summ, ref, s) for s in ("tune", "test", "all")}))
    print("# choose.py: %d rules; chosen on tuning weeks (odd ISO weeks), shown on test weeks and all weeks" % len(rows))
    t = rows[0][3]
    for s in ("tune", "test", "all"):
        print("held cells, %s weeks: %s; Gri Sabah out of semester has %d trips" % (
            s, ", ".join("%s %s" % (P.SHORT[c[0]], c[1]) for c in t[s]["held"]), t[s]["n_gso"]))
    print("\nColumns per split: mean / worst change on the other held cells, new fails, and Gri Sabah out of semester:")
    print("arrival p90, position p90, tracked p90 with the pace <=10 / >10 min, gap (largest p90 / bar).")

    def show(title, sel):
        print("\n## %s, sorted by the tuning-week mean on the other cells" % title)
        print("  %-52s | %-50s | %-50s | %s" % ("rule", "tuning weeks", "test weeks", "all weeks"))
        for name, r, knobs, sc in sorted(sel, key=lambda x: x[3]["tune"]["mean"]):
            out = []
            for s in ("tune", "test", "all"):
                d = sc[s]
                g = d["gso"]
                out.append("%+5.1f%% %+5.1f%% %d | %3.1f %4.0f %4.2f %4.2f %4.2f" % (
                    100 * d["mean"], 100 * d["worst"], len(d["fails"]), g["arr90"], g["pos90"], g["pace90", 0],
                    g["pace90", 1], d["gap"]))
            print("  %-52s | %s" % (name, " | ".join(out)))

    show("The ticket's knobs: window, minimum, fallback", [x for x in rows if x[2]])
    show("Beyond the knobs: recency and the same schedule", [x for x in rows if not x[2]])

    print("\n## Choice on tuning weeks")
    for title, sel in (("the ticket's knobs only", [x for x in rows if x[2]]), ("all rules", rows)):
        ok = [x for x in sel if not x[3]["tune"]["fails"]]
        passing = [x for x in ok if x[3]["tune"]["gap"] <= 1.0]
        pool = passing or ok
        best = min(pool, key=lambda x: x[3]["tune"]["mean"])
        print("  %s: %d rules without new fails, %d of them pass Gri Sabah out of semester on tuning weeks" % (
            title, len(ok), len(passing)))
        print("    chosen: %s (tuning-week mean %+.1f%%, Gri Sabah out gap %.2f)" % (
            best[0], 100 * best[3]["tune"]["mean"], best[3]["tune"]["gap"]))
        runners = sorted(pool, key=lambda x: x[3]["tune"]["mean"])[:6]
        for x in runners:
            print("      %-52s tuning mean %+5.1f%%, gap %.2f | test mean %+5.1f%%, gap %.2f, new fails: %s" % (
                x[0], 100 * x[3]["tune"]["mean"], x[3]["tune"]["gap"], 100 * x[3]["test"]["mean"],
                x[3]["test"]["gap"], ", ".join(x[3]["test"]["fails"]) or "none"))
    allw = sorted(rows, key=lambda x: x[3]["all"]["gap"])
    print("\n## Gri Sabah out of semester on all weeks (59 trips, the only split where it is held): the smallest gaps")
    print("  rules that pass all four numbers on all weeks: %s" % (
        ", ".join(x[0] for x in allw if x[3]["all"]["gap"] <= 1.0) or "none"))
    for x in allw[:8]:
        g = x[3]["all"]["gso"]
        print("    %-58s %3.1f %4.0f %4.2f %4.2f gap %.2f" % (x[0], g["arr90"], g["pos90"], g["pace90", 0],
                                                            g["pace90", 1], x[3]["all"]["gap"]))


if __name__ == "__main__":
    main()
