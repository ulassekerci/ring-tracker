#!/usr/bin/env python3
"""The prototype's replay data: every listing on the scenario days, fix by fix, and what each variant calls each
bus as it drives. Writes src/replay.json, which build.py inlines, so the prototype builds without the rows.

Usage: RING_ROWS=... python3 replay.py   (same rows as colors.py)

Per plate and listing: the observations (colors.py's, one per fix) as [minutes after 06:00, lat, lng, color index,
flags] with flag 1 inside the garage and 2 off campus, and the moves in it: colors.py's trips and off-route runs,
each with its line group and, for variants B and C, the fixes at which the bus's label changes.

  C  The route names the line: days.py's rule (one candidate at the stop names it at once, else the first fix
     within 80 m of exactly one candidate's route and over 150 m from the others, or İnşaat for Kahverengi).
  B  Upstream's color names the line at the leave-event, when a line of that color starts at that stop. The route
     overrules it when it names another group by geometry (where one group starts, a bus of another color stays
     "?"). Before that, a fix over 150 m from the color's route takes it back.
Once named, a fix over 150 m from the named group's route takes the name back, in both. A label is a line id, or
null for "?". Gri is whichever of Gri Sabah and Gri Akşam holds more of the move's fixes within 80 m.
"""
import collections
import datetime as dt
import json
import math
import os

from colors import (DATA, FAMILY, FIRST, TZ, Path, classify, dgroup, in_garage, load_path, read_rows, service_day,
                    trips, xy)
from days import DAYS, decide

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "src", "replay.json")
LINE = {"SK": "yellow-red", "KAH": "brown", "LAC": "blue", "MOR": "purple"}
LINES = json.load(open(os.path.join(DATA, "lines.json")))["lines"]
LPATH = {l["id"]: [Path(load_path(s["geojson"])) for s in l["sections"]] for l in LINES}
_c = json.load(open(os.path.join(DATA, "geojson/polygons/campus.geojson")))
CAMPUS = (_c["features"][0] if "features" in _c else _c)["geometry"]["coordinates"][0]


def in_poly(poly, lat, lng):
    c, j = False, len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def dline(lid, x, y):
    return min(p.d(x, y) for p in LPATH[lid])


def line_of(g, obs):
    if g is None:
        return None
    if g != "GRAY":
        return LINE[g]
    fit = {lid: sum(1 for o in obs if dline(lid, o[1], o[2]) <= 80) for lid in ("gray-day", "gray-night")}
    return max(fit, key=fit.get)


def listings(rs):
    """Rows split at 330 s, as (first row ts, last row ts, observations)."""
    cur = []
    for r in rs:
        if cur and r[0] - cur[-1][0] > 330:
            yield cur
            cur = []
        cur.append(r)
    if cur:
        yield cur


def obs_of(rows):
    out, prev = [], None
    for r in rows:
        same = prev is not None and out and (
            (r[5] == prev[5]) if (r[5] is not None and prev[5] is not None) else r[6] == prev[6])
        if not same:
            out.append((r[0], *xy(r[2], r[3]), r[2], r[3], r[4]))
        prev = r
    return out


def labels(s, obs):
    """Label changes as [(obs index, group or None)] for B and C, from the leave fix (index 1) on."""
    named, _, k = decide(s, obs)
    c, b = [], []
    # C: nothing until the route names it, then that, until a fix over 150 m from it
    if named:
        c.append((k, named))
        j = next((j for j in range(k + 1, len(obs)) if dgroup(named, obs[j][1], obs[j][2]) > 150), None)
        if j is not None:
            c.append((j, None))
    # B: the color at the leave-event, when that color's line starts here
    fam = FAMILY.get(obs[1][5]) if len(obs) > 1 else None
    cur = fam if fam in FIRST[s] else None
    if cur:
        b.append((1, cur))
    # the route overrules the color only by geometry: where one group starts, a bus of another color stays "?"
    bn = named if named and (len(FIRST[s]) > 1 or named == fam) else None
    for j in range(1, len(obs)):
        if bn and j == k:
            if bn != cur:
                b.append((j, bn))
            cur = bn
            continue
        if cur and dgroup(cur, obs[j][1], obs[j][2]) > 150:
            b.append((j, None))
            cur = None
            if not bn or j > k:
                break
    return b, c


def main():
    rows = read_rows(os.environ["RING_ROWS"].split(":"))
    palette, days = [], {}
    stat = collections.Counter()
    for day in DAYS:
        d = dt.date.fromisoformat(day)
        base = dt.datetime(d.year, d.month, d.day, 6, tzinfo=TZ).timestamp()
        vehicles = []
        for plate, rs in sorted(rows.items()):
            lsts = []
            for lrows in listings(rs):
                if service_day(lrows[0][0]).isoformat() != day:
                    continue
                obs = obs_of(lrows)
                idx = {id(o): i for i, o in enumerate(obs)}
                fixes = []
                for o in obs:
                    if o[5] not in palette:
                        palette.append(o[5])
                    flags = (1 if in_garage(o[3], o[4]) else 0) | (0 if in_poly(CAMPUS, o[3], o[4]) else 2)
                    fixes.append([round((o[0] - base) / 60, 3), round(o[3], 6), round(o[4], 6), palette.index(o[5]), flags])
                moves = []
                for s, tobs, back in trips(obs):
                    g = classify(s, tobs)
                    i0 = idx[id(tobs[0])]
                    b, c = labels(s, tobs)
                    lab = lambda grp: None if grp is None else (line_of(g, tobs) if grp == g else
                                                                 LINE.get(grp) or ("gray-day" if fixes[i0][0] < 13 * 60 else "gray-night"))
                    moves.append({"i0": i0, "i1": i0 + len(tobs) - 1, "s": s, "g": g, "line": line_of(g, tobs), "back": back,
                                  "b": [[i0 + k, lab(x)] for k, x in b], "c": [[i0 + k, lab(x)] for k, x in c]})
                    stat["trips" if g else "runs"] += 1
                    stat["C named right" if c and c[0][1] == g and g else "C not named right"] += 1
                    stat["B took back a right color"] += any(x is None for _, x in b) and bool(g) and FAMILY.get(tobs[1][5]) == g
                    stat["C took back a right name"] += any(x is None for _, x in c) and bool(g) and c[0][1] == g
                lsts.append({"t0": round((lrows[0][0] - base) / 60, 3), "t1": round((lrows[-1][0] - base) / 60, 3),
                             "fixes": fixes, "moves": moves})
            if lsts:
                vehicles.append({"plate": plate, "listings": lsts})
        days[day] = vehicles
    json.dump({"colors": palette, "days": days}, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
    print("wrote %s (%d KB)" % (os.path.relpath(OUT), os.path.getsize(OUT) // 1024))
    for k, v in sorted(stat.items()):
        print("  %-28s %d" % (k, v))
    for day, vs in days.items():
        for v in vs:
            for l in v["listings"]:
                for m in l["moves"]:
                    t = lambda i: "%02d:%02d" % divmod(int(l["fixes"][i][0] + 360), 60)
                    print("  %s %s %s %-11s %-10s B %s  C %s" % (day, v["plate"], t(m["i0"] + 1), m["s"], m["line"] or "off-route",
                                                              " ".join("%s→%s" % (t(i), x or "?") for i, x in m["b"]) or "?",
                                                              " ".join("%s→%s" % (t(i), x or "?") for i, x in m["c"]) or "?"))


if __name__ == "__main__":
    main()
