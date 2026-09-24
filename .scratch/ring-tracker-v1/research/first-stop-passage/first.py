#!/usr/bin/env python3
"""Step 1: every tracked trip's fixes around its first stop, placed along the route through the stop.

Usage (needs numpy):  python3 first.py > out/first.txt
Writes extract/first.pkl, which waits.py, bracket.py and replay.py read.

Per tracked trip (ticket 11's trips.pkl: rule C starts under ticket 13's strict 150 m rule, matched to departures):
- The dwell run: the vehicle's rows right before its leave-event that are within 150 m of the first stop, walking back
  while rows stay in one listing (no silence over 330 s, the import's split, ticket 08), plus the row just before the
  run (the entry: the last row outside 150 m), if it is in the same listing. Live has these fixes in hand when the
  leave-event commits the start (ticket 13); the import has the same rows.
- Fixes: repeated rows at the identical position merged, timed at the first row (ticket 08).
- Projection "ext": ticket 17's rule (R4(15), heading from the previous fix) on the line's path with its last 1 km in
  front (fslib.Ext), from the dwell run's first fix on, until the first fix after the leave-event over 1.5 km from the
  stop. u is signed: negative before the stop's point, positive after it, non-decreasing. This is the reference
  placement: it sees the road into the stop and the road out of it.
- Crossings on it, linear in time between the two kept fixes around the mark, as every other stop passage (ticket 06):
  the stop's point (u = 0) and the departed mark (u = +40 m, what every other stop's departed passage uses), with the
  fix gap between those two fixes (a passage over 60 s is dropped).
- Simpler ways to get the departed mark, for live, nightly and the import:
  - "circle" (the findings recommend it): the time the vehicle gets 40 m (straight-line) from the stop's point,
    linear in distance between its last fix within 40 m before the leave-event and the next fix;
  - "plain<r>": ticket 17's projection exactly as it runs today, on the line's own path, started at the trip's last
    fix within r m (straight-line) of the stop before the leave-event instead of its last fix within 150 m, for
    r = 15, 20, 30 and 40 (STARTS). For r = 20 (RULE_R), the start fix's time and the time of the fix after the
    crossing are kept too.
- The 20 m projection over the whole trip ("full"): ticket 17's projection from the last fix within 20 m, with every
  stop passage from it (turnlib.passages), against the research passages (research/same-day-adjustment, projected
  from the last fix within 150 m, the first stop's passage = the leave-event).
- The same departed marks with fixes as live identifies them, on rows that carry `fix_ts` (2026-08-03 on): a new fix
  whenever the position changes or its age (poll time - `fix_ts`, live's `ago`) drops, timed at `fix_ts`. "live_ext"
  on the extended path, "live_circle" and "live<r>" from the fixes live has seen before the leave-event's row.
- Waits: runs of fixes each under 5 m from the previous one spanning at least 20 s (turnlib.stationary_clusters,
  ticket 17's dwell rule), inside the dwell run. waits.py keeps those of at least 60 s (fslib.waits).
"""
import collections
import math
import multiprocessing as mp
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fslib as F  # noqa: E402

LISTING_GAP = 330.0
AT_STOP = 40.0
STARTS = (15.0, 20.0, 30.0, 40.0)    # radii tried for the fix the simpler rules start from
RULE_R = 20.0                        # the one checked over the whole trip
FAR = 1500.0
G = {}


def init():
    G["P"] = F.load_plates()
    G["ext"] = {lid: F.Ext(lid) for lid in F.LINES}
    G["path"] = {lid: F.lines()[0][F.NAME[lid]]["path"] for lid in F.LINES}
    G["line"] = {lid: F.lines()[0][F.NAME[lid]] for lid in F.LINES}
    G["pas"] = F.passages()["trips"]


def locate(R, tr):
    """Row index of the trip's first row (the last row within 150 m before the leave-event)."""
    i = int(np.searchsorted(R["ts"], tr["ts"][0], "left"))
    while not (R["ts"][i] == tr["ts"][0] and R["lat"][i] == tr["lat"][0] and R["lng"][i] == tr["lng"][0]):
        i += 1
    assert R["ts"][i + 1] == tr["leave"]
    return i


def plain_cross(P, xs, ys, ts, x=F.R_STOP):
    """Ticket 17's projection on the line's own path; crossing of s = x: (time, fix gap, time of the fix after)."""
    if len(ts) < 2:
        return math.nan, math.nan, math.nan
    M = F.tl.matrices(P, xs, ys)
    R = F.tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")
    T = ts[R.kept]
    t, gap, j = F.crossing(T, R.s_cum[R.kept], x)
    return t, gap, (float(T[j]) if j > 0 else math.nan)


