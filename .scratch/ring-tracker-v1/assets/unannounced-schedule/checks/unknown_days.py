#!/usr/bin/env python3
"""Ticket 28: the unknown days (July 2026, September 2026) one by one, per line group, against the default schedule.

Usage: ./extract.sh && python3 unknown_days.py > out/unknown_days.txt     (reads lib.py's cache)

Data: ring_history ∪ ring_archive through lib.py (listings, leave-events, the start rule C/alt, ticket 01's
matching, blind departures). Only the data: no web source, no outside knowledge of what the timetable was.

Per unknown day with rows, per group the default runs that day:
- default departures (not blind), how many had a matched start at any time ('driven'), and which;
- ghost buses the map would have shown: departures no start had reached by +3 min (signals.py's 'ghost'); of
  those, how many were never started (a ghost bus for the whole trip) and how many started late. Some of these
  may be true ghost buses (a trip that ran with a dead tracker): the data can't tell which;
- trip-shaped runs outside every window (signals.py's oow-c: a leave-event refused at step 1 or 2 with no open
  trip, >= 1,000 m along a group's continuation path, one per run): time, plate, first stop, group(s) whose path it
  followed, km, minutes. Each is a tracked bus the map would have shown as an unmatched "?" for the whole run;
- listed minutes outside the garage and not on a started trip or an oow-c run: time a listed vehicle would be
  either a waiting bus (⏱, expected for a departure) or an unmatched "?". The expected-vehicle rule is not replayed,
  so the two are not split; this is an upper bound on "?" time. Campus limits aren't applied (no polygon in data/).

'Looks like default service' (added for the brief's flag, measured, not a design rule): the day's ghost share at
+3 is at or below the negative median of its day type, and the all-day group (Sarı-Kırmızı on weekdays, Gri on
weekends) has a driven share at or above its 25th percentile on negative days of that type. Evening groups aren't
used: on negative weekdays each is wholly undriven on 20-24 of 88 days (printed below). The flag and the numbers
behind it are printed; days the user named (09-24, 09-25) are flagged regardless.

Negative-day reference: every default-schedule day with rows (signals.py's 'neg'), against the default.
"""
import bisect
import collections

import sys
sys.dont_write_bytecode = True  # keep the checks folder free of __pycache__
import lib  # noqa: E402
from lib import C

TRIP_M = 1000.0
USER_DEFAULT_LIKE = {"2026-09-24", "2026-09-25"}  # named by the user as possibly default service


def q(vals, p):
    vals = sorted(vals)
    return vals[min(len(vals) - 1, int(p * len(vals)))] if vals else None


def oowc_runs(S, E, day):
    """signals.py's oow-c runs of the day: [(event, run end ts)]."""
    out = []
    run_until = {}
    for e in sorted(E.get(day, []), key=lambda e: e["ts"]):
        if e["step"] not in (1, 2) or e["open_now"]:
            continue
        g, metres, per, end, far = e["shape"]
        if metres < TRIP_M:
            continue
        if e["ts"] <= run_until.get(e["plate"], -1):
            continue
        P = S["plates"][e["plate"]]
        run_until[e["plate"]] = P["ts"][end]
        out.append((e, P["ts"][end]))
    return out


def idle_listed_minutes(S, day, St, runs):
    """Plate -> minutes listed, outside the garage, not between a start and its end, not in an oow-c run."""
    busy = collections.defaultdict(list)
    for s in St.get(day, []):
        P = S["plates"][s["plate"]]
        busy[s["plate"]].append((s["ts"] - 60, P["ts"][s["end_i"]]))
    for e, t_end in runs:
        busy[e["plate"]].append((e["ts"] - 60, t_end))
    out = collections.Counter()
    for p, Ls in S["info"]["listings"].items():
        P = S["plates"][p]
        for L in Ls:
            if C.service_day(L["t0"]) != day:
                continue
            # L's i0/i1 index rows, not fixes: walk the fixes within [t0, t1]
            j0 = bisect.bisect_left(P["ts"], L["t0"])
            j1 = bisect.bisect_right(P["ts"], L["t1"]) - 1
            for j in range(j0, j1):
                t, t2 = P["ts"][j], P["ts"][j + 1]
                if P["gar"][j] or t2 - t > 330:
                    continue
                if any(a <= t <= b for a, b in busy[p]):
                    continue
                out[p] += (t2 - t) / 60.0
    return out


