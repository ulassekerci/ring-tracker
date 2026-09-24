#!/usr/bin/env python3
"""Step 3: stretch a tracked trip's remaining profile by its vehicle's own pace, swept over signals, chosen on odd
ISO weeks and judged on even ones.

Usage (needs numpy; about 1 min on 8 cores):  python3 tune.py > out/tune.txt
Writes extract/tune.pkl (the error histograms), which report.py reads.

Every scored trip gets ticket 06's tracked estimates (trlib.py: every minute from the leave-event, anchored at the
latest known stop passage, at every usable stop ahead), once per variant of the pace. trlib's docstring has the
formula. Variants:
- source: this trip so far ("trip"); the vehicle's earlier trips that service day, on any line ("day"); or both
  pooled ("trip+day");
- W, how far back the earlier trips count: 60, 120 min or the whole service day so far (not used by "trip");
- h, the half-life of an item's weight: none, 15, 30 or 60 min;
- K, the shrinkage: 0, 2, 5, 10, 20 or 30 min of profile time;
- clip: none, or each item's time clipped to [p / 3, 3 p];
- prior, what K shrinks towards: 1, or the vehicle's pace on its line over earlier service days (7 or 28 days, all
  times of day or only items within +-60 min of the departure's service time), itself shrunk towards 1 by 30 min;
- and "days" alone: the earlier-days pace with no same-day items.
A variant applies at an issue time when it reads at least 5 min of undecayed profile time from its same-day sources,
or, with an earlier-days prior, when the prior does. Elsewhere the estimate is the baseline's.

Errors go into 5 s histograms (up to 30 min) per variant, line, semester status, split (tuning / test) and horizon
(up to 10 min / beyond, by the baseline's estimate), on the issue times where the variant applies, and for the
baseline on the same issue times. Tuning days are odd ISO weeks, test days even ones (sdlib.tuning_day).
"""
import itertools
import multiprocessing as mp
import os
import pickle

import numpy as np
import trlib as L

WS = (60, 120, 24 * 60)
HS = (0, 15, 30, 60)
KS = (0, 2, 5, 10, 20, 30)
CLIPS = (None, 3)
PRIORS = (None, (7, None), (28, None), (7, 60), (28, 60))
KD = 30 * 60
NB = 360
SAME = [("trip", None)] + [(src, W) for src in ("day", "trip+day") for W in WS]


def build_grid():
    grid = []
    for (src, W), h, K, c, pr in itertools.product(SAME, HS, KS, CLIPS, PRIORS):
        if pr is not None and K == 0:
            continue                          # K = 0 never reads the prior
        grid.append(dict(src=src, W=W, h=h, K=K, clip=c, prior=pr))
    for pr in PRIORS[1:]:
        for c in CLIPS:
            grid.append(dict(src="days", W=None, h=0, K=0, clip=c, prior=pr))
    return grid


GRID = build_grid()
MASKS = sorted({(V["src"], V["W"], V["prior"]) for V in GRID}, key=str)
M_OF = [MASKS.index((V["src"], V["W"], V["prior"])) for V in GRID]
G = {}


def name(V):
    pr = "1" if V["prior"] is None else "%dd%s" % (V["prior"][0], "" if V["prior"][1] is None else " +-60")
    if V["src"] == "days":
        return "earlier days alone, %s, clip %s" % (pr, V["clip"] or "none")
    W = "" if V["W"] is None else " W %s" % ("day" if V["W"] >= 24 * 60 else V["W"])
    return "%s%s h %s K %d clip %s prior %s" % (V["src"], W, V["h"] or "none", V["K"], V["clip"] or "none", pr)


def init():
    G["Dt"], G["prof"], G["E"], G["scored"] = L.load()
    G["ER"] = L.Earlier(G["Dt"], G["E"])


def empty():
    nc = len(L.CELLS)
    return {"adj": np.zeros((len(GRID), nc, 2, 2, NB), np.int32),
            "base_on": np.zeros((len(MASKS), nc, 2, 2, NB), np.int32),
            "base_all": np.zeros((nc, 2, 2, NB), np.int32),
            "trips_on": np.zeros((len(MASKS), nc, 2, 2), np.int32),
            "trips_all": np.zeros((nc, 2, 2), np.int32)}


