"""Shared code for the turnaround-projection measurements.

- Line paths from the current data/ (a line's path = its sections' LineStrings concatenated),
  densified to pieces of at most 10 m so a distance profile along the path is smooth.
- Stops placed by the side-of-road rule: a stop sits on the first pass after the previous stop that has
  it on the right-hand side of travel; if none, the first pass after the previous stop.
- Fixes: ring_history rows of one trip, repeated rows of the same fix merged (same position
  consecutively = one fix, timed at its first row).
- The projection rules R0 / R1(T) / R2(T), all keeping s non-decreasing.
- Stop passages as in the predictor rules (reached = stop - 40 m, departed = stop + 40 m, linear in
  time between the two fixes around the crossing; dropped when that gap is over 60 s).

Data: TP_DATA must point at a directory holding history.csv from extract.sh.
"""
import csv, json, math, os, collections, datetime
import numpy as np

REPO = "/Users/ulassekerci/Developer/ring-tracker"
DATA = os.path.join(REPO, "data")
TP_DATA = os.environ.get("TP_DATA", "")
LAT0, LNG0 = 39.895, 32.78
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110574.0
PIECE = 10.0          # max piece length after densifying, m
H = 5.0               # hysteresis separating two passes in a distance profile, m
OFF = 80.0            # off-route threshold, m
R_STOP = 40.0         # passage = crossing stop -/+ 40 m
GAP_MAX = 60.0        # a passage is dropped when its fix gap is over this, s
TS = (15, 25, 40)     # R1 / R2 pass thresholds, m

GRAY_SABAH, GRAY_AKSAM = "Gri Ring Sabah", "Gri Ring Akşam"
COLOR_LINE = {"#FFFF57": "Sarı-Kırmızı Ring", "#FF0000": "Sarı-Kırmızı Ring", "#A64D00": "Kahverengi Ring",
              "#0000FF": "Lacivert Ring", "#9600CD": "Mor Ring"}

# Turnaround stretches of each line's path, along-route metres (both passes of each, from
# selfapproach.py: where the path comes back within 60 m of itself). Priority in this order.
REGIONS = {
    "Sarı-Kırmızı Ring": [("havacilik", 2400, 3880), ("doguYurtlar", 7400, 8200)],
    "Lacivert Ring":     [("havacilik", 4450, 5930), ("doguYurtlar", 0, 380), ("doguYurtlar", 7740, 8210)],
    "Mor Ring":          [("havacilik", 6830, 8310), ("doguYurtlar", 1910, 2710)],
    "Gri Ring Sabah":    [("havacilik", 1640, 4670), ("havacilik", 12660, 14190), ("doguYurtlar", 6790, 7590),
                          ("a1Kapisi", 8080, 11120)],
    "Gri Ring Akşam":    [("havacilik", 2400, 3880), ("havacilik", 11560, 13090), ("doguYurtlar", 5690, 6490),
                          ("a1Kapisi", 6980, 10020)],
    "Kahverengi Ring":   [],
}
CATS = ["havacilik", "doguYurtlar", "a1Kapisi", "other"]


def to_xy(lat, lng):
    return (np.asarray(lng, float) - LNG0) * KX, (np.asarray(lat, float) - LAT0) * KY


def region_of(line, s):
    for name, a, b in REGIONS[line]:
        if a <= s <= b:
            return name
    return "other"


