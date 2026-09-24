#!/usr/bin/env python3
"""Step 0: the geometry at each line's first stop, from data/ only.

Usage (needs numpy):  python3 geometry.py > out/geometry.txt

Per line, with the path and stop placement of ticket 17 (assets/turnaround-projection/turnlib.py):
- how far the stop's point (data/stops.json) is from where the line's path starts and ends;
- along-route: the first stop's departed mark (s = 40 m, the mark every other stop's departed passage uses), the
  second stop's position and its reached mark (s - 40 m), and where the path first gets 150 m (straight-line) from
  the stop, which is where the leave-event can first happen;
- whether the path's last stretch into the stop and its first stretch out of it run on the same road (an
  out-and-back through the stop), which decides whether a fix near the stop can be placed before or after it;
- the garage polygon's distance from the stop.
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, ".scratch/ring-tracker-v1/assets/turnaround-projection"))
sys.dont_write_bytecode = True
import turnlib as tl  # noqa: E402

tl.DATA = os.path.join(REPO, "data")


def garage_xy():
    g = json.load(open(os.path.join(REPO, "data", "geojson", "polygons", "garage.geojson")))
    geom = g["features"][0]["geometry"] if g.get("type") == "FeatureCollection" else g.get("geometry", g)
    ring = np.array(geom["coordinates"][0], float)
    return tl.to_xy(ring[:, 1], ring[:, 0])


def seg_dist(px, py, x, y):
    ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
    dx, dy = bx - ax, by - ay
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
    return float(np.min(np.hypot(px - (ax + t * dx), py - (ay + t * dy))))


def main():
    lines, stops = tl.build_lines()
    gx, gy = garage_xy()
    print("# geometry.py: each line's path at its first stop (data/, ticket 17's stop placement)")
    for name, Ln in lines.items():
        P = Ln["path"]
        st0 = Ln["stops"][0]["stop"]
        sx, sy = tl.to_xy(stops[st0]["lat"], stops[st0]["lng"])
        sx, sy = float(sx), float(sy)
        d_start = float(np.hypot(P.x[0] - sx, P.y[0] - sy))
        d_end = float(np.hypot(P.x[-1] - sx, P.y[-1] - sy))
        d_along = np.hypot(P.x - sx, P.y - sy)
        s150 = float(P.cum[np.argmax(d_along > 150)])
        s2 = Ln["stops"][1]
        # nearest point of the whole path to the stop, and its side
        S, D = P.all_pieces(sx, sy)
        k = int(np.argmin(D))
        # out-and-back through the stop: is the path's first 300 m within 15 m of its last 300 m?
        first = (P.cum <= 300)
        last = (P.cum >= P.length - 300)
        fx, fy = P.x[first], P.y[first]
        lx, ly = P.x[last], P.y[last]
        dmin = np.array([np.min(np.hypot(lx - x, ly - y)) for x, y in zip(fx, fy)])
        shared = float(P.cum[first][dmin <= 15].max()) if (dmin <= 15).any() else 0.0
        print("\n## %s: first stop %s (%s)" % (name, st0, stops[st0]["name"]))
        print("  path length %.0f m; the stop's point is %.1f m from the path's start and %.1f m from its end" % (
            P.length, d_start, d_end))
        print("  nearest path point to the stop: s = %.1f m, %.1f m away" % (float(S[k]), float(D[k])))
        print("  departed mark s = 40 m; the path is 150 m straight-line from the stop from s = %.0f m" % s150)
        print("  second stop %s at s = %.0f m (reached mark %.0f m), %.0f m straight-line from the stop" % (
            s2["stop"], s2["s"], s2["s"] - 40, float(np.hypot(*(np.array(tl.to_xy(stops[s2["stop"]]["lat"],
                                                                                  stops[s2["stop"]]["lng"]))
                                                               - np.array([sx, sy]))))))
        print("  the path's first 300 m runs within 15 m of its last 300 m up to s = %.0f m%s" % (
            shared, " (an out-and-back through the stop)" if shared > 50 else ""))
        print("  garage polygon edge: %.0f m from the stop" % seg_dist(sx, sy, gx, gy))
        print("  stops within the first 600 m: %s" % ", ".join(
            "%s %.0f" % (x["stop"], x["s"]) for x in Ln["stops"] if x["s"] <= 600))


if __name__ == "__main__":
    main()
