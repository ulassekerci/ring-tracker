#!/usr/bin/env python3
"""Step 5: with ticket 20's pace, does counting from the latest fix still beat counting from the latest stop passage?

Usage (needs numpy; about 1 min on 3 cores):  python3 anchor.py > out/anchor.txt

Anchors (trlib.estimate):
- passage: t_a + pace * (O[q] - O[a]), from the latest known stop passage (ticket 06 as written; ticket 20's scoring);
- fix: t_f + pace * (O[q] - O(s_f)), from the latest fix, at along-route s_f, with O(s) the profile interpolated
  between passages.
Both never before now. Same pace for both (ticket 20's, built from passages). Without the pace for context (ticket 20
found the fix anchor 0-5% better there).

Scored on ticket 06's scored trips, every minute from the leave-event, at every usable stop ahead; horizon from
ticket 06's unpaced passage-anchored estimate, so both anchors are scored on the same estimates in each band.
Profiles: the recommended rule (+-30 min, 8 trips, then widen, last 182 days), choose.py's tuning-week choice (the
same over the last 42 days) and ticket 06 as written.
Printed: p90 per line, status and horizon on test weeks and all weeks, and the pooled change on test weeks with a 90%
interval from resampling test-week service days.
"""
import collections
import multiprocessing as mp

import numpy as np
import ptlib as P

RULES = {"182 days": dict(W=30, MIN=8, fb="widen", days=182), "42 days": dict(W=30, MIN=8, fb="widen", days=42),
         "ticket 06": P.REF}
VARS = ("passage", "fix", "passage, no pace", "fix, no pace")
G = {}


def init():
    G["Dt"], G["ref"], G["scored"] = P.reference()


def run(name):
    Dt, ref, scored = G["Dt"], G["ref"], G["scored"]
    prof = P.build(Dt, RULES[name])
    E, ER = P.evidence(Dt, prof)
    T = collections.defaultdict(list)
    for n in scored:
        Cr = P.L.case(Dt, ref, n)
        C = P.L.case(Dt, prof, n)
        if C is None:
            continue
        pend = C["pend"]
        tq = C["tq"][None, :]
        pc, _ = P.J.pace(P.PACE, C, E, ER)
        k = int(pend.sum())
        tr = Dt.trips[n]
        T["cell"].append(np.full(k, P.CELLS.index((tr["line"], tr["status"]))))
        T["test"].append(np.full(k, not P.S.tuning_day(tr["day"])))
        T["day"].append(np.full(k, tr["day"].toordinal()))
        T["n"].append(np.full(k, n))
        T["hz"].append(Cr["hor"][pend])
        for v, (pp, an) in zip(VARS, ((pc, "passage"), (pc, "fix"), (None, "passage"), (None, "fix"))):
            T[v].append(np.abs(P.L.estimate(C, pp, an) - tq)[pend] / 60.0)
    return name, {k: np.concatenate(v) for k, v in T.items()}


def cellmask(cells, lid, st):
    lids = np.array([c[0] for c in P.CELLS])[cells]
    sts = np.array([c[1] for c in P.CELLS])[cells]
    m = np.ones(len(cells), bool)
    if lid != "all":
        m &= lids == lid
    if st != "all":
        m &= sts == st
    return m


def main():
    with mp.Pool(3, initializer=init) as pool:
        res = dict(pool.map(run, list(RULES)))
    rng = np.random.default_rng(1)
    print("# anchor.py: tracked p90 (min) counting from the latest stop passage or the latest fix, with ticket 20's pace")
    for name in RULES:
        T = res[name]
        print("\n# ================ profile: %s (%s)" % (name, P.rule_name(RULES[name])))
        for split in ("test", "all"):
            sel = T["test"] if split == "test" else np.ones(len(T["test"]), bool)
            print("\n## %s weeks: p90 with the pace, passage -> fix (change); without the pace in brackets" % (
                "Test (even)" if split == "test" else "All"))
            print("  %-12s %-3s | %-40s | %-40s | trips" % ("line", "st", "<= 10 min ahead", "> 10 min ahead"))
            for lid, st in P.cell_rows():
                m = cellmask(T["cell"], lid, st) & sel
                cols = []
                for z in (0, 1):
                    mz = m & (T["hz"] == z)
                    if not mz.any():
                        cols.append("%-40s" % "-")
                        continue
                    a, b, c, d = (P.pct(T[v][mz]) for v in VARS)
                    cols.append("%4.2f -> %4.2f (%+4.0f%%) [%4.2f -> %4.2f]   " % (a, b, 100 * (b / a - 1), c, d))
                print("  %-12s %-3s | %s | %s | %d" % (P.SHORT.get(lid, lid), st, cols[0], cols[1],
                                                        len(np.unique(T["n"][m]))))
        print("\n## Test weeks, pooled: change of p90, fix against passage (90% interval, resampling test-week days)")
        for z in (0, 1):
            m = T["test"] & (T["hz"] == z)
            d = T["day"][m]
            by = {u: np.flatnonzero(d == u) for u in np.unique(d)}
            for pa, fx in (("passage", "fix"), ("passage, no pace", "fix, no pace")):
                x, y = T[pa][m], T[fx][m]
                bs = []
                uniq = np.array(sorted(by))
                for _ in range(1000):
                    ix = np.concatenate([by[u] for u in rng.choice(uniq, len(uniq))])
                    bs.append(np.percentile(y[ix], 90) / np.percentile(x[ix], 90) - 1)
                lo, hi = np.percentile(bs, [5, 95])
                print("  %-9s %-17s %4.2f -> %4.2f: %+5.1f%% [%+5.1f, %+5.1f]" % (
                    P.L.HNAME[z], "with the pace" if pa == "passage" else "without the pace", P.pct(x), P.pct(y),
                    100 * (P.pct(y) / P.pct(x) - 1), 100 * lo, 100 * hi))


if __name__ == "__main__":
    main()
