"""Ticket 16, variant C: how late do buses depart, and what does a grace of G minutes cost?

A departure's start is the first row over 150 m from its first stop (ticket 13), i.e. when the app can first say
"departed". Starts are matched to departures only inside the line's window (-3 to +10/+15/+20 min), so the tail is cut
at window close. Covered departures only (the replay's coverage). Under C a departure with no start by T + G shows a
ghost bus from T + G: wrong if a start comes later, right if none comes (and then it waited G minutes to say so).
Run with RING_EXTRACT_DIR=<scratch>/dwell120.
"""
import collections, os, statistics, sys
EVA = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
sys.path.insert(0, EVA)
import rule
from common import LINE_ORDER, LINE_SHORT

S = rule.load()
R = rule.replay(S, unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")
C = [r for r in R if r["outcome"] != "uncovered"]
GS = (1, 2, 3, 4, 5)


def delay(r):
    s = r["D"]["start"]
    return (s["ts"] - r["D"]["T"]) / 60 if s else None


def pct(a, b):
    return "%d of %d (%.1f%%)" % (a, b, 100 * a / b) if b else "-"


for per, name in (("spring", "spring"), ("summer", "Summer School")):
    rs = [r for r in C if rule.period_of(r["D"]) == per]
    ds = sorted(delay(r) for r in rs if r["D"]["start"])
    never = sum(1 for r in rs if not r["D"]["start"])
    print("== %s: %d covered departures, %d with a tracked start, %d without" % (name, len(rs), len(ds), never))
    q = statistics.quantiles(ds, n=100)
    print("  start minus departure time (min): p10 %.1f  median %.1f  p75 %.1f  p90 %.1f  p95 %.1f  p99 %.1f  max %.1f"
          % (q[9], q[49], q[74], q[89], q[94], q[98], ds[-1]))
    print("  tracked starts later than:  " + "   ".join("+%d %s" % (g, pct(sum(d > g for d in ds), len(ds))) for g in GS))
    print("\n  grace G: a ghost bus from T+G that turns out wrong (a start comes later), vs a real ghost bus shown G min after T")
    print("    %-4s %-26s %-24s %-22s %s" % ("G", "wrong, of all departures", "wrong, of 'nothing by T+G'", "wrong ghost shown, median", "real ghost buses delayed"))
    for g in GS:
        late = [d for d in ds if d > g]
        pending = len(late) + never
        print("    +%-3d %-26s %-24s %-22s %d, by %d min;  wrong ghost minutes in all %.0f" % (
            g, pct(len(late), len(rs)), pct(len(late), pending),
            ("%.1f min" % statistics.median([d - g for d in late])) if late else "-", never, g, sum(d - g for d in late)))
    print("\n  by line: tracked starts later than +1/+2/+3/+4/+5, and G=3 wrong share of 'nothing by T+3'")
    for line in LINE_ORDER:
        lr = [r for r in rs if r["D"]["line"] == line]
        ld = [delay(r) for r in lr if r["D"]["start"]]
        if not ld:
            continue
        nv = len(lr) - len(ld)
        cells = "  ".join("%5.1f%%" % (100 * sum(d > g for d in ld) / len(ld)) for g in GS)
        l3 = sum(d > 3 for d in ld)
        print("    %-13s n=%-5d %s   G=3: %s" % (LINE_SHORT[line], len(ld), cells, pct(l3, l3 + nv)))
    print()

print("== starts after +2, both periods: minutes late, by line")
for line in LINE_ORDER:
    ld = sorted(delay(r) for r in C if r["D"]["line"] == line and r["D"]["start"] and delay(r) > 2)
    print("  %-13s %s" % (LINE_SHORT[line], " ".join("%.1f" % d for d in ld)))