class Geo:
    """Pieces of a polyline, with geom.py's arithmetic for the nearest point on each piece."""
    def __init__(self, x, y):
        self.x, self.y = x, y
        seg = np.hypot(np.diff(x), np.diff(y))
        self.cum = np.concatenate([[0], np.cumsum(seg)])
        self.ax, self.ay = x[:-1], y[:-1]
        self.dx, self.dy = np.diff(x), np.diff(y)
        self.l2 = np.maximum(self.dx ** 2 + self.dy ** 2, 1e-9)
        self.sl = np.sqrt(self.l2)
        self.c0 = self.cum[:-1]

    def matrix(self, xs, ys):
        """Per fix x piece: along-route s of the nearest point on each piece, and its distance.
        Same float operations as geom.py's project_range (point recomputed from s)."""
        X = xs[:, None]; Y = ys[:, None]
        t = np.clip(((X - self.ax) * self.dx + (Y - self.ay) * self.dy) / self.l2, 0, 1)
        S = self.c0 + t * self.sl
        qx = self.ax + (S - self.c0) / self.sl * self.dx
        qy = self.ay + (S - self.c0) / self.sl * self.dy
        return S, np.hypot(X - qx, Y - qy)

    def window(self, S_row, D_row, px, py, lo, hi):
        """Slice one fix's row to the pieces overlapping [lo, hi], clipping s like geom.py."""
        i0 = max(0, int(np.searchsorted(self.cum, lo, side="right")) - 1)
        i1 = min(len(self.ax), int(np.searchsorted(self.cum, hi, side="left")) + 1)
        s = S_row[i0:i1]; d = D_row[i0:i1]
        clip = (s < lo) | (s > hi)
        if clip.any():
            s = s.copy(); d = d.copy()
            j = np.flatnonzero(clip) + i0
            sc = np.clip(s[clip], lo, hi)
            qx = self.ax[j] + (sc - self.c0[j]) / self.sl[j] * self.dx[j]
            qy = self.ay[j] + (sc - self.c0[j]) / self.sl[j] * self.dy[j]
            d[clip] = np.hypot(px - qx, py - qy); s[clip] = sc
        return s, d


class Path:
    def __init__(self, coords):
        c = np.asarray(coords, float)
        keep = np.ones(len(c), bool)
        keep[1:] = np.any(np.diff(c, axis=0) != 0, axis=1)
        c = c[keep]
        x, y = to_xy(c[:, 1], c[:, 0])
        self.orig = Geo(x, y)                      # the drawn vertices (R0, exactly as project.py)
        cum = self.orig.cum
        self.length = float(cum[-1])
        ss = [0.0]
        for i, l in enumerate(np.diff(cum)):
            n = max(1, int(math.ceil(l / PIECE)))
            ss.extend(cum[i] + l * np.arange(1, n + 1) / n)
        ss = np.array(ss)
        self.dense = Geo(np.interp(ss, cum, x), np.interp(ss, cum, y))   # <= 10 m pieces (R1, R2)
        self.x, self.y, self.cum = self.dense.x, self.dense.y, self.dense.cum

    def point_at(self, s):
        s = min(max(s, 0.0), self.length)
        return float(np.interp(s, self.cum, self.x)), float(np.interp(s, self.cum, self.y))

    def heading_at(self, s, h=5.0):
        x0, y0 = self.point_at(s - h); x1, y1 = self.point_at(s + h)
        n = math.hypot(x1 - x0, y1 - y0) or 1.0
        return (x1 - x0) / n, (y1 - y0) / n

    def signed_offset(self, px, py, s):
        """Offset of a point from the path at s: positive = right of the direction of travel."""
        qx, qy = self.point_at(s); tx, ty = self.heading_at(s)
        cross = tx * (py - qy) - ty * (px - qx)
        return -cross  # cross > 0 is left

    def all_pieces(self, px, py):
        S, D = self.dense.matrix(np.array([px], float), np.array([py], float))
        return S[0], D[0]

    def matrix(self, xs, ys):
        return self.dense.matrix(xs, ys)