def circle(t, d, before):
    """The time the vehicle gets AT_STOP m (straight-line) from the stop's point: linear in distance between its last
    fix within AT_STOP among `before` (fixes before the leave-event) and the next fix. Returns (time, fix gap, time of
    that last fix, time of the next fix)."""
    at = np.flatnonzero(before & (d <= AT_STOP))
    if not len(at):
        return math.nan, math.nan, math.nan, math.nan
    kb = int(at[-1])
    if kb + 1 >= len(t):
        return math.nan, math.nan, float(t[kb]), math.nan
    g = float(t[kb + 1] - t[kb])
    return float(t[kb] + (AT_STOP - d[kb]) / (d[kb + 1] - d[kb]) * g), g, float(t[kb]), float(t[kb + 1])


def live_fixes(ts, lat, lng, fix):
    """Live's identity test on rows with fix_ts: a new fix when the position changes or the age drops (by over 2 s,
    fix_ts jitters by a few seconds on one fix). Returns (first-row index per fix, fix time)."""
    age = ts - fix
    keep = [0]
    for k in range(1, len(ts)):
        if lat[k] != lat[k - 1] or lng[k] != lng[k - 1] or age[k] < age[k - 1] - 2:
            keep.append(k)
    keep = np.array(keep)
    return keep, fix[keep]


def work(item):
    n, tr = item
    R = G["P"][tr["plate"]]
    e = G["ext"][tr["line"]]
    P = G["path"][tr["line"]]
    sx, sy = F.stop_xy(e.stop)
    i0 = locate(R, tr)
    il = i0 + 1                                     # the leave-event's row
    X, Y = F.to_xy(R["lat"], R["lng"])
    a = i0
    while a - 1 >= 0 and R["ts"][a] - R["ts"][a - 1] <= LISTING_GAP and \
            math.hypot(X[a - 1] - sx, Y[a - 1] - sy) <= F.NEAR:
        a -= 1
    entry = a - 1 >= 0 and R["ts"][a] - R["ts"][a - 1] <= LISTING_GAP
    r0 = a - 1 if entry else a
    rows = np.arange(r0, i0 + len(tr["ts"]))
    ts, lat, lng = R["ts"][rows], R["lat"][rows], R["lng"][rows]
    first, last = F.merge(ts, lat, lng)
    fx, fy = X[rows][first], Y[rows][first]
    d = np.hypot(fx - sx, fy - sy)
    ft = ts[first]
    full = (fx.copy(), fy.copy(), ft.copy(), d.copy())
    far = np.flatnonzero((ft > tr["leave"]) & (d > FAR))
    cut = int(far[0]) + 1 if len(far) else len(first)
    first, last, fx, fy, d, ft = first[:cut], last[:cut], fx[:cut], fy[:cut], d[:cut], ft[:cut]
    flt = ts[last]
    kept, U, Ufix, RR = e.project(fx, fy, ft)
    T, Uk = ft[kept], U[kept]
    out = {"n": n, "line": tr["line"], "stop": e.stop, "day": tr["day"], "T": tr["T"], "leave": tr["leave"],
           "plate": tr["plate"], "entry": bool(entry), "dwell_rows": i0 - a + 1, "dwell_t0": float(R["ts"][a]),
           "src_dwell": collections.Counter(R["src"][a:il]).most_common(1)[0][0]}
    for name, x in (("p0", 0.0), ("p40", F.R_STOP)):
        t, gap, j = F.crossing(T, Uk, x)
        out[name], out[name + "_gap"] = t, gap
        out[name + "_ub"] = (float(Uk[j - 1]), float(Uk[j])) if j > 0 else (math.nan, math.nan)
    li = int(np.searchsorted(ft, tr["leave"]))      # index of the leave-event's fix
    out["u_leave"] = float(U[li]) if li < len(U) else math.nan
    out["u_i0"] = float(U[li - 1]) if li >= 1 else math.nan
    out["d_i0"] = float(d[li - 1]) if li >= 1 else math.nan
    # the last fix within r of the stop before the leave-event, and the simpler departed marks from it
    for r in STARTS:
        at = np.flatnonzero((ft < tr["leave"]) & (d <= r))
        out["plain%d" % r] = out["plain%d_gap" % r] = math.nan
        if len(at):
            kb = int(at[-1])
            out["plain%d" % r], out["plain%d_gap" % r], after = plain_cross(P, fx[kb:], fy[kb:], ft[kb:])
            if r == RULE_R:
                out["rule_start"], out["rule_after"] = float(ft[kb]), after
    # the 20 m projection over the whole trip: ticket 17's projection from the last fix within 20 m of the first
    # stop before the leave-event, and every stop passage from it, against the research passages (projection from
    # the trip's last fix within 150 m, the first stop's passage = the leave-event)
    out["full"] = None
    gx, gy, gt, gd = full
    at = np.flatnonzero((gt < tr["leave"]) & (gd <= RULE_R))
    if len(at):
        kb = int(at[-1])
        xs, ys, tt = gx[kb:], gy[kb:], gt[kb:]
        Rp = F.tl.replay(F.tl.matrices(P, xs, ys), P, xs, ys, tt, "R4", 15.0, D=15.0, variant="B")
        ps, _, _ = F.tl.passages(tt, Rp.kept, Rp.s_cum, G["line"][tr["line"]], P.length)
        old = G["pas"][n]
        tn = np.array([p["t"] if p["status"] == "ok" else np.nan for p in ps])
        if len(tn) == len(old["t"]):
            out["full"] = {"t0": float(tn[0]), "new": tn[1:-1], "old": old["t"][1:-1]}
    out["circle"], out["circle_gap"], out["last_at_stop"], out["circle_after"] = circle(ft, d, ft < tr["leave"])
    # live's fixes, where every row of the dwell run on carries fix_ts: the departed mark on the extended path and by
    # the plain rule from each start radius, with live's fixes and timing
    out["has_fixts"] = False
    fixv = R["fix"][rows][first[0]:last[-1] + 1]
    if np.isfinite(fixv).all():
        out["has_fixts"] = True
        rr = np.arange(first[0], last[-1] + 1)
        keep, t_live = live_fixes(ts[rr], lat[rr], lng[rr], fixv)
        o = np.argsort(t_live, kind="stable")
        keep, t_live = keep[o], t_live[o]
        lx, ly = X[rows][rr][keep], Y[rows][rr][keep]
        lk, lU, _, _ = e.project(lx, ly, t_live)
        t, gap, _ = F.crossing(t_live[lk], lU[lk], F.R_STOP)
        out["live_ext"], out["live_ext_gap"] = t, gap
        ld = np.hypot(lx - sx, ly - sy)
        for r in STARTS:
            at = np.flatnonzero((rr[keep] < il - r0) & (ld <= r))     # fixes first seen before the leave-event's row
            out["live%d" % r] = out["live%d_gap" % r] = math.nan
            if len(at):
                kb = int(at[-1])
                out["live%d" % r], out["live%d_gap" % r], _ = plain_cross(P, lx[kb:], ly[kb:], t_live[kb:])
        out["live_circle"], out["live_circle_gap"], _, _ = circle(t_live, ld, rr[keep] < il - r0)
    # waits inside the dwell run (fixes before the leave-event within 150 m)
    idx = np.flatnonzero((ft < tr["leave"]) & (d <= F.NEAR))
    waits = []
    if len(idx):
        cl = F.tl.stationary_clusters(ft[idx], flt[idx], fx[idx], fy[idx], eps=5.0, min_span=20.0)
        for c0, c1, span, cx, cy in cl:
            k0, k1 = idx[c0], idx[c1]
            uu = Ufix[k0:k1 + 1]
            uu = uu[np.isfinite(uu)]
            su = float(np.median(uu)) if len(uu) else math.nan
            off = e.path.signed_offset(cx, cy, su + e.E) if np.isfinite(su) else math.nan
            waits.append({"t0": float(ft[k0]), "t1": float(flt[k1]), "tlast": float(ft[k1]), "span": span,
                          "d": float(math.hypot(cx - sx, cy - sy)), "u": su, "off": float(off),
                          "x": cx - sx, "y": cy - sy, "nfix": int(k1 - k0 + 1),
                          "next": float(ft[k1 + 1]) if k1 + 1 < len(ft) else math.nan})
    out["waits"] = waits
    out["n_dwell"] = len(idx)
    out["nfix"] = len(ft)
    return out


