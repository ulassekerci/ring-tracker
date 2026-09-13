#!/usr/bin/env python3
"""Step 2: collapse the row extracts into one summary row per legacy trip_id.

Input:  $RING_EXTRACT_DIR/{history,archive}.csv (from 01_extract.py)
Output: $RING_EXTRACT_DIR/trips.jsonl, one JSON object per trip_id.

Per trip:
- source table, plates, row count, first/last poll (epoch s), max gap between polls
- color runs: [color, rows, first ts, last ts]; color names found in the upstream `state` key
- first/last position and state
- for each first stop (a2Metro, a1Kapisi, doguYurtlar):
    d0_/d1_   distance of the first/last poll to the stop (m)
    far_      farthest distance from the stop (m)
    dep_      departure time: first poll >150 m away after the last poll <=150 m that precedes the
              farthest point (t0 if the trip never was within 150 m before that point)
    ret_      return time: first poll <=100 m after the farthest point (None if it never returns)
    loops_    number of times the vehicle came back within 100 m after being >1500 m away
- garage_rows / offcampus_rows: rows inside the garage polygon / outside the campus polygon
- off_<geometry>: share of "route" rows (rows not in the garage and not within 150 m of a2Metro or
  a1Kapisi) that lie outside a ~35-70 m buffer around that section geometry (docs/ring-data/geojson).
  Geometries: SK (yellow+red), KAH, LAC, MOR, GRAY_DAY, GRAY_NIGHT.
"""
import csv
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRACT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
DATA = "/Users/ulassekerci/Developer/ring-tracker/docs/ring-data"

stops = json.load(open(os.path.join(DATA, "stops.json")))
FIRST_STOPS = {k: (stops[k]["lat"], stops[k]["lng"]) for k in ("a2Metro", "a1Kapisi", "doguYurtlar")}
TERMINALS = [FIRST_STOPS["a2Metro"], FIRST_STOPS["a1Kapisi"]]


def poly(name):
    g = json.load(open(os.path.join(DATA, "geojson/polygons", name)))
    return g["geometry"]["coordinates"][0]  # [lng, lat]


CAMPUS = poly("campus.geojson")
GARAGE = poly("garage.geojson")


