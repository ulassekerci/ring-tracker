#!/usr/bin/env python3
"""Step 4: does the first stop's passage change the pace and the tracked-bus arrival p90 at the next stops?

Usage (after first.py; needs numpy; about 5 min on 4 cores):  python3 replay.py > out/replay.txt

Four definitions of the first stop's passage; every other stop passage is the research's (passages.pkl):
- leave-event: the first fix over 150 m from the first stop (tickets 11, 20 and 21 measured this way); its
  along-route position is the median position at the leave-event (as sdlib.Data puts it);
- departed mark: the time the bus gets 40 m (straight-line) from the first stop's point, linear in distance between
  its last fix within 40 m before the leave-event and the next fix (first.py's "circle"); dropped when those fixes
  are over 60 s apart (ticket 06), as at every other stop; its along-route position is taken as 40 m;
- stop's point: the time the bus crosses the stop's point itself (first.py's "p0", the extended path), dropped over
  60 s; at the stop's point, s = 0;
- none: no passage at the first stop. The profile starts at the departure time at the stop (offset 0, s = 0), no
  pace item starts at the first stop, and an estimate with no known passage is counted from the departure time.

Everything else is fixed, as recommended by tickets 20 and 21:
- profile: +-30 min, 8 trips, then widen, last 182 days (ptlib.build), rebuilt under each definition;
- pace: ticket 20's (this trip so far and the vehicle's earlier trips that service day, h 30, K 10, clip 3, shrunk
  towards its pace on the 7 days before), rebuilt under each definition, since its items are consecutive passages;
- anchor: the latest fix (ticket 21's answer), t_f + pace * (O[stop] - O(s_f)), with O(s) the profile interpolated
  along the route between passage positions. The latest stop passage (tickets 06 and 20) is shown too.
- issue times: every minute on the departure's grid from the leave-event (the live start, ticket 13), under all four.
  The latest known passage is the last one in the line's order already known (the research took a binary search,
  which assumes they are known in order; Lacivert's leave-event often comes after isBank's reached passage).

Scored on ticket 06's scored trips, at every usable reached stop ahead, with the horizon (up to 10 min ahead or
beyond) from ticket 06's unpaced estimate under the leave-event, so every definition is scored on the same estimates
in each band. Choose on odd ISO weeks, judge on even ones: the tuning weeks' pooled numbers come first. Ghost-bus
arrival and position are printed as a check: a ghost bus is counted from its departure time, so only the profile's
first key can move them.
"""
import collections
import copy
import math
import multiprocessing as mp
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fslib as F  # noqa: E402
sys.path.insert(0, os.path.join(HERE, "..", "profile-tuning"))
import ptlib as P  # noqa: E402  (brings ../own-vehicle-pace/trlib.py, judge.py and ../same-day-adjustment/sdlib.py)

P.S.EXTRACT = P.L.EXTRACT = P.EXTRACT = F.EXTRACT
L, S = P.L, P.S
RULE = dict(W=30, MIN=8, fb="widen", days=182)      # ticket 21's profile
DEFS = ["leave-event", "departed mark", "stop's point", "none"]
SHORT_DEF = {"leave-event": "leave", "departed mark": "dep40", "stop's point": "point", "none": "none"}
FROM = F.FROM
BANDS = [(0, 2), (2, 5), (5, 10), (10, 1e9)]
G = {}


def first_time(r, name):
    t, g = r[name], r[name + "_gap"]
    return t if (np.isfinite(t) and g <= F.GAP_MAX) else math.nan


def variant(base, fs, v):
    """A copy of the research data with the first stop's passage replaced."""
    Dt = copy.copy(base)
    Dt.pas = [dict(pa, t=pa["t"].copy()) for pa in base.pas]
    Dt.trips = [dict(tr) for tr in base.trips]
    Dt.key_s = {lid: s.copy() for lid, s in base.key_s.items()}
    for n, (tr, pa) in enumerate(zip(Dt.trips, Dt.pas)):
        if v == "departed mark":
            pa["t"][0] = first_time(fs[n], "circle")
        elif v == "stop's point":
            pa["t"][0] = first_time(fs[n], "p0")
        elif v == "none":
            pa["t"][0] = math.nan
        tr["off"] = pa["t"] - tr["T"]
    for lid in Dt.key_s:
        if v == "departed mark":
            Dt.key_s[lid][0] = F.R_STOP
        elif v in ("stop's point", "none"):
            Dt.key_s[lid][0] = 0.0
    Dt.arr = {lid: dict(A, off=np.vstack([Dt.trips[n]["off"] for n in A["idx"]])) for lid, A in base.arr.items()}
    return Dt


