"""The continuing bus as two phases: same line while on its trip, nearest first stop once back.

- Does "same line only while on the trip" (on_trip=True) plus the idle vehicle give the same calls as keeping the
  same-line pick after the vehicle is back?
- Is any vehicle expected for two departures at once?
- Does the idle vehicle's 60-min limit after arriving back matter? (rule.py hard-codes it; each cap is compiled from
  a patched copy of its source.)
Run with RING_EXTRACT_DIR=<scratch>/dwell120."""
import collections, os, sys, types
EVA = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
sys.path.insert(0, EVA)
import rule
from common import LINE_SHORT

S = rule.load()
A = dict(unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")


def tally(R):
    c = [r for r in R if r["outcome"] != "uncovered"]
    f = [r for r in c if r["outcome"] == "false_ghost"]
    m = [r for r in c if r["outcome"] == "missed_ghost"]
    return len(f), len(m), sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60


out = {}
for tag, kw in (("same line kept once back, + idle any line", {}),
                ("same line only while on trip, idle once back", dict(on_trip=True))):
    p = dict(A); p.update(kw)
    out[tag] = R = rule.replay(S, **p)
    print("%-46s false %3d missed %3d  wrong min %4.0f + %4.0f" % ((tag,) + tally(R)))

# one vehicle expected (continuing or idle) for two departures whose [T, call] overlap
R = out["same line kept once back, + idle any line"]
iv = collections.defaultdict(list)
for r in R:
    if r["outcome"] == "uncovered":
        continue
    for e in r["exp"]:
        if e["kind"] == "returning":
            iv[e["plate"]].append((r["D"]["T"], r["call"], r["D"]))
dbl = sum(1 for xs in iv.values() for a, b in zip(sorted(xs, key=lambda x: x[0]), sorted(xs, key=lambda x: x[0])[1:])
          if b[0] < a[1] and a[2]["day"] == b[2]["day"])
print("vehicle continuing or idle for two departures at once: %d" % dbl)

# the idle vehicle's limit after arriving back
src = open(os.path.join(EVA, "rule.py")).read()
assert 'tau["arrive"] + 3600' in src
print()
for cap in (900, 1800, 3600, 5400, 86400):
    mod = types.ModuleType("rule_cap")
    mod.__file__ = os.path.join(EVA, "rule.py")
    exec(compile(src.replace('tau["arrive"] + 3600', 'tau["arrive"] + %d' % cap), mod.__file__, "exec"), mod.__dict__)
    S2 = mod.load()
    print("idle limit %5d s: false %3d missed %3d  wrong min %4.0f + %4.0f" % ((cap,) + tally(mod.replay(S2, **A))))
