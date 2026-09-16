#!/usr/bin/env python3
"""Step 2: replay the expected-vehicle rule on spring 2026 and Summer School 2026 and report how often it gets
ghost buses wrong. Needs extract/state.pkl from build.py.

Usage: python3 report.py > out/report.txt   (also writes out/errors.txt, one line per wrong call)

Sections:
 0. Scope and inputs: departures, uncovered, medians used for return estimates.
 1. Baseline answer: false and missed ghost buses per semester status.
 2. Split by line.
 3. Split by kind of expected vehicle.
 4. Causes.
 5. What a rider sees, minute by minute after the departure time.
 6. Trade-offs: garage wait, listing offset window, softer state.
 7. Other readings of the rule.
 8. Facts for tickets 13 and 14.
 9. The rider view and causes under C1, the combination of rule changes that did best.
"""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import causes  # noqa: E402
import rule  # noqa: E402
from common import LINE_ORDER, LINE_SHORT, WINDOW, hm, local, median, service_minute, stop_dist  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
PER = [("spring", "spring (in semester)"), ("summer", "Summer School (out of semester)")]


def q(xs, p):
    xs = sorted(xs)
    if not xs:
        return float("nan")
    return xs[min(len(xs) - 1, int(p * len(xs)))]


def fmt_min(xs):
    if not xs:
        return "-"
    return "p50 %.1f, p90 %.1f, max %.1f" % (q(xs, 0.5), q(xs, 0.9), max(xs))


def covered(R, pred=None):
    return [r for r in R if r["outcome"] != "uncovered" and (pred is None or pred(r))]


def stats(rs):
    n = len(rs)
    o = collections.Counter(r["outcome"] for r in rs)
    fg = [r for r in rs if r["outcome"] == "false_ghost"]
    mg = [r for r in rs if r["outcome"] == "missed_ghost"]
    ghosts = o["ghost_ok"] + o["missed_ghost"]
    shown = o["false_ghost"] + o["ghost_ok"] + o["missed_ghost"]
    return {
        "n": n, "tracked": o["tracked_ok"] + o["false_ghost"], "ghost": ghosts,
        "false": len(fg), "missed": len(mg), "shown": shown,
        "false_min": [r["wrong_s"] / 60 for r in fg],
        "false_conf_min": [max(0, r["wrong_confirm_s"]) / 60 for r in fg],
        "missed_min": [r["delay_s"] / 60 for r in mg],
        "missed_garage": sum(1 for r in mg if r["call"] < r["D"]["T"] + WINDOW[r["D"]["line"]][1] * 60),
        "ok_ghost_delay": [r["delay_s"] / 60 for r in rs if r["outcome"] == "ghost_ok"],
    }


def pc(a, b):
    return "%.1f%%" % (100 * a / b) if b else "-"