def profiles(Dt, v):
    prof = P.build(Dt, RULE)
    if v == "none":                     # the profile starts at the departure time, at the stop
        for p in prof.values():
            if p is not None:
                p["Om"] = p["Om"].copy()
                p["Om"][0] = min(0.0, p["Om"][1])
    return prof


def case(Dt, prof, n):
    """trlib.case with issue times from the leave-event whatever the first passage is, the latest known passage
    taken as the last one in the line's order already known, and the departure time (offset 0) as the anchor while
    no passage is known."""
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
    if fin[0]:
        kt[0] = t[0]            # known by the leave-event: the fix after it is at or before the leave-event's fix
    leave = float(tr["leave"])
    k0 = int(math.ceil((leave - T) / 60.0))
    k1 = int(math.ceil((t[q].max() - T) / 60.0))
    tk = T + 60.0 * np.arange(k0, k1)
    tk = tk[tk >= leave]
    if not len(tk):
        return None
    cand = np.flatnonzero(fin[:-1])
    ta, Oa = np.full(len(tk), T), np.zeros(len(tk))
    if len(cand):
        known = kt[cand][None, :] <= tk[:, None]
        has = known.any(1)
        last = known.shape[1] - 1 - np.argmax(known[:, ::-1], axis=1)
        a = cand[last]
        ta = np.where(has, t[a], T)
        Oa = np.where(has, Om[a], 0.0)
    jf = np.clip(np.searchsorted(ft, tk, "right") - 1, 0, len(ft) - 1)
    tf, sf = ft[jf], fs[jf]
    Of = np.interp(sf, ks, Om)
    pend = tk[:, None] < t[q][None, :]
    ok = np.flatnonzero(fin)
    ia, ib = ok[:-1], ok[1:]
    pp = Om[ib] - Om[ia]
    keep = pp > 0
    it = {"e": kt[ib][keep], "o": (t[ib] - t[ia])[keep], "p": pp[keep], "a": ia[keep]}
    return {"n": n, "lid": lid, "st": tr["status"], "day": tr["day"], "plate": tr["plate"], "T": T,
            "cell": L.CELLS.index((lid, tr["status"])), "tune": S.tuning_day(tr["day"]),
            "tk": tk, "q": q, "tq": t[q], "Oq": Om[q], "ta": ta, "Oa": Oa, "tf": tf, "Of": Of,
            "pend": pend, "trip_items": it, "leave": leave}


def ghost(Dt, prof, n):
    """ptlib.ghost, with the profile's time axis kept non-decreasing from the departure time: a first key the bus
    typically reaches before the departure time (the stop's point) has a negative offset, and the position is read
    at the stop until then."""
    tr, pa, p = Dt.trips[n], Dt.pas[n], prof[n]
    lid, Om = tr["line"], p["Om"]
    R = Dt.reached[lid] & np.isfinite(pa["t"])
    R[0] = False
    arr = (tr["T"] + Om[R] - pa["t"][R]) / 60.0
    m, tm, s_true = S.truth_positions(Dt, n)
    s_pred = S.pred_position(np.maximum(Om, 0.0), Dt.key_s[lid], tm - tr["T"], Dt.lengths[lid])
    return arr, np.abs(s_pred - s_true)


def init():
    G["base"], G["ref"], G["scored"] = P.reference()
    G["fs"] = pickle.load(open(os.path.join(F.EXTRACT, "first.pkl"), "rb"))


