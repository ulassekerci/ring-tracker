import sys, os
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
S = rule.load()
def tally(R):
    c = [r for r in R if r["outcome"] != "uncovered"]
    f = [r for r in c if r["outcome"] == "false_ghost"]; m = [r for r in c if r["outcome"] == "missed_ghost"]
    return len(f), len(m), sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60
F15 = dict(tol_lo=0, tol_hi=9, idle="near_next")
for bname, base in (("draft", {}), ("+15", F15)):
    for lname, kw in (("no new loss", {}), ("unlisted after arriving", dict(unlist="arrived")),
                      ("  + back in garage later", dict(unlist="arrived", garage_any=True)),
                      ("  + >1.5 km at +3", dict(unlist="arrived", garage_any=True, far=1500))):
        f, m, fm, mm = tally(rule.replay(S, tie="near", **base, **kw))
        print("%-6s %-26s false %3d missed %3d  wrong min %4.0f + %5.0f" % (bname, lname, f, m, fm, mm))
