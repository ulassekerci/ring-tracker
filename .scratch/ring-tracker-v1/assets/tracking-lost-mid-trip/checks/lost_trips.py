#!/usr/bin/env python3
"""What a tracked trip does after it loses its listing, and how long a listed, moving bus goes without a fix.

Usage (needs numpy):  SDA_EXTRACT=<research/same-day-adjustment extract dir> python3 lost_trips.py > out/lost_trips.txt

Reads trips.pkl, passages.pkl and rows.csv from branch research/same-day-adjustment's extract: 6,387 tracked trips
over 2025-09-25..2026-09-13, from the union of ring_history, ring_archive and the 2026-01-18 backup. A trip there
ends at its arrival, or is lost when its listing ends (a 330 s gap in its plate's rows) or it starts a garage stay.
Legacy rows exist only while upstream lists a plate, so a plate's next row after a lost trip is when it was listed
again.

Per lost trip (listing ended before arriving):
- where it was lost: along-route position of its last kept fix, as a share of the line's path, and the minutes since
  its departure time;
- what came next: the plate's first row after the gap, classed as
    resumed    on the line's path (within 80 m), ahead of where it was lost, before any arrival, within 15 min
               (ticket 05's resume rule);
    ahead late the same, after more than 15 min;
    at first   within 200 m of the line's first stop, i.e. it drove the rest untracked and was listed again there;
    garage     inside the garage polygon;
    elsewhere  anything else; none: no row within 3 h.
- for resumed trips: how far the bus got during the gap against the minutes the gap lasted.

Fix age, where the legacy rows carry upstream's fix time (August 2026 on): the row's time minus its fix time, at the
last row of each lost trip, and over every row of arrived trips.

Per trip, not lost: silent stretches while listed. Gaps between consecutive kept fixes (repeated rows merged) where
the bus moved at least 200 m along the route across the gap, i.e. it was driving without reporting.
"""
import collections
import csv
import json
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, ".scratch/ring-tracker-v1/assets/turnaround-projection"))
sys.dont_write_bytecode = True
import turnlib as tl  # noqa: E402

tl.DATA = os.path.join(REPO, "data")
EX = os.environ["SDA_EXTRACT"]
NAME = {l["id"]: l["name"] for l in json.load(open(os.path.join(REPO, "data", "lines.json")))["lines"]}
SHORT = {"yellow-red": "Sarı-Kırmızı", "brown": "Kahverengi", "blue": "Lacivert", "purple": "Mor",
         "gray-day": "Gri Sabah", "gray-night": "Gri Akşam"}
FIRST = {"yellow-red": "a2Metro", "gray-day": "a2Metro", "gray-night": "a2Metro", "brown": "a1Kapisi",
         "purple": "a1Kapisi", "blue": "doguYurtlar"}
STOPS = json.load(open(os.path.join(REPO, "data", "stops.json")))
GAR = json.load(open(os.path.join(REPO, "data", "geojson", "polygons", "garage.geojson")))


def ring_of(g):
    if g.get("type") == "FeatureCollection":
        g = g["features"][0]
    g = g.get("geometry", g)
    c = g["coordinates"]
    return c[0][0] if g["type"] == "MultiPolygon" else c[0]


RING = ring_of(GAR)


def in_garage(lat, lng):
    inside, n = False, len(RING)
    for i in range(n):
        x1, y1 = RING[i]
        x2, y2 = RING[(i + 1) % n]
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def dist_m(lat1, lng1, lat2, lng2):
    x1, y1 = tl.to_xy([lat1], [lng1])
    x2, y2 = tl.to_xy([lat2], [lng2])
    return float(np.hypot(x1[0] - x2[0], y1[0] - y2[0]))


def pct(a, q):
    return float(np.percentile(a, q)) if len(a) else float("nan")


