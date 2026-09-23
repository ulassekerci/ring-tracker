#!/usr/bin/env python3
"""Step 4: the p10-p90 range. How often does the true arrival fall inside it, for ghost buses and for tracked buses
with ticket 20's pace, and how wide is it?

Usage (needs numpy; about 2 min on 3 cores):  python3 range.py > out/range.txt

Nothing computes the range yet: sdlib.profiles and trlib keep only the median. Ticket 06 says "the median is the
estimate and p10-p90 is the range". Read literally, from the same past trips as the median:
- Ghost bus (counted from the departure time T): T + p10 .. T + p90 of the pool's offsets (passage - departure time)
  at that stop, filled and made non-decreasing like the median. Its position range: where the p90 and the p10 curves
  put the bus at that minute (a stretch of route).
- Tracked bus (counted from its latest known passage a, at t_a): the p10, p50 and p90 over the pool's trips of the
  time from a to the stop, off[q] - off[a] ("segment"; a pool trip counts if it has both passages; with fewer than 5,
  the curve rule below answers). Or, cheaper, the p10 and p90 curves read forward like the median, Q[q] - Q[a]
  ("curves"; min / max with the median's, so the range holds the median).
  - lo width = p50 - p10, hi width = p90 - p50 of that time.

How the range follows the pace (est = the paced estimate, t_a + pace * (O[q] - O[a]), never before now):
- as is: t_a + p10 .. t_a + p90, the pace ignored (the estimate can fall outside);
- shift: est - lo .. est + hi, moved with the median;
- stretch: est - pace * lo .. est + pace * hi;
- calibrated: stretch with one factor per tail and horizon, est - f_lo * pace * lo .. est + f_hi * pace * hi, with f
  chosen on tuning weeks (odd ISO weeks) so each tail misses 10% there;
- calibrated per cell: the same with factors per line, status, horizon and tail, where the cell has at least 30
  tuning-week trips in that horizon (else the pooled factors);
- from errors: est + r10 * left .. est + r90 * left, left = est - now (at least 1 min), with r10 / r90 the tuning-week
  p10 / p90 of (true - est) / left per horizon; it needs no pool, only the replay.
- fix anchor, cal. per cell: the per-cell calibrated range around the paced estimate counted from the latest fix
  (anchor.py), with its own tuning-week factors and horizon.
Every rule keeps the range from starting before now and from ending before the estimate.
Ghost buses get the literal range and the two calibrated ones, fitted the same way (the median has no pace). The
ghost position range is also shown with the pooled calibration: the curves O - f_lo (O - Q10) and O + f_hi (Q90 - O),
each key taking its horizon's factors, made non-decreasing.

Profiles: the recommended rule (+-30 min, 8 trips, then widen, last 182 days), in full; choose.py's tuning-week
choice (the same over the last 42 days) and ticket 06 as written, pooled over lines only, for comparison.
Horizon: tracked, how far ahead the paced estimate is at the issue minute (as the map would split it); ghost, the
stop's profile time from the departure (issued at the departure time, as the ghost-bus bar is). Coverage target: about
80%, 10% below and 10% above.
"""
import collections
import multiprocessing as mp
import warnings

import numpy as np
import ptlib as P

S = P.S
RULES = {"182 days": dict(W=30, MIN=8, fb="widen", days=182), "42 days": dict(W=30, MIN=8, fb="widen", days=42),
         "ticket 06": P.REF}
FULL = "182 days"
TRK = ("as is", "shift", "stretch", "calibrated", "cal. per cell", "from errors")
TRK_CELL = ("stretch", "calibrated", "cal. per cell", "fix, cal. per cell", "from errors")
GHO = ("literal", "calibrated", "cal. per cell")
MIN_SEG = 5
G = {}


