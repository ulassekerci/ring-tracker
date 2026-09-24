#!/usr/bin/env python3
"""Step 2: how often fixes bracket the first stop's point and its departed mark within 60 s, when, and how simply.

Usage (after first.py; needs numpy):  python3 bracket.py > out/bracket.txt

Reads extract/first.pkl. Per era (Sep 2025-Jan 2026; the ticket's range, 2026-02-08 on), first stop and line:
- the stop's point (u = 0) and the departed mark (u = +40 m, what every other stop's departed passage uses) on the
  extended path (first.py): crossed at all, bracketed by fixes at most 60 s apart (ticket 06's rule), the gap, and
  the crossing's time against the leave-event and the departure time;
- where the research trips' first fix sits (their last fix within 150 m before the leave-event, ticket 11), and the
  leave-event's own position;
- simple rules, for live, nightly and the import: the straight-line 40 m circle, and ticket 17's projection on the
  line's own path started at the trip's last fix within r of the stop before the leave-event, for r = 15, 20, 30
  and 40 m; each against the extended path;
- the recommended rule (the circle): how long before the leave-event its last fix within 40 m is (what live must
  keep), that the fix after it is in by the leave-event, and where it falls against the leave-event and the
  departure time;
- the 20 m projection run over the whole trip: whether starting the trip's projection there changes any other stop
  passage;
- Lacivert: whether the first stop's passage comes after isBank's reached passage;
- live against the import, where rows carry `fix_ts` (2026-08-03 on): live's fixes and fix times (first.py) against
  the import's merged rows timed at their first row.
"""
import collections
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fslib as F  # noqa: E402

ERAS = ("Sep 2025-Jan 2026", "from 2026-02-08")
LINES_AT = {s: [l for l in F.LINES if F.FIRST[l] == s] for s in F.STOPS}


def era(r):
    return ERAS[1] if r["day"] >= F.FROM else ERAS[0]


def groups(res, e):
    """(label, rows) per first stop, then per line at that stop when more than one line starts there."""
    for s in F.STOPS:
        rs = [r for r in res if r["stop"] == s and era(r) == e]
        yield s, rs
        if len(LINES_AT[s]) > 1:
            for l in LINES_AT[s]:
                yield "  " + F.SHORT[l], [r for r in rs if r["line"] == l]


def arr(rs, k):
    return np.array([r.get(k, np.nan) for r in rs], float)


def ok_of(rs, name):
    t, g = arr(rs, name), arr(rs, name + "_gap")
    return t, np.isfinite(t) & (g <= F.GAP_MAX), g


def q(a, ps=(10, 50, 90), fmt="%5.0f"):
    a = np.asarray(a, float)
    a = a[np.isfinite(a)]
    if not len(a):
        return " / ".join(["    -"] * len(ps))
    return " / ".join(fmt % v for v in np.percentile(a, ps))


