"""Ticket 16: the rider view of ticket 14/15 (adopted rule, 2-min dwell), split by where the expected bus is at that moment."""
import bisect, collections, os, sys
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import WINDOW, stop_dist
S = rule.load()
R = rule.replay(S, unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")
ORDER = ["at the first stop", "on its way back (trip not over)", "in the garage", "elsewhere, within 1.5 km", "no fix in the last minute"]
def place(e, D, t):
    P = S["plates"][e["plate"]]
    if e["kind"] == "returning" and e["tau"]["arrive"] and e["tau"]["arrive"] > t:
        return ORDER[1]
    i = bisect.bisect_right(P["ts"], t) - 1
    if i < 0 or t - P["ts"][i] > 60:
        return ORDER[4]
    if P["gar"][i]:
        return ORDER[2]
    return ORDER[0] if stop_dist(D["fs"], P["lat"][i], P["lng"][i]) <= 150 else ORDER[3]
for per, name in (("spring", "spring"), ("summer", "Summer School")):
    rs = [r for r in R if r["outcome"] != "uncovered" and rule.period_of(r["D"]) == per]
    print("== %s: still shown as waiting / continuing at T + k min + 30 s, and it turns out a ghost bus" % name)
    print("    %-34s" % "the expected bus is" + "".join("%16s" % ("+%d:30" % k) for k in (0, 1, 2, 3, 5)))
    tab = collections.defaultdict(lambda: collections.Counter())
    for r in rs:
        D, s = r["D"], r["D"]["start"]
        if not r["exp"]:
            continue
        for k in (0, 1, 2, 3, 5):
            if k >= WINDOW[D["line"]][1]:
                continue
            t = D["T"] + k * 60 + 30
            if (s and s["ts"] <= t) or t >= r["shown"]:
                continue
            live = [e for e in r["exp"] if e["loss"] > t]
            ps = [place(e, D, t) for e in live] or [ORDER[4]]
            p = min(ps, key=ORDER.index)
            tab[p][(k, "n")] += 1
            tab[p][(k, "w")] += not s
    for p in ORDER:
        cells = []
        for k in (0, 1, 2, 3, 5):
            n, w = tab[p][(k, "n")], tab[p][(k, "w")]
            cells.append("%16s" % ("%d of %d (%.0f%%)" % (w, n, 100 * w / n) if n else "-"))
        print("    %-34s" % p + "".join(cells))
