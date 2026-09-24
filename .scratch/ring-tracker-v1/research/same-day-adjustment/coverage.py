#!/usr/bin/env python3
"""Step 7: how often a real ghost bus has enough same-day tracked trips to adjust from.

Usage (after baseline.py; needs numpy):  python3 coverage.py > out/coverage.txt

Real ghost buses: departures with no tracked trip that are not blind (trips.py). Their vehicle is unknown, so every
tracked trip of that service day counts as another vehicle's.
- Applies at T: at least 5 min of undecayed profile time read at the departure time, per scope and window W.
- Applies during the trip: the share of the ghost bus's minutes, from its departure time to its profile's arrival
  offset, at which it applies.
- Trips read: distinct tracked trips behind the adjustment at T, where it applies.
- For comparison, the same share at T for tracked trips scored as ghost buses (tune.py's simulation, all weeks), whose
  own vehicle is left out.
- Clustering: ghost buses per line, the service days they fall on, and how many share a day with another ghost bus
  of the same line.
- Why "all lines" adds little: how many tracked trips have any passage of another line, or of another vehicle on
  their own line, earlier that service day.
- An upper bound for the "vehicle" scope: ghost buses whose line had a vehicle with a tracked trip departing in the
  2 h before, and no tracked trip departing at or after the ghost bus's departure time that service day. Such a
  vehicle may be the ghost bus with a tracker that died, or may have ended its shift.
"""
import collections
import os
import pickle
import warnings

import numpy as np
import sdlib as S

WS = (30, 60, 120, 24 * 60)


