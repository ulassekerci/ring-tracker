#!/usr/bin/env python3
"""Step 4: is there a same-day signal at all, and how much could it buy at best? All service days.

Usage (after baseline.py; needs numpy):  python3 pace_signal.py > out/pace_signal.txt

- A trip's own pace: its time from the leave-event to its last usable passage, over its baseline profile's time
  for the same stretch.
- Same-day pace at its departure time: sdlib.pace with no decay and no shrinkage, from other vehicles' passages
  earlier that service day (same line, or all lines), with at least 5 min of profile time behind it.
- How much of the spread in a trip's own pace the same-day pace explains (R^2 of log pace on log pace).
- Oracles, as upper bounds on any adjustment that stretches the profile: the trip's own true pace, and its own pace
  plus its own leave time. Neither is knowable for a ghost bus.
- How much of the error lies in the trip's own departure lateness, which a pace cannot fix.
- Whether a slow trip means a slow day: correlation of pace and of departure lateness between two trips of the same
  service day, by the gap between their departure times, for other vehicles on the same line, other vehicles on
  other lines, and the same vehicle; and for the same vehicle on other days.
"""
import collections
import numpy as np
import sdlib as S

V0 = {"W": 24 * 60, "h": 0, "K": 0, "scope": "line"}


def main():
    Dt = S.Data()
    prof = S.profiles(Dt)
    E = S.evidence(Dt, prof)
    rows = []
    for n, p in prof.items():
        if p is None or p["ntrips"] < S.MIN_TRIPS:
            continue
        tr, pa = Dt.trips[n], Dt.pas[n]
        lid, Om, t = tr["line"], p["Om"], pa["t"]
        ok = np.flatnonzero(np.isfinite(t))
        if len(ok) < 2 or Om[ok[-1]] - Om[0] < 300:
            continue
        own = (t[ok[-1]] - t[0]) / (Om[ok[-1]] - Om[0])
        R = Dt.reached[lid] & np.isfinite(t)
        R[0] = False
        base = (tr["T"] + Om[R] - t[R]) / 60
        orc = (tr["T"] + S.stretch(Om, own)[R] - t[R]) / 60
        orc2 = (t[0] + (S.stretch(Om, own) - Om[0])[R] - t[R]) / 60
        late = (t[0] - tr["T"] - Om[0]) / 60
        rec = {"line": lid, "st": tr["status"], "own": own, "base": base, "orc": orc, "orc2": orc2, "late": late,
               "day": tr["day"], "T": tr["T"], "plate": tr["plate"]}
        for scope in ("line", "all"):
            pc, ev, ntr = S.pace(E.get(tr["day"]), np.array([float(tr["T"])]), tr["plate"], S.LINES.index(lid), n,
                                 dict(V0, scope=scope))
            rec["sig_" + scope] = (pc[0], ev[0], ntr[0])
        rows.append(rec)
    print("# pace_signal.py: same-day pace against a trip's own pace (all service days)")
    print("trips with a profile from >= 8 past trips and >= 5 min of usable profile time: %d" % len(rows))

    print("\n## Own pace (true time / baseline profile time, leave -> last usable passage)")
    print("  %-12s %-3s %6s %6s %6s %6s %6s" % ("line", "st", "trips", "p10", "p50", "p90", "sd(log)"))
    for lid in S.LINES:
        for st in ("in", "out"):
            x = np.array([r["own"] for r in rows if r["line"] == lid and r["st"] == st])
            if len(x) < 10:
                continue
            print("  %-12s %-3s %6d %6.2f %6.2f %6.2f %6.3f" % (S.SHORT[lid], st, len(x), *np.percentile(x, [10, 50, 90]),
                                                            np.log(x).std()))

    print("\n## How much of a trip's own pace today's earlier trips explain (at its departure time; whole day so far;")
    print("## other vehicles; at least 5 min of profile time read)")
    print("  %-12s %-3s %-5s %6s %9s %7s %7s" % ("line", "st", "scope", "trips", "coverage", "corr", "R^2"))
    for scope in ("line", "all"):
        for lid in S.LINES + ["all"]:
            for st in ("in", "out"):
                sel = [r for r in rows if (lid == "all" or r["line"] == lid) and r["st"] == st]
                has = [r for r in sel if r["sig_" + scope][1] >= S.APPLY_MIN]
                if len(has) < 10:
                    continue
                a = np.log([r["own"] for r in has])
                b = np.log([r["sig_" + scope][0] for r in has])
                c = float(np.corrcoef(a, b)[0, 1])
                print("  %-12s %-3s %-5s %6d %8.0f%% %7.2f %7.2f" % (S.SHORT.get(lid, lid), st, scope, len(sel),
                                                                     100 * len(has) / len(sel), c, c * c))

    print("\n## Upper bounds: arrival p90 (min) at every stop reached, as a ghost bus from the departure time")
    print("  baseline | stretched by the trip's own true pace | own pace and own leave time")
    print("  %-12s %-3s %6s %8s %8s %6s %8s %6s" % ("line", "st", "trips", "base", "own pace", "cut", "+leave", "cut"))
    for lid in S.LINES + ["all"]:
        for st in ("in", "out"):
            sel = [r for r in rows if (lid == "all" or r["line"] == lid) and r["st"] == st]
            if len(sel) < S.MIN_CELL:
                continue
            b = S.pct(np.abs(np.concatenate([r["base"] for r in sel])))
            o = S.pct(np.abs(np.concatenate([r["orc"] for r in sel])))
            o2 = S.pct(np.abs(np.concatenate([r["orc2"] for r in sel])))
            print("  %-12s %-3s %6d %8.2f %8.2f %5.0f%% %8.2f %5.0f%%" % (S.SHORT.get(lid, lid), st, len(sel), b, o,
                                                                         100 * (1 - o / b), o2, 100 * (1 - o2 / b)))

    print("\n## Departure lateness against the profile's (min): the part of the error no pace can fix")
    for lid in S.LINES:
        x = np.array([r["late"] for r in rows if r["line"] == lid])
        print("  %-12s p10 %5.1f  p50 %5.1f  p90 %5.1f  |x| p90 %4.1f" % (S.SHORT[lid], *np.percentile(x, [10, 50, 90]),
                                                                     np.percentile(np.abs(x), 90)))

    print("\n## Is a slow day slow all day? Correlation between two trips of the same service day, by the gap between")
    print("## their departure times: of log own pace, and of departure lateness. Cells: pace corr / lateness corr (pairs),")
    print("## shown from 20 pairs.")
    g = collections.defaultdict(list)
    for r in rows:
        g[r["day"]].append(r)
    pairs = collections.defaultdict(list)
    for xs in g.values():
        for i in range(len(xs)):
            for j in range(i + 1, len(xs)):
                a, b = xs[i], xs[j]
                gap = abs(a["T"] - b["T"]) / 60
                band = "<=30" if gap <= 30 else "30-60" if gap <= 60 else "60-120" if gap <= 120 else \
                    "120-240" if gap <= 240 else ">240"
                if a["plate"] == b["plate"]:
                    kind = "same vehicle"
                elif a["line"] == b["line"]:
                    kind = "same line, other vehicle"
                else:
                    kind = "other line, other vehicle"
                x = (np.log(a["own"]), np.log(b["own"]), a["late"], b["late"])
                pairs[(kind, "all", band)].append(x)
                if a["line"] == b["line"]:
                    pairs[(kind, a["line"], band)].append(x)
    for kind in ("same line, other vehicle", "other line, other vehicle", "same vehicle"):
        print("  %s" % kind)
        for lid in S.LINES + ["all"]:
            cells = []
            for band in ("<=30", "30-60", "60-120", "120-240", ">240"):
                pr = pairs.get((kind, lid, band), [])
                if len(pr) >= 20:
                    a = np.array(pr)
                    cells.append("%s: %5.2f / %5.2f (%d)" % (band, np.corrcoef(a[:, 0], a[:, 1])[0, 1],
                                                              np.corrcoef(a[:, 2], a[:, 3])[0, 1], len(pr)))
            if cells:
                print("    %-12s %s" % (S.SHORT.get(lid, lid), "   ".join(cells)))

    print("\n## Is it the day or the vehicle? Correlation of log own pace between trips of the same vehicle on the same")
    print("## line on different service days, 1-7 days apart, departing within 60 min of the same time of day")
    g = collections.defaultdict(list)
    for r in rows:
        g[(r["plate"], r["line"])].append(r)
    pr = collections.defaultdict(list)
    for xs in g.values():
        xs.sort(key=lambda r: (r["day"], r["T"]))
        for i in range(len(xs)):
            for j in range(i + 1, len(xs)):
                a, b = xs[i], xs[j]
                dd = (b["day"] - a["day"]).days
                if dd > 7:
                    break
                if dd < 1 or abs(S.minute_of(a["day"], a["T"]) - S.minute_of(b["day"], b["T"])) > 60:
                    continue
                pr[a["line"]].append((np.log(a["own"]), np.log(b["own"])))
                pr["all"].append((np.log(a["own"]), np.log(b["own"])))
    for lid in S.LINES + ["all"]:
        if len(pr[lid]) >= 20:
            a = np.array(pr[lid])
            print("  %-12s %5.2f (%d pairs)" % (S.SHORT.get(lid, lid), np.corrcoef(a[:, 0], a[:, 1])[0, 1], len(a)))

if __name__ == "__main__":
    main()
