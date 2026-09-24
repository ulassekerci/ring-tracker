"""Shared code: ticket 06's profile with a tunable window, trip minimum and fallback, and both replays on top of it.

Not run directly. Needs extract/trips.pkl, extract/passages.pkl and extract/profiles.pkl, copied unchanged from ticket
20's extract (research/own-vehicle-pace, itself ticket 11's), and numpy. Builds on ../same-day-adjustment/sdlib.py
(the ghost-bus replay) and ../own-vehicle-pace/trlib.py and judge.py (the tracked replay and the chosen pace).

Which past trips a profile uses (a "rule"; ticket 06 is W 30, MIN 8, fallback "all"):
- Past tracked trips of the same line and semester status, on earlier service days only (walk forward).
- W: trips whose departure's service time is within +-W min of this departure's. W None: all of them.
- MIN: with fewer than MIN trips inside +-W, the fallback answers:
  - "all": all of the line's trips in that status (ticket 06 as written);
  - "widen": the window widens until it holds MIN trips, i.e. +-max(W, d) with d the service-time distance to the
    MIN-th nearest past trip in that status; trips tied at the edge all count. With W 0 this is "the MIN past trips
    nearest in service time".
- If the line has no past trips in that status, its trips in the other status count, by the same steps.

Beyond the ticket's three knobs (ticket 06 says all history counts, with no age cut-off or weighting), a rule can
also carry:
- days D: only trips of the last D days (calendar days before this one) count, if at least MIN of them (or days_min,
  if given) are in that status; else all history;
- fallback "recent" with fdays D: when +-W holds fewer than MIN trips, the window widens over the last D days only
  (if they hold at least MIN trips in that status; else over all history, as "widen"). Full history still answers
  whenever the window itself holds MIN trips;
- recent N: of the trips the window and fallback picked, only the N most recent count (latest service day first,
  then nearest in service time);
- label: trips of the same schedule (the default schedule, or one named temporary schedule such as Summer School
  2026) count first, if at least MIN of them are in that status; else all of that status.

The profile is, per stop passage key, the median over those trips of (passage time - departure time), filled along
the route and made non-decreasing (sdlib.monotone). With quant=True it also keeps the p10 and p90 of the same offsets,
filled and made non-decreasing the same way, and the pool's row indices for other range rules (range.py).

Scored trips are fixed across rules: ticket 06's (profile from at least 8 past trips under W 30 / MIN 8), so every
rule is scored on the same 6,256 trips.
"""
import collections
import math
import os
import sys
import warnings

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "own-vehicle-pace"))
import trlib as L  # noqa: E402  (appends ../same-day-adjustment for sdlib)
import judge as J  # noqa: E402

S = L.S
S.EXTRACT = L.EXTRACT = EXTRACT = os.path.join(HERE, "extract")
LINES, SHORT, CELLS = L.LINES, L.SHORT, L.CELLS
PACE = J.VARIANTS["chosen"]           # ticket 20's pace, kept fixed
REF = dict(W=30, MIN=8, fb="all")     # ticket 06 as written


def rule_name(r):
    if r["W"] is None:
        name = "whole status"
    elif r["W"] == 0:
        name = "%d nearest" % r["MIN"]
    else:
        fb = {"all": "then all", "widen": "then widen", "recent": "then widen over the last %s days" % r.get("fdays")}
        name = "+-%d min, %d trips, %s" % (r["W"], r["MIN"], fb[r["fb"]])
    if r.get("label"):
        name += ", same schedule first"
    if r.get("days"):
        name += ", last %d days" % r["days"]
        if r.get("days_min"):
            name += " (if %d trips)" % r["days_min"]
    if r.get("recent"):
        name += ", %d most recent" % r["recent"]
    return name


def _window(pool, d, r, rung, recent=None):
    npool = int(pool.sum())
    if r["W"] is None:
        return pool, rung + ", all times"
    near = pool & (d <= r["W"])
    if near.sum() >= r["MIN"]:
        return near, rung + ", window"
    if r["fb"] == "recent" and recent is not None and (pool & recent).sum() >= r["MIN"]:
        rp = pool & recent
        dk = np.sort(d[rp])[r["MIN"] - 1]
        return rp & (d <= dk), rung + ", widened recent"
    if r["fb"] == "all" or npool <= r["MIN"]:
        return pool, rung + ", all times"
    dk = np.sort(d[pool])[r["MIN"] - 1]
    return pool & (d <= dk), rung + ", widened"