def inside(lng, lat, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


COS = math.cos(math.radians(39.9))


def dist(a, b):
    # equirectangular approximation: < 0.1 % error at campus scale
    dy = (a[0] - b[0]) * 111195.0
    dx = (a[1] - b[1]) * 111195.0 * COS
    return math.hypot(dx, dy)


# --- section geometry buffers on a grid -------------------------------------------------------
DLAT, DLNG = 0.0003, 0.0004  # ~33 m x ~34 m cells; a point matches if its cell or a neighbour is on the line


def cell(lat, lng):
    return (int(math.floor(lat / DLAT)), int(math.floor(lng / DLNG)))


def buffer_cells(files):
    cells = set()
    for f in files:
        coords = json.load(open(os.path.join(DATA, "geojson", f)))["geometry"]["coordinates"]
        for (lng1, lat1), (lng2, lat2) in zip(coords, coords[1:]):
            n = max(1, int(dist((lat1, lng1), (lat2, lng2)) / 5))
            for i in range(n + 1):
                lat = lat1 + (lat2 - lat1) * i / n
                lng = lng1 + (lng2 - lng1) * i / n
                ci, cj = cell(lat, lng)
                for di in (-1, 0, 1):
                    for dj in (-1, 0, 1):
                        cells.add((ci + di, cj + dj))
    return cells


GEOMS = {
    "SK": buffer_cells(["yellow-ring.geojson", "red-ring.geojson"]),
    "KAH": buffer_cells(["brown-ring.geojson"]),
    "LAC": buffer_cells(["blue-ring.geojson"]),
    "MOR": buffer_cells(["purple-ring.geojson"]),
    "GRAY_DAY": buffer_cells(["gray-day-ring.geojson"]),
    "GRAY_NIGHT": buffer_cells(["gray-night-ring.geojson"]),
}


# Return radius per first stop. Trips often stop logging 130-180 m short of a2Metro on approach, so
# 100 m misses real arrivals; doguYurtlar has neighbouring stops ~300 m away, hence the smaller radius.
RET_RADIUS = {"a2Metro": 300, "a1Kapisi": 300, "doguYurtlar": 200}


def stop_metrics(pts, ts, s, ret_radius):
    d = [dist(p, s) if p else None for p in pts]
    idx = [i for i, x in enumerate(d) if x is not None]
    if not idx:
        return {}
    fi = max(idx, key=lambda i: d[i])
    last_near = None
    for i in idx:
        if i >= fi:
            break
        if d[i] <= 150:
            last_near = i
    dep = ts[0]
    if last_near is not None:
        dep = next((ts[i] for i in idx if i > last_near and d[i] > 150), ts[last_near])
    ret = next((ts[i] for i in idx if i > fi and d[i] <= ret_radius), None)
    loops, far = 0, False
    for i in idx:
        if d[i] > 1500:
            far = True
        elif d[i] <= ret_radius and far:
            loops += 1
            far = False
    return {
        "d0": round(d[idx[0]]),
        "d1": round(d[idx[-1]]),
        "far": round(d[fi]),
        "nbf": last_near is not None,  # was within 150 m of the stop before its farthest point
        "dep": dep,
        "ret": ret,
        "loops": loops,
    }


def summarize(src, tid, rows):
    ts = [int(r["ts"]) for r in rows]
    pts = []
    for r in rows:
        try:
            pts.append((float(r["lat"]), float(r["lng"])))
        except ValueError:
            pts.append(None)
    good = [p for p in pts if p]
    runs = []
    for r, t in zip(rows, ts):
        if runs and runs[-1][0] == r["color"]:
            runs[-1][1] += 1
            runs[-1][3] = t
        else:
            runs.append([r["color"], 1, t, t])
    key_colors = {}
    for r in rows:
        name = r["state"].rsplit(" - ", 1)[-1].strip() if r["state"] else ""
        key_colors[r["color"] + ":" + name] = key_colors.get(r["color"] + ":" + name, 0) + 1
    out = {
        "src": src,
        "trip_id": tid,
        "plates": sorted({r["plate"] for r in rows}),
        "n": len(rows),
        "t0": ts[0],
        "t1": ts[-1],
        "max_gap": max((b - a for a, b in zip(ts, ts[1:])), default=0),
        "runs": runs,
        "key_colors": key_colors,
        "first": pts[0],
        "last": pts[-1],
        "state0": rows[0]["state"],
        "state1": rows[-1]["state"],
        "garage_rows": sum(1 for p in good if inside(p[1], p[0], GARAGE)),
        "offcampus_rows": sum(1 for p in good if not inside(p[1], p[0], CAMPUS)),
    }
    for k, s in FIRST_STOPS.items():
        for m, v in stop_metrics(pts, ts, s, RET_RADIUS[k]).items():
            out[f"{m}_{k}"] = v
    route = [
        p for p in good
        if not inside(p[1], p[0], GARAGE) and all(dist(p, t) > 150 for t in TERMINALS)
    ]
    out["route_rows"] = len(route)
    for g, cells in GEOMS.items():
        out[f"off_{g}"] = round(sum(1 for p in route if cell(*p) not in cells) / len(route), 3) if route else None
    return out


def main():
    final = os.path.join(EXTRACT, "trips.jsonl")
    dst = open(final + ".tmp", "w")
    count = 0
    for src in ("history", "archive"):
        cur, rows = None, []
        with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
            for r in csv.DictReader(f):
                if r["trip_id"] != cur:
                    if rows:
                        dst.write(json.dumps(summarize(src, cur, rows)) + "\n")
                        count += 1
                    cur, rows = r["trip_id"], []
                rows.append(r)
        if rows:
            dst.write(json.dumps(summarize(src, cur, rows)) + "\n")
            count += 1
    dst.close()
    os.replace(final + ".tmp", final)
    print("trips", count, file=sys.stderr)


if __name__ == "__main__":
    main()