def anchors(Dt, n, tk):
    """The key index of the latest known passage at each issue time (trlib.case's a)."""
    pa = Dt.pas[n]
    t, ft = pa["t"], pa["fix_t"]
    fin = np.isfinite(t)
    kt = np.full(len(t), np.nan)
    j = np.clip(np.searchsorted(ft, t[fin], "left"), 0, len(ft) - 1)
    kt[fin] = np.maximum(ft[j], t[fin])
    kt[0] = t[0]
    cand = np.flatnonzero(fin[:-1])
    return cand[np.clip(np.searchsorted(kt[cand], tk, "right") - 1, 0, len(cand) - 1)]


def tail_factors(dev_lo, w_lo, dev_hi, w_hi):
    """The factors that leave 10% of rows beyond each tail."""
    return (np.percentile(dev_lo[w_lo > 0] / w_lo[w_lo > 0], 90), np.percentile(dev_hi[w_hi > 0] / w_hi[w_hi > 0], 90))


def fit_factors(tune, z, cell, n, dev_lo, w_lo, dev_hi, w_hi):
    """Pooled factors per horizon, and per cell and horizon where the cell has 30 tuning-week trips there."""
    fit = {}
    for zz in (0, 1):
        m = tune & (z == zz)
        fit[zz] = tail_factors(dev_lo[m], w_lo[m], dev_hi[m], w_hi[m])
        for c in range(len(P.CELLS)):
            mc = m & (cell == c)
            if len(np.unique(n[mc])) >= 30:
                fit[c, zz] = tail_factors(dev_lo[mc], w_lo[mc], dev_hi[mc], w_hi[mc])
    return fit


def apply_factors(fit, z, cell, per_cell):
    f_lo = np.where(z == 0, fit[0][0], fit[1][0])
    f_hi = np.where(z == 0, fit[0][1], fit[1][1])
    if per_cell:
        for k, (a, b) in fit.items():
            if isinstance(k, tuple):
                m = (cell == k[0]) & (z == k[1])
                f_lo[m], f_hi[m] = a, b
    return f_lo, f_hi


def ghost_fit(H):
    z = (H["med"] > P.L.HOR).astype(int)
    return fit_factors(H["tune"], z, H["cell"], H["n"], H["med"] - H["true"], H["med"] - H["lo"],
                       H["true"] - H["med"], H["hi"] - H["med"])


def init():
    G["Dt"], _, G["scored"] = P.reference()