def pass_mins(d, T, h=H):
    """Indices of separate distance minima within T m in a profile d (ordered by s).
    A new pass starts where d leaves T, or rises by >= h and falls again by >= h."""
    m = d <= T
    if not m.any():
        return []
    idx = np.flatnonzero(m)
    runs = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1)
    out = []
    for r in runs:
        dd = d[r]
        k = int(np.argmin(dd))
        if len(dd) <= 2 or (np.all(np.diff(dd[:k + 1]) <= 1e-9) and np.all(np.diff(dd[k:]) >= -1e-9)):
            out.append(int(r[k])); continue
        best, peak, rose = 0, dd[0], False
        for j in range(1, len(dd)):
            v = dd[j]
            if not rose:
                if v < dd[best]:
                    best, peak = j, v
                else:
                    peak = max(peak, v)
                    if peak - dd[best] >= h:
                        rose = True
            else:
                if v > peak:
                    peak = v
                elif peak - v >= h:
                    out.append(int(r[best])); best, peak, rose = j, v, False
        out.append(int(r[best]))
    return out


def whole_passes(S_row, D_row, T):
    """Separate passes of the whole path within T of a fix: list of (s, d)."""
    return [(float(S_row[k]), float(D_row[k])) for k in pass_mins(D_row, T)]


# --------------------------------------------------------------------------------------------- lines
def _load(p):
    return json.load(open(os.path.join(DATA, p)))


def build_lines():
    stops = _load("stops.json")
    out = {}
    for L in _load("lines.json")["lines"]:
        coords, sl = [], []
        for si, sec in enumerate(L["sections"]):
            g = _load(os.path.join("geojson", sec["geojson"]))
            geom = g["features"][0]["geometry"] if g.get("type") == "FeatureCollection" else g.get("geometry", g)
            c = geom["coordinates"]
            if coords and c[0] == coords[-1]:
                c = c[1:]
            coords.extend(c)
            for k, st in enumerate(sec["stops"]):
                if si > 0 and k == 0 and sl and sl[-1] == st:
                    continue
                sl.append(st)
        P = Path(coords)
        out[L["name"]] = {"name": L["name"], "id": L["id"], "path": P, "stops": place_stops(P, sl, stops)}
    return out, stops


def _sample(P, step=1.0):
    ss = np.arange(0, P.length, step)
    return ss, np.interp(ss, P.cum, P.x), np.interp(ss, P.cum, P.y)


def stop_passes(P, px, py, thresh=60.0, gap=150.0):
    ss, xs, ys = _sample(P, 1.0)
    d = np.hypot(xs - px, ys - py)
    idx = np.where(d < thresh)[0]
    out = []
    if len(idx) == 0:
        return out
    groups = [[idx[0]]]
    for i in idx[1:]:
        if ss[i] - ss[groups[-1][-1]] > gap:
            groups.append([i])
        else:
            groups[-1].append(i)
    for g in groups:
        k = min(g, key=lambda j: d[j])
        s = float(ss[k])
        side = "R" if P.signed_offset(px, py, s) > 0 else "L"
        out.append((s, float(d[k]), side))
    return out


def place_stops(P, sl, stops):
    """Side-of-road placement (sides.py). Returns [{stop, s, d, side, k}]."""
    placed, prev = [], -1.0
    for i, st in enumerate(sl):
        px, py = to_xy(stops[st]["lat"], stops[st]["lng"])
        ps = stop_passes(P, float(px), float(py))
        if i == 0:
            ps = [(0.0, 0.0, "-")]
        if i == len(sl) - 1:
            ps = [(P.length, 0.0, "-")]
        cand = [p for p in ps if p[0] >= prev - 1]
        right = [p for p in cand if p[2] == "R" and p[1] > 1.5]
        pick = (right or cand)[0]
        placed.append({"stop": st, "s": pick[0], "d": pick[1], "side": pick[2], "k": i})
        prev = pick[0]
    return placed


