#!/usr/bin/env python3
"""Step 5: the chosen pace and three simpler ones, scored exactly (no histograms), with intervals.

Usage (after tune.py and report.py; needs numpy):  python3 judge.py > out/judge.txt

Variants, all on ticket 06's passage anchor (trlib.py):
- chosen: report.py's choice for both horizons on tuning weeks: this trip so far and the vehicle's earlier trips that
  service day, h 30, K 10, clip 3, shrunk towards the vehicle's pace on its line over the 7 days before, +-60 min;
- no earlier days: the same with K shrinking towards 1;
- trip only: the best "this trip so far" variant on tuning weeks, h 15, K 5, clip 3;
- earlier trips only: the best "earlier trips that service day" variant, whole day, h 60, K 10, clip 3.
Each is used wherever it applies (tune.py's rule) and the baseline elsewhere, which is what the map would show.

Printed:
- test weeks: p90 per line, status and horizon, and the cut against the baseline;
- the chosen pace's cut per line, status and horizon on tuning weeks next to test weeks;
- a 90% interval for the pooled cuts, resampling test-week service days (1,000 draws); also for the chosen pace
  with the earlier-days prior on Sarı-Kırmızı only (no earlier days on the other lines);
- the same p90s with the horizon taken from each variant's own estimate instead of the baseline's;
- the cut by minutes since the leave-event, where "this trip so far" has little or nothing yet;
- all weeks: the bar per line, status and horizon for the baseline and the chosen variant (the variant was chosen on
  odd weeks, so the odd weeks here are not a clean test; the even-week p90s are above).
"""
import collections

import numpy as np
import trlib as L

VARIANTS = {
    "chosen": dict(src="trip+day", W=None, h=30, K=10, clip=3, prior=(7, 60)),
    "no earlier days": dict(src="trip+day", W=None, h=30, K=10, clip=3, prior=None),
    "trip only": dict(src="trip", W=None, h=15, K=5, clip=3, prior=None),
    "earlier trips only": dict(src="day", W=None, h=60, K=10, clip=3, prior=None),
}
KD = 30 * 60
NAMES = ["baseline"] + list(VARIANTS)
SKO = "earlier days on S-K only"


def pace(V, C, E, ER):
    tk = C["tk"]
    so = sp = ev = np.zeros(len(tk))
    if V["src"] in ("trip", "trip+day"):
        a, b, c = L.sums(C["trip_items"], tk, None, V["h"], V["clip"])
        _, _, c0 = L.sums(C["trip_items"], tk)
        so, sp, ev = so + a, sp + b, ev + c0
    if V["src"] in ("day", "trip+day"):
        di = L.day_items(E, C)
        a, b, _ = L.sums(di, tk, V["W"], V["h"], V["clip"])
        _, _, c0 = L.sums(di, tk, V["W"])
        so, sp, ev = so + a, sp + b, ev + c0
    on = ev >= L.APPLY_MIN
    pi = 1.0
    if V["prior"] is not None:
        minute = L.S.minute_of(C["day"], C["T"])
        o, p = ER.get(C["plate"], C["lid"], C["day"], V["prior"][0], minute, V["prior"][1], V["clip"])
        pi = (o + KD) / (p + KD)
        _, p0 = ER.get(C["plate"], C["lid"], C["day"], V["prior"][0], minute, V["prior"][1], None)
        on = on | (p0 >= L.APPLY_MIN)
    K = V["K"] * 60.0
    den = sp + K
    pc = np.where(den > 0, (so + K * pi) / np.maximum(den, 1e-9), pi)
    return np.where(on, pc, 1.0), on