def run(name):
    Dt, scored = G["Dt"], G["scored"]
    prof = P.build(Dt, RULES[name], quant=True, pools=True)
    E, ER = P.evidence(Dt, prof)
    T = collections.defaultdict(list)
    H = collections.defaultdict(list)
    for n in scored:
        tr, pa, p = Dt.trips[n], Dt.pas[n], prof[n]
        lid = tr["line"]
        cell = P.CELLS.index((lid, tr["status"]))
        tune = S.tuning_day(tr["day"])
        # ghost bus: arrival range at reached stops, issued at the departure time
        R = Dt.reached[lid] & np.isfinite(pa["t"])
        R[0] = False
        Om, Q10, Q90 = p["Om"], p["Q10"], p["Q90"]
        k = int(R.sum())
        H["cell"].append(np.full(k, cell)); H["tune"].append(np.full(k, tune)); H["n"].append(np.full(k, n))
        H["true"].append(pa["t"][R] - tr["T"]); H["med"].append(Om[R])
        H["lo"].append(np.minimum(Q10[R], Om[R])); H["hi"].append(np.maximum(Q90[R], Om[R]))
        # tracked bus with the pace
        C = P.L.case(Dt, prof, n)
        if C is None:
            continue
        pend = C["pend"]
        tk, q = C["tk"], C["q"]
        a = anchors(Dt, n, tk)
        assert np.array_equal(pa["t"][a], C["ta"])
        pc, _ = P.J.pace(P.PACE, C, E, ER)
        pcv = np.broadcast_to(np.asarray(pc, float), tk.shape)[:, None] * np.ones((1, len(q)))
        est = P.L.estimate(C, pc)
        estf = P.L.estimate(C, pc, "fix")
        # segment quantiles over the pool, per distinct anchor
        X = Dt.arr[lid]["off"][p["rows"]]
        ua, inv = np.unique(a, return_inverse=True)
        D = X[:, None, q] - X[:, ua][:, :, None]                     # pool x anchors x stops
        cnt = np.isfinite(D).sum(axis=0)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            Qs = np.nanpercentile(D, [10, 50, 90], axis=0)          # 3 x anchors x stops
        Qs = Qs[:, inv, :]
        cnt = cnt[inv, :]
        d50 = Om[q][None, :] - Om[a][:, None]
        c10 = np.minimum(Q10[q][None, :] - Q10[a][:, None], d50)
        c90 = np.maximum(Q90[q][None, :] - Q90[a][:, None], d50)
        few = cnt < MIN_SEG
        s10 = np.where(few, c10, Qs[0])
        s50 = np.where(few, d50, Qs[1])
        s90 = np.where(few, c90, Qs[2])
        kk = int(pend.sum())
        ta = C["ta"][:, None] * np.ones((1, len(q)))
        tkk = tk[:, None] * np.ones((1, len(q)))
        T["cell"].append(np.full(kk, cell)); T["tune"].append(np.full(kk, tune)); T["n"].append(np.full(kk, n))
        T["true"].append((C["tq"][None, :] - tkk)[pend])                  # all times from the issue time
        T["est"].append((est - tkk)[pend]); T["pace"].append(pcv[pend]); T["estf"].append((estf - tkk)[pend])
        T["ta"].append((ta - tkk)[pend])
        T["seg"].append(np.stack([s10[pend], s50[pend], s90[pend]], 1))
        T["crv"].append(np.stack([c10[pend], d50[pend], c90[pend]], 1))
        T["few"].append(few[pend])
    H = {k: np.concatenate(v) for k, v in H.items()}
    # ghost position range, literal and with the pooled tuning-week calibration
    gfit = ghost_fit(H)
    for n in scored:
        tr, p = Dt.trips[n], prof[n]
        lid = tr["line"]
        Om, Q10, Q90 = p["Om"], p["Q10"], p["Q90"]
        zk = (Om > P.L.HOR).astype(int)
        f_lo, f_hi = apply_factors(gfit, zk, np.zeros(len(Om), int), False)
        C10 = np.maximum.accumulate(Om - f_lo * np.maximum(Om - Q10, 0))
        C90 = np.maximum.accumulate(Om + f_hi * np.maximum(Q90 - Om, 0))
        m, tm, s_true = S.truth_positions(Dt, n)
        ks, L = Dt.key_s[lid], Dt.lengths[lid]
        el = tm - tr["T"]
        H.setdefault("P", collections.defaultdict(list))
        PP = H["P"]
        PP["cell"].append(np.full(len(tm), P.CELLS.index((lid, tr["status"]))))
        PP["tune"].append(np.full(len(tm), S.tuning_day(tr["day"])))
        for key, (lo_c, hi_c) in (("literal", (Q90, Q10)), ("calibrated", (C90, C10))):
            s_slow = S.pred_position(lo_c, ks, el, L)
            s_fast = S.pred_position(hi_c, ks, el, L)
            PP[key + " in"].append((s_true >= s_slow - 1) & (s_true <= s_fast + 1))
            PP[key + " width"].append(s_fast - s_slow)
    H["P"] = {k: np.concatenate(v) for k, v in H["P"].items()}
    return name, {k: np.concatenate(v) for k, v in T.items()}, H


