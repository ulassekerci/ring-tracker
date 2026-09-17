"""Do the lines draw the SAME road near the stop? Restrict to path points within 250 m of the
stop, so coverage differences elsewhere (a road one line simply doesn't use) can't masquerade
as disagreement."""
import sys, os, json
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
os.environ.setdefault("RING_DATA", os.path.join(os.path.dirname(__file__), "ringdata"))
from geom import build_lines, to_xy
LINES = build_lines()
stops = json.load(open(os.path.join(os.environ["RING_DATA"], "stops.json")))

def pts_near(path, sx, sy, R, step=4.0):
    s = np.arange(0, path.length, step)
    x = np.interp(s, path.cum, path.x); y = np.interp(s, path.cum, path.y)
    m = np.hypot(x - sx, y - sy) < R
    return np.column_stack([x[m], y[m]])

def dmin(path, pts):
    out = np.empty(len(pts))
    for i, (px, py) in enumerate(pts):
        t = np.clip(((px - path.ax) * path.dx + (py - path.ay) * path.dy) / path.seglen2, 0, 1)
        out[i] = np.min(np.hypot(px - (path.ax + t*path.dx), py - (path.ay + t*path.dy)))
    return out

for stop_id in ("isBank", "havacilik"):
    st = stops[stop_id]
    sx, sy = [float(v) for v in to_xy(st["lat"], st["lng"])]
    serving = [n for n, L in LINES.items() if any(p["stop"] == stop_id for p in L["stops"])]
    print(f"\n== {stop_id}: path points within 250 m of the stop, distance to each other line's path")
    for name in serving:
        pts = pts_near(LINES[name]["path"], sx, sy, 250)
        row = []
        for other in serving:
            if other == name: continue
            d = dmin(LINES[other]["path"], pts)
            row.append(f"{other.replace(' Ring','')}: p50 {np.percentile(d,50):.0f} max {d.max():.0f}")
        print(f"  {name:<20} ({len(pts)} pts, {len(pts)*4} m of path)  " + " | ".join(row))
