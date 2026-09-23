#!/usr/bin/env python3
"""Step 4: choose the own-pace signal on tuning weeks, judge it on test weeks.

Usage (after tune.py; needs numpy):  python3 report.py > out/report.txt

- Cut = 1 - adjusted p90 / baseline p90, both on the same estimates: those issued where the variant applies. A negative
  cut means the pace made estimates worse. "All estimates" puts the baseline back where the variant doesn't apply,
  which is what the map would show.
- Horizon is up to 10 min / beyond 10 min ahead, by the baseline's estimate, so both sides score the same estimates.
- Choice: the variant with the largest pooled cut (all lines and statuses) on tuning weeks, per horizon and for both
  horizons at once (the mean of the two cuts), among variants applying to at least 30 tuning trips in each horizon
  it is chosen for. Then the best variant per source, and per line and status (the most generous reading).
- The bar (ticket 06): p90 <= 2 min up to 10 min ahead, <= 4 min beyond, held on cells with at least 30 trips.
"""
import os
import pickle

import numpy as np
import trlib as L
from tune import name

X = pickle.load(open(os.path.join(L.EXTRACT, "tune.pkl"), "rb"))
H, GRID, MASKS, M_OF = X["H"], X["GRID"], X["MASKS"], X["M_OF"]
TUNE, TEST = 0, 1
CELLS = L.CELLS


def cs_of(lid, st):
    return [i for i, (l, s) in enumerate(CELLS) if (lid == "all" or l == lid) and (st == "all" or s == st)]


def res(v, cs, sp, z):
    """(baseline p90, adjusted p90, cut) where v applies; (baseline, adjusted, cut) on all estimates."""
    m = M_OF[v]
    hb = H["base_on"][m][cs][:, sp, z].sum(0)
    ha = H["adj"][v][cs][:, sp, z].sum(0)
    hall = H["base_all"][cs][:, sp, z].sum(0)
    b, a = L.q_of(hb), L.q_of(ha)
    B, A = L.q_of(hall), L.q_of(ha + hall - hb)
    return (b, a, 1 - a / b if b > 0 else np.nan), (B, A, 1 - A / B if B > 0 else np.nan)


def trips(v, cs, sp, z):
    return int(H["trips_on"][M_OF[v]][cs][:, sp, z].sum()), int(H["trips_all"][cs][:, sp, z].sum())


def ests(v, cs, sp, z):
    return int(H["base_on"][M_OF[v]][cs][:, sp, z].sum()), int(H["base_all"][cs][:, sp, z].sum())


def score(v, cs, sp, zs):
    cuts = []
    for z in zs:
        if trips(v, cs, sp, z)[0] < L.MIN_CELL:
            return None
        cuts.append(res(v, cs, sp, z)[0][2])
    return float(np.mean(cuts))


def best(cs, sp, zs, only=None):
    top = None
    for v, V in enumerate(GRID):
        if only and not only(V):
            continue
        s = score(v, cs, sp, zs)
        if s is not None and s == s and (top is None or s > top[1]):
            top = (v, s)
    return top


def bar_str(p, z, nt):
    if p != p:
        return "-"
    if nt < L.MIN_CELL:
        return "(%d trips)" % nt
    return "passes" if p <= L.BAR[z] else "FAILS"


