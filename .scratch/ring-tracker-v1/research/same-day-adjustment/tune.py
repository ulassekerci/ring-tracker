#!/usr/bin/env python3
"""Step 5: the same-day adjustment, swept over signals on tuning weeks and judged on test weeks.

Usage (after baseline.py; needs numpy; about 5 min on 8 cores):  python3 tune.py > out/tune.txt
Writes extract/tune.pkl (the error histograms), which report.py reads.

Every tracked trip whose baseline profile rests on at least 8 past trips is scored as a ghost bus, as in
baseline.py, once per variant of the adjustment (sdlib's docstring has the rule):
- scope: "line" (other vehicles on its line), "all" (other vehicles on any line), and "vehicle" (its own vehicle's
  earlier trips that day; a reference only, since a ghost bus's vehicle is usually unknown and its tracker dead);
- W, how far back today counts: 30, 60, 120 min or the whole service day so far;
- h, the half-life of an item's weight: none, 15, 30, 60 min;
- K, the shrinkage toward the baseline: 0, 5, 15, 30 min of profile time. With K > 0 the adjustment fades back to
  the baseline as its evidence ages (h) or leaves the window (W);
- clip: none, or each item's time clipped to [p / 3, 3 p].
The "vehicle" scope is swept on a smaller grid (h none, clip none).

Errors, each only where the adjustment applies (at least 5 min of undecayed profile time read):
- arrival at T: the estimate issued at the departure time, at every stop the trip reached (ticket 06's metric);
- arrival live: the estimate issued each minute from the departure time, at every stop not yet reached;
- position: along-route metres each minute from the departure time until the trip arrived or was lost, with the
  pace of that minute.
The baseline is scored on the same issue times, so each cut compares like with like.

Tuning days are odd ISO weeks and test days even ones (sdlib.tuning_day). Errors go into 5 s and 20 m histograms per
variant, line, semester status and split; p90s are read from them with linear interpolation inside a bin.
"""
import itertools
import multiprocessing as mp
import os
import pickle

import numpy as np
import sdlib as S

SCOPES = ("line", "all", "vehicle")
WS = (30, 60, 120, 24 * 60)
HS = (0, 15, 30, 60)
KS = (0, 5, 15, 30)
CLIPS = (None, 3)
GRID = [dict(scope=sc, W=W, h=h, K=K, clip=c) for sc in ("line", "all")
        for W, h, K, c in itertools.product(WS, HS, KS, CLIPS)]
GRID += [dict(scope="vehicle", W=W, h=0, K=K, clip=None) for W in WS for K in KS]
APPLY = [(sc, W) for sc in SCOPES for W in WS]          # the applying subset depends on scope and W only
A_OF = [APPLY.index((v["scope"], v["W"])) for v in GRID]
CELLS = [(lid, st) for lid in S.LINES for st in ("in", "out")]
ARR_BIN, ARR_NB = 5.0, 720           # up to 60 min
POS_BIN, POS_NB = 20.0, 1000         # up to 20 km
METRICS = (("arrT", ARR_BIN, ARR_NB), ("live", ARR_BIN, ARR_NB), ("pos", POS_BIN, POS_NB))
G = {}


def init():
    G["Dt"] = S.Data()
    G["prof"] = S.profiles(G["Dt"])
    G["E"] = S.evidence(G["Dt"], G["prof"])


def scored(prof):
    return sorted(n for n, p in prof.items() if p is not None and p["ntrips"] >= S.MIN_TRIPS)


def hist(x, width, nb):
    return np.bincount(np.minimum((np.abs(x) / width).astype(int), nb - 1), minlength=nb)


def empty():
    H = {}
    for name, _, nb in METRICS:
        H[name] = np.zeros((len(GRID), len(CELLS), 2, nb), np.int32)
        H[name + "_base"] = np.zeros((len(APPLY), len(CELLS), 2, nb), np.int32)
        H[name + "_all"] = np.zeros((len(CELLS), 2, nb), np.int32)
    H["trips"] = np.zeros((len(APPLY), len(CELLS), 2), np.int32)        # trips the adjustment applies to at T
    H["trips_all"] = np.zeros((len(CELLS), 2), np.int32)
    return H