def rider_view(S, R):
    print("  At T + k min + 30 s, over covered departures not started yet and inside their window:")
    print("  ghost = shown as a ghost bus (wrong if a vehicle starts it later); expected = shown as waiting / due back")
    print("  (wrong if it turns out a ghost bus).")
    for key, name in PER:
        rs = covered(R, lambda r: rule.period_of(r["D"]) == key)
        print("  == %s" % name)
        print("    %3s %7s %7s %7s | %9s %7s %7s" % ("k", "ghost", "wrong", "wrong%", "expected", "wrong", "wrong%"))
        for k in (0, 1, 2, 3, 4, 5, 7, 10, 12, 15, 19):
            g = gw = e = ew = 0
            for r in rs:
                D = r["D"]
                hi = WINDOW[D["line"]][1]
                if k >= hi:
                    continue
                t = D["T"] + k * 60 + 30
                s = D["start"]
                if s and s["ts"] <= t:
                    continue
                if t >= r["shown"]:
                    g += 1
                    gw += bool(s)
                elif r["exp"]:
                    e += 1
                    ew += not s
            print("    %3d %7d %7d %7s | %9d %7d %7s" % (k, g, gw, pc(gw, g), e, ew, pc(ew, e)))
        # time-weighted over the whole ghost-bus display: a ghost bus stays on the map until its trip's median duration
        wrong_min = sum(r["wrong_s"] for r in rs if r["outcome"] == "false_ghost") / 60
        total = wrong_min
        for r in rs:
            if r["outcome"] in ("ghost_ok", "missed_ghost"):
                D = r["D"]
                h = S["hist"].get((D["line"], D["status"])) or S["hist"].get((D["line"], "in"))
                dur = median([d for _, _, d in h])
                total += max(0, D["T"] + dur * 60 - r["call"]) / 60
        miss_min = sum(r["delay_s"] for r in rs if r["outcome"] == "missed_ghost") / 60
        exp_min = 0
        for r in rs:
            if r["exp"]:
                D = r["D"]
                end = D["start"]["ts"] if D["start"] else r["call"]
                exp_min += max(0, min(end, r["call"]) - D["T"]) / 60
        print("    ghost-bus minutes on the map (T -> median trip end): %.0f, of which wrong (false ghost buses) %.0f = %s" % (total, wrong_min, pc(wrong_min, total)))
        print("    waiting/due-back minutes after T: %.0f, of which really a ghost bus %.0f = %s" % (exp_min, miss_min, pc(miss_min, exp_min)))
        # share of service time (first departure to last window close, per day) with a wrong call somewhere on the map
        span = collections.defaultdict(lambda: [None, None])
        wrong_iv = collections.defaultdict(lambda: collections.defaultdict(list))
        for r in rs:
            D = r["D"]
            a, b = D["T"], D["T"] + WINDOW[D["line"]][1] * 60
            sp = span[D["day"]]
            sp[0] = a if sp[0] is None else min(sp[0], a)
            sp[1] = b if sp[1] is None else max(sp[1], b)
            if r["outcome"] == "false_ghost":
                wrong_iv[D["day"]]["false"].append((r["shown"], D["start"]["ts"]))
            elif r["outcome"] == "missed_ghost":
                wrong_iv[D["day"]]["missed"].append((D["T"], r["shown"]))

        def union(ivs):
            tot, cur = 0, None
            for a, b in sorted(ivs):
                if cur is None or a > cur[1]:
                    if cur:
                        tot += cur[1] - cur[0]
                    cur = [a, b]
                else:
                    cur[1] = max(cur[1], b)
            return tot + (cur[1] - cur[0] if cur else 0)
        service = sum(b - a for a, b in span.values())
        for kind in ("false", "missed"):
            w = sum(union(wrong_iv[d][kind]) for d in span)
            print("    share of service time (first departure -> last window close, %.0f h) with a %s ghost bus somewhere on the map: %s" % (
                service / 3600, kind, pc(w, service)))
        days = len({r["D"]["day"] for r in rs})
        print("    per service day with coverage (%d days): %.2f false and %.2f missed ghost buses" % (
            days, sum(r["outcome"] == "false_ghost" for r in rs) / days, sum(r["outcome"] == "missed_ghost" for r in rs) / days))
    print()


