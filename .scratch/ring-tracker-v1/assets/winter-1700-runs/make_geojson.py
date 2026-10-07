#!/usr/bin/env python3
"""Draw 06 GE 5352's winter "~17:00 runs" (garage -> Sarı road -> parks near İnşaat Müh./Rektörlük) as GeoJSON.

Usage: python3 make_geojson.py          (RING_EXTRACT_DIR overrides the extract folder)
Writes runs.geojson next to this script (RFC 7946 FeatureCollection, [lng, lat]) and prints a per-day table.

Input: history.csv + archive.csv from the sari-kirmizi-1705-winter extract (columns id, trip_id, lat, lng, address,
color, state, plate, ts, service_time; ts is epoch UTC, lat/lng are strings). Local time is UTC+3, no DST.
Service day = local date of (ts - 6 h), as in research/sari-kirmizi-1705-winter/common.py.

Run of a service day: the plate's first row at or after 16:45 local, up to its last row before the next gap of
>= 10 min. A day is drawn when that run looks like the positioning run found by the research: first row in
[16:55, 17:05), last row within 100 m of P, and no row within 150 m of a2Metro. Rows after the run (until 06:00
the next morning) become a separate `kind: "after"` line. Consecutive identical positions are merged.
"""
import csv
import datetime as dt
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
DATA = os.path.join(ROOT, "data")
EXTRACT = os.environ.get(
    "RING_EXTRACT_DIR",
    "/private/tmp/claude-501/-Users-ulassekerci-Developer-ring-tracker/5035c8f6-24e2-4170-9c8e-1fa10aa61988/"
    "scratchpad/sari-kirmizi-1705-winter-extract",
)
OUT = os.path.join(HERE, "runs.geojson")

PLATE = "06 GE 5352"
TZ = dt.timezone(dt.timedelta(hours=3))
P = (39.895183, 32.784660)  # (lat, lng) parking spot from 08_spot.py
RESEARCH_DATES = {
    "2025-11-24", "2025-12-03", "2025-12-05", "2025-12-10", "2025-12-12", "2025-12-16", "2025-12-17", "2025-12-19",
    "2025-12-23", "2025-12-24", "2025-12-25", "2025-12-26", "2025-12-30", "2025-12-31", "2026-01-02", "2026-01-08",
    "2026-01-09",
}
# 18 distinct colors (no gray: reserved for "after"; no yellow: the Sarı reference line)
COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#fabed4",
          "#469990", "#dcbeff", "#9a6324", "#800000", "#aaffc3", "#808000", "#ffd8b1", "#000075", "#000000"]
GAP = 600
COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


def load_json(*parts):
    with open(os.path.join(DATA, *parts)) as f:
        return json.load(f)


def ring(name):
    return load_json("geojson", "polygons", name + ".geojson")["geometry"]["coordinates"][0]


