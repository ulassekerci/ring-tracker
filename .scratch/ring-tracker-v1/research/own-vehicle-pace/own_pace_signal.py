#!/usr/bin/env python3
"""Step 2: does the vehicle's own pace say anything about the rest of a tracked trip, and how much could it buy at
best? All weeks.

Usage (needs numpy):  python3 own_pace_signal.py > out/own_pace_signal.txt

Remaining pace at an issue time: the trip's true time from its anchor (latest known stop passage) to its last usable
stop ahead, over the profile's time for the same stretch. Signals, each as (sum o) / (sum p) over its items, taken only
with at least 5 min of profile time behind it:
- this trip so far: its own consecutive passages known at the issue time;
- the vehicle's earlier trips that service day, any line, whole day so far;
- the vehicle's earlier service days: its items on the same line over the 7 or 28 days before, all times of day or
  only within +-60 min of the issue time's service time.
Two checkpoints per trip: the leave-event (the first issue time), where the trip itself has nothing yet, and the
first issue time at which half the profile time to the last stop has passed.

Upper bound: estimates stretched by the true remaining pace at every issue time (an oracle no predictor has). It is
the most any single pace multiplier could do on the anchor ticket 06 uses.
"""
import collections

import numpy as np
import trlib as L


def ratio(o, p):
    return o / p if p >= L.APPLY_MIN else np.nan