def main():
    S = rule.load()
    P = dict(rule.DEFAULTS)
    R = rule.replay(S)
    out = open(os.path.join(HERE, "out", "errors.txt"), "w")

    # ---------------------------------------------------------------- 0
    print("# 0. Scope and inputs")
    allr = [r for r in R]
    for key, name in PER:
        rs = [r for r in allr if rule.period_of(r["D"]) == key]
        unc = [r for r in rs if r["outcome"] == "uncovered"]
        zd = sum(1 for r in unc if r["D"]["zero_day"])
        print("  %s: departures %d (holidays excluded%s), uncovered %d (%d on days with no rows at all, %d overlapping an outage), covered %d" % (
            name, len(rs), ", 2026-07-13..14 excluded: hourly service" if key == "summer" else "", len(unc), zd, len(unc) - zd, len(rs) - len(unc)))
    print("  Median trip duration (start -> arrival, min) used for return estimates, all tracked trips of each semester status")
    print("  since 2025-09-25 (the replay itself uses only earlier service days):")
    for lid in LINE_ORDER:
        cells = []
        for st in ("in", "out"):
            h = S["hist"].get((lid, st), [])
            cells.append("%s n=%d median %.1f" % (st, len(h), median([d for _, _, d in h]) or float("nan")) if h else "%s n=0" % st)
        print("    %-10s %s" % (lid, " | ".join(cells)))
    print()

    # ---------------------------------------------------------------- 1
    print("# 1. Baseline: garage wait 3 min, listing offset 8 +- 1 min, walk-forward medians")
    print("  false = called a ghost bus, then a vehicle started it; missed = somebody expected, never started.")
    print("  Durations: false = call -> start (and -> 60%% confirmation); missed = departure time -> call.")
    for key, name in PER + [(None, "both")]:
        rs = covered(R, (lambda r, k=key: rule.period_of(r["D"]) == k) if key else None)
        st = stats(rs)
        print("  == %s: covered departures %d, started %d, ghost buses %d (%s)" % (name, st["n"], st["tracked"], st["ghost"], pc(st["ghost"], st["n"])))
        print("     false ghost buses: %d = %s of covered departures, %s of started departures, %s of ghost-bus calls" % (
            st["false"], pc(st["false"], st["n"]), pc(st["false"], st["tracked"]), pc(st["false"], st["shown"])))
        print("       shown until the start (min): %s; until the live 60%% confirmation: %s" % (fmt_min(st["false_min"]), fmt_min(st["false_conf_min"])))
        print("       share shown <= 1 min: %s, <= 2 min: %s, > 5 min: %s" % (
            pc(sum(1 for x in st["false_min"] if x <= 1), st["false"]), pc(sum(1 for x in st["false_min"] if x <= 2), st["false"]),
            pc(sum(1 for x in st["false_min"] if x > 5), st["false"])))
        print("     missed ghost buses: %d = %s of covered departures, %s of ghost buses; noticed at the garage check %d, at window close %d" % (
            st["missed"], pc(st["missed"], st["n"]), pc(st["missed"], st["ghost"]), st["missed_garage"], st["missed"] - st["missed_garage"]))
        print("       departure time -> noticed (min): %s" % fmt_min(st["missed_min"]))
        m0030 = [r for r in rs if not (r["D"]["line"] == "purple" and r["D"]["hhmm"] == "00:30")]
        s2 = stats(m0030)
        print("     without Mor 00:30 (never listed, always a correct ghost bus): covered %d, false %s, missed %s" % (
            s2["n"], pc(s2["false"], s2["n"]), pc(s2["missed"], s2["n"])))
    print()

    # ---------------------------------------------------------------- 2
    print("# 2. By line")
    print("  %-26s %5s %5s %6s | %-16s %-24s | %-16s %-20s" % ("line", "cov", "ghost", "ghost%", "false n (%)", "false min p50/p90/max", "missed n (%)", "missed min p50/p90"))
    for key, name in PER:
        for lid in LINE_ORDER:
            rs = covered(R, lambda r: rule.period_of(r["D"]) == key and r["D"]["line"] == lid)
            if not rs:
                continue
            st = stats(rs)
            print("  %-26s %5d %5d %6s | %4d (%5s)      %-24s | %4d (%5s)      %-20s" % (
                "%s %s" % (key, LINE_SHORT[lid]), st["n"], st["ghost"], pc(st["ghost"], st["n"]), st["false"], pc(st["false"], st["n"]),
                "%.1f / %.1f / %.1f" % (q(st["false_min"], .5), q(st["false_min"], .9), max(st["false_min"])) if st["false_min"] else "-",
                st["missed"], pc(st["missed"], st["n"]),
                "%.1f / %.1f" % (q(st["missed_min"], .5), q(st["missed_min"], .9)) if st["missed_min"] else "-"))
    print()

    # ---------------------------------------------------------------- 3
    print("# 3. By kind of expected vehicle at the departure time")
    print("  kind: none = nobody expected (ghost bus from T); assigned; returning; both.")
    print("  %-8s %-9s %6s %9s %7s %7s %7s | share of that kind wrong" % ("period", "kind", "deps", "tracked", "false", "ghost", "missed"))
    for key, name in PER:
        for kind in ("none", "assigned", "returning", "both"):
            rs = covered(R, lambda r: rule.period_of(r["D"]) == key and r["kind"] == kind)
            o = collections.Counter(r["outcome"] for r in rs)
            n = len(rs)
            wrong = o["false_ghost"] if kind == "none" else o["missed_ghost"] + o["false_ghost"]
            print("  %-8s %-9s %6d %9d %7d %7d %7d | %s" % (key, kind, n, o["tracked_ok"] + o["false_ghost"], o["false_ghost"],
                                                          o["ghost_ok"] + o["missed_ghost"], o["missed_ghost"], pc(wrong, n)))
    print("  (for kind none, 'wrong' is false ghost buses; for the others, missed ghost buses plus expected vehicles lost in the")
    print("   garage before a vehicle started)")
    print()

    # ---------------------------------------------------------------- 4
    print("# 4. Causes")
    fc = collections.defaultdict(list)
    mc = collections.defaultdict(list)
    for r in covered(R):
        D = r["D"]
        if r["outcome"] == "false_ghost":
            c, d = causes.false_cause(S, r, P)
            fc[(c, r["period"])].append(r)
            out.write("FALSE  %s %-7s %-10s %s kind=%-9s call %+.1f start %+.1f confirm %+.1f  %s | %s\n" % (
                D["day"], r["period"], D["line"], D["hhmm"], r["kind"], (r["call"] - D["T"]) / 60, (D["start"]["ts"] - D["T"]) / 60,
                (D["start"]["confirm"] - D["T"]) / 60, D["start"]["plate"], c + ": " + d))
        elif r["outcome"] == "missed_ghost":
            c, d = causes.missed_cause(S, r, P)
            mc[(c, r["period"])].append(r)
            out.write("MISSED %s %-7s %-10s %s kind=%-9s noticed %+.1f  %s | %s\n" % (
                D["day"], r["period"], D["line"], D["hhmm"], r["kind"], (r["call"] - D["T"]) / 60,
                ",".join("%s %s" % (e["kind"], e["plate"]) for e in r["exp"]), c + ": " + d))
    out.close()
    for title, tab, key in (("False ghost buses (why the vehicle that started it wasn't expected)", fc, "wrong_s"),
                            ("Missed ghost buses (what the expected vehicle did)", mc, "delay_s")):
        print("  == %s" % title)
        names = sorted({c for c, _ in tab}, key=lambda c: -sum(len(tab[(c, p)]) for p, _ in PER))
        print("    %-80s %6s %6s  %s" % ("cause", "spring", "summer", "minutes shown wrong, both periods"))
        for c in names:
            xs = [r[key] / 60 for p, _ in PER for r in tab[(c, p)]]
            print("    %-80s %6d %6d  %s" % (c, len(tab[(c, "spring")]), len(tab[(c, "summer")]), fmt_min(xs)))
    print()

    # ---------------------------------------------------------------- 5
    print("# 5. What a rider sees, by minute after the departure time (baseline rule)")
    rider_view(S, R)

    # ---------------------------------------------------------------- 6
    def row(label, RR):
        cells = []
        tot_f = tot_m = 0
        for key, _ in PER:
            st = stats(covered(RR, lambda r: rule.period_of(r["D"]) == key))
            tot_f += st["false"]
            tot_m += st["missed"]
            cells.append("%4d %5s %4.1f %4.1f | %4d %5s %4.1f %4.1f" % (
                st["false"], pc(st["false"], st["n"]), q(st["false_min"], .5), q(st["false_min"], .9),
                st["missed"], pc(st["missed"], st["n"]), q(st["missed_min"], .5), q(st["missed_min"], .9)))
        st = stats(covered(RR))
        print("  %-34s %s || %4d %4d %5d  %7.0f %7.0f" % (label, " || ".join(cells), tot_f, tot_m, tot_f + tot_m,
                                                       sum(st["false_min"]), sum(st["missed_min"])))

    hdr = ("  %-34s %s || %4s %4s %5s  %7s %7s" % ("", " || ".join(["%-42s" % ("%s: false n %% p50 p90 | missed n %% p50 p90" % k) for k, _ in PER]),
                                                 "F", "M", "F+M", "F min", "M min"))
    print("# 6. Trade-offs (both periods: F false, M missed, total wrong minutes shown)")
    print("## 6a. Garage wait (listing offset 8 +- 1)")
    print(hdr)
    for w in (0, 1, 2, 3, 4, 5, 7):
        row("wait %d min" % w, rule.replay(S, wait=w))
    for w in (2, 3, 5):
        row("wait %d, or back in garage later" % w, rule.replay(S, wait=w, garage_any=True))
    print("## 6b. Listing offset window, minutes before the departure (garage wait 3)")
    print(hdr)
    for lo, hi in ((7, 9), (6, 10), (5, 11), (0, 9), (0, 10), (7, 13), (5, 13), (0, 13), (0, 15)):
        row("offset %d..%d%s" % (lo, hi, "  (8 +- %d)" % (hi - 8) if hi - 8 == 8 - lo else ""), rule.replay(S, tol_lo=lo, tol_hi=hi))
    print("## 6c. Grid: garage wait x offset window")
    print(hdr)
    for w in (1, 2, 3, 5):
        for lo, hi in ((7, 9), (6, 10), (5, 11), (0, 9)):
            row("wait %d, offset %d..%d" % (w, lo, hi), rule.replay(S, wait=w, tol_lo=lo, tol_hi=hi))
    print("## 6d. Softer state: nothing is called a ghost bus before T + X min (then the rule's call stands)")
    print("  F min and false durations count only minutes shown as a ghost bus; the delay of correct ghost-bus calls is below.")
    print(hdr)
    for x in (0, 1, 2, 3, 5):
        RR = rule.replay(S, soft=x)
        row("soft until +%d min" % x, RR)
    for x in (0, 1, 2, 3, 5):
        RR = rule.replay(S, soft=x)
        st = stats(covered(RR))
        print("    soft +%d: correct ghost buses %d, shown from T + %s" % (x, len(st["ok_ghost_delay"]), fmt_min(st["ok_ghost_delay"])))
    print("  soft until the window closes: 0 false ghost buses, every ghost bus shown 10/15/20 min late (no call needed).")
    print()

    # ---------------------------------------------------------------- 7
    print("# 7. Other readings of the rule and changes to it (garage wait 3, offset 8 +- 1 unless named)")
    print(hdr)
    C1 = {"tol_lo": 0, "tol_hi": 9, "unlist": "arrived", "idle": "color", "garage_any": True}
    readings = [
        ("baseline", {}),
        ("arrival replaces estimate (check)", {"update": True}),
        ("arrival replaces estimate (check+pick)", {"update": "both"}),
        ("returning: not yet arrived at T", {"on_trip": True}),
        ("returning: no one-departure limit", {"multi": True}),
        ("returning: same first stop", {"same": "fs"}),
        ("in-sample medians", {"insample": True}),
        ("strict 150 m start (no allowance)", {}, rule.strict_start(S)),
        ("loses when unlisted (any)", {"unlist": True}),
        ("returning loses when unlisted, back", {"unlist": "arrived"}),
        ("offset 0..9 + unlisted back", {"tol_lo": 0, "tol_hi": 9, "unlist": "arrived"}),
        ("idle listed vehicle: first dep", {"idle": "first"}),
        ("idle listed vehicle: color pick", {"idle": "color"}),
        ("back in garage later loses", {"garage_any": True}),
        ("start deadline +3 min", {"deadline": 3}),
        ("start deadline +5 min", {"deadline": 5}),
        ("over 1.5 km away at +3 loses", {"far": 1500}),
        ("over 1 km away at +3 loses", {"far": 1000}),
        ("C1 = 0..9+unlisted back+idle+garage", C1),
        ("C1, no color (nearest first stop)", dict(C1, idle="near_next", tie="near")),
        ("C1 + over 1.5 km away at +3", dict(C1, far=1500)),
        ("C1 + over 1 km away at +3", dict(C1, far=1000)),
        ("C1, wait 2", dict(C1, wait=2)),
        ("C1, wait 5", dict(C1, wait=5)),
        ("C1 + deadline 5", dict(C1, deadline=5)),
        ("C1 + deadline 7", dict(C1, deadline=7)),
        ("C1 + soft 2", dict(C1, soft=2)),
        ("C1 + deadline 5 + soft 2", dict(C1, deadline=5, soft=2)),
        ("baseline + soft 2", {"soft": 2}),
    ]
    for label, kw, *state in readings:  # an optional third item replaces the state (strict start)
        row(label, rule.replay(state[0] if state else S, **kw))
    print()

    # ---------------------------------------------------------------- 8
    print("# 8. Facts for tickets 13 and 14")
    al = [r for r in covered(R) if r["D"]["start"] and r["D"]["start"]["allow"]]
    print("  Departures started only through the 350 m allowance (a strict 150 m rule makes them ghost buses): %d" % len(al))
    for r in al:
        D = r["D"]
        print("    %s %s %s %s -> %s" % (D["day"], D["line"], D["hhmm"], D["start"]["plate"], r["outcome"]))
    # listings in scope that never drove a trip
    starts_by_listing = collections.Counter((s["plate"], s["lid"]) for s in S["starts"] if s["dep"])
    by_dep = rule.assign_listings(S, 7, 9)
    got = {}
    for (day, lid, T), Ls in by_dep.items():
        for L in Ls:
            got[(L["plate"], L["k"])] = (day, lid, T)
    res_by_dep = {(r["D"]["day"], r["D"]["line"], r["D"]["T"]): r for r in R}
    for key, name in PER:
        lo, hi = rule.PERIODS[key]
        Ls = [L for p in S["listings"] for L in S["listings"][p] if lo <= rule.service_day(L["t0"]) <= hi and rule.service_day(L["t0"]) not in rule.OFF_DAYS]
        idle = [L for L in Ls if not starts_by_listing[(L["plate"], L["k"])]]
        assigned_idle = [L for L in idle if (L["plate"], L["k"]) in got]
        outc = collections.Counter(res_by_dep[got[(L["plate"], L["k"])]]["outcome"] if got[(L["plate"], L["k"])] in res_by_dep else "out of scope" for L in assigned_idle)
        print("  %s: listings %d; that drove no trip %d (%.0f%%); of those, assigned a departure %d -> %s" % (
            name, len(Ls), len(idle), 100 * len(idle) / len(Ls), len(assigned_idle), dict(outc)))
        c1652 = [L for L in Ls if 16 * 60 + 51 <= (local(L["t0"]).hour * 60 + local(L["t0"]).minute) <= 16 * 60 + 53 and L["t0"] and rule.service_day(L["t0"]).weekday() < 5]
        print("    listings opened 16:51-16:53 on weekdays: %d (%s), drove nothing %d" % (
            len(c1652), dict(collections.Counter(L["plate"] for L in c1652).most_common(4)), sum(1 for L in c1652 if not starts_by_listing[(L["plate"], L["k"])])))
    for lo, hi in ((7, 13), (5, 13), (0, 13)):
        RR = rule.replay(S, tol_lo=lo, tol_hi=hi)
        m = [r for r in covered(RR) if r["outcome"] == "missed_ghost" and r["D"]["line"] == "yellow-red" and r["D"]["hhmm"] == "17:05"]
        f = [r for r in covered(RR) if r["outcome"] == "false_ghost" and r["D"]["line"] == "yellow-red" and r["D"]["hhmm"] == "17:05"]
        m0 = [r for r in covered(R) if r["outcome"] == "missed_ghost" and r["D"]["line"] == "yellow-red" and r["D"]["hhmm"] == "17:05"]
        f0 = [r for r in covered(R) if r["outcome"] == "false_ghost" and r["D"]["line"] == "yellow-red" and r["D"]["hhmm"] == "17:05"]
        print("  Sarı-Kırmızı 17:05, offset %d..%d vs 7..9: false %d vs %d, missed %d vs %d" % (lo, hi, len(f), len(f0), len(m), len(m0)))
    print("  Expected vehicles not in the garage and not started 3 min after the departure time, by distance from the first")
    print("  stop then (latest row): how many went on to start the departure")
    buck = collections.defaultdict(lambda: [0, 0])
    for r in covered(R):
        D = r["D"]
        s = D["start"]
        for e in r["exp"]:
            if e["garage"] or (s and s["ts"] <= D["T"] + 180):
                continue
            i = rule.last_row_at(S, e["plate"], D["T"] + 180)
            Pl = S["plates"][e["plate"]]
            dist_m = stop_dist(D["fs"], Pl["lat"][i], Pl["lng"][i])
            b = "<=150 m" if dist_m <= 150 else "150-500 m" if dist_m <= 500 else "500 m-1.5 km" if dist_m <= 1500 else "1.5-3 km" if dist_m <= 3000 else "> 3 km"
            buck[(e["kind"], b)][0] += 1
            buck[(e["kind"], b)][1] += bool(s and s["plate"] == e["plate"])
    for kind in ("assigned", "returning"):
        for b in ("<=150 m", "150-500 m", "500 m-1.5 km", "1.5-3 km", "> 3 km"):
            n, k = buck[(kind, b)]
            print("    %-9s %-13s %4d, started it %4d (%s)" % (kind, b, n, k, pc(k, n)))
    RR = rule.replay(S)
    strict = 0
    for r in covered(RR):
        s = r["D"]["start"]
        if s and s["allow"]:
            strict += 1
    print("  (a strict 150 m start rule changes %d departures; see the allowance list above)" % strict)
    print()

    print("# 9. What a rider sees under C1 (offset 0..9, returning vehicle loses when unlisted after arriving, idle listed")
    print("   vehicle expected with color pick, back in the garage later loses), and C1 with a 2-min soft state")
    print("## C1")
    rider_view(S, rule.replay(S, **C1))
    print("## C1 + soft 2")
    rider_view(S, rule.replay(S, **dict(C1, soft=2)))
    print("## C1 by line")
    RC = rule.replay(S, **C1)
    for key, name in PER:
        for lid in LINE_ORDER:
            rs = covered(RC, lambda r: rule.period_of(r["D"]) == key and r["D"]["line"] == lid)
            if not rs:
                continue
            st = stats(rs)
            print("  %-26s cov %4d | false %3d (%5s) %s | missed %3d (%5s) %s" % (
                "%s %s" % (key, LINE_SHORT[lid]), st["n"], st["false"], pc(st["false"], st["n"]), fmt_min(st["false_min"]),
                st["missed"], pc(st["missed"], st["n"]), fmt_min(st["missed_min"])))
    print("## C1 causes")
    PC = dict(rule.DEFAULTS, **C1)
    fc = collections.Counter()
    mc = collections.Counter()
    for r in covered(RC):
        if r["outcome"] == "false_ghost":
            fc[(causes.false_cause(S, r, PC)[0], r["period"])] += 1
        elif r["outcome"] == "missed_ghost":
            mc[(causes.missed_cause(S, r, PC)[0], r["period"])] += 1
    for title, tab in (("false", fc), ("missed", mc)):
        for c in sorted({c for c, _ in tab}, key=lambda c: -(tab[(c, "spring")] + tab[(c, "summer")])):
            print("  %-6s %-80s spring %3d summer %3d" % (title, c, tab[(c, "spring")], tab[(c, "summer")]))


if __name__ == "__main__":
    main()
