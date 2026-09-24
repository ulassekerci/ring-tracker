#!/usr/bin/env python3
"""Why Gri Sabah out of semester's profile runs long: which past trips fill its pool, and how good any profile of
this cell can get.

Usage (needs numpy):  python3 gray_pool.py > out/gray_pool.txt

Printed:
- every scored Gri Sabah out-of-semester trip (59, all weeks): its departure, its own departure-to-arrival time, and
  the profile's, under ticket 06 (+-30 min, 8 trips, then all) and under +-30 min, 8 trips, then widen, over the last
  42 days (choose.py's tuning-week choice) or the last 182 days (the recommended rule), with the rung that answered and
  where the pool's trips come from;
- the same pools summed over the 59 trips, with each period's median departure-to-arrival time;
- the bound: in-sample profiles (built from every trip of the cell, future ones and the trip itself included) of the
  whole status, +-30 min, +-30 min of the same schedule, and +-30 min of the same month, scored on both ghost-bus
  numbers. A walk-forward profile can't beat these on average.
"""
import collections
import datetime as dt
import warnings

import numpy as np
import ptlib as P

S = P.S
LID = "gray-day"
RULES = {"ticket 06": P.REF, "42 days": dict(W=30, MIN=8, fb="widen", days=42),
         "182 days": dict(W=30, MIN=8, fb="widen", days=182)}


def period(tr):
    d = tr["day"]
    if d < dt.date(2025, 9, 29):
        return "Sep 2025"
    if tr["label"] != "default":
        return "SS " + d.strftime("%b")
    if dt.date(2026, 1, 18) <= d < dt.date(2026, 2, 16):
        return "Jan-Feb 2026"
    return d.strftime("%b %Y")


PERIODS = ["Sep 2025", "Jan-Feb 2026", "Jun 2026", "SS Jul", "SS Aug", "SS Sep"]


def oracle(Dt, kind):
    A = Dt.arr[LID]
    s = Dt.key_s[LID]
    lab = A["label"]
    month = np.array([Dt.trips[n]["day"].isoformat()[:7] for n in A["idx"]])
    out = {}
    for i, n in enumerate(A["idx"]):
        tr = Dt.trips[n]
        m = A["st"] == (tr["status"] == "in")
        if kind != "whole status":
            m = m & (np.abs(A["dmin"] - tr["dmin"]) <= 30)
        if kind == "+-30 min, same schedule":
            m = m & (lab == tr["label"])
        if kind == "+-30 min, same month":
            m = m & (month == month[i])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            O = np.nanmedian(A["off"][m], axis=0)
        out[n] = {"Om": S.monotone(O, s)}
    return out


def main():
    Dt, ref, scored = P.reference()
    A = Dt.arr[LID]
    rules = RULES
    prof = {k: P.build(Dt, r, pools=True) for k, r in rules.items()}
    per = np.array([period(Dt.trips[n]) for n in A["idx"]])
    gso = [n for n in scored if Dt.trips[n]["line"] == LID and Dt.trips[n]["status"] == "out"]

    def t_arr(n):
        tr = Dt.trips[n]
        return (tr["arrive"] - tr["T"]) / 60.0 if tr["arrive"] else float("nan")

    own = {p: [t_arr(n) for n in A["idx"] if Dt.trips[n]["status"] == "out" and period(Dt.trips[n]) == p]
           for p in PERIODS}
    print("# gray_pool.py: Gri Sabah out of semester, %d scored trips on %d service days" % (
        len(gso), len({Dt.trips[n]["day"] for n in gso})))
    print("\n## Every scored trip. own: departure to arrival (min, blank if lost before the end); profile: the same")
    print("## read off the profile; pool: past trips the profile used, by period (SS = Summer School 2026)")
    print("  %-10s %-3s %-5s %5s | %s" % ("day", "", "dep", "own", " | ".join(
        "%-44s" % (k + ": profile, rung, pool") for k in rules)))
    tot = {k: collections.Counter() for k in rules}
    for n in gso:
        tr = Dt.trips[n]
        cols = []
        for k in rules:
            p = prof[k][n]
            c = collections.Counter(per[p["rows"]])
            tot[k].update(c)
            comp = " ".join("%s %d" % (q.replace(" 2025", "25").replace(" 2026", "26").replace(" ", ""), c[q])
                            for q in PERIODS if c[q])
            cols.append("%4.1f %-7s %-31s" % (p["Om"][-1] / 60.0, p["rung"].split(", ")[-1], comp))
        own_s = "%5.1f" % t_arr(n) if tr["arrive"] else "     "
        print("  %s %s %s %s | %s" % (tr["day"], tr["day"].strftime("%a"), Dt.deps[tr["dep"]]["hhmm"], own_s,
                                      " | ".join(cols)))

    print("\n## Pools summed over the %d trips (trip-uses), and each period's own departure-to-arrival time" % len(gso))
    print("  %-13s %s | %s" % ("period", " ".join("%13s" % k for k in rules), "median own (min), trips"))
    for q in PERIODS:
        o = np.array(own[q], float)
        o = o[np.isfinite(o)]
        print("  %-13s %s | %s" % (q, " ".join("%6d %5.0f%%" % (tot[k][q], 100 * tot[k][q] / sum(tot[k].values()))
                                               for k in rules),
                                   "%4.1f, %d" % (np.median(o), len(o)) if len(o) else "-"))

    print("\n## Bound: in-sample profiles of this cell (every trip, future ones included), ghost-bus p90 on the 59 trips")
    for kind in ("whole status", "+-30 min", "+-30 min, same schedule", "+-30 min, same month"):
        pr = oracle(Dt, kind)
        a, p = [], []
        for n in gso:
            x, y = P.ghost(Dt, pr, n)
            a.append(np.abs(x)); p.append(y)
        a, p = np.concatenate(a), np.concatenate(p)
        print("  %-26s arrival %4.1f min, position %5.0f m" % (kind, P.pct(a), P.pct(p)))
    for k in rules:
        a, p = [], []
        for n in gso:
            x, y = P.ghost(Dt, prof[k], n)
            a.append(np.abs(x)); p.append(y)
        print("  walk-forward, %-11s arrival %4.1f min, position %5.0f m" % (
            k, P.pct(np.concatenate(a)), P.pct(np.concatenate(p))))


if __name__ == "__main__":
    main()