def work(ns):
    Dt, prof, Eall = G["Dt"], G["prof"], G["E"]
    H = empty()
    for n in ns:
        tr, pa, p = Dt.trips[n], Dt.pas[n], prof[n]
        lid, T, Om, t = tr["line"], float(tr["T"]), p["Om"], pa["t"]
        c = CELLS.index((lid, tr["status"]))
        sp = 0 if S.tuning_day(tr["day"]) else 1
        R = Dt.reached[lid] & np.isfinite(t)
        R[0] = False
        q = np.flatnonzero(R)
        tq, dq = t[q], Om[q] - Om[0]
        m, tm, s_true = S.truth_positions(Dt, n)
        last = max(tq.max() if len(q) else T, tm.max() if len(tm) else T)
        k = np.arange(0, int((last - T) // 60) + 1)
        tk = T + 60.0 * k
        pend = tk[:, None] < tq[None, :]                     # live: stops not yet reached at each minute
        mi = m.astype(int)                                   # position minutes index into tk
        el = tm - T
        # baseline errors
        b_arrT = T + Om[q] - tq
        b_live = np.broadcast_to(b_arrT, pend.shape)
        b_pos = S.pred_position(Om, Dt.key_s[lid], el, Dt.lengths[lid]) - s_true
        H["arrT_all"][c, sp] += hist(b_arrT, ARR_BIN, ARR_NB)
        H["live_all"][c, sp] += hist(b_live[pend], ARR_BIN, ARR_NB)
        H["pos_all"][c, sp] += hist(b_pos, POS_BIN, POS_NB)
        H["trips_all"][c, sp] += 1
        E = Eall.get(tr["day"])
        ap = {}
        for a, (sc, W) in enumerate(APPLY):
            if E is None:
                ev = np.zeros(len(tk))
            else:
                sel = S.items(E, tr["plate"], S.LINES.index(lid), n, sc)
                age = tk[:, None] - E["e"][sel][None, :]
                ev = (((age >= 0) & (age < W * 60)) * E["p"][sel]).sum(1)
            on = ev >= S.APPLY_MIN
            ap[a] = on
            if on[0]:
                H["trips"][a, c, sp] += 1
                H["arrT_base"][a, c, sp] += hist(b_arrT, ARR_BIN, ARR_NB)
            H["live_base"][a, c, sp] += hist(b_live[pend & on[:, None]], ARR_BIN, ARR_NB)
            H["pos_base"][a, c, sp] += hist(b_pos[on[mi]], POS_BIN, POS_NB)
        if E is None:
            continue
        cache = {}
        for v, V in enumerate(GRID):
            on = ap[A_OF[v]]
            if not on.any():
                continue
            key = (V["scope"], V["W"], V["clip"], V["h"])
            if key not in cache:
                sel = S.items(E, tr["plate"], S.LINES.index(lid), n, V["scope"])
                e, o, pp = E["e"][sel], E["o"][sel], E["p"][sel]
                if V["clip"]:
                    o = np.clip(o, pp / V["clip"], pp * V["clip"])
                age = tk[:, None] - e[None, :]
                w = ((age >= 0) & (age < V["W"] * 60)) * (np.exp2(-age / (V["h"] * 60)) if V["h"] else 1.0)
                cache[key] = (w @ o, w @ pp)
            so, spp = cache[key]
            K = V["K"] * 60
            pc = np.where(spp + K > 0, (so + K) / np.maximum(spp + K, 1e-9), 1.0)
            if on[0]:
                H["arrT"][v, c, sp] += hist(T + Om[0] + pc[0] * dq - tq, ARR_BIN, ARR_NB)
            live = T + Om[0] + pc[:, None] * dq[None, :] - tq[None, :]
            H["live"][v, c, sp] += hist(live[pend & on[:, None]], ARR_BIN, ARR_NB)
            pm = on[mi]
            if pm.any():
                pos = S.pred_position(Om, Dt.key_s[lid], el[pm], Dt.lengths[lid], pc[mi[pm]]) - s_true[pm]
                H["pos"][v, c, sp] += hist(pos, POS_BIN, POS_NB)
    return H


def p90(h, width, q=0.9):
    """Quantile from a histogram of |error|, linear inside the bin."""
    tot = h.sum()
    if tot == 0:
        return np.nan
    cum = np.cumsum(h)
    b = int(np.searchsorted(cum, q * tot))
    below = cum[b - 1] if b else 0
    return width * (b + (q * tot - below) / max(h[b], 1))


def main():
    init()
    ns = scored(G["prof"])
    rng = np.random.default_rng(0)
    order = rng.permutation(ns)
    chunks = [order[i::16].tolist() for i in range(16)]
    H = empty()
    with mp.Pool(8, initializer=init) as pool:
        for h in pool.imap_unordered(work, chunks):
            for kk in H:
                H[kk] += h[kk]
    pickle.dump({"H": H, "GRID": GRID, "APPLY": APPLY, "CELLS": CELLS, "ARR_BIN": ARR_BIN, "POS_BIN": POS_BIN},
                open(os.path.join(S.EXTRACT, "tune.pkl"), "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    print("# tune.py: %d variants over %d scored trips (tuning weeks %d, test weeks %d)" % (
        len(GRID), len(ns), H["trips_all"][:, 0].sum(), H["trips_all"][:, 1].sum()))
    print("written extract/tune.pkl; report.py prints the results")


if __name__ == "__main__":
    main()
