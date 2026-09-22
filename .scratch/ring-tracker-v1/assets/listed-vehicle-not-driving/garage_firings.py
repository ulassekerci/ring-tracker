"""What the garage loss conditions fired on in the replay, and what the vehicle did next."""
import os, bisect, sys, collections
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import WINDOW, stop_dist, hm, STOPS
S = rule.load()
# 2. garage_any firings in the recommended rule, and what the vehicle did next
F15 = dict(tol_lo=0, tol_hi=9, idle="near_next", tie="near")
for name, kw in (("draft + 3 conditions", dict(unlist="arrived", garage_any=True, far=1500, tie="near")),
                 ("+15 + 3 conditions", dict(F15, unlist="arrived", garage_any=True, far=1500))):
    R = rule.replay(S, **kw)
    c = collections.Counter()
    for r in R:
        if r["outcome"] == "uncovered": continue
        for e in r.get("exp", []):
            if e.get("garage") == "later" or (e.get("garage") is True):
                onstrip = e["kind"] == "returning" and (not e["tau"]["arrive"] or e["tau"]["arrive"] > e["loss"])
                typ = ("later" if e.get("garage") == "later" else "@+3") + (" on trip" if onstrip else "")
                st = r["D"]["start"]
                res = "then started by same" if st and st["plate"] == e["plate"] and st["ts"] > e["loss"] else ("then started by other" if st and st["ts"] > e["loss"] else ("started before" if st else "never started"))
                c[(typ, res)] += 1
    print("==", name)
    for k, v in sorted(c.items()): print("  %-18s %-24s %d" % (k[0], k[1], v))