def tracked_ranges(T, src, center="est"):
    """lo and hi (s from the issue time) of every tracked range rule, with the tuning-week factors."""
    est, pace, ta, true = T[center], T["pace"], T["ta"], T["true"]
    q10, q50, q90 = T[src][:, 0], T[src][:, 1], T[src][:, 2]
    wlo, whi = np.maximum(q50 - q10, 0), np.maximum(q90 - q50, 0)
    z = (est > P.L.HOR).astype(int)
    left = np.maximum(est, 60.0)
    fit = fit_factors(T["tune"], z, T["cell"], T["n"], est - true, pace * wlo, true - est, pace * whi)
    f_lo, f_hi = apply_factors(fit, z, T["cell"], False)
    g_lo, g_hi = apply_factors(fit, z, T["cell"], True)
    err = {}
    for zz in (0, 1):
        m = T["tune"] & (z == zz)
        r = (true - est)[m] / left[m]
        err[zz] = (np.percentile(r, 10), np.percentile(r, 90))
    r10 = np.where(z == 0, err[0][0], err[1][0])
    r90 = np.where(z == 0, err[0][1], err[1][1])
    out = {"as is": (ta + q10, ta + q90),
           "shift": (est - wlo, est + whi),
           "stretch": (est - pace * wlo, est + pace * whi),
           "calibrated": (est - f_lo * pace * wlo, est + f_hi * pace * whi),
           "cal. per cell": (est - g_lo * pace * wlo, est + g_hi * pace * whi),
           "from errors": (est + r10 * left, est + r90 * left)}
    return {k: (np.maximum(lo, 0.0), np.maximum(hi, est)) for k, (lo, hi) in out.items()}, z, fit, err


def ghost_ranges(H):
    med, lo, hi = H["med"], H["lo"], H["hi"]
    z = (med > P.L.HOR).astype(int)
    fit = ghost_fit(H)
    f_lo, f_hi = apply_factors(fit, z, H["cell"], False)
    g_lo, g_hi = apply_factors(fit, z, H["cell"], True)
    return {"literal": (lo, hi), "calibrated": (med - f_lo * (med - lo), med + f_hi * (hi - med)),
            "cal. per cell": (med - g_lo * (med - lo), med + g_hi * (hi - med))}, z, fit


def cellmask(cells, lid, st):
    lids = np.array([c[0] for c in P.CELLS])[cells]
    sts = np.array([c[1] for c in P.CELLS])[cells]
    m = np.ones(len(cells), bool)
    if lid != "all":
        m &= lids == lid
    if st != "all":
        m &= sts == st
    return m


def cov(true, lo, hi, m):
    if not m.any():
        return "     -    "
    inside = (true[m] >= lo[m]) & (true[m] <= hi[m])
    return "%3.0f%% %4.1f" % (100 * inside.mean(), np.median(hi[m] - lo[m]) / 60.0)


def tails(true, lo, hi, m):
    return "%3.0f%% in, %3.0f%% below, %3.0f%% above, width median %4.1f / p90 %4.1f min" % (
        100 * ((true[m] >= lo[m]) & (true[m] <= hi[m])).mean(), 100 * (true[m] < lo[m]).mean(),
        100 * (true[m] > hi[m]).mean(), np.median(hi[m] - lo[m]) / 60.0, np.percentile(hi[m] - lo[m], 90) / 60.0)


def fmt_fit(fit):
    s = "<=10 min %.2f / %.2f, >10 min %.2f / %.2f" % (*fit[0], *fit[1])
    per = ["%s %s %s %.2f / %.2f" % (P.SHORT[P.CELLS[k[0]][0]], P.CELLS[k[0]][1], "<=10" if k[1] == 0 else ">10", *v)
           for k, v in sorted((k, v) for k, v in fit.items() if isinstance(k, tuple))]
    return s + "\n      per cell: " + "; ".join(per)


