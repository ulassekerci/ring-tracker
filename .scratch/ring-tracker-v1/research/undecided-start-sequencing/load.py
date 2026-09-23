"""Load a legacy rows file into per-vehicle observations, the way ticket 08's import does. Imported by
undecided.py; not run on its own.

Steps, per plate, over rows sorted by poll time then id:
1. Coverage outages and listings from **rows**, with expected-vehicle-accuracy build.py's own code: a listing
   splits where the plate has no row for over 330 s, unless the silence overlaps a coverage outage. Ticket 08
   infers listings from rows, not fixes: a fix served again still shows the vehicle is listed.
2. Garage, optionally with ticket 14's dwell: a vehicle is in the garage from the first fix of a stay of at
   least 2 min inside the garage polygon. A stay is a run of consecutive rows inside the polygon; it lasts
   from its first row to the next row outside it if that row is in the same listing, else to its own last
   row. Without the dwell, every row inside the polygon counts (ticket 18's code).
3. Optionally, one observation per fix (ticket 08): consecutive rows of a plate in the same listing are one
   fix when their fix_ts is equal (both have one) or, before fix_ts exists, their lat/lng strings are equal.
   The observation keeps its first row's time, position and garage flag. A merge never crosses a listing
   boundary, so a listing always begins with an observation of its own.
"""
import collections
import csv
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RESEARCH = os.path.dirname(HERE)
T18 = os.path.join(RESEARCH, "start-line-without-colors")
EVA = os.path.join(RESEARCH, "expected-vehicle-accuracy")
for _p in (T18, EVA):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build as EVABUILD  # noqa: E402
from common import FAMILY, in_garage  # noqa: E402

DWELL = 120


def _rows(path):
    raw = collections.defaultdict(list)
    bad = 0
    with open(path) as f:
        for r in csv.DictReader(f):
            try:
                lat, lng = float(r["lat"]), float(r["lng"])
            except ValueError:
                bad += 1
                continue
            fix = int(r["fix"]) if r.get("fix") else None
            raw[r["plate"]].append((int(r["ts"]), int(r["id"]), lat, lng, FAMILY.get(r["color"], "?"), r["src"],
                                    fix, (r["lat"], r["lng"])))
    plates = {}
    for p, rs in raw.items():
        rs.sort(key=lambda x: (x[0], x[1]))
        plates[p] = {
            "ts": [x[0] for x in rs], "id": [x[1] for x in rs], "lat": [x[2] for x in rs],
            "lng": [x[3] for x in rs], "fam": [x[4] for x in rs], "src": [x[5] for x in rs],
            "fix": [x[6] for x in rs], "pos": [x[7] for x in rs],
            "gar": [in_garage(x[2], x[3]) for x in rs],
        }
    return plates, bad


def _dwell(P):
    """Per row: inside a garage stay of at least DWELL seconds."""
    T, G, L = P["ts"], P["gar"], P["lid"]
    n = len(T)
    out = [False] * n
    stays = collections.Counter()
    i = 0
    while i < n:
        if not G[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and G[j + 1]:
            j += 1
        end = T[j + 1] if j + 1 < n and L[j + 1] == L[j] else T[j]
        if end - T[i] >= DWELL:
            for k in range(i, j + 1):
                out[k] = True
            stays["kept"] += 1
        else:
            stays["too short"] += 1
        i = j + 1
    return out, stays


def load(path, merge=True, dwell=True):
    """Returns (plates, info). plates[p] has ts, lat, lng, fam, src, lid, gar lists, one entry per
    observation (merge=True) or per row (merge=False). info has outages, days_with_rows, listings and counts."""
    rows, bad = _rows(path)
    outages, days_with_rows = EVABUILD.find_outages(rows)
    listings = EVABUILD.build_listings(rows, outages)
    info = {"bad": bad, "outages": outages, "days_with_rows": days_with_rows, "listings": listings,
            "rows": sum(len(P["ts"]) for P in rows.values()), "stays": collections.Counter(),
            "rows_in_polygon": sum(sum(P["gar"]) for P in rows.values())}
    plates = {}
    for p, P in rows.items():
        if dwell:
            gar, st = _dwell(P)
            info["stays"].update(st)
        else:
            gar = P["gar"]
        n = len(P["ts"])
        keep = []
        for k in range(n):
            if merge and k > 0 and P["lid"][k] == P["lid"][k - 1]:
                a, b = P["fix"][k - 1], P["fix"][k]
                same = (a == b) if (a is not None and b is not None) else (P["pos"][k] == P["pos"][k - 1])
                if same:
                    continue
            keep.append(k)
        plates[p] = {
            "ts": [P["ts"][k] for k in keep], "lat": [P["lat"][k] for k in keep], "lng": [P["lng"][k] for k in keep],
            "fam": [P["fam"][k] for k in keep], "src": [P["src"][k] for k in keep], "lid": [P["lid"][k] for k in keep],
            "gar": [gar[k] for k in keep], "id": [P["id"][k] for k in keep],
        }
    info["observations"] = sum(len(P["ts"]) for P in plates.values())
    info["rows_in_garage"] = sum(sum(P["gar"]) for P in plates.values())
    return plates, info