def main():
    D = F.trips()
    trips = D["trips"]
    res = [None] * len(trips)
    with mp.Pool(6, initializer=init) as pool:
        for r in pool.imap_unordered(work, list(enumerate(trips)), chunksize=16):
            res[r["n"]] = r
    pickle.dump(res, open(os.path.join(F.EXTRACT, "first.pkl"), "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    init()
    print("# first.py: fixes around each tracked trip's first stop")
    print("approach put in front of each line's path (m): %s" % ", ".join(
        "%s %.0f" % (F.SHORT[l], G["ext"][l].E) for l in F.LINES))
    print("\n## Tracked trips; the dwell run (rows within 150 m of the first stop right before the leave-event, one")
    print("## listing): rows and how long before the leave-event it starts; share with the entry row in the listing")
    per = collections.defaultdict(list)
    for r in res:
        per[("from 2026-02-08" if r["day"] >= F.FROM else "Sep 2025-Jan 2026", r["stop"])].append(r)
    for (era, stop), rs in sorted(per.items(), key=lambda kv: (kv[0][0] != "Sep 2025-Jan 2026", F.STOPS.index(kv[0][1]))):
        dr = np.array([r["dwell_rows"] for r in rs])
        print("  %-17s %-12s trips %5d  rows p50 %3.0f p90 %3.0f  starts p50 %4.1f min before  entry row %5.1f%%" % (
            era, stop, len(rs), np.median(dr), np.percentile(dr, 90),
            np.median([(r["leave"] - r["dwell_t0"]) / 60 for r in rs]), 100 * np.mean([r["entry"] for r in rs])))
    print("\nwritten extract/first.pkl")


if __name__ == "__main__":
    main()