# --------------------------------------------------------------------------------------------- fixes
def load_trips(path=None):
    """{trip_id: dict(ts, first_ts, last_ts, n_rows, lat, lng, color, plate)} with repeated rows merged."""
    path = path or os.path.join(TP_DATA, "history.csv")
    raw = collections.defaultdict(list)
    with open(path) as f:
        for r in csv.DictReader(f):
            raw[r["trip_id"]].append((int(r["ts"]), int(r["id"]), r["lat"], r["lng"], r["color"], r["plate"]))
    trips = {}
    for tid, rows in raw.items():
        rows.sort(key=lambda r: (r[0], r[1]))
        m = []   # [ts, last_ts, nrows, lat, lng]
        for r in rows:
            if m and m[-1][3] == r[2] and m[-1][4] == r[3]:
                m[-1][1] = r[0]; m[-1][2] += 1
                continue
            m.append([r[0], r[0], 1, r[2], r[3]])
        trips[tid] = {"ts": np.array([x[0] for x in m], float), "last_ts": np.array([x[1] for x in m], float),
                      "n_rows": np.array([x[2] for x in m]), "lat": np.array([float(x[3]) for x in m]),
                      "lng": np.array([float(x[4]) for x in m]), "color": rows[0][4], "plate": rows[0][5],
                      "raw_rows": len(rows)}
    return trips


def gray_for(ts0):
    t = datetime.datetime.fromtimestamp(ts0, datetime.timezone(datetime.timedelta(hours=3)))
    mins = t.hour * 60 + t.minute
    return GRAY_SABAH if 6 * 60 <= mins < 19 * 60 + 15 else GRAY_AKSAM


def color_line(color, ts0):
    return gray_for(ts0) if color == "#737373" else COLOR_LINE.get(color)


def service_day(ts0):
    return (datetime.datetime.fromtimestamp(ts0, datetime.timezone.utc) - datetime.timedelta(hours=3)).date().isoformat()


# --------------------------------------------------------------------------------------------- rules
class Replay:
    """Result of one rule on one trip, per fix."""
    __slots__ = ("kept", "s_fix", "s_cum", "d", "npass", "lo", "hi", "passes", "ref", "choice_margin", "ncand",
                 "hdg", "chg", "move")


