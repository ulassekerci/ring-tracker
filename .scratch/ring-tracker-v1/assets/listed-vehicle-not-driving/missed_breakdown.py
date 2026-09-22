import os, bisect, sys, collections
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import WINDOW, stop_dist, hm
S = rule.load()
F15 = dict(tol_lo=0, tol_hi=9, idle="near_next", tie="near")
for name, kw in (("+15 + unlist + garage", dict(F15, unlist="arrived", garage_any=True)),
                 ("+15 + unlist + garage + far@3", dict(F15, unlist="arrived", garage_any=True, far=1500))):
    R = rule.replay(S, **kw)
    cat = collections.Counter(); mins = collections.Counter(); ex = collections.defaultdict(list)
    for r in R:
        if r["outcome"] != "missed_ghost": continue
        D = r["D"]; T = D["T"]; t3 = T + 180
        labs = []
        for e in r["exp"]:
            P = S["plates"][e["plate"]]; i = bisect.bisect_right(P["ts"], t3) - 1
            d = stop_dist(D["fs"], P["lat"][i], P["lng"][i]) if i >= 0 else None
            if e["kind"] == "assigned":
                k = "assigned"
            else:
                tau = e["tau"]
                k = "idle" if e.get("idle") else "returning"
                k += " (arrived by +3)" if tau["arrive"] and tau["arrive"] <= t3 else (" (arrives later)" if tau["arrive"] else " (never arrives)")
            if e.get("garage") is True: w = "garage@+3"
            elif e.get("garage") == "later": w = "garage later"
            elif e.get("far"): w = "far@+3"
            elif e.get("unlisted"): w = "unlisted"
            else: w = "window end" + (" (d@+3 %.0fm)" % d if d is not None else "")
            labs.append("%s -> %s" % (k, w))
        key = " | ".join(sorted(set(l.split(" (d@")[0] for l in labs)))
        cat[key] += 1; mins[key] += r["delay_s"] / 60
        ex[key].append("%s %s %s %s" % (D["day"], D["line"], hm(T, False), labs))
    print("==", name)
    for k, n in cat.most_common():
        print("  %3d  %5.0f min  %s" % (n, mins[k], k))
        if "window end" in k:
            for x in ex[k][:6]: print("        ", x)
