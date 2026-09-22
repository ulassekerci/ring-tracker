import json, math, glob, os
R = "/Users/ulassekerci/Developer/ring-tracker/data"
g = json.load(open(R + "/geojson/polygons/garage.geojson"))
geom = g["features"][0]["geometry"] if "features" in g else g["geometry"] if "geometry" in g else g
ring = geom["coordinates"][0] if geom["type"] == "Polygon" else geom["coordinates"][0][0]
lat0 = sum(p[1] for p in ring) / len(ring)
kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
def xy(lng, lat): return (lng * kx, lat * ky)
P = [xy(*p[:2]) for p in ring]
def inside(x, y):
    c = False; j = len(P) - 1
    for i in range(len(P)):
        xi, yi = P[i]; xj, yj = P[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c
def segd(px, py, a, b):
    ax, ay = a; bx, by = b; dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)
def dpoly(x, y):
    if inside(x, y): return 0.0
    return min(segd(x, y, P[i], P[i - 1]) for i in range(len(P)))
stops = json.load(open(R + "/stops.json"))
items = stops.items() if isinstance(stops, dict) else [(s.get("id"), s) for s in stops]
ds = sorted((dpoly(*xy(s["lng"], s["lat"])), k, s.get("name", "")) for k, s in items)
print("Stops nearest the garage polygon:")
for d, k, n in ds[:6]: print("  %6.0f m  %s  %s" % (d, k, n))
print("Section paths vs garage polygon:")
for f in sorted(glob.glob(R + "/geojson/*-ring.geojson")):
    gj = json.load(open(f))
    feats = gj["features"] if "features" in gj else [gj]
    for ft in feats:
        gm = ft["geometry"]; cs = gm["coordinates"] if gm["type"] == "LineString" else [c for part in gm["coordinates"] for c in part]
        pts = [xy(*c[:2]) for c in cs]
        # densify
        mind = 1e9; inlen = 0.0
        for a, b in zip(pts, pts[1:]):
            L = math.hypot(b[0] - a[0], b[1] - a[1]); n = max(1, int(L / 5))
            for i in range(n):
                x = a[0] + (b[0] - a[0]) * i / n; y = a[1] + (b[1] - a[1]) * i / n
                d = dpoly(x, y); mind = min(mind, d)
                if d == 0: inlen += L / n
        print("  %-28s min %5.0f m, inside %4.0f m" % (os.path.basename(f), mind, inlen))
