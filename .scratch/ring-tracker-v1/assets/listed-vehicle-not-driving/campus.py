import os, json, sys, bisect, datetime as dt
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
R = "/Users/ulassekerci/Developer/ring-tracker/data"
g = json.load(open(R + "/geojson/polygons/campus.geojson"))
geom = g["features"][0]["geometry"] if "features" in g else g.get("geometry", g)
rings = [geom["coordinates"][0]] if geom["type"] == "Polygon" else [p[0] for p in geom["coordinates"]]
def inside(lng, lat):
    for ring in rings:
        c = False; j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i][:2]; xj, yj = ring[j][:2]
            if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi: c = not c
            j = i
        if c: return True
    return False
stops = json.load(open(R + "/stops.json"))
items = stops.items() if isinstance(stops, dict) else [(s.get("id"), s) for s in stops]
out = [k for k, s in items if not inside(s["lng"], s["lat"])]
print("stops outside campus polygon:", out, "of", len(list(items)))
import rule
from common import hm, service_day
S = rule.load()
p = [k for k in S["plates"] if k.replace(" ", "").upper().endswith("DN6789")][0]
P = S["plates"][p]
idx = [i for i, t in enumerate(P["ts"]) if service_day(t) == dt.date(2026, 4, 29)]
ins = sum(inside(P["lng"][i], P["lat"][i]) for i in idx)
print("06 DN 6789 on 2026-04-29: %d rows, %d inside campus" % (len(idx), ins))
p = [k for k in S["plates"] if k.replace(" ", "").upper().endswith("GE5352")][0]
P = S["plates"][p]
for d in (dt.date(2025, 12, 3), dt.date(2025, 12, 17)):
    idx = [i for i, t in enumerate(P["ts"]) if service_day(t) == d]
    first_out = next((hm(P["ts"][i], False) for i in idx if not inside(P["lng"][i], P["lat"][i])), None)
    print("06 GE 5352 on", d, "first row outside campus at", first_out, "last row", hm(P["ts"][idx[-1]], False))
