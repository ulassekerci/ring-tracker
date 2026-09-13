"""Checks of legacy-logger artefacts that could bias the baseline scoring.

1. Daily trips, rows and poll cadence around the logger outages (2026-01-10..02-20, 2026-06-28..07-18).
2. Trip start offset: first fix minus the nearest scheduled Departure of any line that day
   (histogram, history vs archive, complete vs fragment), and whether any matched (scored) trip has fixes
   inside the garage polygon.
3. Temporary-schedule weekends: service days with trips, colours, and what the #9600CD trips are.

Usage: python check_logger_artifacts.py <DATA_DIR>   (needs history/archive .csv and .pkl)
"""
import sys, os, csv, json, pickle, datetime, zoneinfo, collections
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import analyze as A  # reads sys.argv[1] as DATA

DATA = sys.argv[1]
TZ = zoneinfo.ZoneInfo("Europe/Istanbul")
g = json.load(open(os.path.join(A.RING, "geojson", "polygons", "garage.geojson")))
geom = g["features"][0]["geometry"] if g.get("type") == "FeatureCollection" else g.get("geometry", g)
POLY = geom["coordinates"][0]


def in_garage(lat, lng):
    x, y, c, j = lng, lat, False, len(POLY) - 1
    for i in range(len(POLY)):
        xi, yi = POLY[i]; xj, yj = POLY[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            c = not c
        j = i
    return c


pts = {}
src = {}
for name in ["history", "archive"]:
    with open(os.path.join(DATA, name + ".csv")) as f:
        for r in csv.DictReader(f):
            pts.setdefault(r["trip_id"], []).append((int(r["ts"]), float(r["lat"]), float(r["lng"]), r["color"]))
            src[r["trip_id"]] = name
for v in pts.values():
    v.sort()

sd = lambda ts: datetime.datetime.fromtimestamp(ts - 6 * 3600, TZ).date()

# ---- 1. outages / cadence
print("## 1. Daily trips and poll cadence around outages\n")
day = collections.defaultdict(lambda: {"history": 0, "archive": 0, "rows": 0, "gaps": []})
for tid, p in pts.items():
    dd = sd(p[0][0])
    day[dd][src[tid]] += 1
    day[dd]["rows"] += len(p)
    day[dd]["gaps"].extend(np.diff([x[0] for x in p]).tolist())
for a, b in [(datetime.date(2026, 1, 10), datetime.date(2026, 2, 20)), (datetime.date(2026, 6, 28), datetime.date(2026, 7, 18))]:
    print("| service date | weekday | history trips | archive trips | rows | median gap s | p90 gap s |")
    print("|---|---|---|---|---|---|---|")
    for dd in A.daterange(a, b):
        x = day.get(dd)
        if not x:
            print(f"| {dd} | {dd:%a} | 0 | 0 | 0 | - | - |"); continue
        gp = np.array(x["gaps"]) if x["gaps"] else np.array([0])
        print(f"| {dd} | {dd:%a} | {x['history']} | {x['archive']} | {x['rows']} | {np.median(gp):.0f} | {np.percentile(gp, 90):.0f} |")
    print()
print("Median poll gap by month (all trips):\n")
mon = collections.defaultdict(list)
for tid, p in pts.items():
    mon[sd(p[0][0]).strftime("%Y-%m")].extend(np.diff([x[0] for x in p]).tolist())
print("| month | median gap s | p90 gap s |\n|---|---|---|")
for m in sorted(mon):
    print(f"| {m} | {np.median(mon[m]):.0f} | {np.percentile(mon[m], 90):.0f} |")

# ---- 2. start offsets and garage fragments
print("\n## 2. Trip start offset to nearest scheduled Departure of any line (min, 1-min bins)\n")
recs = {r["trip_id"]: r for name in ["history", "archive"] for r in pickle.load(open(os.path.join(DATA, name + ".pkl"), "rb"))}
hist = collections.Counter()
frag_garage = []
for tid, p in pts.items():
    dd = sd(p[0][0])
    if dd in A.HOLIDAYS:
        continue
    deps = sorted({dm for ln in A.LINES for dm in A.departures(ln, dd)})
    if not deps:
        continue
    x = (p[0][0] - A.service_day_start(dd)) / 60
    off = min((x - dm for dm in deps), key=abs)
    complete = recs[tid]["line_how"] != "poor-fit"
    gshare = np.mean([in_garage(q[1], q[2]) for q in p])
    b = int(np.floor(off))
    if -15 <= b <= 15:
        hist[(b, src[tid], complete)] += 1
    if not complete:
        frag_garage.append((b, gshare, (p[-1][0] - p[0][0]) / 60))
print("| offset bin | history complete | history fragment | archive complete | archive fragment |")
print("|---|---|---|---|---|")
for b in range(-15, 16):
    cells = [hist[(b, s, c)] for s, c in [("history", True), ("history", False), ("archive", True), ("archive", False)]]
    if any(cells):
        print(f"| {b} | " + " | ".join(map(str, cells)) + " |")
fg = [f for f in frag_garage if f[0] == -8]
print(f"\nFragments (poor fit) starting in bin -8: {len(fg)}; median share of fixes inside garage polygon "
      f"{np.median([f[1] for f in fg]):.2f}; median duration {np.median([f[2] for f in fg]):.1f} min")
fo = [f for f in frag_garage if f[0] != -8]
print(f"Other fragments: {len(fo)}; median garage share {np.median([f[1] for f in fo]):.2f}")

hist_trips = [A.prepare(r, "history") for r in pickle.load(open(os.path.join(DATA, "history.pkl"), "rb"))]
matched, _, _ = A.match(hist_trips)
g_m = [t for t in matched if any(in_garage(q[1], q[2]) for q in pts[t.id])]
print(f"\nMatched (scored) history trips: {len(matched)}; with >= 1 fix inside the garage polygon: {len(g_m)}")
if g_m:
    print(f"  their departure delay: median {np.median([t.delay for t in g_m]):+.1f}, min {min(t.delay for t in g_m):+.1f}, max {max(t.delay for t in g_m):+.1f} min")
firsts = np.array([(pts[t.id][0][0] - (t.day0 + t.dep * 60)) / 60 for t in matched])
print(f"Matched trips: first fix minus scheduled departure (min): p1 {np.percentile(firsts, 1):+.1f}, p5 {np.percentile(firsts, 5):+.1f}, "
      f"median {np.median(firsts):+.1f}, p95 {np.percentile(firsts, 95):+.1f}, p99 {np.percentile(firsts, 99):+.1f}; share < -2 min {np.mean(firsts < -2):.2%}")

# ---- 3. temporary-schedule weekends
print("\n## 3. Temporary-schedule weekend service days\n")
wk = collections.defaultdict(collections.Counter)
purple = []
for tid, p in pts.items():
    dd = sd(p[0][0])
    if A.TEMP_RANGE[0] <= dd <= A.TEMP_RANGE[1] and dd.weekday() >= 5:
        cols = "/".join(dict.fromkeys(q[3] for q in p))
        wk[dd][(src[tid], cols)] += 1
        if p[0][3] == "#9600CD":
            x = (p[0][0] - A.service_day_start(dd)) / 60
            gdeps = A.departures("Gri Ring Sabah", dd) + A.departures("Gri Ring Akşam", dd)
            off = min((x - dm for dm in gdeps), key=abs)
            r = recs[tid]
            purple.append((dd, datetime.datetime.fromtimestamp(p[0][0], TZ).strftime("%H:%M"), round(off, 1),
                           round((p[-1][0] - p[0][0]) / 60, 1), round(float(np.mean([in_garage(q[1], q[2]) for q in p])), 2), r["fits"]))
print(f"Weekend service days with any logged trip: {len(wk)}")
for dd in sorted(wk):
    print(f"- {dd} {dd:%a}: " + ", ".join(f"{k[0]} {k[1]} x{v}" for k, v in sorted(wk[dd].items())))
print(f"\n#9600CD trips on temporary-schedule weekends: {len(purple)}")
print("| date | first fix | offset to nearest gray departure (min) | duration (min) | garage share | fits (coverage, off-route share) |")
print("|---|---|---|---|---|---|")
for row in sorted(purple):
    print("| " + " | ".join(map(str, row)) + " |")
