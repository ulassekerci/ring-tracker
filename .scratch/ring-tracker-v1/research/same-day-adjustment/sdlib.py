"""Shared code: ticket 06's baseline predictor, the same-day signal, and the walk-forward scoring.

Not run directly. Needs extract/trips.pkl and extract/passages.pkl (trips.py, passages.py) and numpy.

Baseline (ticket 06, as written; the 30 min and 8 trips are not tuned here):
- A trip's profile is the median, per stop passage, of (passage time - departure time) over past tracked trips of
  the same line and semester status that departed within +-30 min of this departure. With fewer than 8 such trips,
  all of the line's trips in that status count. If the line has none in that status, its trips in the other status
  count, by the same two steps.
- Walk forward: a trip on service day d is predicted from trips on days before d only.
- As a ghost bus, the trip is counted from its departure time: its arrival estimate at a stop is departure time +
  the profile's median offset, and its position at a moment is the profile interpolated along the route.

Same-day signal:
- Evidence is how today's tracked trips are running against their own baseline profiles. Each pair of consecutive
  usable passages of a trip is one item: it ended at e, took o seconds, and its profile says p seconds.
- A ghost bus issued an estimate at time t reads the items of the same service day that ended in (t - W, t], from
  other vehicles (its own vehicle's tracker is dead, so its own trips that day are ghost buses too), on its own line
  or on any line. A third scope, its own vehicle's earlier trips, is a reference only.
- pace = (sum w*o + K) / (sum w*p + K), with w = 2^(-(t - e)/h). K (seconds) shrinks a thin signal toward 1.
- The ghost bus's profile after its leave offset is stretched by that pace:
  O'[q] = O[0] + pace * (O[q] - O[0]); its lateness O[0] is left as the baseline has it.
- It applies when the undecayed profile time of the items it reads is at least APPLY_MIN seconds.
"""
import collections
import datetime as dt
import math
import os
import pickle

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRACT = os.path.join(HERE, "extract")
LINES = ["yellow-red", "brown", "blue", "purple", "gray-day", "gray-night"]
SHORT = {"yellow-red": "Sarı-Kırmızı", "brown": "Kahverengi", "blue": "Lacivert", "purple": "Mor",
         "gray-day": "Gri Sabah", "gray-night": "Gri Akşam"}
WIN, MIN_TRIPS = 30, 8
APPLY_MIN = 5 * 60
BAR_ARR, BAR_POS = 4.0, 1500.0
MIN_CELL = 30
POS_GAP, POS_STILL = 60.0, 50.0


def minute_of(day, T):
    base = dt.datetime(day.year, day.month, day.day, 6, 0, tzinfo=dt.timezone(dt.timedelta(hours=3))).timestamp()
    return (T - base) / 60.0


def tuning_day(day):
    """Signals are chosen on odd ISO weeks and judged on even ones."""
    return day.isocalendar()[1] % 2 == 1


class Data:
    def __init__(self):
        D = pickle.load(open(os.path.join(EXTRACT, "trips.pkl"), "rb"))
        P = pickle.load(open(os.path.join(EXTRACT, "passages.pkl"), "rb"))
        self.deps, self.trips, self.keys, self.lengths = D["deps"], D["trips"], P["keys"], P["lengths"]
        self.pas = P["trips"]
        for n, (tr, pa) in enumerate(zip(self.trips, self.pas)):
            tr["n"] = n
            tr["off"] = pa["t"] - tr["T"]
            tr["dmin"] = minute_of(tr["day"], tr["T"])
            tr["usable"] = int(np.isfinite(pa["t"][1:]).sum()) > 0
        # along-route position of each passage key; the leave-event gets the median true position at the leave
        self.key_s, self.reached = {}, {}
        for lid in LINES:
            ks = self.keys[lid]
            s = np.array([k[3] + (-40.0 if k[2] == "reached" else 40.0) for k in ks])
            s = np.clip(s, 0, self.lengths[lid])
            s[-1] = self.lengths[lid] - 40.0
            at_leave = [float(np.interp(tr["leave"], pa["fix_t"], pa["fix_s"]))
                        for tr, pa in zip(self.trips, self.pas) if tr["line"] == lid and len(pa["fix_t"])]
            s[0] = float(np.median(at_leave))
            self.key_s[lid] = s
            self.reached[lid] = np.array([k[2] == "reached" for k in ks])
        self.by_line = collections.defaultdict(list)
        for tr in self.trips:
            if tr["usable"]:
                self.by_line[tr["line"]].append(tr["n"])
        self.arr = {}
        for lid, idx in self.by_line.items():
            idx.sort(key=lambda n: (self.trips[n]["day"], self.trips[n]["T"]))
            self.arr[lid] = {"idx": np.array(idx), "day": np.array([self.trips[n]["day"].toordinal() for n in idx]),
                             "st": np.array([self.trips[n]["status"] == "in" for n in idx]),
                             "dmin": np.array([self.trips[n]["dmin"] for n in idx]),
                             "off": np.vstack([self.trips[n]["off"] for n in idx])}


