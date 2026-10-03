#!/usr/bin/env python3
"""Step 5: should a departure nobody is expected for wait 3 min before its ghost bus shows?

Today every departure no vehicle has started reads "due" until T + 3 min, then shows a ghost bus (ticket 16).
The change tested: a departure with no expected vehicle at its departure time T shows a ghost bus from T; one with
an expected vehicle keeps the 3 min.

Per period and line, departures split by whether a vehicle is expected at T (the rule of tickets 14 and 15):
- how many get a start anyway, and how late (the start is the first fix over 150 m from the first stop);
- wrong ghost buses and their minutes, today and with the change;
- real ghost buses that show 3 min sooner;
- the nightly late-start measurement: the delay within which 19 in 20 started, over every started departure and
  over those somebody was expected for.

Imports the expected-vehicle replay from branch research/expected-vehicle-accuracy (commit e5b27cb); set EVA_DIR to
its folder. Who is expected at T doesn't depend on the garage dwell, so the original extract/state.pkl is enough.

Usage (a few seconds):  EVA_DIR=<.../research/expected-vehicle-accuracy> python3 no_expected_vehicle.py
"""
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EVA = os.environ.get("EVA_DIR", os.path.join(HERE, "..", "..", "research", "expected-vehicle-accuracy"))
sys.path.insert(0, EVA)
import rule  # noqa: E402
from common import LINE_ORDER, LINE_SHORT  # noqa: E402

GRACE = 3
S = rule.load()
R = rule.replay(S, unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")
C = [r for r in R if r["outcome"] != "uncovered"]


def delay(r):
    s = r["D"]["start"]
    return (s["ts"] - r["D"]["T"]) / 60 if s else None


def pct(a, b):
    return "%d of %d (%.1f%%)" % (a, b, 100 * a / b) if b else "-"


def block(name, rs):
    none = [r for r in rs if r["kind"] == "none"]
    some = [r for r in rs if r["kind"] != "none"]
    print("== %s: %d covered departures" % (name, len(rs)))
    for label, g in (("nobody expected at T", none), ("somebody expected at T", some)):
        d = sorted(delay(r) for r in g if r["D"]["start"])
        after = [x for x in d if x > 0]
        print("  %-23s %4d   started: %s   started after T: %d   never started: %d" % (
            label, len(g), pct(len(d), len(g)), len(after), len(g) - len(d)))
        if after:
            print("  %-23s start minus T (min), of those after T: median %.1f  p90 %.1f  max %.1f;  after +%d: %d" % (
                "", statistics.median(after), after[min(len(after) - 1, int(0.9 * len(after)))],
                after[-1], GRACE, sum(x > GRACE for x in after)))
    for label, g in (("every started departure", rs), ("somebody expected at T", some)):
        d = sorted(delay(r) for r in g if r["D"]["start"])
        print("  19 in 20 started within (min), %-24s %.2f" % (label + ":", d[min(len(d) - 1, int(0.95 * len(d)))]))
    # wrong ghost buses: a ghost bus shown, then a start replaces it
    now = [delay(r) - GRACE for r in rs if r["D"]["start"] and delay(r) > GRACE]
    new = [delay(r) for r in none if r["D"]["start"] and delay(r) > 0] + \
          [delay(r) - GRACE for r in some if r["D"]["start"] and delay(r) > GRACE]
    real = sum(1 for r in rs if not r["D"]["start"])
    real_none = sum(1 for r in none if not r["D"]["start"])
    print("  wrong ghost buses today:           %s, %.0f wrong minutes" % (pct(len(now), len(rs)), sum(now)))
    print("  wrong ghost buses with the change: %s, %.0f wrong minutes" % (pct(len(new), len(rs)), sum(new)))
    print("  real ghost buses shown 3 min sooner: %s" % pct(real_none, real))
    shown = len([r for r in none if not r["D"]["start"] or delay(r) > 0])
    print("  a ghost bus shown at T (nobody expected, not started yet) turns out wrong: %s" % pct(
        len([r for r in none if r["D"]["start"] and delay(r) > 0]), shown))
    # every expected vehicle lost before T + 3 (a continuing bus that upstream unlists): a ghost bus from then
    early = [r for r in some if r["call"] < r["D"]["T"] + GRACE * 60]
    print("  somebody expected at T, all lost before +%d: %d, of which a start comes after the loss: %d" % (
        GRACE, len(early), sum(1 for r in early if r["D"]["start"] and r["D"]["start"]["ts"] > r["call"])))
    # the wait, for departures with somebody expected: wrong ghost minutes (a start comes after the wait) against
    # late ghost minutes (no start ever comes, and the ghost bus showed G min late)
    ds = [delay(r) for r in some if r["D"]["start"]]
    never = len(some) - len(ds)
    print("  the wait G, somebody expected at T: wrong ghost buses, of unstarted at T+G | wrong ghost minutes"
          " + late ghost minutes = total")
    for g in (1, 2, 3, 4, 5):
        late = [d - g for d in ds if d > g]
        print("    +%d  %-22s | %4.0f + %4d = %4.0f" % (g, pct(len(late), len(late) + never), sum(late), never * g,
                                                       sum(late) + never * g))


for per, name in (("spring", "spring"), ("summer", "Summer School")):
    rs = [r for r in C if rule.period_of(r["D"]) == per]
    block(name, rs)
    print("  by line: nobody expected at T | of those, started after T | never started")
    for line in LINE_ORDER:
        g = [r for r in rs if r["D"]["line"] == line and r["kind"] == "none"]
        if g:
            st = sum(1 for r in g if r["D"]["start"] and delay(r) > 0)
            print("    %-13s %4d | %-18s | %d" % (LINE_SHORT[line], len(g), pct(st, len(g)),
                                                 sum(1 for r in g if not r["D"]["start"])))
    print()
block("both periods", C)