def table(v, sp):
    print("  %-12s %-3s %-9s | %13s %6s | %5s %5s %5s | %5s %5s %5s | %-10s %-10s" % (
        "line", "st", "horizon", "applies trips", "estim", "base", "adj", "cut", "base", "adj", "cut", "bar base",
        "bar adj"))
    print("  %-12s %-3s %-9s | %13s %6s | %17s | %17s |" % ("", "", "", "", "", "where it applies", "all estimates"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            cs = cs_of(lid, st)
            for z in (0, 1):
                ta, tt = trips(v, cs, sp, z)
                ea, et = ests(v, cs, sp, z)
                if tt == 0:
                    continue
                (b, a, c), (B, A, C) = res(v, cs, sp, z)
                print("  %-12s %-3s %-9s | %5d/%-5d %2.0f%% %5.0f%% | %5.2f %5.2f %4.0f%% | %5.2f %5.2f %4.0f%% | %-10s %-10s" % (
                    L.SHORT.get(lid, lid), st, L.HNAME[z], ta, tt, 100.0 * ta / tt, 100.0 * ea / max(et, 1),
                    b, a, 100 * c, B, A, 100 * C, bar_str(B, z, tt), bar_str(A, z, tt)))


def main():
    allc = cs_of("all", "all")
    print("# report.py: tracked-bus arrival estimates stretched by the vehicle's own pace")
    print("scored trips with an estimate up to 10 min ahead / beyond: tuning weeks %d / %d, test weeks %d / %d" % (
        H["trips_all"][:, TUNE, 0].sum(), H["trips_all"][:, TUNE, 1].sum(), H["trips_all"][:, TEST, 0].sum(),
        H["trips_all"][:, TEST, 1].sum()))

    print("\n## Baseline (ticket 06, passage anchor), p90 in min, per split; the bar on test weeks")
    print("  %-12s %-3s | %-22s | %-22s | %s" % ("line", "st", "tuning <=10 / >10", "test <=10 / >10", "test bar"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out"):
            cs = cs_of(lid, st)
            r = []
            for sp in (TUNE, TEST):
                for z in (0, 1):
                    r.append((L.q_of(H["base_all"][cs][:, sp, z].sum(0)), int(H["trips_all"][cs][:, sp, z].sum())))
            print("  %-12s %-3s | %5.2f (%4d) %5.2f (%4d) | %5.2f (%4d) %5.2f (%4d) | %s / %s" % (
                L.SHORT.get(lid, lid), st, r[0][0], r[0][1], r[1][0], r[1][1], r[2][0], r[2][1], r[3][0], r[3][1],
                bar_str(r[2][0], 0, r[2][1]), bar_str(r[3][0], 1, r[3][1])))

    print("\n## Tuning weeks, pooled over all lines: top 12 and bottom 3 variants by the mean of the two horizons' cuts")
    print("## (where each applies)")
    rows = []
    for v in range(len(GRID)):
        s = score(v, allc, TUNE, (0, 1))
        if s is not None:
            rows.append((s, v))
    rows.sort(reverse=True)
    print("  %-58s %6s %6s %6s %9s" % ("variant", "mean", "<=10", ">10", "applies"))
    for s, v in rows[:12] + rows[-3:]:
        ea, et = ests(v, allc, TUNE, 0)
        print("  %-58s %5.1f%% %5.1f%% %5.1f%% %8.0f%%" % (name(GRID[v]), 100 * s, 100 * res(v, allc, TUNE, 0)[0][2],
                                                          100 * res(v, allc, TUNE, 1)[0][2], 100.0 * ea / et))

    choices = [("both horizons", (0, 1)), ("up to 10 min", (0,)), ("beyond 10 min", (1,))]
    chosen = {}
    for label, zs in choices:
        v, s = best(allc, TUNE, zs)
        chosen[label] = v
        print("\n## Chosen for %s on tuning weeks (cut %.1f%%): %s" % (label, 100 * s, name(GRID[v])))
        print("## Test weeks. applies = trips with an estimate where it applies / all, and the share of estimates;")
        print("## p90 in min; bar judged on all estimates, cells under 30 test trips in brackets")
        table(v, TEST)

    print("\n## Best variant per source, chosen on tuning weeks for both horizons, judged pooled on test weeks")
    print("  %-13s %-58s %7s | %-24s | %-24s" % ("source", "variant", "tuning", "test <=10: base adj cut",
                                                  "test >10: base adj cut"))
    groups = [("trip", lambda V: V["src"] == "trip" and V["prior"] is None),
              ("day", lambda V: V["src"] == "day" and V["prior"] is None),
              ("trip+day", lambda V: V["src"] == "trip+day" and V["prior"] is None),
              ("earlier days", lambda V: V["src"] == "days"),
              ("trip, prior", lambda V: V["src"] == "trip" and V["prior"] is not None),
              ("day, prior", lambda V: V["src"] == "day" and V["prior"] is not None),
              ("trip+day, pr.", lambda V: V["src"] == "trip+day" and V["prior"] is not None)]
    for label, f in groups:
        b = best(allc, TUNE, (0, 1), f)
        if b is None:
            continue
        v = b[0]
        r0, r1 = res(v, allc, TEST, 0)[0], res(v, allc, TEST, 1)[0]
        print("  %-13s %-58s %6.1f%% | %5.2f %5.2f %5.1f%% | %5.2f %5.2f %5.1f%%" % (
            label, name(GRID[v]), 100 * b[1], *r0[:2], 100 * r0[2], *r1[:2], 100 * r1[2]))

    print("\n## Per line and status: best variant on that cell's tuning weeks, judged on its test weeks, per horizon.")
    print("## With and without an earlier-days prior. Cut where it applies (test trips applying / all)")
    for lid in L.LINES:
        for st in ("in", "out"):
            cs = cs_of(lid, st)
            for z in (0, 1):
                out = []
                for label, f in (("no prior", lambda V: V["prior"] is None),
                                 ("with earlier days", lambda V: V["prior"] is not None)):
                    b = best(cs, TUNE, (z,), f)
                    if b is None:
                        out.append("%-17s %-58s" % (label, "under 30 tuning trips"))
                        continue
                    v = b[0]
                    ta, tt = trips(v, cs, TEST, z)
                    r = res(v, cs, TEST, z)[0]
                    out.append("%-17s %-58s tuning %5.1f%%  test %4d/%-4d %5.2f -> %5.2f %6.1f%%" % (
                        label, name(GRID[v]), 100 * b[1], ta, tt, r[0], r[1], 100 * r[2]))
                print("  %-12s %-3s %-9s %s" % (L.SHORT[lid], st, L.HNAME[z], out[0]))
                print("  %-12s %-3s %-9s %s" % ("", "", "", out[1]))
    return chosen


if __name__ == "__main__":
    main()