def select(A, day, status_in, dmin):
    """Ticket 06's choice of past trips. Returns (row mask, which rung answered)."""
    past = A["day"] < day.toordinal()
    for st, rung in ((status_in, "same status"), (not status_in, "other status")):
        pool = past & (A["st"] == st)
        if not pool.any():
            continue
        near = pool & (np.abs(A["dmin"] - dmin) <= WIN)
        if near.sum() >= MIN_TRIPS:
            return near, rung + ", +-30 min"
        return pool, rung + ", all times"
    return None, "none"


def monotone(O, s):
    """Fill keys no past trip had (linear in along-route s) and make the offsets non-decreasing."""
    O = O.copy()
    ok = np.isfinite(O)
    if not ok.any():
        return O
    O[~ok] = np.interp(s[~ok], s[ok], O[ok])
    return np.maximum.accumulate(O)


def profiles(Dt):
    """Baseline profile of every usable trip, from the days before its own. Cached in extract/profiles.pkl."""
    path = os.path.join(EXTRACT, "profiles.pkl")
    if os.path.exists(path) and os.path.getmtime(path) > os.path.getmtime(os.path.join(EXTRACT, "passages.pkl")):
        return pickle.load(open(path, "rb"))
    out = {}
    for lid, A in Dt.arr.items():
        s = Dt.key_s[lid]
        for n in A["idx"]:
            tr = Dt.trips[n]
            m, rung = select(A, tr["day"], tr["status"] == "in", tr["dmin"])
            if m is None:
                out[n] = None
                continue
            with np.errstate(all="ignore"):
                import warnings
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    O = np.nanmedian(A["off"][m], axis=0)
            out[n] = {"O": O, "Om": monotone(O, s), "ntrips": int(m.sum()), "rung": rung}
    pickle.dump(out, open(path, "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    return out


# ------------------------------------------------------------------------------------------------ truth, prediction
def truth_positions(Dt, n, step=60.0):
    """Minutes after departure (1, 2, ...) up to the trip's arrival or loss, with the true along-route position.
    A minute is left out when the kept fixes around it are over 60 s apart and more than 50 m apart."""
    tr, pa = Dt.trips[n], Dt.pas[n]
    ft, fs = pa["fix_t"], pa["fix_s"]
    end = tr["arrive"] if tr["arrive"] is not None else (ft[-1] if len(ft) else tr["T"])
    m = np.arange(1, int((end - tr["T"]) // step) + 1)
    t = tr["T"] + m * step
    if len(ft) < 2 or not len(t):
        return m[:0], t[:0], t[:0]
    s = np.interp(t, ft, fs, left=0.0)
    j = np.searchsorted(ft, t)
    inside = (j > 0) & (j < len(ft))
    jj = np.clip(j, 1, len(ft) - 1)
    bad = inside & (ft[jj] - ft[jj - 1] > POS_GAP) & (fs[jj] - fs[jj - 1] > POS_STILL)
    after = t > ft[-1]
    keep = ~bad & ~after
    return m[keep], t[keep], s[keep]


def pred_position(Om, key_s, elapsed, length, pc=None):
    """Profile position at `elapsed` seconds after departure: at the first stop until the leave offset, then linear
    between passages along the route. With pace pc (scalar or one per elapsed), the profile after the leave offset
    is stretched by it, which is the same as reading the unstretched profile at leave + (elapsed - leave) / pc."""
    x = np.concatenate([[0.0], Om])
    y = np.concatenate([[0.0], key_s])
    if pc is not None:
        elapsed = np.where(elapsed > Om[0], Om[0] + (elapsed - Om[0]) / pc, elapsed)
    return np.interp(elapsed, x, y, right=length)


# ------------------------------------------------------------------------------------------------ same-day evidence
def evidence(Dt, prof):
    """Per service day: arrays of items (end e, took o, profile p, line index, plate, trip n)."""
    by_day = collections.defaultdict(list)
    for n, tr in enumerate(Dt.trips):
        pr = prof.get(n)
        if pr is None:
            continue
        t = Dt.pas[n]["t"]
        ok = np.flatnonzero(np.isfinite(t))
        Om = pr["Om"]
        for a, b in zip(ok[:-1], ok[1:]):
            p = Om[b] - Om[a]
            if p <= 0:
                continue
            by_day[tr["day"]].append((t[b], t[b] - t[a], p, LINES.index(tr["line"]), tr["plate"], n))
    out = {}
    for d, items in by_day.items():
        a = np.array([(x[0], x[1], x[2], x[3], x[5]) for x in items], float)
        out[d] = {"e": a[:, 0], "o": a[:, 1], "p": a[:, 2], "line": a[:, 3].astype(int), "n": a[:, 4].astype(int),
                  "plate": np.array([x[4] for x in items])}
    return out


def items(E, plate, line_i, n_self, scope):
    """Mask of the day's evidence items a ghost bus may read. "line": other vehicles on its line; "all": other
    vehicles on any line; "vehicle": its own vehicle's other trips (a reference only: a ghost bus's vehicle is
    usually unknown and its tracker dead all day)."""
    if scope == "vehicle":
        return (E["plate"] == plate) & (E["n"] != n_self)
    sel = (E["plate"] != plate) & (E["n"] != n_self)
    if scope == "line":
        sel &= E["line"] == line_i
    return sel


def pace(E, t, plate, line_i, n_self, V):
    """Pace at issue times t (1-D array) for one ghost bus under variant V (keys scope, W, h, K, clip).
    Returns (pace, evidence seconds, trips read) arrays over t."""
    z = np.zeros(len(t))
    if E is None or not len(E["e"]):
        return np.ones(len(t)), z, z
    sel = items(E, plate, line_i, n_self, V["scope"])
    if not sel.any():
        return np.ones(len(t)), z, z
    e, o, p, nn = E["e"][sel], E["o"][sel], E["p"][sel], E["n"][sel]
    if V.get("clip"):
        o = np.clip(o, p / V["clip"], p * V["clip"])
    age = t[:, None] - e[None, :]
    inwin = (age >= 0) & (age < V["W"] * 60)
    w = inwin * (np.exp2(-age / (V["h"] * 60)) if V["h"] else 1.0)
    K = V["K"] * 60
    sw_o, sw_p = (w * o).sum(1), (w * p).sum(1)
    pc = np.where(sw_p + K > 0, (sw_o + K) / np.maximum(sw_p + K, 1e-9), 1.0)
    ev = (inwin * p).sum(1)
    trips = np.array([len(set(nn[row])) for row in inwin])
    return pc, ev, trips


def stretch(Om, pc):
    """Profile after the leave offset stretched by pace pc (scalar or 1-D over rows)."""
    pc = np.asarray(pc, float)
    if pc.ndim == 0:
        return Om[0] + pc * (Om - Om[0])
    return Om[0] + pc[:, None] * (Om[None, :] - Om[0])


def pct(a, q=90):
    a = np.asarray(a, float)
    return float(np.percentile(a, q)) if len(a) else math.nan
