"""Shared code: ticket 06's arrival estimate for a tracked trip, the vehicle's own pace, and the scoring.

Not run directly. Needs extract/trips.pkl, extract/passages.pkl and extract/profiles.pkl (copied from
research/same-day-adjustment's extract, see tracked_baseline.py) and numpy. Builds on ../same-day-adjustment/sdlib.py:
the profile is ticket 06's, walked forward, exactly as that ticket's baseline.py builds it.

A tracked trip gets estimates from its leave-event (the live start, ticket 13) until it arrives or is lost:
- Issue times: every minute on the departure's grid, T + 60 k, from the first one at or after the leave-event.
- Stops ahead: every stop passage of kind "reached" (and the last stop's arrival) whose true time is after the issue
  time and is usable (ticket 06's passage rules: not dropped for a fix gap over 60 s).
- A passage is known live once the fix after its crossing is in, so it can anchor an estimate only from then.

Two anchors, both ticket 06's profile read forward:
- passage: from the latest known stop passage a (the leave-event counts): estimate = t_a + O[q] - O[a]. This is
  ticket 06 as written ("counted from its latest stop passage").
- fix: from the latest fix, at along-route s_f and time t_f: estimate = t_f + O[q] - O(s_f), with O(s) the profile
  interpolated along the route between passages.
An estimate is never before the issue time: the bus hasn't reached the stop yet.

Pace: the remaining profile is stretched, estimate = t_anchor + pace * (O[q] - O_anchor). pace is
(sum w*o + K*prior) / (sum w*p + K), where an item is a pair of consecutive usable passages that took o seconds
against p in its trip's own profile, w = 2^(-age/h) (h none: w = 1), and prior is 1 or the vehicle's pace on
earlier days. Items come from this trip so far, and from the vehicle's earlier trips that service day (on any line).

Horizon: how far ahead the passage anchor's estimate puts the stop, in minutes; up to 10 min or over 10 min, as
ticket 06's bar splits it. Scoring every variant on the baseline's horizon keeps the same estimates in each band.
"""
import collections
import math
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(HERE, "..", "same-day-adjustment"))     # after this folder: both have a tune.py
import sdlib as S  # noqa: E402

S.EXTRACT = os.path.join(HERE, "extract")
EXTRACT = S.EXTRACT
LINES, SHORT = S.LINES, S.SHORT
BAR = {0: 2.0, 1: 4.0}                  # tracked-bus bar: p90 minutes, up to 10 min ahead / beyond
HOR = 600.0                             # the 10 min split
HNAME = {0: "<= 10 min", 1: "> 10 min"}
APPLY_MIN = 5 * 60                      # an adjustment applies from 5 min of profile time read, as in ticket 11
MIN_CELL = 30
CELLS = [(lid, st) for lid in LINES for st in ("in", "out")]


def load():
    Dt = S.Data()
    prof = S.profiles(Dt)
    E = S.evidence(Dt, prof)
    scored = sorted(n for n, p in prof.items() if p is not None and p["ntrips"] >= S.MIN_TRIPS)
    return Dt, prof, E, scored


def case(Dt, prof, n):
    """Everything about one tracked trip's live estimates. None if it has no stop ahead to score."""
    tr, pa, p = Dt.trips[n], Dt.pas[n], prof[n]
    lid, T, Om, t = tr["line"], float(tr["T"]), p["Om"], pa["t"]
    ks = Dt.key_s[lid]
    ft, fs = pa["fix_t"], pa["fix_s"]
    if len(ft) < 2:
        return None
    K = len(t)
    fin = np.isfinite(t)
    R = Dt.reached[lid] & fin
    R[0] = False
    q = np.flatnonzero(R)
    if not len(q):
        return None
    kt = np.full(K, np.nan)
    j = np.clip(np.searchsorted(ft, t[fin], "left"), 0, len(ft) - 1)
    kt[fin] = np.maximum(ft[j], t[fin])
    kt[0] = t[0]
    leave = t[0]
    k0 = int(math.ceil((leave - T) / 60.0))
    k1 = int(math.ceil((t[q].max() - T) / 60.0))
    tk = T + 60.0 * np.arange(k0, k1)
    tk = tk[tk >= leave]
    if not len(tk):
        return None
    cand = np.flatnonzero(fin[:-1])                        # passages that can anchor (not the arrival)
    a = cand[np.clip(np.searchsorted(kt[cand], tk, "right") - 1, 0, len(cand) - 1)]
    jf = np.clip(np.searchsorted(ft, tk, "right") - 1, 0, len(ft) - 1)
    tf, sf = ft[jf], fs[jf]
    Of = np.interp(sf, ks, Om)
    pend = tk[:, None] < t[q][None, :]
    base = np.maximum(t[a][:, None] + Om[q][None, :] - Om[a][:, None], tk[:, None])
    hor = ((base - tk[:, None]) > HOR).astype(np.int8)
    # own-trip items: consecutive usable passages, known at kt[b]
    ok = np.flatnonzero(fin)
    ia, ib = ok[:-1], ok[1:]
    pp = Om[ib] - Om[ia]
    keep = pp > 0
    it = {"e": kt[ib][keep], "o": (t[ib] - t[ia])[keep], "p": pp[keep]}
    return {"n": n, "lid": lid, "st": tr["status"], "day": tr["day"], "plate": tr["plate"], "T": T,
            "cell": CELLS.index((lid, tr["status"])), "tune": S.tuning_day(tr["day"]),
            "tk": tk, "q": q, "tq": t[q], "Oq": Om[q], "ta": t[a], "Oa": Om[a], "tf": tf, "Of": Of,
            "pend": pend, "base": base, "hor": hor, "trip_items": it}