def main():
    res = pickle.load(open(os.path.join(F.EXTRACT, "first.pkl"), "rb"))
    pas = F.passages()
    print("# bracket.py: the first stop's point and departed mark, bracketed by fixes")
    for e in ERAS:
        print("\n# ================ %s" % e)
        print("\n## On the extended path: crossed | bracketed within 60 s | fix gap p50 / p90 (s) | time minus the")
        print("## leave-event p10 / p50 / p90 (s, bracketed) | time minus the departure time p50 (s, bracketed)")
        for name, what in (("p0", "stop's point (u = 0)"), ("p40", "departed mark (u = +40 m)")):
            print("  %s" % what)
            for lab, rs in groups(res, e):
                t, ok, g = ok_of(rs, name)
                lv, T = arr(rs, "leave"), arr(rs, "T")
                print("    %-13s trips %5d | %5.1f%% | %5.1f%% | %s | %s | %+5.0f" % (
                    lab, len(rs), 100 * np.isfinite(t).mean(), 100 * ok.mean(), q(g, (50, 90), "%3.0f"),
                    q((t - lv)[ok], fmt="%+5.0f"), np.median((t - T)[ok])))
        print("\n## Where the research trips start: their first fix (the last within 150 m before the leave-event) and")
        print("## the leave-event's fix, along the extended path (m past the stop's point) p10 / p50 / p90; share of")
        print("## trips whose first fix is already past the departed mark, i.e. the mark is not inside the trip's rows")
        for lab, rs in groups(res, e):
            ui = arr(rs, "u_i0")
            print("  %-13s first fix %s | leave-event %s | past +40 m %5.1f%%" % (
                lab, q(ui), q(arr(rs, "u_leave")), 100 * np.mean(ui[np.isfinite(ui)] >= F.R_STOP)))
        print("\n## Simple rules for the departed mark against the extended path: bracketed within 60 s | |difference|")
        print("## p50 / p90 / p99 (s, both bracketed) | bracketed on the extended path only | on the rule only")
        ruleset = [("circle", "straight-line 40 m circle (recommended)")]
        ruleset += [("plain%d" % r, "projection from the last fix within %d m" % r) for r in (15, 20, 30, 40)]
        for s in F.STOPS:
            rs = [r for r in res if r["stop"] == s and era(r) == e]
            t0, ok0, _ = ok_of(rs, "p40")
            print("  %s (%d trips; extended path %5.1f%%)" % (s, len(rs), 100 * ok0.mean()))
            for name, what in ruleset:
                t, ok, _ = ok_of(rs, name)
                m = ok & ok0
                print("    %-40s %5.1f%% | %s | %4d | %4d" % (what, 100 * ok.mean(), q(np.abs(t - t0)[m], (50, 90, 99),
                                                                                    "%4.1f"),
                                                            (ok0 & ~ok).sum(), (ok & ~ok0).sum()))
        print("\n## The recommended rule (the straight-line 40 m circle): bracketed within 60 s | fix gap p50 / p90 (s) |")
        print("## its last fix within 40 m, before the leave-event p50 / p90 / p99 / max (s) | the fix after it at or")
        print("## before the leave-event | the departed time minus the leave-event p10 / p50 / p90 (s) | minus the")
        print("## departure time p50 (s)")
        for lab, rs in groups(res, e):
            t, ok, g = ok_of(rs, "circle")
            lv, T = arr(rs, "leave"), arr(rs, "T")
            st, af = arr(rs, "last_at_stop"), arr(rs, "circle_after")
            print("  %-13s %5.1f%% | %s | %s | %5.1f%% | %s | %+4.0f" % (
                lab, 100 * ok.mean(), q(g[ok], (50, 90), "%3.0f"), q(lv - st, (50, 90, 99, 100), "%4.0f"),
                100 * np.mean((af <= lv)[ok]), q((t - lv)[ok], fmt="%+4.0f"), np.median((t - T)[ok])))
        print("\n## Trips that did not wait a minute within 150 m before the leave-event (waits.py): bracketed within")
        print("## 60 s on the extended path | by the circle | by the 20 m projection")
        for s in F.STOPS:
            rs = [r for r in res if r["stop"] == s and era(r) == e and not F.waits(r)]
            print("  %-13s %4d trips | %5.1f%% | %5.1f%% | %5.1f%%" % (
                s, len(rs), 100 * ok_of(rs, "p40")[1].mean(), 100 * ok_of(rs, "circle")[1].mean(),
                100 * ok_of(rs, "plain20")[1].mean()))
        print("\n## The whole trip projected from the last fix within 20 m, against the research passages")
        print("## (projected from the last fix within 150 m): other stop passages usable in both, differing by over")
        print("## 1 s, and usable in the research passages only")
        for lid in F.LINES:
            rs = [r for r in res if r["line"] == lid and era(r) == e]
            keys = pas["keys"][lid]
            both = diff = only_old = only_new = old_trips = all_lost = 0
            per = collections.Counter()
            dd = []
            for r in rs:
                f = r["full"]
                if f is None:
                    continue
                a, b = f["new"], f["old"]
                m = np.isfinite(a) & np.isfinite(b)
                both += m.sum()
                big = m & (np.abs(a - b) > 1)
                diff += big.sum()
                dd.extend((a - b)[big])
                for k in np.flatnonzero(big):
                    per["%s %s" % (keys[k + 1][1], keys[k + 1][2])] += 1
                oo = (np.isfinite(b) & ~np.isfinite(a)).sum()
                only_old += oo
                old_trips += oo > 0
                all_lost += bool(np.isfinite(b).any() and not np.isfinite(a).any())
                only_new += (np.isfinite(a) & ~np.isfinite(b)).sum()
            top = ", ".join("%s %d" % kv for kv in per.most_common(2))
            print("  %-12s passages %6d | differ %3d%s | research only %3d on %d trips (all lost on %d) | new only %3d "
                  "| no first fix within 20 m %d" % (F.SHORT[lid], both, diff, (" (%s; new - old p50 %+.1f s)" % (
                      top, np.median(dd))) if diff else "", only_old, old_trips, all_lost, only_new,
                      sum(r["full"] is None for r in rs)))
        print("\n## Lacivert: the first stop's passage after isBank's reached passage (both usable)")
        rs = [r for r in res if r["line"] == "blue" and era(r) == e]
        t1 = np.array([pas["trips"][r["n"]]["t"][1] for r in rs])
        for name, what in (("leave", "leave-event"), ("circle", "departed mark (circle)"),
                           ("plain20", "departed mark (20 m projection)"), ("p0", "stop's point")):
            t = arr(rs, name)
            if name != "leave":
                t = np.where(ok_of(rs, name)[1], t, np.nan)
            m = np.isfinite(t) & np.isfinite(t1)
            print("  %-34s %5.1f%% of %d trips; time minus isBank reached p50 %+4.0f s" % (
                what, 100 * np.mean(t[m] > t1[m]), m.sum(), np.median((t - t1)[m])))
    print("\n# ================ live against the import (rows with fix_ts, 2026-08-03 on)")
    print("## trips | bracketed within 60 s live / import | live minus import p1 / p10 / p50 / p90 / p99 (s) | within")
    print("## 1 s | within 3 s")
    for s in F.STOPS:
        rs = [r for r in res if r["stop"] == s and r["has_fixts"]]
        if not rs:
            print("  %-12s no trips" % s)
            continue
        for a, b, what in (("live_circle", "circle", "circle"), ("live_ext", "p40", "extended path"),
                           ("live20", "plain20", "20 m projection")):
            ta, oa, _ = ok_of(rs, a)
            tb, ob, _ = ok_of(rs, b)
            m = oa & ob
            dd = (ta - tb)[m]
            print("  %-12s %-16s %4d | %4d / %4d | %s | %5.1f%% | %5.1f%%" % (
                s, what, len(rs), oa.sum(), ob.sum(), q(dd, (1, 10, 50, 90, 99), "%+4.1f"),
                100 * np.mean(np.abs(dd) <= 1), 100 * np.mean(np.abs(dd) <= 3)))


if __name__ == "__main__":
    main()
