#!/usr/bin/env python3
"""Ticket 28: on days the map was on the wrong timetable, do upstream's listing openings follow the service that ran,
or the default schedule?

Usage: ./extract.sh && python3 upstream.py > out/upstream.txt     (reads lib.py's cache; about 4 min without it)

Data: ring_history ∪ ring_archive, service days 2026-02-16..2026-09-28 plus the Semester Break days in the extract,
through lib.py (listings split at 330 s without a row, not across a coverage outage; leave-events; the start rule
C/alt). Day classes as in signals.py: real (unknown days), sim-SS / sim-SB (Summer School / Semester Break days),
neg (default-schedule days). Holidays and days with no rows are skipped. No web source.

Definitions.
- aligned open: a listing (not post-gap) whose first row is at hh:mm:00-05 local time.
- timetable-shaped open: an aligned open at a minute ending in 2 or 7 (hh:m2 / hh:m7). Its implied upstream
  departure is U = open minute + 8 min (upstream opens a listing about 8 min before the departure it expects).
- U is tagged with every timetable that has a departure of any group at exactly U on that day type: D = default,
  S = Summer School 2026, B = Semester Break 2026 (from data/schedule.json).
- driven: the listed plate leaves a first stop within [U-3, U+20] min, on a leave-event that is a start of rule C/alt
  in either view or is trip-shaped (>= 1,000 m along some group's continuation path, lib.trip_shape).

Sections.
0. How upstream opens on negative days: the share of listings that are aligned, the minute-of-hour pattern, and the
   lead from an aligned open to the next departure in force.
1. Per class, timetable-shaped opens: the share whose U is a D / S / B time, and the share driven.
2. Per class, departures of each timetable (default, and the correct one on sim days): the share with a
   timetable-shaped open at U = T (any plate), split by whether the departure was driven (a matched start at any time).
3. Real days one by one: every U, tagged, with driven/undriven, and the default departures upstream opened nothing for.
4. The 17:00 baseline: the 16:52 open on default weekdays (U 17:00, a time the default doesn't have).
"""
import bisect
import collections
import datetime as dt
import json
import os

import sys
sys.dont_write_bytecode = True  # keep the checks folder free of __pycache__
import lib  # noqa: E402
from lib import C

LINE_GROUP = {"yellow-red": "SK", "brown": "KAH", "blue": "LAC", "purple": "MOR", "gray-day": "GRAY",
              "gray-night": "GRAY"}


def hhmm_to_smin(s):
    h, m = map(int, s.split(":"))
    return (h * 60 + m - 360) % 1440


