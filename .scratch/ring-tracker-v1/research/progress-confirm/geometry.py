#!/usr/bin/env python3
"""Step 0: each line's stops along its own path, and what could fake progress along it. data/ only.

Usage: python3 geometry.py > out/geometry.txt      (needs numpy)

Per line (pclib: ticket 17's paths and stop placement):
1. Stops: along-route position s and straight-line distance from the first stop. Where the 60% straight-line
   point (ticket 01's check, 0.6 x the line group's farthest-stop distance) is first reached along the path.
2. f x the path's length, for f = 0.2 .. 0.6, and the last stop before it.
3. The garage polygon: the stretches of each path within 15 m and 80 m of it, i.e. the s a fix in the garage can
   take (15 m: the projection's pass; 80 m: its off-route limit).
4. Forks (candidate C): for every other line whose path runs through this line's first stop, where its
   continuation from that stop leaves this line's path (first s over 15 m and over 80 m from it), and the first
   stop of this line past that point. Main's gray stops fix is checked too: every stop position printed here is
   the same on main's data/.
"""
import collections
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pclib as PC  # noqa: E402

EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)
from common import LINE_GROUP, MAXDIST, STOPS  # noqa: E402

STEP = 5.0


def samples(lid, s0=0.0, s1=None):
    P = PC.PATH[lid]
    s1 = P.length if s1 is None else s1
    ss = np.arange(s0, s1 + 1e-9, STEP)
    return ss, np.interp(ss, P.cum, P.x), np.interp(ss, P.cum, P.y)


def seg_dist_many(px, py, x, y):
    ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
    dx, dy = bx - ax, by - ay
    L = np.maximum(dx * dx + dy * dy, 1e-9)
    t = np.clip(((px[:, None] - ax) * dx + (py[:, None] - ay) * dy) / L, 0, 1)
    return np.min(np.hypot(px[:, None] - (ax + t * dx), py[:, None] - (ay + t * dy)), axis=1)


def ranges(ss, mask):
    out, start = [], None
    for s, m in zip(ss, mask):
        if m and start is None:
            start = s
        if not m and start is not None:
            out.append((start, prev))
            start = None
        prev = s
    if start is not None:
        out.append((start, prev))
    return out


def stop_before(lid, s):
    prev = None
    for st, x in PC.STOP_S[lid]:
        if x <= s + 1e-6:
            prev = (st, x)
    return prev


def stop_after(lid, s, k0=1):
    for k, (st, x) in enumerate(PC.STOP_S[lid]):
        if k >= k0 and x > s:
            return k + 1, st, x
    return None


