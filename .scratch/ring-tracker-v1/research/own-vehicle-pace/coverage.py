#!/usr/bin/env python3
"""Step 6: where the own pace applies. How often a tracked bus has earlier trips by its own vehicle that service day.

Usage (needs numpy and the extract, see tracked_baseline.py):  python3 coverage.py > out/coverage.txt

Per line and semester status, over the scored tracked trips (all weeks):
- earlier trips: tracked trips by the same vehicle that service day, on any line, whose leave-event came before this
  trip's leave-event; the share of trips with at least one, and the median count among those;
- at the leave-event: the share with at least 5 min of profile time read from the vehicle's earlier trips that service
  day (whole day, and ended within the last 120 min), which is when that part of the pace applies;
- among trips with earlier trips: the share with at least one on another line ("any on other"), and the mean share of
  the earlier profile minutes that came from another line ("min. other");
- the share with at least 5 min of the vehicle's own profile time on this line over the 7 days before, within +-60 min
  of the same service time (the earlier-days prior of the chosen pace);
- over all estimates: the share where "this trip so far" has 5 min read, and where the chosen pace applies at all.
Also: vehicle-days, and how many drove more than one line.
"""
import collections

import numpy as np
import trlib as L


def main():
    Dt, prof, E, scored = L.load()
    ER = L.Earlier(Dt, E)
    by_plate_day = collections.defaultdict(list)
    for tr in Dt.trips:
        by_plate_day[(tr["plate"], tr["day"])].append(tr)

    rows = collections.defaultdict(lambda: collections.defaultdict(list))
    for n in scored:
        C = L.case(Dt, prof, n)
        if C is None:
            continue
        tr = Dt.trips[n]
        R = rows[(C["lid"], C["st"])]
        earlier = [o for o in by_plate_day[(tr["plate"], tr["day"])] if o["n"] != n and o["leave"] < tr["leave"]]
        R["n_earlier"].append(len(earlier))
        R["earlier_lines"].append(len({o["line"] for o in earlier} - {tr["line"]}) > 0)
        t0 = C["tk"][:1]
        di = L.day_items(E, C)
        _, _, whole = L.sums(di, t0)
        _, _, w120 = L.sums(di, t0, 120)
        R["day_whole"].append(whole[0] >= L.APPLY_MIN)
        R["day_120"].append(w120[0] >= L.APPLY_MIN)
        R["day_minutes"].append(whole[0] / 60.0)
        # which part of the earlier minutes came from other lines
        Ed = E.get(C["day"])
        if Ed is not None and whole[0] > 0:
            sel = (Ed["plate"] == C["plate"]) & (Ed["n"] != n) & (Ed["e"] <= t0[0])
            other = sel & (Ed["line"] != L.LINES.index(C["lid"]))
            R["other_share"].append(Ed["p"][other].sum() / Ed["p"][sel].sum())
        minute = L.S.minute_of(C["day"], C["T"])
        _, p7 = ER.get(C["plate"], C["lid"], C["day"], 7, minute, 60)
        R["prior"].append(p7 >= L.APPLY_MIN)
        # per estimate: "this trip so far" read, and the chosen pace applies (trip, earlier trips or earlier days)
        k = np.broadcast_to(np.arange(len(C["tk"]))[:, None], C["pend"].shape)[C["pend"]]
        _, _, c_trip = L.sums(C["trip_items"], C["tk"])
        _, _, c_day = L.sums(di, C["tk"])
        R["est_trip"].append((c_trip >= L.APPLY_MIN)[k])
        R["est_any"].append(((c_trip + c_day) >= L.APPLY_MIN)[k] | (p7 >= L.APPLY_MIN))
        R["est_day"].append((c_day >= L.APPLY_MIN)[k])

    print("# coverage.py: where the vehicle's own pace can apply (scored tracked trips, all weeks)")
    print("\n## At the leave-event, per line and semester status")
    print("  %-12s %-3s %6s | %8s %6s %6s %6s | %8s %8s %6s | %6s" % (
        "line", "st", "trips", ">=1 earl", "median", "any on", "min.", "day >=5m", "120m>=5m", "minutes", "7d+-60"))
    print("  %-12s %-3s %6s | %8s %6s %6s %6s | %8s %8s %6s | %6s" % (
        "", "", "", "trip", "count", "other", "other", "", "", "median", ">=5m"))
    keys = [(lid, st) for lid in L.LINES for st in ("in", "out")] + [("all", "in"), ("all", "out"), ("all", "all")]
    for lid, st in keys:
        rs = [rows[k] for k in rows if (lid == "all" or k[0] == lid) and (st == "all" or k[1] == st)]
        if not rs:
            continue
        g = {f: np.concatenate([np.asarray(r[f], float) for r in rs])
             for f in ("n_earlier", "earlier_lines", "day_whole", "day_120", "day_minutes", "prior")}
        ne = g["n_earlier"]
        has = ne > 0
        osh = np.concatenate([np.asarray(r["other_share"], float) for r in rs])
        print("  %-12s %-3s %6d | %7.0f%% %6.0f %5.0f%% %5.0f%% | %7.0f%% %7.0f%% %6.0f | %5.0f%%" % (
            L.SHORT.get(lid, lid), st, len(ne), 100 * has.mean(), np.median(ne[has]) if has.any() else 0,
            100 * g["earlier_lines"][has].mean() if has.any() else 0, 100 * osh.mean() if len(osh) else 0,
            100 * g["day_whole"].mean(),
            100 * g["day_120"].mean(), np.median(g["day_minutes"][has]) if has.any() else 0, 100 * g["prior"].mean()))

    print("\n## Over all estimates, per line and semester status: share where each part has at least 5 min to read")
    print("  %-12s %-3s %10s | %11s %13s %9s" % ("line", "st", "estimates", "this trip", "earlier trips", "any part"))
    for lid, st in keys:
        rs = [rows[k] for k in rows if (lid == "all" or k[0] == lid) and (st == "all" or k[1] == st)]
        if not rs:
            continue
        et = np.concatenate([np.concatenate(r["est_trip"]) for r in rs])
        ed = np.concatenate([np.concatenate(r["est_day"]) for r in rs])
        ea = np.concatenate([np.concatenate(r["est_any"]) for r in rs])
        print("  %-12s %-3s %10d | %10.0f%% %12.0f%% %8.1f%%" % (L.SHORT.get(lid, lid), st, len(et), 100 * et.mean(),
                                                               100 * ed.mean(), 100 * ea.mean()))

    print("\n## Vehicle-days (all tracked trips)")
    lines_of = collections.defaultdict(set)
    count = collections.Counter()
    for tr in Dt.trips:
        lines_of[(tr["plate"], tr["day"])].add(tr["line"])
        count[(tr["plate"], tr["day"])] += 1
    nd = len(lines_of)
    multi = sum(len(v) > 1 for v in lines_of.values())
    c = np.array(list(count.values()))
    print("  %d vehicle-days, %d vehicles; %d (%.0f%%) drove more than one line; tracked trips per vehicle-day: "
          "median %.0f, p90 %.0f" % (nd, len({k[0] for k in lines_of}), multi, 100.0 * multi / nd, np.median(c),
                                     np.percentile(c, 90)))


if __name__ == "__main__":
    main()