def main():
    Dt, prof, E, scored = L.load()
    ER = L.Earlier(Dt, E)
    rec = collections.defaultdict(list)
    for n in scored:
        C = L.case(Dt, prof, n)
        if C is None:
            continue
        pend = C["pend"]
        tq = C["tq"][None, :]
        k = np.broadcast_to(np.arange(len(C["tk"]))[:, None], pend.shape)[pend]
        since = ((C["tk"] - C["ta"][0]) / 60.0)[k]
        rec["cell"].append(np.full(len(k), C["cell"]))
        rec["test"].append(np.full(len(k), not C["tune"]))
        rec["day"].append(np.full(len(k), C["day"].toordinal()))
        rec["trip"].append(np.full(len(k), n))
        rec["hz"].append(C["hor"][pend])
        rec["since"].append(since)
        rec["baseline"].append((C["base"] - tq)[pend])
        rec["hz_baseline"].append(C["hor"][pend])
        for name, V in VARIANTS.items():
            pc, on = pace(V, C, E, ER)
            est = L.estimate(C, pc)
            rec[name].append((est - tq)[pend])
            rec["hz_" + name].append(((est - C["tk"][:, None]) > L.HOR)[pend])
            rec["on_" + name].append(on[k])
    R = {k: np.concatenate(v) for k, v in rec.items()}
    for k in NAMES:
        R[k] = np.abs(R[k]) / 60.0
    lid_of = np.array([L.CELLS[c][0] for c in range(len(L.CELLS))])
    st_of = np.array([L.CELLS[c][1] for c in range(len(L.CELLS))])
    line, status = lid_of[R["cell"]], st_of[R["cell"]]
    # the earlier-days prior only where ticket 11 found the vehicle's pace carries across days
    R[SKO] = np.where(line == "yellow-red", R["chosen"], R["no earlier days"])

    def sel(lid, st, z, test=True, hz="hz"):
        m = (R[hz] == z)
        if test is not None:
            m &= R["test"] == test
        if lid != "all":
            m &= line == lid
        if st != "all":
            m &= status == st
        return m

    def ntrips(m):
        return len(np.unique(R["trip"][m]))

    print("# judge.py: the chosen pace and simpler ones, scored exactly on all estimates")
    for name in VARIANTS:
        print("  applies to %.1f%% of test-week estimates: %s" % (100 * R["on_" + name][R["test"]].mean(), name))

    print("\n## Test weeks: arrival p90 (min) and cut against the baseline, per line, status and horizon")
    print("  %-12s %-3s %-9s %6s | %5s | %s" % ("line", "st", "horizon", "trips", "base",
                                             " | ".join("%-19s" % v for v in VARIANTS)))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for z in (0, 1):
                m = sel(lid, st, z)
                if not m.any():
                    continue
                b = L.pct(R["baseline"][m])
                cells = ["%5.2f %5.1f%%     " % (L.pct(R[v][m]), 100 * (1 - L.pct(R[v][m]) / b)) for v in VARIANTS]
                print("  %-12s %-3s %-9s %6d | %5.2f | %s" % (L.SHORT.get(lid, lid), st, L.HNAME[z], ntrips(m), b,
                                                          " | ".join(cells)))

    print("\n## The chosen pace per line, status and horizon: cut on tuning weeks next to test weeks (is a short cell")
    print("## short on both?)")
    print("  %-12s %-3s %-9s | %-26s | %-26s" % ("line", "st", "horizon", "tuning: trips base pace cut",
                                                 "test: trips base pace cut"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for z in (0, 1):
                out = []
                for test in (False, True):
                    m = sel(lid, st, z, test=test)
                    if not m.any():
                        out.append("%-26s" % "-")
                        continue
                    b, a = L.pct(R["baseline"][m]), L.pct(R["chosen"][m])
                    out.append("%5d %5.2f %5.2f %5.1f%%   " % (ntrips(m), b, a, 100 * (1 - a / b)))
                print("  %-12s %-3s %-9s | %s | %s" % (L.SHORT.get(lid, lid), st, L.HNAME[z], *out))

    print("\n## Pooled cut on test weeks, with a 90% interval from resampling test-week service days (1,000 draws)")
    rng = np.random.default_rng(1)
    days = np.unique(R["day"][R["test"]])
    for z in (0, 1):
        m = sel("all", "all", z)
        dd = R["day"][m]
        order = np.argsort(dd, kind="stable")
        uniq, start = np.unique(dd[order], return_index=True)
        stop = np.append(start[1:], len(order))
        pos = {d: i for i, d in enumerate(uniq)}
        idx_of = [order[a:b] for a, b in zip(start, stop)]
        vals = {v: R[v][m] for v in NAMES + [SKO]}
        draws = collections.defaultdict(list)
        for _ in range(1000):
            pick = rng.choice(days, len(days))
            ix = np.concatenate([idx_of[pos[d]] for d in pick if d in pos])
            b = np.percentile(vals["baseline"][ix], 90)
            for v in list(VARIANTS) + [SKO]:
                draws[v].append(1 - np.percentile(vals[v][ix], 90) / b)
            draws["chosen - " + SKO].append(draws["chosen"][-1] - draws[SKO][-1])
            draws["chosen - no earlier days"].append(draws["chosen"][-1] - draws["no earlier days"][-1])
            draws["no earlier days - trip only"].append(draws["no earlier days"][-1] - draws["trip only"][-1])
        print("  %s (%d test days)" % (L.HNAME[z], len(days)))
        for v, x in draws.items():
            print("    %-28s %6.1f%%  [%5.1f%%, %5.1f%%]" % (v, 100 * np.median(x), 100 * np.percentile(x, 5),
                                                         100 * np.percentile(x, 95)))
    print("  Sarı-Kırmızı in semester only: does the earlier-days prior add to the same-day pace?")
    for z in (0, 1):
        m = sel("yellow-red", "in", z)
        dd = R["day"][m]
        uniq = np.unique(dd)
        idx_of = {d: np.flatnonzero(dd == d) for d in uniq}
        a, b_, base = R["chosen"][m], R["no earlier days"][m], R["baseline"][m]
        x = []
        for _ in range(1000):
            pick = rng.choice(uniq, len(uniq))
            ix = np.concatenate([idx_of[d] for d in pick])
            B = np.percentile(base[ix], 90)
            x.append((np.percentile(b_[ix], 90) - np.percentile(a[ix], 90)) / B)
        print("    %-9s gain in cut %5.1f points  [%5.1f, %5.1f]" % (L.HNAME[z], 100 * np.median(x),
                                                                   100 * np.percentile(x, 5), 100 * np.percentile(x, 95)))

    print("\n## Test weeks, horizon from each predictor's own estimate (what the map would bucket by): p90 (min)")
    print("  %-12s %-3s %-9s | %5s | %s" % ("line", "st", "horizon", "base", " | ".join("%-18s" % v for v in VARIANTS)))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for z in (0, 1):
                mb = sel(lid, st, z, hz="hz_baseline")
                if not mb.any():
                    continue
                b = L.pct(R["baseline"][mb])
                cells = []
                for v in VARIANTS:
                    mv = sel(lid, st, z, hz="hz_" + v)
                    p = L.pct(R[v][mv])
                    cells.append("%5.2f %5.0f%%     " % (p, 100 * (1 - p / b)))
                print("  %-12s %-3s %-9s | %5.2f | %s" % (L.SHORT.get(lid, lid), st, L.HNAME[z], b, " | ".join(cells)))

    print("\n## Test weeks, by minutes since the leave-event (all lines): p90 (min) and cut")
    for lo, hi in ((0, 2), (2, 5), (5, 10), (10, 20), (20, 99)):
        for z in (0, 1):
            m = R["test"] & (R["hz"] == z) & (R["since"] >= lo) & (R["since"] < hi)
            if m.sum() < 1000:
                continue
            b = L.pct(R["baseline"][m])
            cells = ["%s %5.2f %4.0f%%" % (v, L.pct(R[v][m]), 100 * (1 - L.pct(R[v][m]) / b)) for v in VARIANTS]
            print("  %2d-%-2d min %-9s %8d estimates  base %5.2f | %s" % (lo, hi, L.HNAME[z], m.sum(), b,
                                                                         " | ".join(cells)))

    print("\n## All weeks (walk-forward, every scored trip): ticket 06's bar for the baseline and the chosen pace")
    print("  %-12s %-3s %-9s %6s | %5s %-14s | %5s %-14s" % ("line", "st", "horizon", "trips", "base", "bar",
                                                            "pace", "bar"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for z in (0, 1):
                m = sel(lid, st, z, test=None)
                if not m.any():
                    continue
                nt = ntrips(m)
                out = []
                for v in ("baseline", "chosen"):
                    p = L.pct(R[v][m])
                    out.append("%5.2f %-14s" % (p, ("passes" if p <= L.BAR[z] else "FAILS") if nt >= L.MIN_CELL
                                                else "under 30 trips"))
                print("  %-12s %-3s %-9s %6d | %s | %s" % (L.SHORT.get(lid, lid), st, L.HNAME[z], nt, *out))


if __name__ == "__main__":
    main()
