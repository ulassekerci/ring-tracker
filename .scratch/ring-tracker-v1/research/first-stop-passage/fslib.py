"""Shared code: rows per vehicle, fixes, and each line's path extended backwards through its first stop.

Not run directly. Needs extract/rows.csv, extract/trips.pkl, extract/passages.pkl and extract/profiles.pkl, copied
unchanged from research/same-day-adjustment's extract (the union of the 2026-01-18 backup, ring_history and
ring_archive; ticket 11's tracked trips, stop passages and ticket 06 profiles), and numpy. Caches extract/plates.pkl.

- Rows: every row of a vehicle, sorted by poll time then legacy id. `fix` is the upstream fix time where the row has
  one (2026-08-03 on).
- Fixes: consecutive rows at the identical position are one fix, timed at its first row, as the import merges them
  (ticket 08). The last row's time is kept too: a standing bus repeats its fix, and the rows say how long.
- Extended path: the line's path with its last `APPROACH` metres (the drive into the first stop at the end of the
  previous round) put in front of it. Along-route position u on it is signed: negative before the first stop's point,
  0 at the point, and the ordinary s after it. Ticket 17's projection (R4(15), heading from the previous fix) then
  sees the road into the stop and the road out of it as two passes and picks by the bus's heading, so a bus waiting
  before the stop is placed before it rather than on the way out.
"""
import collections
import csv
import datetime as dt
import json
import math
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
EXTRACT = os.path.join(HERE, "extract")
sys.path.insert(0, os.path.join(REPO, ".scratch/ring-tracker-v1/assets/turnaround-projection"))
sys.dont_write_bytecode = True
import turnlib as tl  # noqa: E402

tl.DATA = os.path.join(REPO, "data")
NAME = {l["id"]: l["name"] for l in json.load(open(os.path.join(REPO, "data", "lines.json")))["lines"]}
LINES = ["yellow-red", "brown", "blue", "purple", "gray-day", "gray-night"]
SHORT = {"yellow-red": "Sarı-Kırmızı", "brown": "Kahverengi", "blue": "Lacivert", "purple": "Mor",
         "gray-day": "Gri Sabah", "gray-night": "Gri Akşam"}
FIRST = {"yellow-red": "a2Metro", "gray-day": "a2Metro", "gray-night": "a2Metro", "brown": "a1Kapisi",
         "purple": "a1Kapisi", "blue": "doguYurtlar"}
STOPS = ["a2Metro", "a1Kapisi", "doguYurtlar"]
FROM = dt.date(2026, 2, 8)          # the ticket's range: the approach is in the record from here on
APPROACH = 1000.0                   # metres of the path's end put in front of it
OUT = 2000.0                        # metres of the path kept after the first stop
NEAR, GAP_MAX, R_STOP = 150.0, 60.0, 40.0
WAIT_MIN = 60.0                     # s: a wait before departing (a 20 s run can be one ordinary fix interval)
TZ = dt.timezone(dt.timedelta(hours=3))


def to_xy(lat, lng):
    return tl.to_xy(lat, lng)