def estimate(C, pc=None, anchor="passage"):
    """Estimates (issue times x stops ahead) under pace pc (None, scalar, or one per issue time)."""
    ta, Oa = (C["ta"], C["Oa"]) if anchor == "passage" else (C["tf"], C["Of"])
    d = C["Oq"][None, :] - Oa[:, None]
    if pc is not None:
        pc = np.broadcast_to(np.asarray(pc, float), ta.shape)
        d = pc[:, None] * d
    return np.maximum(ta[:, None] + d, C["tk"][:, None])


def day_items(E, C):
    """The vehicle's earlier trips that service day, on any line: items (end e, took o, profile p)."""
    Ed = E.get(C["day"])
    if Ed is None:
        return {"e": np.zeros(0), "o": np.zeros(0), "p": np.zeros(0)}
    sel = (Ed["plate"] == C["plate"]) & (Ed["n"] != C["n"]) & (Ed["e"] < C["tk"][-1])
    return {"e": Ed["e"][sel], "o": Ed["o"][sel], "p": Ed["p"][sel]}


def sums(items, tk, W=None, h=0, clip=None):
    """Per issue time: (sum w*o, sum w*p, undecayed profile seconds read) over items ended in (tk - W, tk]."""
    e, o, p = items["e"], items["o"], items["p"]
    if not len(e):
        z = np.zeros(len(tk))
        return z, z, z
    if clip:
        o = np.clip(o, p / clip, p * clip)
    age = tk[:, None] - e[None, :]
    inwin = age >= 0
    if W:
        inwin &= age < W * 60
    w = inwin * (np.exp2(-age / (h * 60.0)) if h else 1.0)
    return w @ o, w @ p, inwin @ p


class Earlier:
    """The vehicle's pace on earlier service days: sums of o and p over its items on the D days before, on the same
    line (or any line), optionally only items that ended within +-60 min of the same service time."""

    def __init__(self, Dt, E):
        self.by = collections.defaultdict(list)          # (plate, line) -> [(day ordinal, minute, o, p)]
        for d, Ed in E.items():
            for k in range(len(Ed["e"])):
                tr = Dt.trips[Ed["n"][k]]
                self.by[(tr["plate"], tr["line"])].append(
                    (d.toordinal(), S.minute_of(d, Ed["e"][k]), Ed["o"][k], Ed["p"][k]))
                self.by[(tr["plate"], "any")].append(
                    (d.toordinal(), S.minute_of(d, Ed["e"][k]), Ed["o"][k], Ed["p"][k]))
        self.arr = {k: np.array(sorted(v)) for k, v in self.by.items()}

    def get(self, plate, line, day, D, minute=None, tod=None, clip=None):
        A = self.arr.get((plate, line))
        if A is None:
            return 0.0, 0.0
        d = day.toordinal()
        lo, hi = np.searchsorted(A[:, 0], [d - D, d])
        X = A[lo:hi]
        if tod is not None and minute is not None and len(X):
            X = X[np.abs(X[:, 1] - minute) <= tod]
        if not len(X):
            return 0.0, 0.0
        o, p = X[:, 2], X[:, 3]
        if clip:
            o = np.clip(o, p / clip, p * clip)
        return float(o.sum()), float(p.sum())


# ------------------------------------------------------------------------------------------------ histograms
ABIN, ANB = 5.0, 720                    # 5 s bins up to 60 min


def hist(x):
    return np.bincount(np.minimum((np.abs(x) / ABIN).astype(int), ANB - 1), minlength=ANB)


def q_of(h, q=0.9):
    """Quantile of |error| (minutes) from a 5 s histogram, linear inside the bin."""
    tot = h.sum()
    if tot == 0:
        return np.nan
    cum = np.cumsum(h)
    b = int(np.searchsorted(cum, q * tot))
    below = cum[b - 1] if b else 0
    return ABIN * (b + (q * tot - below) / max(h[b], 1)) / 60.0


def pct(a, q=90):
    a = np.asarray(a, float)
    return float(np.percentile(a, q)) if len(a) else math.nan
