#!/usr/bin/env python3
"""Step 3: both bars per line and semester status for ticket 06's rule, the rules choose.py picked and the recommended
rule, the pace's gain under each, and intervals for Gri Sabah out of semester.

Usage (needs numpy; about 2 min):  python3 judge.py > out/judge.txt

Rules:
- ticket 06: +-30 min, 8 trips, then all of the status (as written);
- best knobs: choose.py's choice among window, minimum and fallback only (+-15 min, 30 trips, then widen);
- 42 days: choose.py's choice among all rules (+-30 min, 8 trips, then widen, only the last 42 days if they hold 8
  trips);
- 182 days: the same over the last 182 days, the rule the findings recommend (semester_start.py has why).

Scored as in sweep.py (ghost bus from the departure time; tracked every minute from the leave-event with ticket 20's
pace rebuilt under each rule). Printed:
- per line, status and split (test weeks, all weeks): ghost-bus arrival and position p90, tracked p90 with the pace up
  to 10 min and beyond, and the bars (held: at least 30 trips). The tracked horizon is ticket 06's unpaced estimate
  (the same estimates in each band for every rule), and again each rule's own paced estimate, as the map would show;
- the pace's pooled cut on test weeks under each rule (baseline and pace from the same profiles), with a 90% interval
  from resampling test-week service days;
- Gri Sabah out of semester, all weeks: each p90 with a 90% interval from resampling its service days, and the change
  against ticket 06 on the same resampled days.
"""
import collections

import numpy as np
import ptlib as P

RULES = {"ticket 06": P.REF,
         "best knobs": dict(W=15, MIN=30, fb="widen"),
         "42 days": dict(W=30, MIN=8, fb="widen", days=42),
         "182 days": dict(W=30, MIN=8, fb="widen", days=182)}
BAR = {0: 2.0, 1: 4.0}


def collect(Dt, scored, hor_ref, r):
    prof = P.build(Dt, r)
    E, ER = P.evidence(Dt, prof)
    G = collections.defaultdict(list)      # ghost: rows per reached stop ("a") and per minute ("p")
    T = collections.defaultdict(list)      # tracked: rows per estimate
    for n in scored:
        tr = Dt.trips[n]
        cell = P.CELLS.index((tr["line"], tr["status"]))
        test = not P.S.tuning_day(tr["day"])
        day = tr["day"].toordinal()
        arr, pos = P.ghost(Dt, prof, n)
        for k, x in (("a", np.abs(arr)), ("p", pos)):
            G[k].append(x)
            G[k + "_cell"].append(np.full(len(x), cell))
            G[k + "_test"].append(np.full(len(x), test))
            G[k + "_day"].append(np.full(len(x), day))
            G[k + "_n"].append(np.full(len(x), n))
        C = P.L.case(Dt, prof, n)
        if C is None:
            continue
        pend = C["pend"]
        tq = C["tq"][None, :]
        pc, _ = P.J.pace(P.PACE, C, E, ER)
        est = P.L.estimate(C, pc)
        k = int(pend.sum())
        T["cell"].append(np.full(k, cell)); T["test"].append(np.full(k, test)); T["day"].append(np.full(k, day))
        T["n"].append(np.full(k, n))
        T["hz"].append(hor_ref[n][pend])
        T["hz_own"].append(((est - C["tk"][:, None]) > P.L.HOR)[pend].astype(np.int8))
        T["base"].append(np.abs(C["base"] - tq)[pend] / 60.0)
        T["pace"].append(np.abs(est - tq)[pend] / 60.0)
    return {k: np.concatenate(v) for k, v in G.items()}, {k: np.concatenate(v) for k, v in T.items()}


def cellmask(cells, lid, st):
    lids = np.array([c[0] for c in P.CELLS])[cells]
    sts = np.array([c[1] for c in P.CELLS])[cells]
    m = np.ones(len(cells), bool)
    if lid != "all":
        m &= lids == lid
    if st != "all":
        m &= sts == st
    return m


def mark(ok, held):
    return "!" if held and not ok else " "


def boot(days, rng, fn, draws=2000):
    uniq = np.unique(days)
    out = [fn(rng.choice(uniq, len(uniq))) for _ in range(draws)]
    return np.percentile(out, [5, 95])


def p90_on(vals, by, pick):
    return np.percentile(vals[np.concatenate([by[u] for u in pick])], 90)


