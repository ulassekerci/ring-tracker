"""Stage 1: project every logged trip onto its Line's path, monotonically in time.

Usage: python project.py <DATA_DIR>/history.csv <DATA_DIR>/history.pkl
Input CSV comes from extract.sh. Output pickle: list of dicts per trip with
trip_id, line, plate, ts (epoch s), s (along-route m, non-decreasing), d (off-route m), qc.

Colour-implied line: #FFFF57/#FF0000 -> Sarı-Kırmızı; #A64D00 Kahverengi; #0000FF Lacivert;
#9600CD Mor; #737373 -> Gri Ring Sabah if the trip's first row is before 19:15 local, else Gri Ring Akşam
(last Sabah departure 18:30, first Akşam 19:30; temporary schedule 18.30 / 20.30).
Every trip is projected onto all five candidate paths (the time-appropriate gray variant only).
A fit is good when coverage (s_last / length) >= 0.9 and <= 10 % of fixes are > 80 m off the path.
Line = colour-implied line if its fit is good; else the good fit with the fewest off-route fixes
("geometry"); else the colour-implied line flagged "poor-fit". This is needed because on temporary-schedule
weekends upstream labels Gri Ring Sabah trips #FFFF57/#FF0000.

Projection: starting at s=0, each fix is projected onto the path restricted to the window
[s_prev - 50 m, s_prev + max(400 m, 30 m/s * dt)]. A fix more than 80 m from the path in that
window is treated as off-route and does not move s. After 5 consecutive off-route fixes the
window is widened to s_prev + 3000 m to re-acquire. s is kept non-decreasing.
"""
import csv, sys, pickle, math, datetime, zoneinfo
import numpy as np
sys.path.insert(0, __import__("os").path.dirname(__file__))
from geom import build_lines, to_xy

TZ = zoneinfo.ZoneInfo("Europe/Istanbul")
COLOR_LINE = {"#FFFF57": "Sarı-Kırmızı Ring", "#FF0000": "Sarı-Kırmızı Ring", "#A64D00": "Kahverengi Ring",
              "#0000FF": "Lacivert Ring", "#9600CD": "Mor Ring"}


def line_for(color, ts0):
    if color == "#737373":
        t = datetime.datetime.fromtimestamp(ts0, TZ)
        mins = t.hour * 60 + t.minute
        return "Gri Ring Sabah" if 6 * 60 <= mins < 19 * 60 + 15 else "Gri Ring Akşam"
    return COLOR_LINE.get(color)


def project_trip(path, xs, ys, ts):
    n = len(ts)
    s_out = np.zeros(n); d_out = np.zeros(n)
    s_prev, t_prev = 0.0, ts[0]
    off = 0
    first = True
    for i in range(n):
        dt = max(0, ts[i] - t_prev)
        hi = s_prev + (1500 if first else max(400.0, 30.0 * dt))
        if off >= 5:
            hi = s_prev + 3000
        s, d = path.project_range(xs[i], ys[i], s_prev - 50, hi)
        if d <= 80:
            s_prev = max(s_prev, s); t_prev = ts[i]; off = 0; first = False
        else:
            off += 1
        s_out[i] = s_prev; d_out[i] = d
    return s_out, d_out


def main(src, dst):
    lines = build_lines()
    trips = {}
    order = []
    with open(src) as f:
        for row in csv.DictReader(f):
            tid = row["trip_id"]
            if tid not in trips:
                trips[tid] = []; order.append(tid)
            trips[tid].append((int(row["ts"]), float(row["lat"]), float(row["lng"]), row["color"], row["plate"]))
    out = []
    for k, tid in enumerate(order):
        rows = trips[tid]
        rows.sort(key=lambda r: r[0])
        ts = np.array([r[0] for r in rows], float)
        color_line = line_for(rows[0][3], int(ts[0]))
        rec = {"trip_id": tid, "color_line": color_line, "plate": rows[0][4], "n": len(rows),
               "colors": sorted({r[3] for r in rows}), "ts0": ts[0], "ts1": ts[-1]}
        xs, ys = to_xy(np.array([r[1] for r in rows]), np.array([r[2] for r in rows]))
        # fit every line geometry; gray Sabah/Akşam share most of their path, so only the
        # time-appropriate gray variant is a candidate
        gray = line_for("#737373", int(ts[0]))
        fits = {}
        for name in ["Sarı-Kırmızı Ring", "Kahverengi Ring", "Lacivert Ring", "Mor Ring", gray]:
            P = lines[name]["path"]
            s, d = project_trip(P, xs, ys, ts)
            fits[name] = {"s": s, "d": d, "cov": float(s[-1] / P.length), "off": float(np.mean(d > 80)),
                          "length": P.length}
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
        rec.update(line=name, line_how=how, ts=ts, s=f["s"], d=f["d"], length=f["length"],
                   off_frac=f["off"], cov=f["cov"], s_first=float(f["s"][0]), s_last=float(f["s"][-1]),
                   fits={n: (round(v["cov"], 3), round(v["off"], 3)) for n, v in fits.items()})
        out.append(rec)
        if k % 1000 == 0:
            print(k, len(order), file=sys.stderr)
    with open(dst, "wb") as f:
        pickle.dump(out, f)
    print("trips", len(out))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
