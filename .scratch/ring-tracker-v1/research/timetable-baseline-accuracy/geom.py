"""Route geometry shared by the analysis scripts.

Builds one along-route path per Line (Sarı-Kırmızı = Sarı LineString + Kırmızı LineString),
in a local equirectangular metric projection, and places each ordered stop on it by
projecting monotonically (search forward from the previous stop's position).

Run directly to print the geometry check (orientation, start point, stop positions).
"""
import json, math, os, sys
import numpy as np

RING = os.environ.get("RING_DATA", "/Users/ulassekerci/Developer/ring-tracker/docs/ring-data")
LAT0, LNG0 = 39.895, 32.78
KX = 111320.0 * math.cos(math.radians(LAT0))  # m per degree lng
KY = 110574.0                                  # m per degree lat


def to_xy(lat, lng):
    return (np.asarray(lng, float) - LNG0) * KX, (np.asarray(lat, float) - LAT0) * KY


class Path:
    def __init__(self, coords_lnglat):
        c = np.asarray(coords_lnglat, float)
        # drop consecutive duplicates
        keep = np.ones(len(c), bool)
        keep[1:] = np.any(np.diff(c, axis=0) != 0, axis=1)
        c = c[keep]
        x, y = to_xy(c[:, 1], c[:, 0])
        self.x, self.y = x, y
        seg = np.hypot(np.diff(x), np.diff(y))
        self.cum = np.concatenate([[0], np.cumsum(seg)])
        self.length = self.cum[-1]
        self.ax, self.ay = x[:-1], y[:-1]
        self.dx, self.dy = np.diff(x), np.diff(y)
        self.seglen2 = np.maximum(self.dx ** 2 + self.dy ** 2, 1e-9)

    def project_range(self, px, py, s_lo, s_hi):
        """Nearest point on the path restricted to along-route distance [s_lo, s_hi].
        Returns (s, perpendicular distance)."""
        s_lo = max(0.0, s_lo); s_hi = min(self.length, s_hi)
        i0 = max(0, int(np.searchsorted(self.cum, s_lo, side="right")) - 1)
        i1 = min(len(self.ax), int(np.searchsorted(self.cum, s_hi, side="left")) + 1)
        ax, ay, dx, dy, l2 = self.ax[i0:i1], self.ay[i0:i1], self.dx[i0:i1], self.dy[i0:i1], self.seglen2[i0:i1]
        t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1)
        s = self.cum[i0:i1] + t * np.sqrt(l2)
        s = np.clip(s, s_lo, s_hi)
        # recompute point at clipped s for the distance
        qx = ax + (s - self.cum[i0:i1]) / np.sqrt(l2) * dx
        qy = ay + (s - self.cum[i0:i1]) / np.sqrt(l2) * dy
        d = np.hypot(px - qx, py - qy)
        k = int(np.argmin(d))
        return float(s[k]), float(d[k])

    def passes(self, px, py, thresh=60.0, gap=150.0):
        """All separate passes of the path within `thresh` m of a point.
        Returns list of (s, d) — the closest point of each pass, ordered by s."""
        t = np.clip(((px - self.ax) * self.dx + (py - self.ay) * self.dy) / self.seglen2, 0, 1)
        qx = self.ax + t * self.dx; qy = self.ay + t * self.dy
        d = np.hypot(px - qx, py - qy)
        s = self.cum[:-1] + t * np.sqrt(self.seglen2)
        idx = np.where(d < thresh)[0]
        out = []
        if len(idx) == 0:
            return out
        group = [idx[0]]
        for i in idx[1:]:
            if s[i] - s[group[-1]] > gap:
                k = min(group, key=lambda j: d[j]); out.append((float(s[k]), float(d[k])))
                group = [i]
            else:
                group.append(i)
        k = min(group, key=lambda j: d[j]); out.append((float(s[k]), float(d[k])))
        return out

    def point_at(self, s):
        s = min(max(s, 0), self.length)
        return float(np.interp(s, self.cum, self.x)), float(np.interp(s, self.cum, self.y))


