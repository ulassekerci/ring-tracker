"""Where do the 80 m-filter's dropped fixes actually sit?

Reproduces project.py's line assignment and projection, then for every dropped fix records
BOTH distances:
  d_window - distance to the path inside the projection's forward search window (what project.py reports)
  d_true   - distance to the nearest point of the whole path, unrestricted
A fix that is far in the window but close to the path is a projection artifact, not bad geometry.
"""
import sys, os, csv, math, pickle, datetime, zoneinfo, collections
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
os.environ.setdefault("RING_DATA", os.path.join(os.path.dirname(__file__), "ringdata"))
from geom import build_lines, to_xy
from project import line_for, project_trip

D = os.path.dirname(__file__)
TZ = zoneinfo.ZoneInfo("Europe/Istanbul")
LINES = build_lines()
import json
STOPS = json.load(open(os.path.join(os.environ["RING_DATA"], "stops.json")))

def d_true_all(path, xs, ys):
    out = np.empty(len(xs))
    for i in range(len(xs)):
        t = np.clip(((xs[i] - path.ax) * path.dx + (ys[i] - path.ay) * path.dy) / path.seglen2, 0, 1)
        qx = path.ax + t * path.dx; qy = path.ay + t * path.dy
        out[i] = np.min(np.hypot(xs[i] - qx, ys[i] - qy))
    return out

# nearest stop lookup
SIDS = list(STOPS)
SX, SY = to_xy(np.array([STOPS[s]["lat"] for s in SIDS]), np.array([STOPS[s]["lng"] for s in SIDS]))

def nearest_stop(px, py):
    d = np.hypot(SX - px, SY - py)
    k = int(np.argmin(d))
    return SIDS[k], float(d[k])

def merge_repeats(rows):
    """rows: list of (ts, lat, lng, color, plate). Collapse consecutive identical positions,
    keeping the first row's timestamp (fix-gaps.md method)."""
    out = []
    for r in rows:
        if out and out[-1][1] == r[1] and out[-1][2] == r[2]:
            continue
        out.append(r)
    return out

def main():
    src = os.path.join(D, "data", "history.csv")
    trips, order = {}, []
    with open(src) as f:
        for row in csv.DictReader(f):
            tid = row["trip_id"]
            if tid not in trips:
                trips[tid] = []; order.append(tid)
            trips[tid].append((int(row["ts"]), float(row["lat"]), float(row["lng"]), row["color"], row["plate"]))
    print("trips", len(order), file=sys.stderr)

    recs = []
    off_rows = []   # every dropped fix
    for k, tid in enumerate(order):
        rows = sorted(trips[tid], key=lambda r: r[0])
        rows = merge_repeats(rows)
        if len(rows) < 5:
            continue
        ts = np.array([r[0] for r in rows], float)
        xs, ys = to_xy(np.array([r[1] for r in rows]), np.array([r[2] for r in rows]))
        color_line = line_for(rows[0][3], int(ts[0]))
        gray = line_for("#737373", int(ts[0]))
        fits = {}
        for name in ["Sarı-Kırmızı Ring", "Kahverengi Ring", "Lacivert Ring", "Mor Ring", gray]:
            P = LINES[name]["path"]
            s, d = project_trip(P, xs, ys, ts)
            fits[name] = {"s": s, "d": d, "cov": float(s[-1] / P.length), "off": float(np.mean(d > 80))}
        good = lambda f: f["cov"] >= 0.9 and f["off"] <= 0.1
        if color_line in fits and good(fits[color_line]):
            name, how = color_line, "colour"
        else:
            ok = [n for n, f in fits.items() if good(f)]
            if ok:
                name, how = min(ok, key=lambda n: fits[n]["off"]), "geometry"
            else:
                name, how = color_line, "poor-fit"
        f = fits[name]
        P = LINES[name]["path"]
        dt = d_true_all(P, xs, ys)
        day = datetime.datetime.fromtimestamp(ts[0], TZ).strftime("%Y-%m-%d")
        recs.append({"trip_id": tid, "line": name, "how": how, "plate": rows[0][4], "day": day,
                     "n": len(rows), "off": f["off"], "cov": f["cov"],
                     "n_off": int(np.sum(f["d"] > 80))})
        idx = np.where(f["d"] > 80)[0]
        for i in idx:
            sid, sd = nearest_stop(float(xs[i]), float(ys[i]))
            off_rows.append({"trip_id": tid, "line": name, "how": how, "plate": rows[0][4], "day": day,
                             "ts": int(ts[i]), "lat": rows[i][1], "lng": rows[i][2],
                             "d_window": float(f["d"][i]), "d_true": float(dt[i]),
                             "s_prev": float(f["s"][i]), "near_stop": sid, "stop_dist": sd,
                             "i": int(i), "n": len(rows)})
        if k % 500 == 0:
            print(k, len(order), file=sys.stderr)

    with open(os.path.join(D, "out", "offroute.pkl"), "wb") as fh:
        pickle.dump({"recs": recs, "off": off_rows}, fh)
    print("dropped fixes", len(off_rows))

if __name__ == "__main__":
    main()
