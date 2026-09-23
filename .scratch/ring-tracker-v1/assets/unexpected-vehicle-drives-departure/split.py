"""Each candidate change on top of the rule adopted in ticket 14, no upstream color: counts, causes, and the departures each change moves.
Run with RING_EXTRACT_DIR=<scratch>/dwell120."""
import collections, os, sys
EVA = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
sys.path.insert(0, EVA)
import rule, causes
from common import LINE_SHORT

S = rule.load()
A = dict(unlist="arrived", garage_any=True, far=1500, tie="near")


def tally(R):
    c = [r for r in R if r["outcome"] != "uncovered"]
    f = [r for r in c if r["outcome"] == "false_ghost"]
    m = [r for r in c if r["outcome"] == "missed_ghost"]
    return f, m, sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60


variants = [
    ("adopted (ticket 14)", {}),
    ("+ offset 0-9", dict(tol_lo=0, tol_hi=9)),
    ("+ idle near_next", dict(idle="near_next")),
    ("+ both", dict(tol_lo=0, tol_hi=9, idle="near_next")),
    ("+ both, offset 0-10", dict(tol_lo=0, tol_hi=10, idle="near_next")),
    ("+ both, offset 0-13", dict(tol_lo=0, tol_hi=13, idle="near_next")),
    ("+ both, offset 1-9", dict(tol_lo=1, tol_hi=9, idle="near_next")),
    ("+ both, offset 2-9", dict(tol_lo=2, tol_hi=9, idle="near_next")),
    ("+ both, offset 4-9", dict(tol_lo=4, tol_hi=9, idle="near_next")),
    ("+ both, idle color", dict(tol_lo=0, tol_hi=9, idle="color")),
    ("+ both, tie color", dict(tol_lo=0, tol_hi=9, idle="near_next", tie="color")),
]
res = {}
for name, kw in variants:
    p = dict(A); p.update(kw)
    R = rule.replay(S, **p)
    res[name] = (R, p)
    f, m, fm, mm = tally(R)
    print("%-24s false %3d missed %3d  wrong min %4.0f + %4.0f" % (name, len(f), len(m), fm, mm))


def key(r):
    D = r["D"]
    return (D["day"], D["line"], D["T"])


def outcomes(name):
    R, p = res[name]
    return {key(r): r for r in R if r["outcome"] != "uncovered"}, p


print()
for name in ("adopted (ticket 14)", "+ both"):
    R, p = res[name]
    params = dict(rule.DEFAULTS); params.update(p)
    f, m, _, _ = tally(R)
    print("== %s: false-ghost causes" % name)
    for c, n in collections.Counter(causes.false_cause(S, r, params)[0] for r in f).most_common():
        print("  %3d  %s" % (n, c))
    print("== %s: missed-ghost causes" % name)
    for c, n in collections.Counter(causes.missed_cause(S, r, params)[0] for r in m).most_common():
        print("  %3d  %s" % (n, c))
    print()

# what each change moves, against the adopted rule
base, bp = outcomes("adopted (ticket 14)")
for name in ("+ offset 0-9", "+ idle near_next", "+ both"):
    cur, cp = outcomes(name)
    params = dict(rule.DEFAULTS); params.update(cp)
    moves = collections.Counter()
    new_missed = []
    new_false = []
    for k, r in cur.items():
        b = base[k]
        if b["outcome"] != r["outcome"]:
            moves[(b["outcome"], r["outcome"])] += 1
            if r["outcome"] == "missed_ghost":
                new_missed.append(r)
            if r["outcome"] == "false_ghost":
                new_false.append(r)
    print("== %s vs adopted: %s" % (name, dict(moves)))
    for r in new_missed:
        D = r["D"]
        c, d = causes.missed_cause(S, r, params)
        exp = ",".join("%s%s %s" % (e["kind"], "(idle)" if e.get("idle") else "", e["plate"]) for e in r["exp"])
        print("   new missed %s %s %s  [%s] %s | %s" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], exp, c, d))
    for r in new_false:
        D = r["D"]
        c, d = causes.false_cause(S, r, params)
        print("   new false %s %s %s  %s | %s" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], c, d))