def load_json(p):
    with open(p) as f:
        return json.load(f)


def build_lines():
    lines = load_json(os.path.join(RING, "lines.json"))["lines"]
    stops = load_json(os.path.join(RING, "stops.json"))
    out = {}
    for L in lines:
        coords = []
        stop_list = []  # (stopId, mins)
        for si, sec in enumerate(L["sections"]):
            g = load_json(os.path.join(RING, "geojson", sec["geojson"]))
            geom = g["features"][0]["geometry"] if g.get("type") == "FeatureCollection" else g.get("geometry", g)
            c = geom["coordinates"]
            if coords and c[0] == coords[-1]:
                c = c[1:]
            coords.extend(c)
            for k, st in enumerate(sec["stops"]):
                if si > 0 and k == 0 and stop_list and stop_list[-1][0] == st["stop"]:
                    continue  # section boundary stop listed twice
                stop_list.append((st["stop"], st["mins"]))
        path = Path(coords)
        # Monotonic stop placement: each stop gets its candidate passes (path within 60 m);
        # dynamic programming picks one pass per stop so that s is non-decreasing and the
        # sum of |s/length - mins/total_mins| (schedule-proportion mismatch) is smallest.
        total = stop_list[-1][1]
        cands = []
        for i, (sid, mins) in enumerate(stop_list):
            st = stops[sid]
            px, py = to_xy(st["lat"], st["lng"])
            if i == 0:
                c = [(0.0, float(math.hypot(px - path.x[0], py - path.y[0])))]
            elif i == len(stop_list) - 1:
                c = [(path.length, float(math.hypot(px - path.x[-1], py - path.y[-1])))]
            else:
                c = path.passes(float(px), float(py))
            if not c:
                raise ValueError(f"{L['name']}: stop {sid} has no pass within 60 m")
            cands.append(c)
        INF = float("inf")
        cost = [[INF] * len(c) for c in cands]
        back = [[-1] * len(c) for c in cands]
        for j, (s, d) in enumerate(cands[0]):
            cost[0][j] = 0.0
        for i in range(1, len(cands)):
            frac = stop_list[i][1] / total
            for j, (s, d) in enumerate(cands[i]):
                local = abs(s / path.length - frac) + d / 1000.0
                for k, (sp, dp) in enumerate(cands[i - 1]):
                    if sp <= s + 1e-6 and cost[i - 1][k] + local < cost[i][j]:
                        cost[i][j] = cost[i - 1][k] + local; back[i][j] = k
        j = int(np.argmin(cost[-1]))
        if cost[-1][j] == INF:
            raise ValueError(f"{L['name']}: no monotonic stop placement")
        choice = [0] * len(cands)
        for i in range(len(cands) - 1, -1, -1):
            choice[i] = j; j = back[i][j]
        placed = []
        for i, (sid, mins) in enumerate(stop_list):
            s, d = cands[i][choice[i]]
            placed.append({"stop": sid, "mins": mins, "s": s, "d": d, "n_passes": len(cands[i]),
                           "passes": [round(x[0]) for x in cands[i]]})
        out[L["name"]] = {
            "name": L["name"], "weekend": L["weekend"], "departures": L["departures"],
            "colors": [sec["color"] for sec in L["sections"]],
            "path": path, "stops": placed,
        }
    return out


if __name__ == "__main__":
    lines = build_lines()
    for name, L in lines.items():
        p = L["path"]
        print(f"\n== {name}  length={p.length:.0f} m  closed={math.hypot(p.x[0]-p.x[-1], p.y[0]-p.y[-1]):.0f} m gap")
        prev = -1
        for st in L["stops"]:
            flag = "" if st["s"] >= prev else "  <-- NON-MONOTONIC"
            if st["d"] > 40:
                flag += f"  <-- far from line"
            print(f"  {st['mins']:>3} min  {st['stop']:<22} s={st['s']:7.0f} m  off-line={st['d']:5.1f} m  passes={st['passes']}{flag}")
            prev = st["s"]