def run(v):
    base, ref, scored, fs = G["base"], G["ref"], G["scored"], G["fs"]
    Dt = variant(base, fs, v)
    prof = profiles(Dt, v)
    E, ER = P.evidence(Dt, prof)
    T = collections.defaultdict(list)
    Q = collections.defaultdict(list)          # per trip
    for n in scored:
        tr = Dt.trips[n]
        C = case(Dt, prof, n)
        Cr = L.case(base, ref, n)
        if C is None:
            assert Cr is None
            continue
        pend = C["pend"]
        assert pend.shape == Cr["pend"].shape
        k = int(pend.sum())
        pc, on = P.J.pace(P.PACE, C, E, ER)
        ef = L.estimate(C, pc, "fix")
        ep = L.estimate(C, pc, "passage")
        e0 = L.estimate(C, None, "fix")
        tq = C["tq"][None, :]
        cell = L.CELLS.index((tr["line"], tr["status"]))
        T["cell"].append(np.full(k, cell))
        T["test"].append(np.full(k, not S.tuning_day(tr["day"])))
        T["feb"].append(np.full(k, tr["day"] >= FROM))
        T["day"].append(np.full(k, tr["day"].toordinal()))
        T["n"].append(np.full(k, n))
        T["hz"].append(Cr["hor"][pend])
        since = np.broadcast_to(((C["tk"] - C["leave"]) / 60.0)[:, None], pend.shape)
        T["since"].append(since[pend])
        ahead = np.cumsum(pend, axis=1)                 # 1 = the next stop ahead
        T["ahead"].append(ahead[pend])
        T["fix"].append(np.abs(ef - tq)[pend] / 60.0)
        T["pas"].append(np.abs(ep - tq)[pend] / 60.0)
        T["fix0"].append(np.abs(e0 - tq)[pend] / 60.0)
        T["pace"].append(np.broadcast_to(pc[:, None], pend.shape)[pend])
        # per trip: the first own-trip pace item and the pace at the first issue time
        it = C["trip_items"]
        Q["n"].append(n)
        Q["line"].append(tr["line"])
        Q["test"].append(not S.tuning_day(tr["day"]))
        Q["feb"].append(tr["day"] >= FROM)
        Q["item0"].append(it["o"][0] / it["p"][0] if len(it["o"]) and it["a"][0] == 0 else np.nan)
        Q["pace0"].append(pc[0])
        Q["on0"].append(bool(on[0]))
    # ghost bus: counted from the departure time; errors at every usable reached stop and each minute's position
    Gh = collections.defaultdict(list)
    for n in scored:
        tr = Dt.trips[n]
        arr, pos = ghost(Dt, prof, n)
        for key, x in (("a", np.abs(arr)), ("p", pos)):
            Gh[key].append(x)
            Gh[key + "_test"].append(np.full(len(x), not S.tuning_day(tr["day"])))
            Gh[key + "_feb"].append(np.full(len(x), tr["day"] >= FROM))
            Gh[key + "_line"].append(np.full(len(x), P.LINES.index(tr["line"])))
    out = {k: np.concatenate(x) for k, x in T.items()}
    out.update({"trip_" + k: np.array(x) for k, x in Q.items()})
    out.update({"ghost_" + k: np.concatenate(x) for k, x in Gh.items()})
    out["Om0"] = {lid: float(np.median([prof[n]["Om"][0] for n in Dt.arr[lid]["idx"] if prof.get(n) is not None]))
                  for lid in Dt.arr}
    out["neg0"] = float(np.mean([p["Om"][0] < 0 for n, p in prof.items() if p is not None and n in set(scored)]))
    out["Om1"] = {lid: float(np.median([prof[n]["Om"][1] for n in Dt.arr[lid]["idx"] if prof.get(n) is not None]))
                  for lid in Dt.arr}
    out["key_s"] = {lid: Dt.key_s[lid][:3].tolist() for lid in Dt.key_s}
    out["have0"] = {lid: float(np.mean([np.isfinite(Dt.pas[n]["t"][0]) for n in Dt.arr[lid]["idx"]]))
                    for lid in Dt.arr}
    order = {lid: float(np.mean([Dt.pas[n]["t"][0] > Dt.pas[n]["t"][1] for n in Dt.arr[lid]["idx"]
                                 if np.isfinite(Dt.pas[n]["t"][:2]).all()])) for lid in Dt.arr}
    out["order"] = order
    return v, out


def cellmask(cells, lid, st):
    lids = np.array([c[0] for c in L.CELLS])[cells]
    sts = np.array([c[1] for c in L.CELLS])[cells]
    m = np.ones(len(cells), bool)
    if lid != "all":
        m &= lids == lid
    if st != "all":
        m &= sts == st
    return m


def boot(x, y, d, rng, draws=1000):
    """90% interval of p90(y) / p90(x) - 1, resampling service days."""
    by = collections.defaultdict(list)
    for i, u in enumerate(d):
        by[u].append(i)
    by = {u: np.array(ix) for u, ix in by.items()}
    uniq = np.array(sorted(by))
    bs = []
    for _ in range(draws):
        ix = np.concatenate([by[u] for u in rng.choice(uniq, len(uniq))])
        bs.append(np.percentile(y[ix], 90) / np.percentile(x[ix], 90) - 1)
    return np.percentile(bs, [5, 95])


