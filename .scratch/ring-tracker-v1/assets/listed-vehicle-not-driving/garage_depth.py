import os, bisect, sys, collections, json, math
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import stop_dist, hm, FIRST
S = rule.load()
g = json.load(open("/Users/ulassekerci/Developer/ring-tracker/data/geojson/polygons/garage.geojson"))
geom = g["features"][0]["geometry"] if "features" in g else g.get("geometry", g)
ring = geom["coordinates"][0]
lat0 = sum(p[1] for p in ring) / len(ring); kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
Pg = [(p[0] * kx, p[1] * ky) for p in ring]
def segd(px, py, a, b):
    ax, ay = a; bx, by = b; dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)
def depth(lat, lng): x, y = lng * kx, lat * ky; return min(segd(x, y, Pg[i], Pg[i - 1]) for i in range(len(Pg)))
stray, real = [], []
for s in S["starts"]:
    D = s["dep"]
    if s["lost"] != "garage" or not D or not rule.in_scope(D): continue
    P = S["plates"][s["plate"]]
    i = bisect.bisect_right(P["ts"], s["confirm"])
    while not P["gar"][i]: i += 1
    k = i
    while k + 1 < len(P["ts"]) and P["gar"][k + 1]: k += 1
    out_ts = P["ts"][k + 1] if k + 1 < len(P["ts"]) else None
    dwell = ((out_ts or P["ts"][k]) - P["ts"][i])  # first inside -> first outside
    dep = max(depth(P["lat"][m], P["lng"][m]) for m in range(i, k + 1))
    dep_first = depth(P["lat"][i], P["lng"][i])
    (stray if k - i + 1 <= 3 else real).append((dwell, dep, dep_first, k - i + 1))
for name, xs in (("stray (1-3 rows)", stray), ("real", real)):
    xs.sort()
    print(name, len(xs))
    print("  first inside -> first outside (s): min %.0f  max %.0f" % (min(x[0] for x in xs), max(x[0] for x in xs)))
    print("  deepest fix inside (m): min %.0f  max %.0f" % (min(x[1] for x in xs), max(x[1] for x in xs)))
    print("  first fix depth (m): max %.0f" % max(x[2] for x in xs))
# waiting assigned buses caught at +3: how long had they been inside by T+3?
R = rule.replay(S, tie="near", tol_lo=0, tol_hi=9, idle="near_next", unlist="arrived", garage_any=True, far=1500)
waits = []
for r in R:
    for e in r.get("exp", []):
        if e.get("garage") is True:
            P = S["plates"][e["plate"]]; t = r["D"]["T"] + 180
            i = bisect.bisect_right(P["ts"], t) - 1; k = i
            while k - 1 >= 0 and P["gar"][k - 1]: k -= 1
            waits.append(t - P["ts"][k])
waits.sort()
print("garage losses at +3: %d; inside for <60 s by then: %d, <120 s: %d; p10 %.0f s" % (len(waits), sum(w < 60 for w in waits), sum(w < 120 for w in waits), waits[len(waits) // 10]))