def timetables():
    """{name: {'wkday': {smin: {groups}}, 'wkend': {...}}} for D (default), S (Summer School), B (Semester Break)."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "..", "..", "data",
                        "schedule.json")
    sch = json.load(open(path))
    out = {}

    def conv(block):
        r = collections.defaultdict(set)
        for line, times in block.items():
            for t in times:
                r[hhmm_to_smin(t)].add(LINE_GROUP[line])
        return dict(r)
    d = sch["default"]
    out["D"] = {"wkday": conv(d["weekdays"]), "wkend": conv(d["weekends"])}
    for e in sch["temporary"]:
        if e["name"] == "Summer School 2026":
            out["S"] = {"wkday": conv(e["weekdays"]), "wkend": conv(e["weekends"])}
        if e["name"] == "Semester Break 2026":
            out["B"] = {"wkday": conv(e["weekdays"]), "wkend": conv(e["weekends"])}
    return out


def plate_runs(S):
    """plate -> sorted [(ts, kind, label)], kind 'start' or 'shape' (trip-shaped leave-event), for 'driven'."""
    starts = set()
    for view in ("inforce", "default"):
        for s in S["V"][view]["starts"]:
            starts.add((s["plate"], s["i"], s["fs"]))
    runs = collections.defaultdict(list)
    for e in S["V"]["default"]["events"]:
        key = (e["plate"], e["i"], e["fs"])
        g, metres, per, end, far = e["shape"]
        if key in starts:
            runs[e["plate"]].append((e["ts"], "start", lib.best_label(per), e["fs"]))
        elif metres >= 1000:
            runs[e["plate"]].append((e["ts"], "shape", lib.best_label(per), e["fs"]))
    for p in runs:
        runs[p].sort()
    return runs


def driven(runs, plate, day, U):
    """First run of plate with service minute in [U-3, U+20], or None."""
    for ts, kind, lab, fs in runs.get(plate, []):
        m = lib.smin(day, ts)
        if U - 3 <= m <= U + 20:
            return (m, kind, lab, fs)
        if m > U + 20:
            break
    return None


def opens_of_day(S, LBD, day):
    """Aligned and timetable-shaped opens of the day: [(L, open smin (floored), aligned, shaped)]."""
    out = []
    for L in LBD.get(day, []):
        if L["post_gap"]:
            continue
        loc = C.local(L["t0"])
        m = int(lib.smin(day, L["t0"]) // 1)
        aligned = loc.second <= 5
        shaped = aligned and loc.minute % 5 == 2
        out.append((L, m, aligned, shaped))
    return out


def main():
    S = lib.load()
    cls = lib.day_classes(S)
    LBD = lib.listings_by_day(S)
    TT = timetables()
    runs = plate_runs(S)
    _, St_def, Dp_def = lib.by_day(S, "default")
    _, St_inf, Dp_inf = lib.by_day(S, "inforce")

    print("# upstream.py: ticket 28, do upstream's listing openings follow the service that ran or the default?")
    print("Service days %s..%s + Semester Break days in the extract. U = implied upstream departure (open + 8 min)."
          % (lib.FIRST_DAY, lib.LAST_DAY))

    days = sorted(d for d, c in cls.items() if c["kind"] in ("real", "sim-SS", "sim-SB", "neg"))

    # ------------------------------------------------------------ 0. how upstream opens on negative days
    print("\n## 0. How upstream opens listings on negative days (default schedule in force)")
    n_all = n_al = n_sh = 0
    lead = collections.Counter()
    mod5 = collections.Counter()
    for day in days:
        if cls[day]["kind"] != "neg":
            continue
        set_deps = sorted(lib.smin(day, T) for d2 in (day, day + dt.timedelta(days=1))
                          for T, lid, hhmm in lib.departures_in_view(d2, "inforce"))
        for L, m, al, sh in opens_of_day(S, LBD, day):
            n_all += 1
            if not al:
                continue
            n_al += 1
            n_sh += sh
            mod5[C.local(L["t0"]).minute % 5] += 1
            t = lib.smin(day, L["t0"])
            j = bisect.bisect_left(set_deps, t)
            if j < len(set_deps) and set_deps[j] - t <= 30:
                lead[int(set_deps[j] - t)] += 1
            else:
                lead["none within 30"] += 1
    print("  listings (not post-gap) opened: %d; aligned (first row at hh:mm:00-05): %d (%s); timetable-shaped"
          " (aligned, minute ending 2 or 7): %d (%s)" % (n_all, n_al, pctf(n_al, n_all), n_sh, pctf(n_sh, n_all)))
    print("  aligned opens by minute mod 5: " + ", ".join("%d: %d" % (k, v) for k, v in sorted(mod5.items())))
    print("  aligned opens by whole minutes to the next departure in force: " + ", ".join(
        "%s: %d" % (k, v) for k, v in sorted(lead.items(), key=lambda kv: (isinstance(kv[0], str), kv[0]))))

    # ------------------------------------------------------------ 1. per class: timetable-shaped opens
    print("\n## 1. Timetable-shaped opens per class: U tagged D (default) / S (Summer School) / B (Semester Break)")
    print("  counts are opens; 'D only' = U is a default time and not an S/B time, etc. driven = the listed plate"
          " left a first stop in [U-3, U+20]")
    agg = collections.defaultdict(collections.Counter)
    per_day_open = {}
    for day in days:
        k = cls[day]["kind"]
        wk = "wkend" if cls[day]["weekend"] else "wkday"
        rows = []
        for L, m, al, sh in opens_of_day(S, LBD, day):
            if not sh:
                continue
            U = m + 8
            tags = "".join(t for t in ("D", "S", "B") if U in TT[t][wk])
            dr = driven(runs, L["plate"], day, U)
            rows.append((U, tags, dr, L))
            c = agg[(k, wk)]
            c["n"] += 1
            c["tag:" + (tags or "-")] += 1
            c["D"] += "D" in tags
            c["notD"] += "D" not in tags
            c["driven"] += dr is not None
            c["D&driven"] += ("D" in tags) and dr is not None
            c["notD&driven"] += ("D" not in tags) and dr is not None
            c["days"] = 0
        per_day_open[day] = rows
    ndays = collections.Counter((cls[d]["kind"], "wkend" if cls[d]["weekend"] else "wkday") for d in days)
    print("  %-7s %-5s %4s %6s %6s %7s %8s %8s %8s  %s" % ("class", "", "days", "opens", "/day", "U=D", "driven",
                                                         "D:drv", "notD:drv", "tags"))
    for (k, wk) in sorted(agg):
        c = agg[(k, wk)]
        tags = ", ".join("%s %d" % (t[4:], v) for t, v in sorted(c.items()) if t.startswith("tag:"))
        print("  %-7s %-5s %4d %6d %6.1f %7s %8s %8s %8s  %s" % (
            k, wk, ndays[(k, wk)], c["n"], c["n"] / ndays[(k, wk)], pctf(c["D"], c["n"]), pctf(c["driven"], c["n"]),
            pctf(c["D&driven"], c["D"]), pctf(c["notD&driven"], c["notD"]), tags))

    # ------------------------------------------------------------ 2. per class: departures with an open 8 min before
    print("\n## 2. Departures with a timetable-shaped open at U = T (any plate), by whether a start was matched")
    print("  default = the default departures (default view); correct = the schedule in force on sim days (S / B)")
    agg2 = collections.defaultdict(collections.Counter)
    for day in days:
        k = cls[day]["kind"]
        wk = "wkend" if cls[day]["weekend"] else "wkday"
        Us = collections.Counter(U for U, tags, dr, L in per_day_open[day])
        views = [("default", Dp_def)]
        if k in ("sim-SS", "sim-SB"):
            views.append(("correct", Dp_inf))
        for vname, Dp in views:
            for D in Dp.get(day, []):
                if D["blind"]:
                    continue
                T = int(round(lib.smin(day, D["T"])))
                has = Us[T] > 0
                drv = D["start"] is not None
                c = agg2[(k, wk, vname)]
                c["n"] += 1
                c["open"] += has
                c["drv"] += drv
                c["drv&open"] += drv and has
                c["undrv&open"] += (not drv) and has
    print("  %-7s %-5s %-8s %5s %9s %14s %16s" % ("class", "", "deps", "n", "opened", "driven:opened",
                                                  "undriven:opened"))
    for key in sorted(agg2):
        c = agg2[key]
        print("  %-7s %-5s %-8s %5d %9s %14s %16s" % (key[0], key[1], key[2], c["n"], pctf(c["open"], c["n"]),
                                                      pctf(c["drv&open"], c["drv"]),
                                                      pctf(c["undrv&open"], c["n"] - c["drv"])))

    # ------------------------------------------------------------ 3. real days in detail
    print("\n## 3. Real (unknown) days: every timetable-shaped open, and the default departures without one")
    print("  U[tags] then '+' driven (run at HH:MM, start/shape, group, first stop) or '.' undriven; plate = last 4")
    for day in days:
        if cls[day]["kind"] != "real":
            continue
        wk = "wkend" if cls[day]["weekend"] else "wkday"
        rows = sorted(per_day_open[day], key=lambda r: r[0])
        n = len(rows)
        nD = sum(1 for r in rows if "D" in r[1])
        nS = sum(1 for r in rows if "S" in r[1])
        nDd = sum(1 for r in rows if "D" in r[1] and r[2])
        nX = sum(1 for r in rows if "D" not in r[1])
        nXd = sum(1 for r in rows if "D" not in r[1] and r[2])
        print("\n  %s %s: %d opens; U at a default time %d (driven %d); U not a default time %d (driven %d);"
              " U at a Summer School time %d" % (day, day.strftime("%a"), n, nD, nDd, nX, nXd, nS))
        cells = []
        for U, tags, dr, L in rows:
            s = "%s[%s]%s" % (lib.fmt_smin(U), tags or "-", L["plate"][-4:])
            if dr:
                s += "+%s %s %s %s" % (lib.fmt_smin(dr[0]), dr[1], dr[2], dr[3])
            else:
                s += "."
            cells.append(s)
        for i in range(0, len(cells), 4):
            print("    " + " | ".join(cells[i:i + 4]))
        Us = {U for U, tags, dr, L in rows}
        miss = collections.defaultdict(list)
        for T, g in sorted(TT["D"][wk].items()):
            if T not in Us:
                miss["/".join(sorted(g))].append(lib.fmt_smin(T))
        print("    default departures with no open at U = T: " + "; ".join(
            "%s %s" % (g, " ".join(v)) for g, v in sorted(miss.items())))

    # ------------------------------------------------------------ 4. the 17:00 baseline
    print("\n## 4. The 16:52 open (U 17:00) on default weekdays")
    base = collections.Counter()
    for day in days:
        if cls[day]["kind"] != "neg" or cls[day]["weekend"]:
            continue
        base["days"] += 1
        hit = [r for r in per_day_open[day] if lib.fmt_smin(r[0]) == "17:00"]
        if hit:
            base["with 16:52 open"] += 1
            if any(r[2] for r in hit):
                base["driven"] += 1
                for r in hit:
                    if r[2]:
                        base["run " + r[2][1] + " " + r[2][2] + " at " + lib.fmt_smin(r[2][0])[:4] + "x"] += 1
    for k2, v in sorted(base.items()):
        print("  %s: %d" % (k2, v))


def pctf(a, b):
    return "%d%%" % round(100.0 * a / b) if b else "-"


if __name__ == "__main__":
    main()