def replay(M, P, xs, ys, ts, rule, T=25.0, anchors=None, tie=None, D=None, variant=None):
    """rule: 'R0' | 'R1' | 'R2' | 'R3'.  M = {'orig': (S, D), 'dense': (S, D)} per-fix x per-piece matrices.
    R0 runs on the drawn segments with project.py's arithmetic (its choice between two legs drawn on top
    of each other is decided by rounding, as in project.py); R1 / R2 / R3 run on the densified path.
    anchors (R2 only): (a_idx, a_s) arrays of reference fixes.
    R3 (nearest, ties to the earliest pass): the separate passes within 80 m in the window; d_min the
    smallest distance; candidates = passes with d <= d_min + tie; take the one with the smallest s.
    For R3, npass / passes describe the passes within 80 m, ncand the candidates, and choice_margin the
    second-smallest pass distance minus d_min.
    R4 (R1(T) + derived heading): when >= 2 passes lie within T in the window and the fix is at least D m
    from the previous fix (variant 'A': previous fix this rule kept; 'B': previous fix, kept or not), keep
    only the passes whose path direction is within 90 degrees of the bearing previous fix -> this fix and take
    the earliest of those; if none survives, or the move is under D, take R1(T)'s pick.
    For R4: move = that distance (ambiguous fixes), hdg = 1 heading used / 2 heading but no pass survived,
    chg = 1 when the pick differs from the earliest pass, ncand = passes that survived.
    """
    n = len(ts)
    R = Replay()
    R.kept = np.zeros(n, bool); R.s_fix = np.full(n, np.nan); R.s_cum = np.zeros(n); R.d = np.full(n, np.nan)
    R.npass = np.zeros(n, int); R.lo = np.zeros(n); R.hi = np.zeros(n); R.passes = [None] * n
    R.ref = np.full(n, np.nan); R.choice_margin = np.full(n, np.nan); R.ncand = np.zeros(n, int)
    R.hdg = np.zeros(n, np.int8); R.chg = np.zeros(n, np.int8); R.move = np.full(n, np.nan)
    Sd, Dd = M["dense"]; So, Do = M["orig"]
    s_prev, t_prev, off, first = 0.0, ts[0], 0, True
    last_kept = -1
    if rule == "R2":
        a_idx, a_s = anchors
    for i in range(n):
        dt = max(0.0, ts[i] - t_prev)
        hi = s_prev + (1500.0 if first else max(400.0, 30.0 * dt))
        if off >= 5:
            hi = s_prev + 3000.0
        lo = max(0.0, s_prev - 50.0); hi = min(P.length, hi)
        R.lo[i] = lo; R.hi[i] = hi
        s, d = P.dense.window(Sd[i], Dd[i], xs[i], ys[i], lo, hi)
        pm = pass_mins(d, T)
        R.npass[i] = len(pm)
        R.passes[i] = [(float(s[k]), float(d[k])) for k in pm] if len(pm) >= 2 else None
        k = None
        if rule == "R0":
            s, d = P.orig.window(So[i], Do[i], xs[i], ys[i], lo, hi)
            kk = int(np.argmin(d))
            if d[kk] <= OFF:
                k = kk
        elif rule == "R3":
            p80 = pass_mins(d, OFF)
            R.npass[i] = len(p80)
            R.passes[i] = [(float(s[q]), float(d[q])) for q in p80] if len(p80) >= 2 else None
            if p80:
                dd = np.array([d[q] for q in p80])
                dm = float(dd.min())
                cand = [q for q in p80 if d[q] <= dm + tie]     # p80 is in s order
                R.ncand[i] = len(cand)
                if len(p80) >= 2:
                    R.choice_margin[i] = float(np.sort(dd)[1] - dm)
                k = cand[0]
        elif rule == "R4":
            if pm:
                k = pm[0]
                j = last_kept if variant == "A" else i - 1
                if len(pm) >= 2 and j >= 0:
                    bx, by = xs[i] - xs[j], ys[i] - ys[j]
                    mv = math.hypot(bx, by)
                    R.move[i] = mv
                    if mv >= D:
                        surv = []
                        for q in pm:
                            hx, hy = P.heading_at(float(s[q]))
                            if hx * bx + hy * by > 0:
                                surv.append(q)
                        R.ncand[i] = len(surv)
                        if surv:
                            R.hdg[i] = 1
                            k = surv[0]
                            R.chg[i] = int(k != pm[0])
                        else:
                            R.hdg[i] = 2
            else:
                kk = int(np.argmin(d))
                if d[kk] <= OFF:
                    k = kk
        else:
            if pm:
                k = pm[0]
                if rule == "R2" and len(pm) >= 2:
                    j = int(np.searchsorted(a_idx, i, side="left"))
                    jb = j - 1
                    ja = j + 1 if (j < len(a_idx) and a_idx[j] == i) else j
                    if jb >= 0 and ja < len(a_idx):
                        ia, ib = a_idx[jb], a_idx[ja]
                        ref = a_s[jb] + (a_s[ja] - a_s[jb]) * (ts[i] - ts[ia]) / max(1e-9, ts[ib] - ts[ia])
                        dist = np.array([abs(s[q] - ref) for q in pm])
                        o = np.argsort(dist, kind="stable")
                        k = pm[int(o[0])]
                        R.ref[i] = ref; R.choice_margin[i] = float(dist[o[1]] - dist[o[0]])
            else:
                kk = int(np.argmin(d))
                if d[kk] <= OFF:
                    k = kk
        if k is not None:
            R.kept[i] = True; R.s_fix[i] = float(s[k]); R.d[i] = float(d[k])
            s_prev = max(s_prev, float(s[k])); t_prev = ts[i]; off = 0; first = False; last_kept = i
        else:
            R.d[i] = float(d.min()) if len(d) else np.inf
            off += 1
        R.s_cum[i] = s_prev
    return R