def inside(pg, lat, lng):
    c = False
    j = len(pg) - 1
    for i in range(len(pg)):
        xi, yi = pg[i]
        xj, yj = pg[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


CAMPUS, GARAGE = ring("campus"), ring("garage")
STOPS = load_json("stops.json")
A2 = (STOPS["a2Metro"]["lat"], STOPS["a2Metro"]["lng"])


def local(ts):
    return dt.datetime.fromtimestamp(ts, TZ)


def hms(ts):
    return local(ts).strftime("%H:%M:%S")


def load_rows():
    """[(ts, lat, lng, lat_str, lng_str, table)] for PLATE from both tables, sorted by ts."""
    rows = []
    for table in ("history", "archive"):
        with open(os.path.join(EXTRACT, table + ".csv"), newline="") as f:
            header = next(csv.reader([f.readline()]))
            for line in f:
                if PLATE not in line:  # cheap prefilter before CSV parsing
                    continue
                r = dict(zip(header, next(csv.reader([line]))))
                if r["plate"] != PLATE:
                    continue
                try:
                    rows.append((int(r["ts"]), float(r["lat"]), float(r["lng"]), r["lat"].strip(), r["lng"].strip(), table))
                except ValueError:
                    pass
    rows.sort()
    return rows


def coords(rows):
    """LineString positions with consecutive identical positions merged."""
    out, prev = [], None
    for r in rows:
        key = (r[3], r[4])
        if key != prev:
            out.append([round(r[2], 6), round(r[1], 6)])
            prev = key
    return out


def line_or_point(pos, props):
    geom = {"type": "LineString", "coordinates": pos} if len(pos) >= 2 else {"type": "Point", "coordinates": pos[0]}
    return {"type": "Feature", "properties": props, "geometry": geom}


def point(lat, lng, props):
    return {"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]}}


def main():
    rows = load_rows()
    by_day = {}
    for r in rows:
        by_day.setdefault((local(r[0]) - dt.timedelta(hours=6)).date(), []).append(r)

    features, table, drawn = [], [], []
    for day in sorted(by_day):
        t1645 = int(dt.datetime(day.year, day.month, day.day, 16, 45, tzinfo=TZ).timestamp())
        tail = [r for r in by_day[day] if r[0] >= t1645]
        if not tail:
            continue
        run = [tail[0]]
        for r in tail[1:]:
            if r[0] - run[-1][0] >= GAP:
                break
            run.append(r)
        after = tail[len(run):]
        start_min = local(run[0][0]).hour * 60 + local(run[0][0]).minute
        min_a2 = min(dist(A2, (r[1], r[2])) for r in run)
        end_p = dist(P, (run[-1][1], run[-1][2]))
        if not (16 * 60 + 55 <= start_min < 17 * 60 + 5 and end_p <= 100 and min_a2 > 150):
            continue
        date = day.isoformat()
        color = COLORS[len(drawn) % len(COLORS)]
        drawn.append(date)
        pos = coords(run)
        left = any(not inside(CAMPUS, r[1], r[2]) for r in run)
        tables = sorted({r[5] for r in run})
        features.append(line_or_point(pos, {
            "kind": "run", "date": date, "weekday": day.strftime("%a"), "plate": PLATE,
            "first_row": hms(run[0][0]), "last_row": hms(run[-1][0]), "points": len(pos), "rows": len(run),
            "left_campus": left, "garage_rows": sum(inside(GARAGE, r[1], r[2]) for r in run),
            "table": "+".join(tables), "in_research_list": date in RESEARCH_DATES,
            "min_dist_a2Metro_m": round(min_a2), "end_dist_P_m": round(end_p),
            "stroke": color, "stroke-width": 3, "stroke-opacity": 0.9,
        }))
        last5 = run[-5:]
        clat, clng = sum(r[1] for r in last5) / len(last5), sum(r[2] for r in last5) / len(last5)
        features.append(point(clat, clng, {
            "kind": "run_end", "date": date, "dist_P_m": round(dist(P, (clat, clng))),
            "marker-color": color, "marker-size": "small",
        }))
        if after:
            apos = coords(after)
            features.append(line_or_point(apos, {
                "kind": "after", "date": date, "plate": PLATE, "first_row": hms(after[0][0]), "last_row": hms(after[-1][0]),
                "points": len(apos), "rows": len(after), "left_campus": any(not inside(CAMPUS, r[1], r[2]) for r in after),
                "stroke": "#9e9e9e", "stroke-width": 2, "stroke-opacity": 0.5,
                "marker-color": "#9e9e9e", "marker-size": "small",
            }))
        table.append("%s %s  %s-%s  rows %3d  pts %3d  %-7s  left_campus %-5s  end->P %3dm  min->a2Metro %3dm  after %d  %s" % (
            date, day.strftime("%a"), hms(run[0][0]), hms(run[-1][0]), len(run), len(pos), "+".join(tables), left,
            end_p, min_a2, len(after), "" if date in RESEARCH_DATES else "NOT IN RESEARCH LIST"))

    features.append(point(*P, {"kind": "parking_spot", "name": "P (08_spot.py)", "marker-color": "#000000", "marker-symbol": "parking"}))
    for sid in ("a2Metro", "rektorluk"):
        s = STOPS[sid]
        features.append(point(s["lat"], s["lng"], {"kind": "stop", "name": s["name"], "id": sid, "marker-color": "#555555", "marker-symbol": "bus"}))

    # thin, light references: Sarı section path, campus and garage polygons
    sk = next(l for l in load_json("lines.json")["lines"] if l["id"] == "yellow-red")
    sari = next(s for s in sk["sections"] if s["name"] == "Sarı Ring")
    g = load_json("geojson", sari["geojson"])
    for f in g["features"] if g.get("type") == "FeatureCollection" else [g]:
        features.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "kind": "reference", "name": "Sarı section path", "stroke": "#c9a400", "stroke-width": 1.5, "stroke-opacity": 0.5}})
    for name, pg in (("campus polygon", CAMPUS), ("garage polygon (Yapı İşleri)", GARAGE)):
        features.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [pg]}, "properties": {
            "kind": "reference", "name": name, "stroke": "#888888", "stroke-width": 1, "stroke-opacity": 0.6,
            "fill": "#888888", "fill-opacity": 0.04}})

    fc = {"type": "FeatureCollection", "features": features}
    for f in features:  # light RFC 7946 sanity checks
        gm = f["geometry"]
        flat = [gm["coordinates"]] if gm["type"] == "Point" else gm["coordinates"] if gm["type"] == "LineString" else gm["coordinates"][0]
        assert all(-180 <= c[0] <= 180 and -90 <= c[1] <= 90 for c in flat), f["properties"]
        assert gm["type"] != "LineString" or len(flat) >= 2
    with open(OUT, "w") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    print("\n".join(table))
    print("drawn %d runs; research list %d; missing from data: %s; extra in data: %s" % (
        len(drawn), len(RESEARCH_DATES), sorted(RESEARCH_DATES - set(drawn)) or "none", sorted(set(drawn) - RESEARCH_DATES) or "none"))
    print("wrote", OUT, "(%d features)" % len(features))


if __name__ == "__main__":
    main()
