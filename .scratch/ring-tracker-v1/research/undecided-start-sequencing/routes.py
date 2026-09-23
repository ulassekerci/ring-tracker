#!/usr/bin/env python3
"""Which first stops each section's route passes, and whether Lacivert can ever be told from Mor.

Usage: python3 routes.py > out/routes.txt

Reads data/lines.json, data/stops.json and data/geojson/ through ticket 18's paths.py (plain distance-to-path).
No legacy data.

- Distance from each first stop to each section's path. A leave-event needs a fix within 150 m of a first stop,
  so a vehicle driving a route that stays over 150 m from a first stop cannot produce a leave-event there.
- How far each section's path strays from another's, sampled every 10 m along it. Ticket 18's geometry decides
  only on a fix within 80 m of one group's route and over 150 m from every other.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "start-line-without-colors"))

from paths import MLAT, MLNG, PATHS, SECTIONS, stop_to_path  # noqa: E402

FIRST = ["a2Metro", "a1Kapisi", "doguYurtlar"]


def samples(key, step=10.0):
    xy = PATHS[key].xy
    out = []
    for (x0, y0), (x1, y1) in zip(xy, xy[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        out.extend((x0 + (x1 - x0) * t / n, y0 + (y1 - y0) * t / n) for t in range(n))
    out.append(xy[-1])
    return out


def main():
    print("# routes.py: first stops against section paths")
    print("\n## 1. Distance from each first stop to each section's path (m)")
    print("  %-20s %-5s %9s %9s %12s" % ("section", "group", *FIRST))
    for k in PATHS:
        print("  %-20s %-5s %9.0f %9.0f %12.0f" % (k, SECTIONS[k]["group"], *(stop_to_path(s, k) for s in FIRST)))

    print("\n## 2. How far one path strays from another, sampled every 10 m along the first")
    print("  %-20s %-20s %8s %22s" % ("path", "against", "max (m)", "metres over 150 m off"))
    pairs = [("blue", "purple"), ("purple", "blue"), ("blue", "yellow-red:Kırmızı"), ("blue", "gray-day"),
             ("blue", "gray-night"), ("brown", "purple")]
    for a, b in pairs:
        pts = samples(a)
        ds = [PATHS[b].d(y / MLAT, x / MLNG) for x, y in pts]
        print("  %-20s %-20s %8.0f %22d" % (a, b, max(ds), 10 * sum(1 for d in ds if d > 150)))
    print("  blue (Lacivert) lies on purple (Mor) along its whole length, so no fix on a Lacivert trip is ever over")
    print("  150 m from Mor: on a day both run, the geometry can reject a Lacivert start but never confirm one.")


if __name__ == "__main__":
    main()