def main():
    P.reference()                                   # writes the profile cache once, before the workers read it
    with mp.Pool(4, initializer=init) as pool:
        res = dict(pool.map(run, DEFS))
    base = res["leave-event"]
    for v in DEFS[1:]:
        assert len(res[v]["fix"]) == len(base["fix"])
    rng = np.random.default_rng(1)
    rng_t = np.random.default_rng(2)                # tuning weeks: its own stream, so test weeks draw as before
    print("# replay.py: tracked arrival p90 (min) under four definitions of the first stop's passage")
    print("profile: %s; pace: ticket 20's; issue times every minute from the leave-event" % P.rule_name(RULE))
    print("\n## The first key per line: along-route position (m) and share of trips with a usable first passage;")
    print("## median profile offset (s after the departure time) of the first key and of the next one; share of")
    print("## trips whose first passage comes after the next passage (both usable)")
    for lid in P.LINES:
        print("  %-12s %s" % (P.SHORT[lid], "  ".join(
            "%s s %4.0f have %5.1f%% O %+5.0f / %+5.0f after next %4.1f%%" % (
                SHORT_DEF[v], res[v]["key_s"][lid][0], 100 * res[v]["have0"][lid], res[v]["Om0"][lid],
                res[v]["Om1"][lid], 100 * res[v]["order"][lid]) for v in DEFS)))
    print("  scored trips whose profile puts the first key before the departure time: %s" % ", ".join(
        "%s %.1f%%" % (SHORT_DEF[v], 100 * res[v]["neg0"]) for v in DEFS))
    print("\n# ================ tuning (odd) weeks, where the definition is chosen")
    print("## Pooled, latest fix with the pace: p90 and change against the leave-event (90% interval, resampling")
    print("## tuning-week service days); cells (line and status with 30+ trips, per horizon) worse by over 3%")
    for scope, fm in (("trips from 2026-02-08", True), ("all trips", False)):
        sel = ~base["test"] & (base["feb"] if fm else True)
        print("  %s:" % scope)
        for z in (0, 1):
            m = sel & (base["hz"] == z)
            x = base["fix"][m]
            parts = []
            for v in DEFS[1:]:
                y = res[v]["fix"][m]
                lo, hi = boot(x, y, base["day"][m], rng_t)
                worse = []
                for lid, st in P.cell_rows():
                    if lid == "all" or st == "all":
                        continue
                    mc = m & cellmask(base["cell"], lid, st)
                    if len(np.unique(base["n"][mc])) >= 30 and \
                            P.pct(res[v]["fix"][mc]) > 1.03 * P.pct(base["fix"][mc]):
                        worse.append("%s %s %+.0f%%" % (P.SHORT[lid], st, 100 * (
                            P.pct(res[v]["fix"][mc]) / P.pct(base["fix"][mc]) - 1)))
                parts.append("%s %4.2f (%+5.1f%%, %+5.1f to %+5.1f; %d worse%s)" % (
                    SHORT_DEF[v], P.pct(y), 100 * (P.pct(y) / P.pct(x) - 1), 100 * lo, 100 * hi, len(worse),
                    (": " + ", ".join(worse)) if worse and v != "stop's point" else ""))
            print("    %-9s leave %4.2f | %s" % (L.HNAME[z], P.pct(x), " | ".join(parts)))
    for scope, fm in (("trips from 2026-02-08", True), ("all trips", False)):
        sel0 = base["test"] & (base["feb"] if fm else True)
        print("\n# ================ %s, test (even) weeks" % scope)
        print("\n## Counting from the latest fix (ticket 21), with the pace: p90 under the leave-event, then each")
        print("## definition's change; <= 10 min ahead | > 10 min ahead | trips")
        print("  %-12s %-3s | %-44s | %-44s | trips" % ("line", "st", "<= 10 min: leave, dep40 / point / none",
                                                          "> 10 min: leave, dep40 / point / none"))
        for lid, st in P.cell_rows():
            m = cellmask(base["cell"], lid, st) & sel0
            cols = []
            for z in (0, 1):
                mz = m & (base["hz"] == z)
                if mz.sum() < 10:
                    cols.append("%-44s" % "-")
                    continue
                b = P.pct(base["fix"][mz])
                ch = " / ".join("%+4.0f%%" % (100 * (P.pct(res[v]["fix"][mz]) / b - 1)) for v in DEFS[1:])
                cols.append("%4.2f, %-37s" % (b, ch))
            print("  %-12s %-3s | %s | %s | %d" % (P.SHORT.get(lid, lid), st, cols[0], cols[1],
                                                    len(np.unique(base["n"][m]))))
        print("\n## Pooled, p90 and change against the leave-event (90% interval, resampling test-week service days)")
        for an, key in (("latest fix, with the pace", "fix"), ("latest stop passage, with the pace", "pas"),
                        ("latest fix, no pace", "fix0")):
            print("  %s:" % an)
            for z in (0, 1):
                m = sel0 & (base["hz"] == z)
                x = base[key][m]
                parts = []
                for v in DEFS[1:]:
                    y = res[v][key][m]
                    lo, hi = boot(x, y, base["day"][m], rng)
                    parts.append("%s %4.2f (%+5.1f%%, %+5.1f to %+5.1f)" % (
                        SHORT_DEF[v], P.pct(y), 100 * (P.pct(y) / P.pct(x) - 1), 100 * lo, 100 * hi))
                print("    %-9s leave %4.2f | %s" % (L.HNAME[z], P.pct(x), " | ".join(parts)))
        print("\n## By minutes since the leave-event (latest fix, with the pace, both horizons): p90 per definition")
        for a, b in BANDS:
            m = sel0 & (base["since"] >= a) & (base["since"] < b)
            print("  %-10s n %6d | %s" % ("%g-%s min" % (a, "" if b > 1e8 else "%g" % b), m.sum(), " | ".join(
                "%s %4.2f" % (SHORT_DEF[v], P.pct(res[v]["fix"][m])) for v in DEFS)))
        print("\n## By stops ahead (1 = the next usable stop; latest fix, with the pace, both horizons)")
        for a, b in ((1, 2), (2, 4), (4, 1000)):
            m = sel0 & (base["ahead"] >= a) & (base["ahead"] < b)
            print("  %-10s n %6d | %s" % ("%d%s" % (a, "" if b == a + 1 else ("-%d" % (b - 1) if b < 1000 else "+")),
                                           m.sum(), " | ".join("%s %4.2f" % (SHORT_DEF[v], P.pct(res[v]["fix"][m]))
                                                                for v in DEFS)))
        print("\n## By line, the first 5 min after the leave-event (latest fix, with the pace, both horizons)")
        for lid in P.LINES:
            m = sel0 & cellmask(base["cell"], lid, "all") & (base["since"] < 5)
            print("  %-12s n %6d | %s" % (P.SHORT[lid], m.sum(), " | ".join(
                "%s %4.2f" % (SHORT_DEF[v], P.pct(res[v]["fix"][m])) for v in DEFS)))
        print("\n## The pace: the first item of the trip's own (o / p, first passage to the next), and the pace at the")
        print("## first issue time; p10 / p50 / p90 over trips; share of trips whose pace applies at the first issue")
        for v in DEFS:
            R = res[v]
            m = R["trip_test"] & (R["trip_feb"] if fm else True)
            i0 = R["trip_item0"][m]
            f = np.isfinite(i0)
            print("  %-13s first item on %5.1f%% of trips, o/p %s | pace at first issue %s, applies %5.1f%%" % (
                v, 100 * f.mean(), np.percentile(i0[f], [10, 50, 90]).round(2) if f.any() else "-",
                np.percentile(R["trip_pace0"][m], [10, 50, 90]).round(3), 100 * R["trip_on0"][m].mean()))
            if v == "leave-event":
                for lid in P.LINES:
                    ml = m & (R["trip_line"] == lid)
                    x = R["trip_item0"][ml]
                    x = x[np.isfinite(x)]
                    print("      %-12s o/p p10/50/90 %s" % (P.SHORT[lid], np.percentile(x, [10, 50, 90]).round(2)
                                                            if len(x) else "-"))
            elif v == "departed mark":
                for lid in P.LINES:
                    ml = m & (R["trip_line"] == lid)
                    x = R["trip_item0"][ml]
                    x = x[np.isfinite(x)]
                    print("      %-12s o/p p10/50/90 %s" % (P.SHORT[lid], np.percentile(x, [10, 50, 90]).round(2)
                                                            if len(x) else "-"))
        print("\n## Ghost bus (check): arrival p90 (min) at every usable reached stop, position p90 (m) each minute")
        for lid in ["all"] + P.LINES:
            cols = []
            for key in ("a", "p"):
                R0 = base
                m = R0["ghost_" + key + "_test"] & (R0["ghost_" + key + "_feb"] if fm else True)
                if lid != "all":
                    m &= R0["ghost_" + key + "_line"] == P.LINES.index(lid)
                cols.append(" / ".join(("%4.2f" if key == "a" else "%5.0f") % P.pct(res[v]["ghost_" + key][m])
                                       for v in DEFS))
            print("  %-12s arrival %s | position %s" % (P.SHORT.get(lid, lid), cols[0], cols[1]))
        print("  (leave / dep40 / point / none)")


if __name__ == "__main__":
    main()
