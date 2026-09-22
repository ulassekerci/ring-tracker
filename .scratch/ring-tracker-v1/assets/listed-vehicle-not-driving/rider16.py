import os, sys
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule, report
S = rule.load()
ADOPT = dict(tie="near", unlist="arrived", garage_any=True, far=1500)
for name, kw in (("draft", dict(tie="near")), ("adopted (draft + 3 loss conditions)", ADOPT),
                 ("adopted + offset 0-9 + idle near (still open)", dict(ADOPT, tol_lo=0, tol_hi=9, idle="near_next"))):
    print("######", name)
    report.rider_view(S, rule.replay(S, **kw))