# ------------------------------------------------------------------------------------------------ rows and fixes
def load_plates():
    """{plate: {ts, id, lat, lng, fix, src}} as numpy arrays sorted by (ts, id). Cached in extract/plates.pkl."""
    path = os.path.join(EXTRACT, "plates.pkl")
    if os.path.exists(path):
        return pickle.load(open(path, "rb"))
    raw = collections.defaultdict(list)
    with open(os.path.join(EXTRACT, "rows.csv")) as f:
        for r in csv.DictReader(f):
            try:
                lat, lng = float(r["lat"]), float(r["lng"])
            except ValueError:
                continue
            raw[r["plate"]].append((int(r["ts"]), int(r["id"]), lat, lng, float(r["fix"]) if r["fix"] else math.nan,
                                    r["src"]))
    out = {}
    for p, rs in raw.items():
        rs.sort()
        out[p] = {"ts": np.array([x[0] for x in rs], float), "id": np.array([x[1] for x in rs]),
                  "lat": np.array([x[2] for x in rs]), "lng": np.array([x[3] for x in rs]),
                  "fix": np.array([x[4] for x in rs]), "src": np.array([x[5] for x in rs])}
    pickle.dump(out, open(path, "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    return out


def merge(ts, lat, lng):
    """Consecutive rows at the identical position are one fix. Returns (first-row index, last-row index) per fix."""
    n = len(ts)
    if not n:
        return np.zeros(0, int), np.zeros(0, int)
    new = np.ones(n, bool)
    new[1:] = (lat[1:] != lat[:-1]) | (lng[1:] != lng[:-1])
    first = np.flatnonzero(new)
    last = np.append(first[1:] - 1, n - 1)
    return first, last


def trips():
    return pickle.load(open(os.path.join(EXTRACT, "trips.pkl"), "rb"))


def passages():
    """The research passages (research/same-day-adjustment's passages.py): the first stop's is the leave-event."""
    return pickle.load(open(os.path.join(EXTRACT, "passages.pkl"), "rb"))


def waits(r):
    """A first.py trip's waits: its 20 s stationary runs lasting at least WAIT_MIN."""
    return [w for w in r["waits"] if w["span"] >= WAIT_MIN]


def local(t):
    return dt.datetime.fromtimestamp(t, TZ)


def tuning_day(day):
    """Choose on odd ISO weeks, judge on even ones (tickets 11, 20, 21)."""
    return day.isocalendar()[1] % 2 == 1


# ------------------------------------------------------------------------------------------------ geometry
_G = {}


def lines():
    if "lines" not in _G:
        _G["lines"], _G["stops"] = tl.build_lines()
    return _G["lines"], _G["stops"]


def stop_xy(stop):
    _, stops = lines()
    x, y = to_xy(stops[stop]["lat"], stops[stop]["lng"])
    return float(x), float(y)


class Ext:
    """A line's path with its last APPROACH metres in front: u = s' - APPROACH (negative before the first stop).
    It stops OUT metres after the first stop: a bus standing at the stop for minutes opens the projection's window
    (max(400, 30 dt) m) far enough to reach the path's own end, which is the same stop, and a 15 m jitter in the
    arriving direction would then place it there."""

    def __init__(self, lid, approach=APPROACH, out=OUT):
        Ln = lines()[0][NAME[lid]]
        P = Ln["path"]
        self.lid, self.base, self.E = lid, P, approach
        k = P.cum >= P.length - approach
        o = P.cum <= out
        x = np.concatenate([P.x[k], P.x[o]])
        y = np.concatenate([P.y[k], P.y[o]])
        lng = x / tl.KX + tl.LNG0
        lat = y / tl.KY + tl.LAT0
        self.path = tl.Path(np.column_stack([lng, lat]))
        self.E = float(self.path.length - P.cum[o][-1])  # the approach actually put in front (vertex rounding)
        self.length = P.length
        self.second = Ln["stops"][1]["s"]
        self.stop = FIRST[lid]

    def project(self, xs, ys, ts):
        """Ticket 17's projection (R4(15), heading from the previous fix, variant B) on the extended path.
        Returns (kept mask, non-decreasing u per fix, u of each fix itself)."""
        M = tl.matrices(self.path, xs, ys)
        R = tl.replay(M, self.path, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")
        return R.kept, R.s_cum - self.E, R.s_fix - self.E, R


def crossing(T, U, x):
    """Time the non-decreasing position U first reaches x, linear between the two fixes around it.
    Returns (t, gap between those fixes, index of the fix after) or (nan, nan, -1) when not bracketed."""
    j = int(np.searchsorted(U, x, side="left"))
    if j == 0 or j >= len(U):
        return math.nan, math.nan, -1
    gap = T[j] - T[j - 1]
    du = U[j] - U[j - 1]
    t = T[j - 1] + (x - U[j - 1]) / du * gap if du > 0 else T[j - 1]
    return float(t), float(gap), j


def pct(a, q=90):
    a = np.asarray(a, float)
    a = a[np.isfinite(a)]
    return float(np.percentile(a, q)) if len(a) else math.nan
