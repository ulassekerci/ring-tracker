import os, bisect, sys, datetime as dt
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import stop_dist, hm, service_day, local
S = rule.load()
p = [k for k in S["plates"] if k.replace(" ", "").upper().endswith("GE5352")][0]
P = S["plates"][p]
days = sorted({service_day(t) for t in P["ts"] if dt.date(2025, 11, 12) <= service_day(t) <= dt.date(2026, 1, 13)})
for d in days:
    idx = [i for i, t in enumerate(P["ts"]) if service_day(t) == d and 16*60+45 <= local(t).hour*60+local(t).minute <= 17*60+25]
    if not idx: continue
    def at(hhmm):
        h, m = hhmm
        tgt = [i for i in idx if local(P["ts"][i]).hour*60+local(P["ts"][i]).minute <= h*60+m]
        if not tgt: return "  -  "
        i = tgt[-1]; return "%5.0f%s" % (stop_dist("a2Metro", P["lat"][i], P["lng"][i]), "G" if P["gar"][i] else " ")
    mn = min(stop_dist("a2Metro", P["lat"][i], P["lng"][i]) for i in idx)
    print(d, "first", hm(P["ts"][idx[0]], False), " d@17:05", at((17,5)), " @17:08", at((17,8)), " @17:12", at((17,12)), " @17:15", at((17,15)), " min", "%.0f" % mn)
