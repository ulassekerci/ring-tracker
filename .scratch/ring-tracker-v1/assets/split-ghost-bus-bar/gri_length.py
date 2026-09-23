#!/usr/bin/env python3
"""Is Gri Sabah out of semester short of data, or long? Ghost-bus errors under the profile ticket 21 chose (+-30 min,
8 trips, then widen, last 182 days), all weeks, per line and semester status:
- length, trip time (departure to arrival), and trips scored;
- arrival and position p90, each as a share of the trip time and the route length, and position p90 per minute of
  arrival p90 (the speed that turns one into the other);
- position p90 in the first 30 min of a trip and after, with the share of minutes after 30;
- the in-sample bound: profiles from every trip of the cell within +-30 min, future ones and the trip itself included,
  i.e. the most that more history of the same kind could give.
Then Gri Sabah out by period, with the pool size behind each profile.

Needs numpy and research/profile-tuning (commit 5abefec) checked out with its extract/ (see its ptlib.py). PT points
at that directory; the default assumes the branch's files sit in the same tree as this one.

Usage (about 10 s):  PT=<.../research/profile-tuning> python3 gri_length.py > out.txt
"""
import collections
import datetime as dt
import os
import sys
import warnings

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.environ.get("PT", os.path.join(HERE, "..", "..", "research", "profile-tuning")))
import ptlib as P  # noqa: E402

S = P.S
R182 = dict(W=30, MIN=8, fb="widen", days=182)


def oracle(Dt):
    out = {}
    for lid, A in Dt.arr.items():
        s = Dt.key_s[lid]
        for n in A["idx"]:
            tr = Dt.trips[n]
            m = (A["st"] == (tr["status"] == "in")) & (np.abs(A["dmin"] - tr["dmin"]) <= 30)
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                O = np.nanmedian(A["off"][m], axis=0)
            out[n] = {"Om": S.monotone(O, s)}
    return out


def ghost(Dt, prof, n):
    """P.ghost, plus the minute after departure of each position error."""
    tr, pa, Om = Dt.trips[n], Dt.pas[n], prof[n]["Om"]
    lid = tr["line"]
    R = Dt.reached[lid] & np.isfinite(pa["t"])
    R[0] = False
    arr = np.abs(tr["T"] + Om[R] - pa["t"][R]) / 60.0
    m, tm, s_true = S.truth_positions(Dt, n)
    s_pred = S.pred_position(Om, Dt.key_s[lid], tm - tr["T"], Dt.lengths[lid])
    return arr, np.abs(s_pred - s_true), m.astype(float)


def period(tr):
    d = tr["day"]
    if d < dt.date(2025, 9, 29):
        return "Sep 2025"
    if tr["label"] != "default":
        return "SS " + d.strftime("%b")
    return d.strftime("%b %Y")


def p90(x):
    return float(np.percentile(x, 90)) if len(x) else float("nan")


def main():
    Dt, ref, scored = P.reference()
    prof, orc = P.build(Dt, R182), oracle(Dt)
    G = collections.defaultdict(lambda: collections.defaultdict(list))
    dur = collections.defaultdict(list)
    by = collections.defaultdict(lambda: collections.defaultdict(list))
    for n in scored:
        tr = Dt.trips[n]
        c = (tr["line"], tr["status"])
        a, p, pm = ghost(Dt, prof, n)
        ao, po, _ = ghost(Dt, orc, n)
        for k, v in (("a", a), ("p", p), ("pm", pm), ("ao", ao), ("po", po)):
            G[c][k].append(v)
        if tr["arrive"] is not None:
            dur[c].append((tr["arrive"] - tr["T"]) / 60)
        if c == ("gray-day", "out"):
            k = period(tr)
            by[k]["a"].append(a); by[k]["p"].append(p); by[k]["pool"].append(prof[n]["ntrips"])
            by[k]["day"].append(tr["day"])
            if tr["arrive"] is not None:
                by[k]["d"].append((tr["arrive"] - tr["T"]) / 60)

    print("# Ghost-bus errors per line and semester status, 182-day profile, all weeks")
    print("  line         st  length trips | trip min p50 [p10-p90] | arrival p90 (of trip) | position p90 (of length)"
          " | m/min | position p90 first 30 min / after (share after) | in-sample bound arrival / position")
    for lid in P.LINES:
        for st in ("in", "out"):
            c = (lid, st)
            if c not in G:
                continue
            a, p, pm, ao, po = (np.concatenate(G[c][k]) for k in ("a", "p", "pm", "ao", "po"))
            d, L = np.array(dur[c]), Dt.lengths[lid]
            dm = np.median(d)
            print("  %-12s %-3s %4.1f km %5d | %4.1f [%4.1f-%4.1f] | %4.1f min (%4.1f%%) | %5.0f m (%4.1f%%) | %3.0f"
                  " | %5.0f / %5.0f (%3.0f%%) | %4.1f / %5.0f" % (
                      P.SHORT[lid], st, L / 1000, len(G[c]["a"]), dm, np.percentile(d, 10), np.percentile(d, 90),
                      p90(a), 100 * p90(a) / dm, p90(p), 100 * p90(p) / L, p90(p) / p90(a),
                      p90(p[pm <= 30]), p90(p[pm > 30]), 100 * np.mean(pm > 30), p90(ao), p90(po)))

    print("\n# Gri Sabah out of semester by period, 182-day profile")
    for k, v in by.items():
        print("  %-9s trips %2d days %2d | pool p50 %4.1f | trip min p50 %4.1f | arrival p90 %4.1f | position p90 %5.0f" % (
            k, len(v["a"]), len(set(v["day"])), np.median(v["pool"]), np.median(v["d"]) if v["d"] else np.nan,
            p90(np.concatenate(v["a"])), p90(np.concatenate(v["p"]))))


if __name__ == "__main__":
    main()
