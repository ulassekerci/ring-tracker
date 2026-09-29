#!/usr/bin/env python3
"""On holidays and days an `unknown` temporary schedule covers, how often did upstream's color name the line a
bus actually drove? Days with a timetable are the baseline, measured the same way.

Usage: RING_ROWS=<rows.csv>[:<more.csv>...] python3 colors.py > out/colors.txt

Rows: ticket 08's union (branch research/undecided-start-sequencing, extract/union/rows.csv, to service day
2026-09-13) plus ring_history and ring_archive from 2026-09-14 06:00 local, extracted the same way (read-only).
Columns src,id,trip_id,plate,ts,fix,lat,lng,color; duplicated ids are dropped.

Per plate: listings split at 330 s without a row, then one observation per fix. A trip here is geometry only,
no timetable: a leave-event at a first stop (a fix over 150 m from it whose previous fix in the listing was
within 150 m), running until the vehicle is back within 150 m of that stop, its listing ends or 90 min pass.
Its line group is the one, among the groups starting at that stop, whose route holds at least 90% of the
trip's fixes within 80 m and has 60% of its own length within 150 m of a fix. Anything else is "off-route"
(positioning runs, other services, trips cut short). Upstream's color is read per observation.
"""
import collections
import csv
import datetime as dt
import json
import math
import os
import sys
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../../../.."))
DATA = os.path.join(ROOT, "data")
TZ = ZoneInfo("Europe/Istanbul")
COS = math.cos(math.radians(39.9))
MLAT, MLNG = 111195.0, 111195.0 * COS

LINES = {l["id"]: l for l in json.load(open(os.path.join(DATA, "lines.json")))["lines"]}
STOPS = json.load(open(os.path.join(DATA, "stops.json")))
SCHED = json.load(open(os.path.join(DATA, "schedule.json")))
GROUP = {"yellow-red": "SK", "brown": "KAH", "blue": "LAC", "purple": "MOR", "gray-day": "GRAY", "gray-night": "GRAY"}
FAMILY = {"#FFFF57": "SK", "#FF0000": "SK", "#A64D00": "KAH", "#0000FF": "LAC", "#9600CD": "MOR", "#737373": "GRAY"}
NAME = {"SK": "Sarı-Kırmızı", "KAH": "Kahverengi", "LAC": "Lacivert", "MOR": "Mor", "GRAY": "Gri"}
GROUPS = ["SK", "KAH", "LAC", "MOR", "GRAY"]
FIRST = {}
for lid, l in LINES.items():
    FIRST.setdefault(l["sections"][0]["stops"][0], set()).add(GROUP[lid])
_g = json.load(open(os.path.join(DATA, "geojson/polygons/garage.geojson")))
GARAGE = (_g["features"][0] if "features" in _g else _g)["geometry"]["coordinates"][0]


def xy(lat, lng):
    return lng * MLNG, lat * MLAT


