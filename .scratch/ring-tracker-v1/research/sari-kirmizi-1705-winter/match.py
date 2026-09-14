"""Trip -> departure matching, the rule from ticket 01 (research/trip-departure-matching/04_match.py §1, §4).

Importable: `trips, res, dep_rows = build()`.
- line group: the color's group if it has departures that service day, else the running group whose
  section geometry fits best.
- start: leaving 150 m of the group's first stop (02_trips.py `dep_`); arrival: first poll back within 300 m.
- drove: began at the first stop (poll within 150 m before the farthest point, or first poll within 350 m)
  and got >= 60 % of the group's farthest-stop distance away.
- matching: per (service day, group), order-preserving one-to-one alignment inside the windows below,
  maximising pairs then minimising the sum of |offset|.
Only difference from ticket 01: timetables come from data/schedule.json, so `unknown` temporary schedules
have no departures (like holidays) and are excluded.
"""
import collections
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import FIRST_STOP, LINE_GROUP, LINES, STOPS, departures, load_trips  # noqa: E402

GROUP_GEOMS = {"SK": ["SK"], "KAH": ["KAH"], "LAC": ["LAC"], "MOR": ["MOR"], "GRAY": ["GRAY_DAY", "GRAY_NIGHT"]}
WINDOWS = {"SK": (-3, 10), "KAH": (-3, 10), "LAC": (-3, 15), "MOR": (-3, 15), "GRAY": (-3, 20)}
DROVE_SHARE = 0.6
START_RADIUS = 350
COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


MAXDIST = collections.defaultdict(float)
for line in LINES:
    g = LINE_GROUP[line["id"]]
    s0 = STOPS[FIRST_STOP[g]]
    for sec in line["sections"]:
        for st in sec["stops"]:
            s = STOPS[st]
            MAXDIST[g] = max(MAXDIST[g], dist((s0["lat"], s0["lng"]), (s["lat"], s["lng"])))

_dep_cache = {}


def day_deps(day):
    if day not in _dep_cache:
        _dep_cache[day] = departures(day)
    return _dep_cache[day]


def _offv(t, g):
    v = t["off_" + g]
    return 9 if v is None else v


def annotate(trips):
    for t in trips:
        running = {LINE_GROUP[n] for _, n in day_deps(t["day"])}
        if t["family"] in running:
            t["group"], t["fallback"] = t["family"], False
        elif running:
            t["group"] = min(running, key=lambda g: min(_offv(t, x) for x in GROUP_GEOMS[g]))
            t["fallback"] = True
        else:
            t["group"], t["fallback"] = (t["family"] if t["family"] in FIRST_STOP else "SK"), None
        fs = FIRST_STOP[t["group"]]
        t["start"], t["arrive"], t["far"] = t["dep_" + fs], t["ret_" + fs], t["far_" + fs]
        t["nbf"] = t["nbf_" + fs] or t["d0_" + fs] <= START_RADIUS
        t["reach"] = t["far"] is not None and t["far"] >= DROVE_SHARE * MAXDIST[t["group"]]
        t["drove"] = t["reach"] and t["nbf"]
        t["plate"] = t["plates"][0]


def align(ts, ds, lo, hi):
    n, m = len(ts), len(ds)
    best = [[(0, 0.0, None)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cands = [(best[i - 1][j][0], best[i - 1][j][1], "skip_t"), (best[i][j - 1][0], best[i][j - 1][1], "skip_d")]
            off = (ts[i - 1] - ds[j - 1]) / 60
            if lo <= off <= hi:
                cands.append((best[i - 1][j - 1][0] + 1, best[i - 1][j - 1][1] + abs(off), "match"))
            best[i][j] = max(cands, key=lambda x: (x[0], -x[1]))
    out, i, j = {}, n, m
    while i > 0 and j > 0:
        mv = best[i][j][2]
        if mv == "match":
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif mv == "skip_t":
            i -= 1
        else:
            j -= 1
    return out


def run_matching(trips, windows=WINDOWS):
    groups = collections.defaultdict(list)
    for t in trips:
        if t["period"] in ("default", "temporary") and t["fallback"] is not None and t["drove"]:
            groups[(t["day"], t["group"])].append(t)
    res, dep_rows = [], []
    days = sorted({t["day"] for t in trips if t["period"] in ("default", "temporary")})
    for day in days:
        deps = day_deps(day)
        for g in sorted({LINE_GROUP[n] for _, n in deps} | {gg for d, gg in groups if d == day}):
            ds = [(e, n) for e, n in deps if LINE_GROUP[n] == g]
            ts = sorted(groups.get((day, g), []), key=lambda t: t["start"])
            m = align([t["start"] for t in ts], [e for e, _ in ds], *windows[g])
            per_dep = collections.defaultdict(list)
            for i, t in enumerate(ts):
                if i in m:
                    res.append((t, *ds[m[i]]))
                    per_dep[m[i]].append(t)
                else:
                    res.append((t, None, None))
            for j, (e, n) in enumerate(ds):
                dep_rows.append((day, g, e, n, per_dep.get(j, [])))
    return res, dep_rows


def build(windows=WINDOWS):
    trips = load_trips()
    annotate(trips)
    res, dep_rows = run_matching(trips, windows)
    for t in trips:
        t["m_dep"], t["m_line"] = None, None
    for t, e, n in res:
        t["m_dep"], t["m_line"] = e, n
    return trips, res, dep_rows