def main():
    with mp.Pool(3, initializer=init) as pool:
        res = dict((name, (T, H)) for name, T, H in pool.map(run, list(RULES)))
    print("# range.py: coverage of the p10-p90 range (share of true arrivals inside it; target 80%) and its width.")
    print("# Profiles: %s." % "; ".join("%s = %s" % (k, P.rule_name(v)) for k, v in RULES.items()))
    for name in RULES:
        T, H = res[name]
        tr_seg, zt, fit_s, err_s = tracked_ranges(T, "seg")
        tr_fix, zf, _, _ = tracked_ranges(T, "seg", "estf")
        tr_crv, _, fit_c, _ = tracked_ranges(T, "crv")
        gh, zg, gfit = ghost_ranges(H)
        PP = H["P"]
        print("\n# ================ profile: %s (%s)" % (name, P.rule_name(RULES[name])))
        print("tracked segment quantiles from fewer than %d pool trips (curves answer): %.1f%% of estimates" % (
            MIN_SEG, 100 * T["few"].mean()))
        print("tuning-week factors f_lo / f_hi (on pace * width):")
        print("  tracked, segment: " + fmt_fit(fit_s))
        print("  tracked, curves: " + fmt_fit(fit_c).split("\n")[0])
        print("  ghost: " + fmt_fit(gfit))
        print("  tracked, from errors r10 / r90: <=10 min %+.2f / %+.2f, >10 min %+.2f / %+.2f" % (
            *err_s[0], *err_s[1]))
        for split in ("test", "all"):
            sel_t = ~T["tune"] if split == "test" else np.ones(len(T["tune"]), bool)
            sel_g = ~H["tune"] if split == "test" else np.ones(len(H["tune"]), bool)
            sel_p = ~PP["tune"] if split == "test" else np.ones(len(PP["tune"]), bool)
            title = "Test (even)" if split == "test" else "All"
            print("\n## %s weeks, pooled over lines: inside, below, above, width" % title)
            for z in (0, 1):
                for src, rr in (("segment", tr_seg), ("curves", tr_crv)):
                    for k in TRK:
                        if src == "curves" and k in ("cal. per cell", "from errors"):
                            continue
                        lo, hi = rr[k]
                        print("  tracked %-9s %-8s %-13s %s" % (P.L.HNAME[z], src, k,
                                                                tails(T["true"], lo, hi, sel_t & (zt == z))))
                lo, hi = tr_fix["cal. per cell"]
                print("  tracked %-9s %-8s %-13s %s" % (P.L.HNAME[z], "fix", "cal. per cell",
                                                        tails(T["true"], lo, hi, sel_t & (zf == z))))
                for k in GHO:
                    lo, hi = gh[k]
                    print("  ghost   %-9s %-8s %-13s %s" % (P.L.HNAME[z], "pool", k,
                                                            tails(H["true"], lo, hi, sel_g & (zg == z))))
            for k in ("literal", "calibrated"):
                w = PP[k + " width"][sel_p]
                print("  ghost position range, %-10s %3.0f%% in, width median %4.0f m / p90 %4.0f m" % (
                    k, 100 * PP[k + " in"][sel_p].mean(), np.median(w), np.percentile(w, 90)))
            if name != FULL:
                continue
            print("\n## %s weeks, per line and status: coverage and median width (min) up to 10 min | beyond. "
                  "Tracked: segment quantiles; ghost arrival; then the ghost position range (m); trips" % title)
            head = "  %-12s %-3s |" % ("line", "st")
            for k in TRK_CELL:
                head += " %-21s |" % ("trk " + k)
            for k in GHO:
                head += " %-21s |" % ("ghost " + k)
            print(head + " position lit. | cal.     | trips")
            for lid, st in P.cell_rows():
                mt = cellmask(T["cell"], lid, st) & sel_t
                mg = cellmask(H["cell"], lid, st) & sel_g
                mp_ = cellmask(PP["cell"], lid, st) & sel_p
                line = "  %-12s %-3s |" % (P.SHORT.get(lid, lid), st)
                for k in TRK_CELL:
                    lo, hi = tr_fix["cal. per cell"] if k.startswith("fix") else tr_seg[k]
                    zz = zf if k.startswith("fix") else zt
                    line += " %s %s |" % (cov(T["true"], lo, hi, mt & (zz == 0)), cov(T["true"], lo, hi, mt & (zz == 1)))
                for k in GHO:
                    lo, hi = gh[k]
                    line += " %s %s |" % (cov(H["true"], lo, hi, mg & (zg == 0)), cov(H["true"], lo, hi, mg & (zg == 1)))
                for k in ("literal", "calibrated"):
                    line += " %3.0f%% %4.0f |" % (100 * PP[k + " in"][mp_].mean(), np.median(PP[k + " width"][mp_]))
                print(line + " %d" % len(np.unique(H["n"][mg])))


if __name__ == "__main__":
    main()