def in_garage(lat, lng):
    c, j = False, len(GARAGE) - 1
    for i in range(len(GARAGE)):
        xi, yi = GARAGE[i]
        xj, yj = GARAGE[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def load_path(fname):
    g = json.load(open(os.path.join(DATA, "geojson", fname)))
    ft = g["features"][0] if "features" in g else g
    c = ft["geometry"]["coordinates"]
    return [p for part in c for p in part] if ft["geometry"]["type"] == "MultiLineString" else c


class Path:
    CELL = 200.0

    def __init__(self, coords):
        self.xy = [xy(lat, lng) for lng, lat in coords]
        self.grid = collections.defaultdict(list)
        for i in range(len(self.xy) - 1):
            (x0, y0), (x1, y1) = self.xy[i], self.xy[i + 1]
            for cx in range(int(min(x0, x1) // self.CELL) - 1, int(max(x0, x1) // self.CELL) + 2):
                for cy in range(int(min(y0, y1) // self.CELL) - 1, int(max(y0, y1) // self.CELL) + 2):
                    self.grid[(cx, cy)].append(i)

    def d(self, x, y):
        """Distance in metres, exact up to 200 m, else 999."""
        best = 999.0
        for i in self.grid.get((int(x // self.CELL), int(y // self.CELL)), ()):
            (x0, y0), (x1, y1) = self.xy[i], self.xy[i + 1]
            dx, dy = x1 - x0, y1 - y0
            L = dx * dx + dy * dy
            t = 0.0 if L == 0 else max(0.0, min(1.0, ((x - x0) * dx + (y - y0) * dy) / L))
            best = min(best, math.hypot(x - x0 - t * dx, y - y0 - t * dy))
        return best

    def samples(self, step=20.0):
        out = []
        for (x0, y0), (x1, y1) in zip(self.xy, self.xy[1:]):
            n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
            out.extend((x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n) for k in range(n))
        return out


PATHS = collections.defaultdict(list)  # group -> [Path]
for lid, l in LINES.items():
    for sec in l["sections"]:
        PATHS[GROUP[lid]].append(Path(load_path(sec["geojson"])))
SAMPLES = {g: [s for p in ps for s in p.samples()] for g, ps in PATHS.items()}


def dgroup(g, x, y):
    return min(p.d(x, y) for p in PATHS[g])


def day_kind(day):
    iso = day.isoformat()
    for h in SCHED["holidays"]:
        if h["start"] <= iso <= h["end"]:
            return "holiday", h["name"]
    for t in SCHED["temporary"]:
        if t["start"] <= iso <= t["end"]:
            return ("unknown", t["name"]) if t.get("unknown") else ("timetable", t["name"])
    return "timetable", "default"


def service_day(ts):
    return (dt.datetime.fromtimestamp(ts, TZ) - dt.timedelta(hours=6)).date()


def read_rows(paths):
    seen, rows = set(), collections.defaultdict(list)
    for p in paths:
        with open(p) as f:
            for r in csv.DictReader(f):
                if r["id"] in seen:
                    continue
                seen.add(r["id"])
                try:
                    lat, lng = float(r["lat"]), float(r["lng"])
                except ValueError:
                    continue
                rows[r["plate"]].append((int(r["ts"]), int(r["id"]), lat, lng, r["color"],
                                         int(r["fix"]) if r["fix"] else None, (r["lat"], r["lng"])))
    for rs in rows.values():
        rs.sort(key=lambda x: (x[0], x[1]))
    return rows


def observations(rs):
    """Listings split at 330 s, then one observation per fix. Yields lists of (ts, x, y, lat, lng, color)."""
    lst, prev = [], None
    for r in rs:
        if prev is not None and r[0] - prev[0] > 330:
            yield lst
            lst = []
        same = prev is not None and lst and (
            (r[5] == prev[5]) if (r[5] is not None and prev[5] is not None) else r[6] == prev[6])
        if not same:
            lst.append((r[0], *xy(r[2], r[3]), r[2], r[3], r[4]))
        prev = r
    if lst:
        yield lst


FS_XY = {s: xy(STOPS[s]["lat"], STOPS[s]["lng"]) for s in FIRST}


def near(o, s, r=150.0):
    fx, fy = FS_XY[s]
    return math.hypot(o[1] - fx, o[2] - fy) <= r


def trips(lst):
    """Leave-event to return, per listing."""
    out, i, n = [], 1, len(lst)
    while i < n:
        s = next((s for s in FIRST if near(lst[i - 1], s) and not near(lst[i], s)), None)
        if s is None:
            i += 1
            continue
        j = i
        while j + 1 < n and not near(lst[j + 1], s) and lst[j + 1][0] - lst[i][0] <= 5400:
            j += 1
        back = j + 1 < n and near(lst[j + 1], s)
        out.append((s, lst[i - 1:j + 2] if back else lst[i - 1:j + 1], back))
        i = j + 1
    return out


def classify(s, obs):
    moving = obs[1:-1] if len(obs) > 2 else obs
    best = None
    for g in sorted(FIRST[s]):
        fit = sum(1 for o in moving if dgroup(g, o[1], o[2]) <= 80) / max(1, len(moving))
        if fit < 0.9:
            continue
        cov = sum(1 for (x, y) in SAMPLES[g][::5] if any(math.hypot(x - o[1], y - o[2]) <= 150 for o in obs)) \
            / len(SAMPLES[g][::5])
        if cov >= 0.6 and (best is None or fit > best[1]):
            best = (g, fit)
    return best[0] if best else None


def main():
    paths = os.environ["RING_ROWS"].split(":")
    rows = read_rows(paths)
    stat = collections.defaultdict(collections.Counter)  # kind -> counters
    matrix = collections.defaultdict(collections.Counter)  # kind -> (driven, colour family) -> trips
    perday = collections.defaultdict(lambda: {"trips": collections.Counter(), "wrong": 0, "obs": 0, "wrongobs": 0,
                                              "off": 0, "plates": set(), "fam": collections.Counter(),
                                              "cells": collections.Counter(), "first": None, "last": None})
    for plate, rs in rows.items():
        for lst in observations(rs):
            for s, obs, back in trips(lst):
                day = service_day(obs[0][0])
                kind, _ = day_kind(day)
                g = classify(s, obs)
                P = perday[day]
                P["plates"].add(plate)
                if g is None:
                    stat[kind]["off-route"] += 1
                    P["off"] += 1
                    continue
                fams = collections.Counter(FAMILY.get(o[5], "other:" + o[5]) for o in obs)
                fam = fams.most_common(1)[0][0]
                wrong = sum(c for f, c in fams.items() if f != g)
                stat[kind]["trips"] += 1
                stat[kind]["obs"] += len(obs)
                stat[kind]["wrong obs"] += wrong
                stat[kind]["trips majority wrong"] += fam != g
                stat[kind]["trips any wrong"] += wrong > 0
                matrix[kind][(g, fam)] += 1
                P["trips"][g] += 1
                P["wrong"] += fam != g
                P["obs"] += len(obs)
                P["wrongobs"] += wrong
                P["cells"][(g, fam)] += 1
                t0 = dt.datetime.fromtimestamp(obs[0][0], TZ).strftime("%H:%M")
                P["first"] = min(P["first"] or t0, t0, key=lambda h: (h < "06:00", h))
                P["last"] = max(P["last"] or t0, t0, key=lambda h: (h < "06:00", h))

    print("# colors.py: upstream color against the line group a trip's geometry shows")
    print("Rows: %s" % ", ".join(os.path.basename(p) for p in paths))
    print("\n## 1. By kind of day")
    print("  %-10s %6s %6s %9s %14s %16s %10s" % ("kind", "days", "trips", "off-route", "trips wrong", "obs wrong",
                                                 "any wrong"))
    days_by_kind = collections.Counter(day_kind(d)[0] for d, P in perday.items() if P["trips"] or P["off"])
    for k in ("timetable", "holiday", "unknown"):
        S = stat[k]
        if not S["trips"]:
            continue
        print("  %-10s %6d %6d %9d %8d %4.1f%% %10d %4.1f%% %6d" % (
            k, days_by_kind[k], S["trips"], S["off-route"], S["trips majority wrong"],
            100 * S["trips majority wrong"] / S["trips"], S["wrong obs"], 100 * S["wrong obs"] / S["obs"],
            S["trips any wrong"]))
    print("  trips wrong: the trip's majority color names another line group. obs wrong: observations whose color")
    print("  names another group (Sarı and Kırmızı both count as Sarı-Kırmızı). any wrong: trips with at least one.")

    print("\n## 2. Driven group (rows) against majority color (columns), trips")
    fams = sorted({f for k in matrix for (_, f) in matrix[k]}, key=lambda f: (f not in GROUPS, f))
    for k in ("timetable", "holiday", "unknown"):
        if not matrix[k]:
            continue
        print("  %s" % k)
        print("    %-6s" % "" + "".join("%8s" % f[:8] for f in fams))
        for g in GROUPS:
            if any(matrix[k][(g, f)] for f in fams):
                print("    %-6s" % g + "".join("%8d" % matrix[k][(g, f)] for f in fams))

    print("\n## 3. Every holiday and unknown service day with a trip")
    print("  %-10s %-3s %-8s %-42s %5s %5s %4s %5s %-11s %s" % (
        "day", "dow", "kind", "name", "trips", "wrong", "off", "plates", "first–last", "driven group: trips (colors wrong)"))
    for d in sorted(perday):
        kind, name = day_kind(d)
        P = perday[d]
        if kind == "timetable" or not (P["trips"] or P["off"]):
            continue
        n = sum(P["trips"].values())
        detail = ", ".join("%s %d%s" % (g, c, "" if not sum(v for (gg, f), v in P["cells"].items() if gg == g and f != g)
                                        else " (%s)" % "+".join("%d %s" % (v, f) for (gg, f), v in P["cells"].items()
                                                                  if gg == g and f != g))
                           for g, c in sorted(P["trips"].items()))
        print("  %-10s %-3s %-8s %-42s %5d %5d %4d %5d %-11s %s" % (
            d, d.strftime("%a"), kind, name[:42], n, P["wrong"], P["off"], len(P["plates"]),
            "%s–%s" % (P["first"], P["last"]) if n else "", detail))

    print("\n## 4. Timetable days with the most trips in a wrong color")
    worst = sorted(((P["wrong"], d) for d, P in perday.items() if day_kind(d)[0] == "timetable" and P["wrong"]),
                   reverse=True)
    for w, d in worst[:15]:
        P = perday[d]
        print("  %s %s %-18s %3d of %3d  %s" % (d, d.strftime("%a"), day_kind(d)[1][:18], w, sum(P["trips"].values()),
                                              ", ".join("%s→%s %d" % (g, f, v) for (g, f), v in P["cells"].items()
                                                        if g != f)))
    tt_days = [d for d, P in perday.items() if day_kind(d)[0] == "timetable" and P["trips"]]
    print("  timetable days with a trip: %d; with any trip in a wrong color: %d" % (
        len(tt_days), sum(1 for d in tt_days if perday[d]["wrong"])))


if __name__ == "__main__":
    main()
