import os, bisect, sys, collections
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import stop_dist, hm, FIRST
S = rule.load()
cls = collections.Counter(); ex = collections.defaultdict(list)
for s in S["starts"]:
    D = s["dep"]
    if s["lost"] != "garage" or not D or not rule.in_scope(D): continue
    P = S["plates"][s["plate"]]
    i = bisect.bisect_right(P["ts"], s["confirm"])
    while not P["gar"][i]: i += 1
    g = i
    near = min(("garajlar", "kolej", "a2Metro"), key=lambda x: stop_dist(x, P["lat"][g], P["lng"][g]))
    dnear = stop_dist(near, P["lat"][g], P["lng"][g])
    # how many consecutive garage rows, and minutes inside
    k = g
    while k + 1 < len(P["ts"]) and P["gar"][k + 1]: k += 1
    inside_min = (P["ts"][k] - P["ts"][g]) / 60
    nrows = k - g + 1
    # after leaving: reached first stop within 200 m within 5 min of the first garage row?
    fs = FIRST[D["line"]]
    back = None
    for m in range(g + 1, len(P["ts"])):
        if P["ts"][m] - P["ts"][g] > 300: break
        if stop_dist(fs, P["lat"][m], P["lng"][m]) <= 200: back = (P["ts"][m] - P["ts"][g]) / 60; break
    if nrows == 1 and back is not None: c = "stray fix, then at first stop"
    elif inside_min >= 3 or nrows >= 5: c = "really in garage (>=3 min or >=5 rows)"
    else: c = "short stay"
    cls[c] += 1
    ex[c].append("%s %s %s %s: first garage row %s near %s (%.0f m), %d rows / %.1f min inside, first stop %s" % (
        D["day"], D["line"], hm(D["T"], False), s["plate"], hm(P["ts"][g]), near, dnear, nrows, inside_min,
        "%.1f min later" % back if back is not None else "not within 5 min"))
for c, n in cls.most_common():
    print(n, c)
    for x in ex[c][:12]: print("   ", x)
