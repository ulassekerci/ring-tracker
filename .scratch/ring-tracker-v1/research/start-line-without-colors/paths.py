"""Section paths and plain distance-to-path, with a coarse grid index.

Deliberately *not* an along-route projection: ticket 12/17 showed the forward-only window leapfrogs
turnarounds and then drops the fixes on the leg the bus is really driving. Everything here is the plain
minimum distance from a fix to a section's polyline, which has no window and no state.

Reads the repo's data/geojson/ and data/lines.json through the expected-vehicle-accuracy common.py.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
if EVA not in sys.path:
    sys.path.insert(0, EVA)

from common import DATA, LINES, LINE_GROUP, STOPS, dist  # noqa: E402

COS = math.cos(math.radians(39.9))
MLAT = 111195.0
MLNG = 111195.0 * COS

# Section key -> (line id, index within the line, display name).
SECTIONS = {}
for _lid, _l in LINES.items():
    for _k, _sec in enumerate(_l["sections"]):
        _key = _lid if len(_l["sections"]) == 1 else "%s:%s" % (_lid, _sec["name"])
        SECTIONS[_key] = {"line": _lid, "group": LINE_GROUP[_lid], "name": _sec["name"],
                          "stops": _sec["stops"], "geojson": _sec["geojson"]}


def _load(fname):
    g = json.load(open(os.path.join(DATA, "geojson", fname)))
    ft = g["features"][0] if "features" in g else g
    c = ft["geometry"]["coordinates"]
    if ft["geometry"]["type"] == "MultiLineString":
        return [p for part in c for p in part]
    return c


class Path:
    """A section's polyline in local metres, with a 300 m grid over its segments."""

    CELL = 300.0

    def __init__(self, key, coords):
        self.key = key
        self.xy = [((lng) * MLNG, (lat) * MLAT) for lng, lat in coords]
        self.grid = {}
        for i in range(len(self.xy) - 1):
            (x0, y0), (x1, y1) = self.xy[i], self.xy[i + 1]
            for cx in range(int(min(x0, x1) // self.CELL), int(max(x0, x1) // self.CELL) + 1):
                for cy in range(int(min(y0, y1) // self.CELL), int(max(y0, y1) // self.CELL) + 1):
                    self.grid.setdefault((cx, cy), []).append(i)

    def _seg_dist(self, i, x, y):
        (x0, y0), (x1, y1) = self.xy[i], self.xy[i + 1]
        dx, dy = x1 - x0, y1 - y0
        L = dx * dx + dy * dy
        if L == 0:
            return math.hypot(x - x0, y - y0)
        t = max(0.0, min(1.0, ((x - x0) * dx + (y - y0) * dy) / L))
        return math.hypot(x - (x0 + t * dx), y - (y0 + t * dy))

    def d(self, lat, lng, cap=2000.0):
        """Minimum distance in metres from (lat, lng) to the polyline. Capped scan for speed."""
        x, y = lng * MLNG, lat * MLAT
        cx, cy = int(x // self.CELL), int(y // self.CELL)
        best = cap
        seen = set()
        r = 1
        while True:
            cand = []
            for ax in range(cx - r, cx + r + 1):
                for ay in range(cy - r, cy + r + 1):
                    for i in self.grid.get((ax, ay), ()):
                        if i not in seen:
                            seen.add(i)
                            cand.append(i)
            for i in cand:
                dd = self._seg_dist(i, x, y)
                if dd < best:
                    best = dd
            if best <= (r - 1) * self.CELL or r >= 3:
                break
            r += 1
        if best >= cap:
            # Far from every nearby cell: fall back to a full scan so the value stays honest.
            best = min(self._seg_dist(i, x, y) for i in range(len(self.xy) - 1))
        return best


PATHS = {k: Path(k, _load(v["geojson"])) for k, v in SECTIONS.items()}


def stop_xy(s):
    return STOPS[s]["lat"], STOPS[s]["lng"]


def stop_to_path(stop, key):
    lat, lng = stop_xy(stop)
    return PATHS[key].d(lat, lng)


def d_stops(a, b):
    return dist(STOPS[a]["lat"], STOPS[a]["lng"], STOPS[b]["lat"], STOPS[b]["lng"])
