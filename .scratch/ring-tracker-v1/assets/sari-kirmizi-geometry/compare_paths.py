"""Compare each line's drawn path against the others around a stop.

Same physical roads are drawn once per line geojson. Where one line's path sits far from
every other line's path, that line's drawing is the odd one out.
"""
import sys, os, json, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
os.environ.setdefault("RING_DATA", os.path.join(os.path.dirname(__file__), "ringdata"))
from geom import build_lines, to_xy, Path

LINES = build_lines()
stops = json.load(open(os.path.join(os.environ["RING_DATA"], "stops.json")))

def dense(path, lo, hi, step=5.0):
    s = np.arange(lo, hi, step)
    return np.array([path.point_at(v) for v in s]), s

def dist_to(path, pts):
    """min distance from each point to the whole path"""
    out = np.empty(len(pts))
    for i, (px, py) in enumerate(pts):
        t = np.clip(((px - path.ax) * path.dx + (py - path.ay) * path.dy) / path.seglen2, 0, 1)
        qx = path.ax + t * path.dx; qy = path.ay + t * path.dy
        out[i] = np.min(np.hypot(px - qx, py - qy))
    return out

for stop_id in ("isBank", "havacilik"):
    st = stops[stop_id]
    sx, sy = to_xy(st["lat"], st["lng"])
    sx, sy = float(sx), float(sy)
    print(f"\n{'='*78}\n== {stop_id}  ({st['name']})  {st['lat']},{st['lng']}\n{'='*78}")
    # which lines serve it
    serving = [n for n, L in LINES.items() if any(p["stop"] == stop_id for p in L["stops"])]
    print("served by:", ", ".join(serving))
    # for each serving line, the stretch of its path within 500 m of the stop
    for name in serving:
        P = LINES[name]["path"]
        # all path vertices within 500 m
        d_vert = np.hypot(P.x - sx, P.y - sy)
        near = np.where(d_vert < 500)[0]
        if len(near) == 0:
            print(f"  {name}: no vertex within 500 m (!!)"); continue
        # contiguous runs of vertices = separate passes
        runs, cur = [], [near[0]]
        for i in near[1:]:
            if i == cur[-1] + 1: cur.append(i)
            else: runs.append(cur); cur = [i]
        runs.append(cur)
        print(f"\n  -- {name}: {len(runs)} pass(es) within 500 m of the stop")
        for r in runs:
            lo, hi = P.cum[r[0]], P.cum[r[-1]]
            if hi - lo < 10: continue
            pts, svals = dense(P, lo, hi)
            closest = np.min(np.hypot(pts[:,0]-sx, pts[:,1]-sy))
            # distance from this stretch to every OTHER serving line's path
            others = []
            for other in serving:
                if other == name: continue
                dd = dist_to(LINES[other]["path"], pts)
                others.append((other, float(np.max(dd)), float(np.median(dd))))
            worst = max(others, key=lambda o: o[1]) if others else None
            print(f"     s={lo:.0f}..{hi:.0f} m ({hi-lo:.0f} m of path), closest approach to stop {closest:.0f} m")
            for other, mx, md in sorted(others, key=lambda o: -o[1]):
                flag = "   <-- DIVERGES" if mx > 40 else ""
                print(f"        vs {other:<20} max {mx:6.0f} m  median {md:5.0f} m{flag}")