def main():
    lines, _ = tl.build_lines()
    D = pickle.load(open(os.path.join(EX, "trips.pkl"), "rb"))
    Pp = pickle.load(open(os.path.join(EX, "passages.pkl"), "rb"))
    trips, deps = D["trips"], D["deps"]
    lost = [n for n, t in enumerate(trips) if t["lost"] == "unlisted"]
    plates = {trips[n]["plate"] for n in lost}
    rows = collections.defaultdict(list)
    with open(os.path.join(EX, "rows.csv")) as f:
        for r in csv.DictReader(f):
            if r["plate"] in plates:
                rows[r["plate"]].append((int(r["ts"]), float(r["lat"]), float(r["lng"]), int(r["fix"]) if r["fix"] else None))
    for p in rows:
        rows[p].sort()

    print("# lost_trips.py")
    tot = collections.Counter((t["line"], t["status"]) for t in trips)
    print("tracked trips %d; lost when the listing ended %d; lost to a garage stay %d" % (
        len(trips), len(lost), sum(1 for t in trips if t["lost"] == "garage")))

    recs = []
    for n in lost:
        t = trips[n]
        Ln = lines[NAME[t["line"]]]
        P = Ln["path"]
        fs, fts = Pp["trips"][n]["fix_s"], Pp["trips"][n]["fix_t"]
        s_end = float(fs[-1]) if len(fs) else 0.0
        t_end = t["end"]
        R = rows[t["plate"]]
        nxt = next(((ts, la, lo) for ts, la, lo, _ in R if ts > t_end), None)
        last = [(ts, fx) for ts, _, _, fx in R if t["ts"][0] <= ts <= t_end]
        age = (last[-1][0] - last[-1][1]) if last and last[-1][1] is not None else None
        cls, gap, s_next = "none", None, None
        if nxt is not None and nxt[0] - t_end <= 3 * 3600:
            gap = nxt[0] - t_end
            ts, la, lo = nxt
            fst = STOPS[FIRST[t["line"]]]
            x, y = tl.to_xy([la], [lo])
            S, Dd = P.all_pieces(float(x[0]), float(y[0]))
            ok = (Dd <= 80) & (S >= s_end - 50)
            if dist_m(la, lo, fst["lat"], fst["lng"]) <= 200 and (not ok.any() or S[ok].min() > P.length - 400):
                cls = "at first"
            elif in_garage(la, lo):
                cls = "garage"
            elif ok.any():
                s_next = float(S[ok].min())
                cls = "resumed" if gap <= 15 * 60 else "ahead late"
            else:
                cls = "elsewhere"
        recs.append({"n": n, "line": t["line"], "status": t["status"], "label": t["label"], "day": t["day"],
                     "frac": s_end / P.length, "min": (t_end - t["T"]) / 60.0, "cls": cls, "gap": gap,
                     "ds": (s_next - s_end) if s_next is not None else None, "s_end": s_end, "len": P.length, "age": age,
                     "plate": t["plate"]})

    print("\n## Lost trips by line and semester status: share of tracked trips, where on the route (share of the path)")
    print("## and minutes after the departure time at the last fix (p10 / p50 / p90)")
    by = collections.defaultdict(list)
    for r in recs:
        by[(r["line"], r["status"])].append(r)
    for k in sorted(tot):
        rs = by.get(k, [])
        fr = [r["frac"] for r in rs]
        mi = [r["min"] for r in rs]
        print("  %-12s %-3s lost %3d of %4d (%4.1f%%)   route %3.0f / %3.0f / %3.0f %%   minutes %4.1f / %4.1f / %4.1f" % (
            SHORT[k[0]], k[1], len(rs), tot[k], 100.0 * len(rs) / tot[k],
            100 * pct(fr, 10), 100 * pct(fr, 50), 100 * pct(fr, 90), pct(mi, 10), pct(mi, 50), pct(mi, 90)))

    print("\n## What came next, by line (the plate's first row after the gap)")
    kinds = ["resumed", "ahead late", "at first", "garage", "elsewhere", "none"]
    byl = collections.defaultdict(list)
    for r in recs:
        byl[r["line"]].append(r)
    print("  %-12s %s" % ("", "  ".join("%10s" % k for k in kinds)))
    for line in sorted(byl):
        c = collections.Counter(r["cls"] for r in byl[line])
        print("  %-12s %s" % (SHORT[line], "  ".join("%10d" % c[k] for k in kinds)))
    c = collections.Counter(r["cls"] for r in recs)
    print("  %-12s %s" % ("all", "  ".join("%10d" % c[k] for k in kinds)))
    print("\n  Gri Akşam, Summer School 2026 only: %s" % dict(collections.Counter(
        r["cls"] for r in recs if r["line"] == "gray-night" and r["label"] == "Summer School 2026")))
    print("  Gri Akşam, everything else: %s" % dict(collections.Counter(
        r["cls"] for r in recs if r["line"] == "gray-night" and r["label"] != "Summer School 2026")))

    print("\n## Gap until listed again (min), p10 / p50 / p90, by class")
    for k in kinds[:-1]:
        g = [r["gap"] / 60.0 for r in recs if r["cls"] == k]
        if g:
            print("  %-10s n=%3d  %5.1f / %5.1f / %5.1f" % (k, len(g), pct(g, 10), pct(g, 50), pct(g, 90)))

    res = [r for r in recs if r["cls"] == "resumed"]
    if res:
        print("\n## Resumed trips: metres driven during the gap and implied speed")
        for r in sorted(res, key=lambda r: r["gap"]):
            print("  %s %-12s %-3s lost at %3.0f%% (min %4.1f)  gap %5.1f min  +%5.0f m  (%4.0f m/min)" % (
                r["day"], SHORT[r["line"]], r["status"], 100 * r["frac"], r["min"], r["gap"] / 60.0, r["ds"],
                r["ds"] / max(r["gap"] / 60.0, 0.1)))

    print("\n## Fix age at the last row of lost trips (s): row time minus upstream's fix time, trips whose rows carry it (August 2026 on)")
    for r in sorted((r for r in recs if r["age"] is not None), key=lambda r: (r["line"], r["day"])):
        print("  %s %-12s %-3s lost at %3.0f%%  age %4d s  then %s" % (r["day"], SHORT[r["line"]], r["status"], 100 * r["frac"], r["age"], r["cls"]))
    ages = []
    with open(os.path.join(EX, "rows.csv")) as f:
        by_trip = collections.defaultdict(list)
        for r in csv.DictReader(f):
            if r["fix"]:
                by_trip[r["plate"]].append((int(r["ts"]), int(r["ts"]) - int(r["fix"]), float(r["lat"]), float(r["lng"])))
    over, n_trips = [], 0
    for t in trips:
        if t["lost"] is None and t["plate"] in by_trip:
            R = [x for x in by_trip[t["plate"]] if t["ts"][0] <= x[0] <= t["end"]]
            ta = [x[1] for x in R]
            if len(ta) < 5:
                continue
            ages += ta
            n_trips += 1
            if max(ta) > 60:  # and how far it had moved by the next fix
                k = int(np.argmax(ta))
                nxt = next((x for x in R[k:] if x[1] < ta[k] - 30), R[-1])
                over.append("%s %s %s %d s, next fix %.0f m away" % (t["day"], SHORT[t["line"]], t["plate"], max(ta),
                                                                     dist_m(R[k][2], R[k][3], nxt[2], nxt[3])))
    a = np.array(ages)
    if len(a):
        print("  arrived trips, every row: n=%d  p50 %.0f s  p99 %.0f s  max %.0f s  over 60 s %.2f%%" % (
            len(a), pct(a, 50), pct(a, 99), a.max(), 100 * (a > 60).mean()))
        print("  arrived trips with a fix over 60 s old: %d of %d: %s" % (len(over), n_trips, "; ".join(over)))

    print("\n## Silent stretches while listed, on trips not lost: gaps between consecutive kept fixes where the bus")
    print("## moved at least 200 m along the route. Share of trips with at least one gap over X s, by line")
    X = [45, 60, 90, 120, 180, 300]
    print("  %-12s %6s %s" % ("", "trips", "  ".join("%6s" % (">%ds" % x) for x in X)))
    allg = collections.defaultdict(list)
    for n, t in enumerate(trips):
        if t["lost"] is not None:
            continue
        fts, fs = Pp["trips"][n]["fix_t"], Pp["trips"][n]["fix_s"]
        if len(fts) < 2:
            allg[t["line"]].append(0.0)
            continue
        g = np.diff(fts)
        ds = np.diff(fs)
        mv = g[ds >= 200]
        allg[t["line"]].append(float(mv.max()) if len(mv) else 0.0)
    for line in sorted(allg):
        a = np.array(allg[line])
        print("  %-12s %6d %s" % (SHORT[line], len(a), "  ".join("%5.1f%%" % (100 * (a > x).mean()) for x in X)))
    a = np.concatenate([np.array(v) for v in allg.values()])
    print("  %-12s %6d %s" % ("all", len(a), "  ".join("%5.1f%%" % (100 * (a > x).mean()) for x in X)))


if __name__ == "__main__":
    main()
