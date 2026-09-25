"""Shared code for the progress-confirm measurement (ticket 24). Imported, not run.

- Line paths and stop positions: ticket 17's `turnlib.py`, copied unchanged from main
  (`.scratch/ring-tracker-v1/assets/turnaround-projection/turnlib.py`, blob 868948e, the same file
  research/first-stop-passage imports). A line's path is its sections' LineStrings concatenated, so
  Sarı-Kırmızı is Sarı then Kırmızı. Stops sit by ticket 17's side-of-road rule.
- The projection: ticket 17's adopted rule, R4(15) with the heading taken from the previous fix (variant B,
  D = 15 m), exactly as research/first-stop-passage's fslib.Ext.project calls it. `s` is non-decreasing. Each fix
  takes the earliest pass within 15 m heading the way the bus moved when it moved at least 15 m since the
  previous fix, else the nearest pass within 80 m. A fix beyond 80 m is off-route and doesn't move `s`.
  Window: 50 m behind the last kept `s` to max(400 m, 30 m/s x time since the last kept fix) ahead; the first
  fix gets 1,500 m ahead, and 3,000 m after 5 off-route fixes in a row.
- `project` projects whatever fixes it is given, with `s` = 0 at the first stop. model.py feeds it the fixes
  from the one before the leave-event (the last fix within 150 m of the first stop; "seeded") on, in the same
  listing, so the leave-event fix has a heading and the ordinary window instead of the first fix's 1,500 m.
- data/ is this branch's (df28097), the same files ticket 18's code reads. main's gray stops fix (bb59188) moves
  only Gri Akşam's 24th-25th stops; every stop position used here is identical on both (geometry.py prints them).
"""
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import turnlib as tl  # noqa: E402

tl.DATA = os.path.join(REPO, "data")
LINES_JSON = json.load(open(os.path.join(REPO, "data", "lines.json")))["lines"]
NAME = {l["id"]: l["name"] for l in LINES_JSON}
_TL, STOPS_JSON = tl.build_lines()
PATH = {lid: _TL[NAME[lid]]["path"] for lid in NAME}
STOP_S = {lid: [(x["stop"], x["s"]) for x in _TL[NAME[lid]]["stops"]] for lid in NAME}
LENGTH = {lid: PATH[lid].length for lid in NAME}
FIRST = {lid: STOP_S[lid][0][0] for lid in NAME}
LINE_ORDER = ["yellow-red", "gray-day", "gray-night", "brown", "purple", "blue"]
SHORT = {"yellow-red": "Sarı-Kırmızı", "brown": "Kahverengi", "blue": "Lacivert", "purple": "Mor",
         "gray-day": "Gri Sabah", "gray-night": "Gri Akşam"}


def to_xy(lat, lng):
    x, y = tl.to_xy(lat, lng)
    return np.asarray(x, float), np.asarray(y, float)


def project(lid, lat, lng, ts):
    """Ticket 17's projection of a run of fixes onto a line's path. Returns turnlib's Replay: kept (bool per fix),
    s_cum (non-decreasing s after each fix), s_fix (the fix's own s, nan when off-route), d (distance to the
    chosen pass, or to the nearest point in the window when off-route)."""
    P = PATH[lid]
    xs, ys = to_xy(lat, lng)
    ts = np.asarray(ts, float)
    M = tl.matrices(P, xs, ys)
    return tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")


def dist_to_path(lid, lat, lng, s_lo=0.0, s_hi=None):
    """Plain distance from points to the stretch [s_lo, s_hi] of a line's path (no window, no state)."""
    P = PATH[lid]
    xs, ys = to_xy(np.atleast_1d(lat), np.atleast_1d(lng))
    S, D = P.dense.matrix(xs, ys)
    s_hi = P.length if s_hi is None else s_hi
    mask = (P.dense.c0 >= s_lo - 10) & (P.dense.c0 <= s_hi)
    return D[:, mask].min(axis=1)


def garage_xy():
    g = json.load(open(os.path.join(REPO, "data", "geojson", "polygons", "garage.geojson")))
    geom = g["features"][0]["geometry"] if g.get("type") == "FeatureCollection" else g.get("geometry", g)
    ring = np.array(geom["coordinates"][0], float)
    return to_xy(ring[:, 1], ring[:, 0])


def in_poly_xy(px, py, gx, gy):
    c = False
    j = len(gx) - 1
    for i in range(len(gx)):
        if (gy[i] > py) != (gy[j] > py) and px < (gx[j] - gx[i]) * (py - gy[i]) / (gy[j] - gy[i]) + gx[i]:
            c = not c
        j = i
    return c


def q(xs, unit=60.0, fmt="%.1f"):
    """p50 / p90 / max, nearest rank taking the upper value (as live-start-declined)."""
    xs = sorted(x / unit for x in xs)
    if not xs:
        return "-"
    n = len(xs)
    return (fmt + " / " + fmt + " / " + fmt) % (xs[min(n - 1, int(0.5 * n))], xs[min(n - 1, int(0.9 * n))], xs[-1])