def main():
    Dt, prof, E, scored = L.load()
    ER = L.Earlier(Dt, E)
    rows = []
    orc = collections.defaultdict(lambda: {"b": [], "o": []})
    for n in scored:
        C = L.case(Dt, prof, n)
        if C is None:
            continue
        tk, pend = C["tk"], C["pend"]
        # remaining pace per issue time: to the last pending stop
        lastq = len(C["tq"]) - 1
        rem_o = C["tq"][lastq] - C["ta"]
        rem_p = C["Oq"][lastq] - C["Oa"]
        rho = np.where(rem_p > 60, rem_o / np.maximum(rem_p, 1), np.nan)
        # oracle
        b = (L.estimate(C) - C["tq"][None, :])[pend] / 60.0
        o = (L.estimate(C, np.where(np.isfinite(rho), rho, 1.0)) - C["tq"][None, :])[pend] / 60.0
        h = C["hor"][pend]
        for hz in (0, 1):
            for key in ((C["lid"], C["st"], hz), ("all", C["st"], hz), ("all", "all", hz)):
                orc[key]["b"].append(b[h == hz])
                orc[key]["o"].append(o[h == hz])
        # checkpoints
        tot = C["Oq"][lastq] - C["Oq"][0] if lastq else 0
        el = C["Oa"] - C["Oa"][0]
        mid = np.flatnonzero(el >= 0.5 * (C["Oq"][lastq] - C["Oa"][0]))
        so, sp, _ = L.sums(C["trip_items"], tk)
        do, dp, _ = L.sums(L.day_items(E, C), tk)
        minute = L.S.minute_of(C["day"], tk[0])
        pri = {}
        for D in (7, 28):
            for tod in (None, 60):
                pri[(D, tod)] = ratio(*ER.get(C["plate"], C["lid"], C["day"], D, minute, tod))
        for name, i in (("leave", 0), ("half", mid[0] if len(mid) else None)):
            if i is None or not np.isfinite(rho[i]) or rem_p[i] < L.APPLY_MIN:
                continue
            rows.append({"cp": name, "lid": C["lid"], "st": C["st"], "rho": rho[i],
                         "trip": ratio(so[i], sp[i]), "day": ratio(do[i], dp[i]),
                         **{"days%d%s" % (D, "" if tod is None else "t"): v for (D, tod), v in pri.items()}})

    print("# own_pace_signal.py: the vehicle's own pace against the rest of a tracked trip (all weeks)")
    print("checkpoints with at least 5 min of profile time still ahead: leave %d, half %d" % (
        sum(r["cp"] == "leave" for r in rows), sum(r["cp"] == "half" for r in rows)))
    sigs = [("trip", "this trip so far"), ("day", "earlier trips today"), ("days7", "earlier 7 days"),
            ("days28", "earlier 28 days"), ("days7t", "earlier 7 days, +-60 min"), ("days28t", "earlier 28 days, +-60 min")]
    for cp in ("leave", "half"):
        print("\n## Checkpoint: %s. Per signal: share of checkpoints it covers (at least 5 min of profile time), and the"
              % ("the leave-event" if cp == "leave" else "half the profile time to the last stop gone"))
        print("## correlation of its log pace with the log remaining pace where it covers. sd = sd of log remaining pace.")
        print("  %-12s %-3s %5s %5s | %s" % ("line", "st", "n", "sd", " | ".join("%-19s" % s[1][:19] for s in sigs
                                                                              if not (cp == "leave" and s[0] == "trip"))))
        for lid in L.LINES + ["all"]:
            for st in ("in", "out"):
                sel = [r for r in rows if r["cp"] == cp and (lid == "all" or r["lid"] == lid) and r["st"] == st]
                if len(sel) < 20:
                    continue
                y = np.log([r["rho"] for r in sel])
                cells = []
                for key, _ in sigs:
                    if cp == "leave" and key == "trip":
                        continue
                    x = np.array([r[key] for r in sel])
                    m = np.isfinite(x)
                    if m.sum() < 20:
                        cells.append("%3.0f%%  %13s" % (100 * m.mean(), "-"))
                        continue
                    c = np.corrcoef(np.log(x[m]), y[m])[0, 1]
                    cells.append("%3.0f%%  corr %5.2f   " % (100 * m.mean(), c))
                print("  %-12s %-3s %5d %5.3f | %s" % (L.SHORT.get(lid, lid), st, len(sel), y.std(), " | ".join(cells)))
        # partial: does the earlier-days signal add to today's, where both exist?
        print("  Where both cover: correlation with the remaining pace of today's signal alone, and of the best linear mix")
        print("  of today's and the earlier 7 days' (in-sample, an upper bound for any mix)")
        for lid in L.LINES + ["all"]:
            sel = [r for r in rows if r["cp"] == cp and (lid == "all" or r["lid"] == lid)]
            today = "trip" if cp == "half" else "day"
            m = [r for r in sel if np.isfinite(r[today]) and np.isfinite(r["days7"])]
            if len(m) < 30:
                continue
            y = np.log([r["rho"] for r in m])
            a = np.log([r[today] for r in m])
            b = np.log([r["days7"] for r in m])
            X = np.column_stack([np.ones(len(m)), a, b])
            fit = X @ np.linalg.lstsq(X, y, rcond=None)[0]
            print("    %-12s %5d  %s alone %5.2f   with earlier days %5.2f" % (
                L.SHORT.get(lid, lid), len(m), today, np.corrcoef(a, y)[0, 1], np.corrcoef(fit, y)[0, 1]))

    print("\n## Upper bound: arrival p90 (min) with every estimate stretched by the trip's true remaining pace")
    print("  %-12s %-3s %-9s %9s %7s %7s %6s" % ("line", "st", "horizon", "estimates", "base", "oracle", "cut"))
    for lid in L.LINES + ["all"]:
        for st in ("in", "out", "all"):
            if lid != "all" and st == "all":
                continue
            for hz in (0, 1):
                O = orc.get((lid, st, hz))
                if not O:
                    continue
                b = np.abs(np.concatenate(O["b"]))
                o = np.abs(np.concatenate(O["o"]))
                if len(b) < 1000:
                    continue
                pb, po = L.pct(b), L.pct(o)
                print("  %-12s %-3s %-9s %9d %7.2f %7.2f %5.0f%%" % (L.SHORT.get(lid, lid), st, L.HNAME[hz], len(b),
                                                                     pb, po, 100 * (1 - po / pb)))


if __name__ == "__main__":
    main()