def main():
    print("# geometry.py: stops along each line's own path, and what could fake progress (ticket 24)")
    print("Paths and stop placement: ticket 17 (turnlib.py, unchanged). s = along-route metres from the first stop.")
    gx, gy = PC.garage_xy()

    print("\n## 1. Stops, and where the 60% straight-line point falls along the path")
    for lid in PC.LINE_ORDER:
        fs = PC.FIRST[lid]
        g = LINE_GROUP[lid]
        thr = 0.6 * MAXDIST[g]
        ss, xs, ys = samples(lid)
        sx, sy = PC.to_xy(STOPS[fs]["lat"], STOPS[fs]["lng"])
        dd = np.hypot(xs - float(sx), ys - float(sy))
        k = int(np.argmax(dd >= thr))
        print("\n%s (%s), path %.0f m, first stop %s; 60%% point %.0f m straight-line, first reached at s = %.0f m"
              " (after %s)" % (PC.SHORT[lid], lid, PC.LENGTH[lid], fs, thr, ss[k], stop_before(lid, ss[k])[0]))
        print("  %3s %-20s %8s %11s" % ("N", "stop", "s", "straight"))
        for n, (st, s) in enumerate(PC.STOP_S[lid], 1):
            px, py = PC.to_xy(STOPS[st]["lat"], STOPS[st]["lng"])
            print("  %3d %-20s %8.0f %11.0f" % (n, st, s, float(np.hypot(float(px) - float(sx), float(py) - float(sy)))))

    print("\n## 2. f x path length")
    print("  %-14s %7s | %s" % ("line", "length", "  ".join("f=%.1f: s, after stop N" % f for f in (0.2, 0.3, 0.4, 0.5, 0.6))))
    for lid in PC.LINE_ORDER:
        cells = []
        for f in (0.2, 0.3, 0.4, 0.5, 0.6):
            s = f * PC.LENGTH[lid]
            st = stop_before(lid, s)
            k = [x for x, _ in PC.STOP_S[lid]].index(st[0]) + 1
            cells.append("%6.0f %-14s" % (s, "%s (%d)" % (st[0], k)))
        print("  %-14s %7.0f | %s" % (PC.SHORT[lid], PC.LENGTH[lid], "  ".join(cells)))

    print("\n## 3. Where each path runs within 15 m / 80 m of the garage polygon (s ranges)")
    for lid in PC.LINE_ORDER:
        ss, xs, ys = samples(lid)
        inside = np.array([PC.in_poly_xy(x, y, gx, gy) for x, y in zip(xs, ys)])
        d = np.where(inside, 0.0, seg_dist_many(xs, ys, gx, gy))
        r15 = ranges(ss, d <= 15)
        r80 = ranges(ss, d <= 80)
        fmt = lambda rs: ", ".join("%.0f-%.0f (%s..%s)" % (a, b, stop_before(lid, a)[0], (stop_after(lid, b) or (0, "end", 0))[1])
                                   for a, b in rs) or "none"
        print("  %-14s min %.0f m | within 15 m: %s" % (PC.SHORT[lid], d.min(), fmt(r15)))
        print("  %-14s          | within 80 m: %s" % ("", fmt(r80)))
    # Garage interior points on a 10 m grid: which s can a fix inside the polygon take on each path (within 80 m)?
    xs = np.arange(gx.min(), gx.max(), 10.0)
    ys = np.arange(gy.min(), gy.max(), 10.0)
    pts = [(x, y) for x in xs for y in ys if PC.in_poly_xy(x, y, gx, gy)]
    px = np.array([p[0] for p in pts])
    py = np.array([p[1] for p in pts])
    print("\n  Garage interior (10 m grid, %d points): the s a fix inside could take, nearest pass within 80 m" % len(pts))
    for lid in PC.LINE_ORDER:
        S, D = PC.PATH[lid].dense.matrix(px, py)
        near = D <= 80
        s_ok = S[near]
        if not len(s_ok):
            print("  %-14s none within 80 m" % PC.SHORT[lid])
            continue
        # group the reachable s into stretches
        vals = np.unique(np.round(s_ok / 10) * 10)
        rs = ranges(vals, np.ones(len(vals), bool)) if False else []
        cur = [vals[0], vals[0]]
        for v in vals[1:]:
            if v - cur[1] <= 20:
                cur[1] = v
            else:
                rs.append(tuple(cur))
                cur = [v, v]
        rs.append(tuple(cur))
        share = near.any(axis=1).mean()
        print("  %-14s %3.0f%% of the interior within 80 m; reachable s: %s" % (
            PC.SHORT[lid], 100 * share, ", ".join("%.0f-%.0f (after %s)" % (a, b, stop_before(lid, a)[0]) for a, b in rs)))

    print("\n## 4. Forks: where another line's path from this first stop leaves this line's path")
    print("  'from s' is where the other line passes this first stop along its own path (its stop placement).")
    print("  over 15 m = no longer the same road for the projection's pass; over 80 m = a fix there is off-route.")
    print("  %-14s %-14s %8s | %-32s | %-32s | %s" % ("line", "other", "from s", "first s over 15 m, next stop",
                                                    "first s over 80 m, next stop", "back within 15 m later at s"))
    for lid in PC.LINE_ORDER:
        fs = PC.FIRST[lid]
        ss, xs, ys = samples(lid)
        for other in PC.LINE_ORDER:
            if other == lid:
                continue
            passes = [s for st, s in PC.STOP_S[other] if st == fs]
            if not passes:
                continue
            for s0 in passes:
                if s0 >= PC.LENGTH[other] - 1:
                    continue
                oss, ox, oy = samples(other, s0, None)
                d = seg_dist_many(xs, ys, ox, oy)
                # only the stretch of this line after its own first stop
                k15 = int(np.argmax(d > 15)) if (d > 15).any() else None
                k80 = int(np.argmax(d > 80)) if (d > 80).any() else None
                cell = lambda k: ("%.0f, next %s" % (ss[k], "%s (%d) %.0f" % (stop_after(lid, ss[k])[1], stop_after(lid, ss[k])[0],
                                                                            stop_after(lid, ss[k])[2])
                                                    if stop_after(lid, ss[k]) else "-")) if k is not None else "never"
                back = "-"
                if k80 is not None:
                    later = np.flatnonzero(d[k80:] <= 15)
                    if len(later):
                        back = "%.0f (after %s)" % (ss[k80 + later[0]], stop_before(lid, ss[k80 + later[0]])[0])
                print("  %-14s %-14s %8.0f | %-32s | %-32s | %s" % (PC.SHORT[lid], PC.SHORT[other], s0, cell(k15), cell(k80), back))

    print("\n## 5. main's data/ (gray stops fix bb59188) against this branch's")
    main_lines = json.load(open("/Users/ulassekerci/Developer/ring-tracker/data/lines.json"))["lines"]
    for l in main_lines:
        mine = [st for sec in [x for x in PC.LINES_JSON if x["id"] == l["id"]][0]["sections"] for st in sec["stops"]]
        theirs = [st for sec in l["sections"] for st in sec["stops"]]
        if mine != theirs:
            k = next(i for i, (a, b) in enumerate(zip(mine, theirs)) if a != b)
            print("  %s differs from stop %d on (%s vs %s); stops 1-%d are identical" % (
                PC.SHORT[l["id"]], k + 1, mine[k], theirs[k], k))
        else:
            print("  %s identical" % PC.SHORT[l["id"]])


if __name__ == "__main__":
    main()
