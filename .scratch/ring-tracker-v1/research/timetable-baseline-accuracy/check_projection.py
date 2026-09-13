"""Independent check of the monotonic projection (stage 1).

For every Sarı-Kırmızı trip, for each stop the line passes only once, compare
(a) the time of the fix geographically closest to the stop (if within 40 m) with
(b) the time the projected along-route track first reaches that stop's s.
Usage: python check_projection.py <DATA_DIR>/history.pkl
"""
import sys, os, pickle, csv
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geom import build_lines, to_xy, RING
import json

lines = build_lines()
stops = json.load(open(os.path.join(RING, "stops.json")))
L = lines["Sarı-Kırmızı Ring"]
once = [st for st in L["stops"] if st["stop"] in
        {"teknokent", "odtukentSpor", "gida", "jeoloji", "ydyo", "iibf", "rektorluk", "ziraat", "doguYurtlar", "insaat", "yuksel"}]
pkl = sys.argv[1]
csv_path = pkl.replace(".pkl", ".csv")
pts = {}
with open(csv_path) as f:
    for r in csv.DictReader(f):
        pts.setdefault(r["trip_id"], []).append((int(r["ts"]), float(r["lat"]), float(r["lng"])))
diffs = []
for t in pickle.load(open(pkl, "rb")):
    if t["line"] != "Sarı-Kırmızı Ring" or t["line_how"] == "poor-fit":
        continue
    rows = sorted(pts[t["trip_id"]])
    ts = np.array([r[0] for r in rows], float)
    x, y = to_xy(np.array([r[1] for r in rows]), np.array([r[2] for r in rows]))
    s = t["s"]
    for st in once:
        sx, sy = to_xy(stops[st["stop"]]["lat"], stops[st["stop"]]["lng"])
        dd = np.hypot(x - sx, y - sy)
        k = int(np.argmin(dd))
        if dd[k] > 40:
            continue
        j = int(np.argmax(s >= st["s"] - 40)) if np.any(s >= st["s"] - 40) else None
        if j is None:
            continue
        diffs.append(ts[j] - ts[k])
diffs = np.abs(np.array(diffs))
print(f"stop passages checked: {len(diffs)}")
print("abs(time of closest fix - time projection reaches stop-40 m), seconds: "
      f"median {np.median(diffs):.0f}, p90 {np.percentile(diffs, 90):.0f}, p99 {np.percentile(diffs, 99):.0f}, "
      f"share > 120 s {np.mean(diffs > 120):.2%}")