def select(A, day, status_in, dmin, r, label=None):
    """The past trips a rule picks. Returns (row mask, which rung answered)."""
    today = day.toordinal()
    past = A["day"] < today
    d = np.abs(A["dmin"] - dmin)
    for st, rung in ((status_in, "same status"), (not status_in, "other status")):
        pool = past & (A["st"] == st)
        if not pool.any():
            continue
        if r.get("days"):
            rp = pool & (A["day"] >= today - r["days"])
            if rp.sum() >= r.get("days_min", r["MIN"]):
                pool = rp
        if r.get("label"):
            lp = pool & (A["label"] == label)
            if lp.sum() >= r["MIN"]:
                pool = lp
        recent = (A["day"] >= today - r["fdays"]) if r.get("fdays") else None
        m, how = _window(pool, d, r, rung, recent)
        if r.get("recent") and m.sum() > r["recent"]:
            rows = np.flatnonzero(m)
            order = np.lexsort((d[rows], -A["day"][rows]))
            m = np.zeros(len(m), bool)
            m[rows[order[:r["recent"]]]] = True
        return m, how
    return None, "none"


def build(Dt, r, quant=False, pools=False):
    """Profile of every usable trip under rule r, from the days before its own."""
    out = {}
    for lid, A in Dt.arr.items():
        s = Dt.key_s[lid]
        if "label" not in A:
            A["label"] = np.array([Dt.trips[n]["label"] for n in A["idx"]])
        for n in A["idx"]:
            tr = Dt.trips[n]
            m, rung = select(A, tr["day"], tr["status"] == "in", tr["dmin"], r, tr["label"])
            if m is None:
                out[n] = None
                continue
            X = A["off"][m]
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                if quant:
                    Q = np.nanpercentile(X, [10, 50, 90], axis=0)
                    O = Q[1]
                else:
                    O = np.nanmedian(X, axis=0)
            p = {"O": O, "Om": S.monotone(O, s), "ntrips": int(m.sum()), "rung": rung}
            if quant:
                p["Q10"], p["Q90"] = S.monotone(Q[0], s), S.monotone(Q[2], s)
            if pools:
                p["rows"] = np.flatnonzero(m)
            out[n] = p
    return out


def reference():
    """Ticket 06's profiles (W 30, MIN 8), copied from ticket 20's extract, and the fixed scored trips."""
    Dt = S.Data()
    ref = S.profiles(Dt)
    scored = sorted(n for n, p in ref.items() if p is not None and p["ntrips"] >= S.MIN_TRIPS)
    return Dt, ref, scored


def ghost(Dt, prof, n):
    """Ghost-bus errors of one trip: signed arrival errors (min) at every reached stop, issued at the departure time,
    and along-route position errors (m) each minute (sdlib / baseline.py)."""
    tr, pa, p = Dt.trips[n], Dt.pas[n], prof[n]
    lid, Om = tr["line"], p["Om"]
    R = Dt.reached[lid] & np.isfinite(pa["t"])
    R[0] = False
    arr = (tr["T"] + Om[R] - pa["t"][R]) / 60.0
    m, tm, s_true = S.truth_positions(Dt, n)
    s_pred = S.pred_position(Om, Dt.key_s[lid], tm - tr["T"], Dt.lengths[lid])
    return arr, np.abs(s_pred - s_true)


def evidence(Dt, prof):
    E = S.evidence(Dt, prof)
    return E, L.Earlier(Dt, E)


def pct(a, q=90):
    a = np.asarray(a, float)
    return float(np.percentile(a, q)) if len(a) else math.nan


def cells_of(lid, st):
    return ((lid, st), ("all", st), ("all", "all"))


def cell_rows():
    rows = [(lid, st) for lid in LINES for st in ("in", "out")]
    return rows + [("all", "in"), ("all", "out"), ("all", "all")]


class Acc:
    """Lists of arrays per key, concatenated on demand."""

    def __init__(self):
        self.d = collections.defaultdict(list)

    def add(self, key, x):
        self.d[key].append(np.asarray(x, float))

    def get(self, key):
        v = self.d.get(key)
        return np.concatenate(v) if v else np.zeros(0)