def main():
    Dt = S.Data()
    prof = S.profiles(Dt)
    E = S.evidence(Dt, prof)
    ghosts = [d for d in Dt.deps if d["trip"] is None and not d["blind"]]
    by_day_line = collections.defaultdict(list)            # (day, line) -> [(T, plate)] of tracked trips
    last_T = collections.defaultdict(lambda: -1)           # (day, plate) -> latest tracked departure time
    for tr in Dt.trips:
        by_day_line[(tr["day"], tr["line"])].append((tr["T"], tr["plate"]))
        last_T[(tr["day"], tr["plate"])] = max(last_T[(tr["day"], tr["plate"])], tr["T"])
    rec = collections.defaultdict(lambda: collections.defaultdict(list))
    for d in ghosts:
        lid, T, day = d["line"], float(d["T"]), d["day"]
        cell = (lid, d["status"])
        A = Dt.arr[lid]
        m, _ = S.select(A, day, d["status"] == "in", S.minute_of(day, T))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            dur = np.nanmedian(A["off"][m][:, -1]) if m is not None else np.nan
        if not np.isfinite(dur):
            dur = np.nanmedian(A["off"][:, -1])
        tk = T + 60.0 * np.arange(0, int(dur // 60) + 1)
        Ed = E.get(day)
        for sc in ("line", "all"):
            for W in WS:
                V = dict(scope=sc, W=W, h=0, K=0, clip=None)
                if Ed is None:
                    ev, ntr = np.zeros(len(tk)), np.zeros(len(tk))
                else:
                    _, ev, ntr = S.pace(Ed, tk, None, S.LINES.index(lid), -1, V)
                on = ev >= S.APPLY_MIN
                R = rec[(sc, W)]
                R[cell].append((bool(on[0]), float(on.mean()), float(ntr[0]) if on[0] else np.nan))
        cand = any(T - 7200 <= t0 < T and last_T[(day, pl)] < T for t0, pl in by_day_line[(day, lid)])
        rec["cand"][cell].append(cand)
        rec["day"][cell].append(day)

    X = pickle.load(open(os.path.join(S.EXTRACT, "tune.pkl"), "rb"))
    H, APPLY, CELLS = X["H"], X["APPLY"], X["CELLS"]

    print("# coverage.py: where a same-day adjustment could apply to real ghost buses")
    print("real ghost buses (untracked, not blind departures): %d" % len(ghosts))
    cells = [(lid, st) for lid in S.LINES for st in ("in", "out")]

    print("\n## Clustering: ghost buses, the service days they fall on, and the share on a day with another ghost bus")
    print("## of the same line")
    for cell in cells:
        days = rec["day"][cell]
        if not days:
            continue
        c = collections.Counter(days)
        shared = sum(1 for x in days if c[x] > 1)
        print("  %-12s %-3s ghost buses %4d  days %4d  per day p50 %2.0f max %2d  sharing a day %3.0f%%" % (
            S.SHORT[cell[0]], cell[1], len(days), len(c), np.median(list(c.values())), max(c.values()),
            100.0 * shared / len(days)))

    for sc in ("line", "all"):
        print("\n## Scope %s: share of real ghost buses the adjustment applies to at T | share of their minutes it" % sc)
        print("## applies to | median trips read at T where it applies | tracked trips as ghost buses, at T")
        print("  %-12s %-3s %5s | %s" % ("line", "st", "ghost", " | ".join("W %-3s at T  mins  trips  sim" % (
            "day" if W >= 1440 else W) for W in WS)))
        for lid in S.LINES + ["all"]:
            for st in ("in", "out", "all"):
                if lid != "all" and st == "all":
                    continue
                cs = [c for c in cells if (lid == "all" or c[0] == lid) and (st == "all" or c[1] == st)]
                ci = [CELLS.index(c) for c in cs]
                parts, n = [], 0
                for W in WS:
                    rows = [r for c in cs for r in rec[(sc, W)][c]]
                    n = len(rows)
                    if not n:
                        break
                    at = np.mean([r[0] for r in rows])
                    mins = np.mean([r[1] for r in rows])
                    tr = [r[2] for r in rows if r[0]]
                    a = APPLY.index((sc, W))
                    sim = H["trips"][a][ci].sum() / max(1, H["trips_all"][ci].sum())
                    parts.append("  %4.0f%% %4.0f%% %5s %4.0f%%" % (
                        100 * at, 100 * mins, "%.0f" % np.median(tr) if tr else "-", 100 * sim))
                if n:
                    print("  %-12s %-3s %5d | %s" % (S.SHORT.get(lid, lid), st, n, " | ".join(parts)))

    print("\n## Why all lines adds little: share of scored tracked trips with any passage of another line earlier that")
    print("## service day, and with any passage of another vehicle on their own line")
    for lid in S.LINES:
        k, other_line, other_veh = 0, 0, 0
        for n, p in prof.items():
            tr = Dt.trips[n]
            if tr["line"] != lid or p is None or p["ntrips"] < S.MIN_TRIPS:
                continue
            Ed = E.get(tr["day"])
            k += 1
            if Ed is None:
                continue
            before = Ed["e"] <= tr["T"]
            other_line += bool((before & (Ed["line"] != S.LINES.index(lid))).any())
            other_veh += bool((before & (Ed["line"] == S.LINES.index(lid)) & (Ed["plate"] != tr["plate"])).any())
        print("  %-12s trips %5d  another line earlier %5.1f%%  another vehicle on its line earlier %5.1f%%" % (
            S.SHORT[lid], k, 100.0 * other_line / k, 100.0 * other_veh / k))

    print("\n## Upper bound for the vehicle scope: ghost buses whose line had a vehicle with a tracked trip in the 2 h")
    print("## before and none at or after the ghost bus's departure time that service day")
    for lid in S.LINES + ["all"]:
        for st in ("in", "out"):
            cs = [c for c in cells if (lid == "all" or c[0] == lid) and c[1] == st]
            x = [v for c in cs for v in rec["cand"][c]]
            if x:
                print("  %-12s %-3s ghost buses %4d  with such a vehicle %4d (%.0f%%)" % (
                    S.SHORT.get(lid, lid), st, len(x), sum(x), 100.0 * np.mean(x)))


if __name__ == "__main__":
    main()
