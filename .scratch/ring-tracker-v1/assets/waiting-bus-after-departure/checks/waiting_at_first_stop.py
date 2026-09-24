"""Ticket 16 spot check: an expected bus still at the first stop after its departure time. What did it do next?

Adopted rule (tickets 14 + 15), 2-min garage dwell state. For every covered departure D with an expected vehicle that,
at T + 2 min, hasn't started D and whose latest row (at most 60 s old) is within 150 m of D's first stop and outside
the garage. Run with RING_EXTRACT_DIR=<scratch>/dwell120.
"""
import bisect, collections, os, sys
EVA = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
sys.path.insert(0, EVA)
import rule, causes
from common import LINE_SHORT, WINDOW, STOPS, hm, stop_dist

S = rule.load()
A = dict(unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")
R = rule.replay(S, **A)
c = [r for r in R if r["outcome"] != "uncovered"]
print("check: false %d missed %d (ticket 15: 55 / 137)" % (sum(r["outcome"] == "false_ghost" for r in c), sum(r["outcome"] == "missed_ghost" for r in c)))

NEAR, AT = 150, 120


def row(P, t):
    i = bisect.bisect_right(P["ts"], t) - 1
    return i if i >= 0 and t - P["ts"][i] <= 60 else None


def near(P, i, fs):
    return i is not None and not P["gar"][i] and stop_dist(fs, P["lat"][i], P["lng"][i]) <= NEAR


def left_at(P, fs, t, end):
    """First time after t (up to end) the vehicle is over NEAR m from fs, in the garage, or silent; None if it stays."""
    i = bisect.bisect_right(P["ts"], t)
    last = t
    while i < len(P["ts"]) and P["ts"][i] <= end:
        if P["ts"][i] - last > 90:
            return last, "silent"
        if P["gar"][i]:
            return P["ts"][i], "garage"
        if stop_dist(fs, P["lat"][i], P["lng"][i]) > NEAR:
            return P["ts"][i], "drove off"
        last = P["ts"][i]
        i += 1
    if last < end - 90:
        return last, "silent"
    return None, None


cases = []
for r in c:
    D, s = r["D"], r["D"]["start"]
    T, fs = D["T"], D["fs"]
    end = T + WINDOW[D["line"]][1] * 60
    if s and s["ts"] <= T + AT:
        continue
    for e in r["exp"]:
        P = S["plates"][e["plate"]]
        i = row(P, T + AT)
        if not near(P, i, fs):
            continue
        L = e["listing"] if e["kind"] == "assigned" else S["listings"][e["plate"]][e["tau"]["lid"]]
        nt = causes.next_trip(S, e["plate"], T - 180)
        gone, how = left_at(P, fs, T + AT, end)
        if s and s["plate"] == e["plate"]:
            fate = "departed late, +%.1f min" % ((s["ts"] - T) / 60)
            key = "it departed late"
        elif s:
            fate = "%s drove it, +%.1f min" % (s["plate"], (s["ts"] - T) / 60)
            key = "another tracked bus drove it"
        else:
            key = "nobody tracked drove it"
            fate = "no tracked start"
        after = []
        if L["t1"] + 30 < end:
            after.append("unlisted %s" % hm(L["t1"]))
        if gone:
            after.append("%s %s" % (how, hm(gone)))
        else:
            after.append("still at the stop at window close")
        if nt and nt["ts"] > T + AT and nt["dep"]:
            after.append("next trip %s %s, started %s" % (LINE_SHORT[nt["dep"]["line"]], nt["dep"]["hhmm"], hm(nt["ts"])))
        cases.append((key, D, e, fate, after, r["outcome"], gone, L, nt))

print("\nexpected bus still within %d m of the first stop at +%d min, not departed: %d departures" % (NEAR, AT // 60, len({id(x[1]) for x in cases})))
by = collections.Counter((LINE_SHORT[x[1]["line"]], x[0]) for x in cases)
for (line, key), n in sorted(by.items()):
    print("  %-13s %-30s %3d" % (line, key, n))

print("\nnobody tracked drove it: what the expected bus did")
for key, D, e, fate, after, out, gone, L, nt in cases:
    if key != "nobody tracked drove it":
        continue
    print("  %s %-12s %s  %s %-10s  %-12s | %s" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], e["kind"][:4], e["plate"], out, "; ".join(after)))

print("\nit departed late: minutes after the departure time")
lat = sorted((x[1]["start"]["ts"] - x[1]["T"]) / 60 for x in cases if x[0] == "it departed late")
print("  n=%d  " % len(lat) + " ".join("%.1f" % v for v in lat))
print("\nanother tracked bus drove it")
for key, D, e, fate, after, out, gone, L, nt in cases:
    if key == "another tracked bus drove it":
        print("  %s %-12s %s  %s %-10s  %s | %s" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], e["kind"][:4], e["plate"], fate, "; ".join(after)))