def matrices(P, xs, ys):
    return {"orig": P.orig.matrix(xs, ys), "dense": P.dense.matrix(xs, ys)}


def anchors_of(R):
    a = np.flatnonzero(R.kept & (R.npass <= 1))
    return a, R.s_fix[a]


# --------------------------------------------------------------------------------------------- passages
def passages(ts, kept, s_cum, line, length):
    """Stop passages of one trip under one rule, as in the predictor rules / fix-gaps.md.
    Returns list of dicts: k, stop, kind (reached/departed), t, gap, status (ok / gap / missing)."""
    T = ts[kept]; S = s_cum[kept]
    out = []
    if len(T) < 2:
        for st in line["stops"]:
            for kind in ("reached", "departed"):
                out.append({"k": st["k"], "stop": st["stop"], "kind": kind, "t": np.nan, "gap": np.nan,
                            "status": "missing", "s": st["s"]})
        return out, T, S
    end = int(np.searchsorted(S, length - R_STOP, side="left"))
    if end < len(S):
        T, S = T[:end + 1], S[:end + 1]
    nst = len(line["stops"])
    for st in line["stops"]:
        for kind, x in (("reached", st["s"] - R_STOP), ("departed", st["s"] + R_STOP)):
            if (kind == "reached" and st["k"] == 0) or (kind == "departed" and st["k"] == nst - 1):
                continue
            x = min(max(x, 0.0), length)
            j = int(np.searchsorted(S, x, side="left"))
            rec = {"k": st["k"], "stop": st["stop"], "kind": kind, "s": st["s"]}
            if j == 0 or j >= len(S):
                rec.update(t=np.nan, gap=np.nan, status="missing")
            else:
                gap = T[j] - T[j - 1]; ds = S[j] - S[j - 1]
                t = T[j - 1] + (x - S[j - 1]) / ds * gap if ds > 0 else T[j - 1]
                rec.update(t=float(t), gap=float(gap), status="ok" if gap <= GAP_MAX else "gap", moved=bool(ds > 50))
            out.append(rec)
    return out, T, S


def pct(a, ps=(50, 90, 99)):
    a = np.asarray(a, float)
    a = a[~np.isnan(a)]
    if len(a) == 0:
        return ["-"] * (len(ps) + 1)
    return [f"{np.percentile(a, p):.0f}" for p in ps] + [f"{a.max():.0f}"]


# --------------------------------------------------------------------------------------------- dwell
def stationary_clusters(ts, last_ts, xs, ys, eps=5.0, min_span=20.0):
    """Runs of consecutive merged fixes each under eps m from the previous one, spanning at least
    min_span s from the first row of the first fix to the last row of the last fix (a single fix
    repeated for min_span s counts). Returns [(i0, i1, span_s, cx, cy)]."""
    n = len(ts)
    out = []
    if n == 0:
        return out
    step = np.hypot(np.diff(xs), np.diff(ys))
    i0 = 0
    for i in range(1, n + 1):
        if i == n or step[i - 1] >= eps:
            span = last_ts[i - 1] - ts[i0]
            if span >= min_span:
                out.append((i0, i - 1, float(span), float(np.mean(xs[i0:i])), float(np.mean(ys[i0:i]))))
            i0 = i
    return out


LENGTHS = {}


def cat_of_passes(line, passes):
    """Turnaround of a set of passes (priority CATS order); 'path end' when every pass is within 200 m of
    the end of the line's path (a bus waiting at its last stop, where the path ends in a hook)."""
    if not LENGTHS:
        for n, l in build_lines()[0].items():
            LENGTHS[n] = l["path"].length
    if min(s for s, _ in passes) >= LENGTHS[line] - 200:
        return "path end"
    cs = {region_of(line, s) for s, _ in passes}
    for c in CATS:
        if c in cs:
            return c
    return "none"
