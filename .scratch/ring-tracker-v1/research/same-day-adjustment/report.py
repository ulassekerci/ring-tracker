#!/usr/bin/env python3
"""Step 6: choose same-day signals on tuning weeks, judge them on test weeks.

Usage (after tune.py; needs numpy):  python3 report.py > out/report.txt

- Cut = 1 - adjusted p90 / baseline p90, both on the same issue times: those where the adjustment applies (at least
  5 min of undecayed profile time read). A negative cut means the adjustment made estimates worse.
- Choice: per scope, the variant with the largest cut in pooled arrival-at-T p90 (all lines and statuses) on tuning
  weeks, among variants applying to at least 30 tuning trips. The same again by live arrival p90.
- Per-cell choice: per scope and per line and status, the variant with the largest cut on that cell's tuning weeks
  (cells with at least 30 applying tuning trips), judged on the same cell's test weeks. This is the most generous
  reading of "on the lines it applies to".
"""
import os
import pickle

import numpy as np
import sdlib as S
from tune import p90

X = pickle.load(open(os.path.join(S.EXTRACT, "tune.pkl"), "rb"))
H, GRID, APPLY, CELLS = X["H"], X["GRID"], X["APPLY"], X["CELLS"]
AB, PB = X["ARR_BIN"], X["POS_BIN"]
A_OF = [APPLY.index((v["scope"], v["W"])) for v in GRID]
WIDTH = {"arrT": AB, "live": AB, "pos": PB}
TUNE, TEST = 0, 1


def name(V):
    W = "day" if V["W"] >= 24 * 60 else "%d" % V["W"]
    return "%-7s W %-3s h %-4s K %-2d clip %s" % (V["scope"], W, V["h"] or "none", V["K"], V["clip"] or "none")


def cells_of(lid, st):
    return [i for i, (l, s) in enumerate(CELLS) if (lid == "all" or l == lid) and (st == "all" or s == st)]


def res(v, metric, cs, sp):
    """(baseline p90, adjusted p90, cut) on cells cs, split sp. Minutes for arrival, metres for position."""
    a = A_OF[v]
    hb = H[metric + "_base"][a][cs][:, sp].sum(0)
    ha = H[metric][v][cs][:, sp].sum(0)
    unit = 60.0 if metric != "pos" else 1.0
    b, x = p90(hb, WIDTH[metric]) / unit, p90(ha, WIDTH[metric]) / unit
    return b, x, 1 - x / b if b == b and b > 0 else np.nan


def trips(v, cs, sp):
    return int(H["trips"][A_OF[v]][cs][:, sp].sum()), int(H["trips_all"][cs][:, sp].sum())


def best(scope, metric, cs, sp, min_trips=S.MIN_CELL):
    top = None
    for v, V in enumerate(GRID):
        if V["scope"] != scope or trips(v, cs, sp)[0] < min_trips:
            continue
        cut = res(v, metric, cs, sp)[2]
        if cut == cut and (top is None or cut > top[1]):
            top = (v, cut)
    return top


def table(v, sp):
    print("  %-12s %-3s %11s | %5s %5s %5s | %5s %5s %5s | %6s %6s %5s" % (
        "line", "st", "applies", "arrT", "adj", "cut", "live", "adj", "cut", "pos", "adj", "cut"))
    for lid in S.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            cs = cells_of(lid, st)
            ta, tt = trips(v, cs, sp)
            if tt == 0:
                continue
            r = [res(v, m, cs, sp) for m in ("arrT", "live", "pos")]
            thin = " (under 30)" if ta < S.MIN_CELL else ""
            print("  %-12s %-3s %4d/%-4d%3.0f%% | %5.1f %5.1f %4.0f%% | %5.1f %5.1f %4.0f%% | %6.0f %6.0f %4.0f%%%s" % (
                S.SHORT.get(lid, lid), st, ta, tt, 100.0 * ta / tt, *r[0][:2], 100 * r[0][2], *r[1][:2],
                100 * r[1][2], *r[2][:2], 100 * r[2][2], thin))


def main():
    allc = cells_of("all", "all")
    print("# report.py: same-day adjustment, chosen on tuning weeks, judged on test weeks")
    print("scored trips: tuning weeks %d, test weeks %d" % (H["trips_all"][:, TUNE].sum(), H["trips_all"][:, TEST].sum()))
    print("\n## Baseline on every scored trip, all weeks (should match baseline.py): arrival p90 at T (min), position")
    print("## p90 (m)")
    for lid in S.LINES + ["all"]:
        for st in ("in", "out"):
            cs = cells_of(lid, st)
            hb = H["arrT_all"][cs].sum((0, 1))
            hp = H["pos_all"][cs].sum((0, 1))
            n = H["trips_all"][cs].sum()
            if n:
                print("  %-12s %-3s trips %5d  arrival p90 %4.1f  position p90 %5.0f" % (
                    S.SHORT.get(lid, lid), st, n, p90(hb, AB) / 60, p90(hp, PB)))

    for scope in ("line", "all", "vehicle"):
        rows = []
        for v, V in enumerate(GRID):
            if V["scope"] != scope:
                continue
            ta, tt = trips(v, allc, TUNE)
            if ta < S.MIN_CELL:
                continue
            rows.append((res(v, "arrT", allc, TUNE)[2], v, ta, tt))
        rows.sort(reverse=True)
        print("\n## Scope %s: tuning weeks, pooled over all lines. Top 8 and bottom 3 variants by arrival-at-T cut"
              % scope)
        print("  %-38s %11s %7s %7s %7s" % ("variant", "applies", "arrT", "live", "pos"))
        for cut, v, ta, tt in rows[:8] + rows[-3:]:
            print("  %-38s %4d/%-4d %2.0f%% %6.1f%% %6.1f%% %6.1f%%" % (
                name(GRID[v]), ta, tt, 100.0 * ta / tt, 100 * cut, 100 * res(v, "live", allc, TUNE)[2],
                100 * res(v, "pos", allc, TUNE)[2]))

    for scope in ("line", "all", "vehicle"):
        for metric in ("arrT", "live"):
            b = best(scope, metric, allc, TUNE)
            v = b[0]
            print("\n## Scope %s, chosen by pooled %s cut on tuning weeks (%.1f%%): %s" % (
                scope, "arrival-at-T" if metric == "arrT" else "live arrival", 100 * b[1], name(GRID[v])))
            print("## Test weeks. applies = scored trips the adjustment applies to at T; arrival p90 in min, position")
            print("## p90 in m, each on the issue times where it applies")
            table(v, TEST)

    print("\n## Per-cell choice: best variant on that cell's tuning weeks, judged on its test weeks (arrival at T)")
    print("  %-12s %-3s %-8s %-38s %7s | %9s %5s %5s %6s" % ("line", "st", "scope", "variant", "tuning",
                                                            "test trips", "base", "adj", "cut"))
    for lid in S.LINES:
        for st in ("in", "out"):
            cs = cells_of(lid, st)
            for scope in ("line", "all", "vehicle"):
                b = best(scope, "arrT", cs, TUNE)
                if b is None:
                    continue
                v = b[0]
                ta, tt = trips(v, cs, TEST)
                r = res(v, "arrT", cs, TEST)
                print("  %-12s %-3s %-8s %-38s %6.1f%% | %4d/%-4d %5.1f %5.1f %5.1f%%%s" % (
                    S.SHORT[lid], st, scope, name(GRID[v]), 100 * b[1], ta, tt, r[0], r[1], 100 * r[2],
                    " (under 30)" if ta < S.MIN_CELL else ""))


if __name__ == "__main__":
    main()