def main():
    S = lib.load()
    cls = lib.day_classes(S)
    E, St, Dp = lib.by_day(S, "default")

    # negative reference: per day type and group, driven share and ghost share
    ref_drv = collections.defaultdict(list)
    ref_ghost = collections.defaultdict(list)
    for day, c in cls.items():
        if c["kind"] != "neg":
            continue
        wk = "wkend" if c["weekend"] else "wkday"
        deps = [D for D in Dp.get(day, []) if not D["blind"]]
        if not deps:
            continue
        g = sum(1 for D in deps if not (D["start"] is not None and D["start"]["ts"] <= D["T"] + 180))
        ref_ghost[wk].append(100.0 * g / len(deps))
        by = collections.defaultdict(list)
        for D in deps:
            by[D["group"]].append(D)
        for grp, ds in by.items():
            ref_drv[(wk, grp)].append(100.0 * sum(1 for D in ds if D["start"] is not None) / len(ds))

    print("# unknown_days.py: ticket 28, the unknown days against the default schedule, per group")
    print("\n## Negative-day reference (default schedule days with rows, against it)")
    for wk in ("wkday", "wkend"):
        print("  %s: ghost share at +3 p10/p50/p90 %.0f/%.0f/%.0f%% over %d days" % (
            wk, q(ref_ghost[wk], .1), q(ref_ghost[wk], .5), q(ref_ghost[wk], .9), len(ref_ghost[wk])))
        for grp in lib.GROUPS:
            v = ref_drv.get((wk, grp))
            if v:
                print("    %-4s driven share (matched start at any time) p10/p25/p50/p90 %.0f/%.0f/%.0f/%.0f%%;"
                      " wholly undriven on %d of %d days" % (grp, q(v, .1), q(v, .25), q(v, .5), q(v, .9),
                                                             sum(1 for x in v if x == 0), len(v)))

    summary = []
    for day in sorted(cls):
        c = cls[day]
        if c["kind"] != "real":
            continue
        wk = "wkend" if c["weekend"] else "wkday"
        deps_all = Dp.get(day, [])
        deps = [D for D in deps_all if not D["blind"]]
        blind = len(deps_all) - len(deps)
        runs = oowc_runs(S, E, day)
        idle = idle_listed_minutes(S, day, St, runs)
        ghost_tot = sum(1 for D in deps if not (D["start"] is not None and D["start"]["ts"] <= D["T"] + 180))
        gshare = 100.0 * ghost_tot / len(deps) if deps else None
        print("\n## %s %s (%s rows; first-last row %s)" % (day, day.strftime("%a"), c["rows"],
                                                          first_last(S, day)))
        print("  default departures %d, blind %d; ghost buses at +3 %d (%s); oow-c runs %d; listed idle minutes %.0f"
              " over %d plates" % (len(deps), blind, ghost_tot, ("%.0f%%" % gshare) if gshare is not None else "-",
                                  len(runs), sum(idle.values()), len(idle)))
        by = collections.defaultdict(list)
        for D in deps:
            by[D["group"]].append(D)
        flag_ok = gshare is not None and gshare <= q(ref_ghost[wk], .5)
        for grp in lib.GROUPS:
            ds = sorted(by.get(grp, []), key=lambda D: D["T"])
            if not ds:
                continue
            drv = [D for D in ds if D["start"] is not None]
            gh = [D for D in ds if not (D["start"] is not None and D["start"]["ts"] <= D["T"] + 180)]
            never = [D for D in gh if D["start"] is None]
            share = 100.0 * len(drv) / len(ds)
            p25 = q(ref_drv[(wk, grp)], .25)
            if grp in ("SK", "GRAY"):
                flag_ok = flag_ok and share >= p25
            print("  %-4s %-12s default %2d, driven %2d (%3.0f%%; neg p25 %.0f%%), ghost at +3 %2d (never started %d,"
                  " late %d)" % (grp, lib.GNAME[grp], len(ds), len(drv), share, p25, len(gh), len(never),
                                 len(gh) - len(never)))
            print("       driven:   " + (" ".join("%s%s" % (D["hhmm"], off(D)) for D in drv) or "-"))
            print("       undriven: " + (" ".join(D["hhmm"] for D in ds if D["start"] is None) or "-"))
        if runs:
            print("  trip-shaped runs outside every window (each an unmatched \"?\" for the run):")
            for e, t_end in runs:
                g, metres, per, end, far = e["shape"]
                print("    %s %s from %-11s along %-12s %.1f km, %2.0f min" % (
                    lib.hm(e["ts"]), e["plate"], e["fs"], lib.best_label(per), metres / 1000,
                    (t_end - e["ts"]) / 60))
        other = [s for s in St.get(day, []) if s.get("dep") is None]
        if other:
            print("  starts not matched to a default departure: " + ", ".join(
                "%s %s %s" % (lib.hm(s["ts"]), s["group"], s["plate"][-4:]) for s in other))
        if idle:
            print("  listed idle minutes by plate: " + ", ".join("%s %.0f" % (p[-7:], m) for p, m in
                                                               sorted(idle.items(), key=lambda kv: -kv[1])))
        named = str(day) in USER_DEFAULT_LIKE
        flag = "looks like default service" if (flag_ok or named) else "differs from default"
        why = []
        if flag_ok:
            why.append("measured")
        if named:
            why.append("named by the user")
        print("  => %s%s" % (flag, (" (" + ", ".join(why) + ")") if why else ""))
        summary.append((day, flag, why, len(deps), ghost_tot, gshare, len(runs), sum(idle.values())))

    print("\n## Summary")
    print("  %-10s %-3s %-28s %-24s %4s %5s %6s %4s %6s" % ("day", "", "flag", "why", "deps", "ghost", "ghost%",
                                                           "oowc", "idle"))
    for day, flag, why, n, g, gs, r, idle in summary:
        print("  %-10s %-3s %-28s %-24s %4d %5d %5s %4d %6.0f" % (
            day, day.strftime("%a"), flag, ", ".join(why) or "-", n, g, ("%.0f%%" % gs) if gs is not None else "-",
            r, idle))


def off(D):
    o = (D["start"]["ts"] - D["T"]) / 60
    return "" if abs(o) < 2.5 else "(%+.0f)" % o


def first_last(S, day):
    ts = []
    for p, Ls in S["info"]["listings"].items():
        for L in Ls:
            if C.service_day(L["t0"]) == day:
                ts += [L["t0"], L["t1"]]
    return "%s-%s" % (lib.hm(min(ts)), lib.hm(max(ts))) if ts else "-"


if __name__ == "__main__":
    main()
