#!/usr/bin/env python3
"""Step 3: which departures a rule change moves, compared with the baseline, and the cause of each new error.

Usage: python3 changes.py > out/changes.txt
"""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import causes  # noqa: E402
import rule  # noqa: E402

S = rule.load()
BASE = {id(r["D"]): r for r in rule.replay(S)}


def compare(label, **kw):
    P = dict(rule.DEFAULTS)
    P.update(kw)
    moved = collections.Counter()
    ex = collections.defaultdict(list)
    for r in rule.replay(S, **kw):
        b = BASE[id(r["D"])]
        if r["outcome"] == "uncovered":
            continue
        # a departure can stay wrong but change how long: count those too
        if b["outcome"] == r["outcome"]:
            if r["outcome"] == "missed_ghost" and r["delay_s"] != b["delay_s"]:
                moved[("missed_ghost", "missed_ghost, noticed at another time")] += 1
            continue
        k = (b["outcome"], r["outcome"])
        moved[k] += 1
        if r["outcome"] == "false_ghost":
            c, d = causes.false_cause(S, r, P)
        elif r["outcome"] == "missed_ghost":
            c, d = causes.missed_cause(S, r, P)
        else:
            c, d = "", ""
        ex[(k, c)].append((r, d))
    print("== %s (%s)" % (label, ", ".join("%s=%s" % kv for kv in kw.items())))
    for k, n in sorted(moved.items(), key=lambda x: -x[1]):
        print("   %-60s %d" % (" -> ".join(k), n))
    for (k, c), rs in sorted(ex.items(), key=lambda x: -len(x[1])):
        if k[1] not in ("false_ghost", "missed_ghost"):
            continue
        print("   new %s: %s: %d" % (k[1], c, len(rs)))
        for r, d in rs[:5]:
            D = r["D"]
            print("      %s %-10s %s kind=%s call %+.1f %s %s" % (
                D["day"], D["line"], D["hhmm"], r["kind"], (r["call"] - D["T"]) / 60,
                "start %+.1f" % ((D["start"]["ts"] - D["T"]) / 60) if D["start"] else "", d))
    print()


compare("estimate replaced by the arrival also when picking the departure", update="both")
compare("estimate replaced by the arrival in the back-in-time check", update=True)
compare("loses when unlisted", unlist=True)
compare("returning vehicle loses when unlisted after arriving", unlist="arrived")
compare("idle listed vehicle expected, first departure", idle="first")
compare("idle listed vehicle expected, color picks the departure", idle="color")
compare("idle listed vehicle expected, first departure from the first stop it is nearest", idle="near_next")
compare("offset 0..9", tol_lo=0, tol_hi=9)
compare("offset 5..11", tol_lo=5, tol_hi=11)
compare("offset 7..13", tol_lo=7, tol_hi=13)
compare("garage wait 1", wait=1)
compare("start deadline 5 min", deadline=5)
compare("start deadline 3 min", deadline=3)