def hist(x):
    return np.bincount(np.minimum((np.abs(x) / L.ABIN).astype(int), NB - 1), minlength=NB)


def work(ns):
    Dt, prof, E, ER = G["Dt"], G["prof"], G["E"], G["ER"]
    H = empty()
    for n in ns:
        C = L.case(Dt, prof, n)
        if C is None:
            continue
        c, sp = C["cell"], 0 if C["tune"] else 1
        tk, pend, hz = C["tk"], C["pend"], C["hor"]
        tq = C["tq"][None, :]
        berr = C["base"] - tq
        for z in (0, 1):
            sel = pend & (hz == z)
            if sel.any():
                H["base_all"][c, sp, z] += hist(berr[sel])
                H["trips_all"][c, sp, z] += 1
        # same-day sums per (source, W, h, clip), and their undecayed evidence
        di = L.day_items(E, C)
        S = {}
        for h, cl in itertools.product(HS, CLIPS):
            to, tp, te = L.sums(C["trip_items"], tk, None, h, cl)
            S[("trip", None, h, cl)] = (to, tp, te)
            for W in WS:
                do, dp, de = L.sums(di, tk, W, h, cl)
                S[("day", W, h, cl)] = (do, dp, de)
                S[("trip+day", W, h, cl)] = (to + do, tp + dp, te + de)
        minute = L.S.minute_of(C["day"], C["T"])
        PR = {None: (1.0, 0.0)}
        for pr in PRIORS[1:]:
            for cl in CLIPS:
                o, p = ER.get(C["plate"], C["lid"], C["day"], pr[0], minute, pr[1], cl)
                PR[(pr, cl)] = ((o + KD) / (p + KD), p)
        on_of = []
        for m, (src, W, pr) in enumerate(MASKS):
            if src == "days":
                on = np.full(len(tk), PR[(pr, None)][1] >= L.APPLY_MIN)
            else:
                on = S[(src, W, 0, None)][2] >= L.APPLY_MIN
                if pr is not None:
                    on = on | (PR[(pr, None)][1] >= L.APPLY_MIN)
            on_of.append(on)
            if on.any():
                for z in (0, 1):
                    sel = pend & (hz == z) & on[:, None]
                    if sel.any():
                        H["base_on"][m, c, sp, z] += hist(berr[sel])
                        H["trips_on"][m, c, sp, z] += 1
        for v, V in enumerate(GRID):
            on = on_of[M_OF[v]]
            if not on.any():
                continue
            pi = PR[(V["prior"], V["clip"])][0] if V["prior"] is not None else 1.0
            if V["src"] == "days":
                pc = np.full(len(tk), pi)
            else:
                so, sp_, _ = S[(V["src"], V["W"], V["h"], V["clip"])]
                K = V["K"] * 60.0
                den = sp_ + K
                pc = np.where(den > 0, (so + K * pi) / np.maximum(den, 1e-9), pi)
            pc = np.where(on, pc, 1.0)
            err = L.estimate(C, pc) - tq
            for z in (0, 1):
                sel = pend & (hz == z) & on[:, None]
                if sel.any():
                    H["adj"][v, c, sp, z] += hist(err[sel])
    return H


def main():
    init()
    order = np.random.default_rng(0).permutation(G["scored"])
    chunks = [order[i::32].tolist() for i in range(32)]
    H = empty()
    with mp.Pool(8, initializer=init) as pool:
        for h in pool.imap_unordered(work, chunks):
            for k in H:
                H[k] += h[k]
    pickle.dump({"H": H, "GRID": GRID, "MASKS": MASKS, "M_OF": M_OF}, open(os.path.join(L.EXTRACT, "tune.pkl"), "wb"),
                protocol=pickle.HIGHEST_PROTOCOL)
    ta = H["trips_all"]
    print("# tune.py: %d variants, %d apply masks; scored trips with an estimate up to 10 min ahead: tuning weeks %d,"
          " test weeks %d" % (len(GRID), len(MASKS), ta[:, 0, 0].sum(), ta[:, 1, 0].sum()))
    print("written extract/tune.pkl; report.py prints the results")


if __name__ == "__main__":
    main()