def main():
    Dt, ref, scored = P.reference()
    hor_ref = {}
    for n in scored:
        C = P.L.case(Dt, ref, n)
        if C is not None:
            hor_ref[n] = C["hor"]
    R = {name: collect(Dt, scored, hor_ref, r) for name, r in RULES.items()}
    rng = np.random.default_rng(1)
    print("# judge.py: both bars per line and semester status")
    for k, v in RULES.items():
        print("#   %-13s = %s" % (k, P.rule_name(v)))
    print("# Per rule: ghost-bus arrival p90 (min) and position p90 (m), then tracked p90 with the pace up to 10 min and")
    print("# beyond (min). '!' marks a held cell (at least 30 trips) that fails that bar; unheld cells show no mark.")
    for split in ("test", "all"):
        for hzkey, title in (("hz", "horizon from ticket 06's unpaced estimate"),
                             ("hz_own", "horizon from each rule's own paced estimate")):
            print("\n## %s weeks, %s" % ("Test (even)" if split == "test" else "All", title))
            print("  %-12s %-3s %5s | %s" % ("line", "st", "trips", " | ".join("%-27s" % k for k in RULES)))
            for lid, st in P.cell_rows():
                cols = []
                for name in RULES:
                    G, T = R[name]
                    ma = cellmask(G["a_cell"], lid, st) & (G["a_test"] if split == "test" else True)
                    mp = cellmask(G["p_cell"], lid, st) & (G["p_test"] if split == "test" else True)
                    mt = cellmask(T["cell"], lid, st) & (T["test"] if split == "test" else True)
                    ntr = len(np.unique(G["a_n"][ma]))
                    a, p = P.pct(G["a"][ma]), P.pct(G["p"][mp])
                    s = "%4.1f%s %5.0f%s" % (a, mark(a <= 4, ntr >= 30), p, mark(p <= 1500, ntr >= 30))
                    for z in (0, 1):
                        mz = mt & (T[hzkey] == z)
                        x = P.pct(T["pace"][mz])
                        s += " %4.2f%s" % (x, mark(x <= BAR[z], len(np.unique(T["n"][mz])) >= 30))
                    cols.append("%-27s" % s)
                print("  %-12s %-3s %5d | %s" % (P.SHORT.get(lid, lid), st, ntr, " | ".join(cols)))

    print("\n## The pace's pooled cut on test weeks: baseline (no pace) and pace from the same profiles, horizon from"
          " ticket 06's estimate; 90% interval from resampling test-week service days")
    for name in RULES:
        _, T = R[name]
        for z in (0, 1):
            m = T["test"] & (T["hz"] == z)
            d, b, a = T["day"][m], T["base"][m], T["pace"][m]
            by = {u: np.flatnonzero(d == u) for u in np.unique(d)}
            lo, hi = boot(d, rng, lambda pick: 1 - p90_on(a, by, pick) / p90_on(b, by, pick))
            print("  %-13s %-9s base %4.2f -> pace %4.2f: cut %4.1f%% [%4.1f, %4.1f]" % (
                name, P.L.HNAME[z], P.pct(b), P.pct(a), 100 * (1 - P.pct(a) / P.pct(b)), 100 * lo, 100 * hi))

    print("\n## Gri Sabah out of semester, all weeks: p90 [90% interval from resampling its service days];"
          " change against ticket 06 on the same resampled days")
    c = P.CELLS.index(("gray-day", "out"))

    def series(name):
        G, T = R[name]
        out = [("arrival", G["a"][G["a_cell"] == c], G["a_day"][G["a_cell"] == c]),
               ("position", G["p"][G["p_cell"] == c], G["p_day"][G["p_cell"] == c])]
        for z in (0, 1):
            m = (T["cell"] == c) & (T["hz"] == z)
            out.append(("tracked " + P.L.HNAME[z], T["pace"][m], T["day"][m]))
        return out

    base = series("ticket 06")
    days = np.unique(base[0][2])
    print("  %d service days" % len(days))
    for name in RULES:
        parts = []
        for (key, vals, d), (_, v0, d0) in zip(series(name), base):
            by = {u: np.flatnonzero(d == u) for u in days}
            by0 = {u: np.flatnonzero(d0 == u) for u in days}
            fmt = "%.0f" if key == "position" else "%.2f"
            lo, hi = boot(d, rng, lambda pick: p90_on(vals, by, pick))
            s = "%s %s [%s, %s]" % (key, fmt % P.pct(vals), fmt % lo, fmt % hi)
            if name != "ticket 06":
                dlo, dhi = boot(d, rng, lambda pick: p90_on(vals, by, pick) - p90_on(v0, by0, pick))
                s += " change %s [%s, %s]" % ((fmt % (P.pct(vals) - P.pct(v0))), fmt % dlo, fmt % dhi)
            parts.append(s)
        print("  %-13s %s" % (name, "\n                ".join(parts)))


if __name__ == "__main__":
    main()
