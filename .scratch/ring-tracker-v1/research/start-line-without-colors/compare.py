#!/usr/bin/env python3
"""Question 4: the re-run. Ticket 01's matching over the whole logged year with the colors switched off,
against the color-based baseline produced by the same code.

Usage: RING_EXTRACT_DIR=./extract python3 compare.py > out/compare.txt   (after starts.py)

Everything here compares rules on the *same* leave-events, so a difference is always a decision difference,
never a detection difference: the strict 150 m start rule and the 60% confirm check are identical in all of
them. "Departures" are the timetable's departures; a departure is tracked when matching gave it a start.
"""
import collections
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import (EXTRACT, LINE_GROUP, LINE_ORDER, LINE_SHORT, daterange, hm,  # noqa: E402
                    service_day, timetable)
from starts import FIRST_DAY, LAST_DAY  # noqa: E402

BASE = "color"
OTHERS = ["A", "B", "C"]


def dep_key(D):
    return (D["day"], D["line"], D["hhmm"])


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    res = S["results"]
    plates = S["plates"]
    scope = [e for e in events if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY]

    print("# compare.py: the color-free rules against the color baseline, %s..%s" % (FIRST_DAY, LAST_DAY))
    print("Source: extract/state.pkl (starts.py), which ran ticket 01's align()/match() once per rule.")
    print("Baseline '%s' is build.py's own decision logic with ticket 13's strict 150 m rule." % BASE)

    print("\n## 1. Per leave-event: what each rule decided, against the baseline")
    print("  Over the %d leave-events on a service day with a timetable." % len(scope))
    print("  %-6s %8s %8s %8s %8s %8s" % ("rule", "same", "changed", "lost", "gained", "both none"))
    changed = {}
    for r in OTHERS:
        same = ch = lost = gain = none = 0
        ch_list = []
        for e in scope:
            b, x = e["group"].get(BASE), e["group"].get(r)
            if b == x:
                same += 1 if b else 0
                none += 0 if b else 1
            elif b and x:
                ch += 1
                ch_list.append(e)
            elif b:
                lost += 1
                ch_list.append(e)
            else:
                gain += 1
                ch_list.append(e)
        changed[r] = ch_list
        print("  %-6s %8d %8d %8d %8d %8d" % (r, same, ch, lost, gain, none))
    print("  changed = both rules took it but as different line groups; lost = only the baseline took it;")
    print("  gained = only this rule took it. 'both none' = neither accepted a start there.")

    print("\n## 2. Rule C's disagreements with the baseline, in detail")
    print("  %-22s %-9s %-9s %6s" % ("timetable block", BASE, "C", "events"))
    tab = collections.Counter((e["label"], str(e["group"].get(BASE)), str(e["group"].get("C")))
                              for e in changed["C"])
    for (label, b, x), n in sorted(tab.items(), key=lambda kv: -kv[1]):
        print("  %-22s %-9s %-9s %6d" % (label, b, x, n))
    print("\n  Every one of them:")
    print("  %-11s %-9s %-11s %-5s %-6s %-6s %-6s %s" % (
        "day", "time", "plate", "fam", BASE, "C", "fits", "why C decided that"))
    for e in sorted(changed["C"], key=lambda e: e["ts"]):
        print("  %-11s %-9s %-11s %-5s %-6s %-6s %-6s %s" % (
            e["day"], hm(e["ts"]), e["plate"], e["fam"], e["group"].get(BASE) or "-",
            e["group"].get("C") or "-", str(e["tfit"][0]), e["why"].get("C", "")))

    print("\n## 3. Starts that never matched a departure (the rule invented a trip)")
    print("  %-6s %8s %8s  %s" % ("rule", "starts", "unmatched", "unmatched by group"))
    for r in [BASE] + OTHERS:
        ss = [s for s in res[r]["starts"] if FIRST_DAY <= s["day"] <= LAST_DAY]
        un = [s for s in ss if not s["dep"]]
        print("  %-6s %8d %8d  %s" % (r, len(ss), len(un),
                                      dict(sorted(collections.Counter(s["group"] for s in un).items()))))
    ev_by_n = {e["n"]: e for e in events}
    print("\n  The baseline's unmatched starts, and what rule C did with the same leave-event:")
    for s in [s for s in res[BASE]["starts"] if FIRST_DAY <= s["day"] <= LAST_DAY and not s["dep"]]:
        e = ev_by_n[s["ei"]]
        print("    %s %s %s %s baseline %s -> C %s (%s)" % (
            s["day"], hm(s["ts"]), s["plate"], s["fs"], s["group"], e["group"].get("C") or "-",
            e["why"].get("C", "")))
    print("\n  Rule C's unmatched starts:")
    for s in [s for s in res["C"]["starts"] if FIRST_DAY <= s["day"] <= LAST_DAY and not s["dep"]]:
        e = ev_by_n[s["ei"]]
        print("    %s %s %s %s C %s, baseline %s (%s)" % (
            s["day"], hm(s["ts"]), s["plate"], s["fs"], s["group"], e["group"].get(BASE) or "-",
            e["why"].get(BASE, "")))

    print("\n## 4. Departures tracked, per line, baseline vs each rule")
    tracked = {r: {dep_key(D) for D in res[r]["deps"] if D["start"]} for r in [BASE] + OTHERS}
    alldeps = {dep_key(D): D for D in res[BASE]["deps"]}
    print("  %-14s %8s %8s %8s %8s %8s   %s" % (
        "line", "deps", BASE, "A", "B", "C", "C vs baseline"))
    for lid in LINE_ORDER:
        ds = [k for k in alldeps if k[1] == lid]
        if not ds:
            continue
        g = len([k for k in ds if k in tracked["C"] and k not in tracked[BASE]])
        l = len([k for k in ds if k in tracked[BASE] and k not in tracked["C"]])
        print("  %-14s %8d %8d %8d %8d %8d   +%d -%d  (net %+d)" % (
            LINE_SHORT[lid], len(ds), *[len([k for k in ds if k in tracked[r]]) for r in [BASE] + OTHERS],
            g, l, g - l))
    ds = list(alldeps)
    print("  %-14s %8d %8d %8d %8d %8d   +%d -%d  (net %+d)" % (
        "ALL", len(ds), *[len([k for k in ds if k in tracked[r]]) for r in [BASE] + OTHERS],
        len([k for k in ds if k in tracked["C"] and k not in tracked[BASE]]),
        len([k for k in ds if k in tracked[BASE] and k not in tracked["C"]]),
        len([k for k in ds if k in tracked["C"]]) - len([k for k in ds if k in tracked[BASE]])))
    print("  (+gained = tracked by C and not by the baseline; -lost = the other way round.)")

    print("\n## 5. The same, per timetable block")
    print("  %-22s %-14s %8s %8s %8s %8s %8s" % ("block", "line", "deps", BASE, "A", "B", "C"))
    for label in sorted({D["label"] for D in res[BASE]["deps"]}):
        for lid in LINE_ORDER:
            ds = [k for k, D in alldeps.items() if D["label"] == label and k[1] == lid]
            if not ds:
                continue
            print("  %-22s %-14s %8d %8d %8d %8d %8d" % (
                label, LINE_SHORT[lid], len(ds),
                *[len([k for k in ds if k in tracked[r]]) for r in [BASE] + OTHERS]))

    print("\n## 6. The weekends where a gray ring carried another line's color")
    print("  A service day whose timetable has only the gray rings. Row colors are read straight from the")
    print("  log and never used to decide a line; they are shown only to say where the baseline was misled.")
    fam_day = collections.defaultdict(collections.Counter)
    for p, P in plates.items():
        for k in range(len(P["ts"])):
            fam_day[service_day(P["ts"][k])][P["fam"][k]] += 1
    gray_days = []
    for day in daterange(FIRST_DAY, LAST_DAY):
        label, block = timetable(day)
        if block is None:
            continue
        if {LINE_GROUP[lid] for lid in block} != {"GRAY"}:
            continue
        gray_days.append((day, label, fam_day.get(day, collections.Counter())))
    print("  %-11s %-22s %6s %-30s %5s %6s %5s %5s  %s" % (
        "day", "block", "rows", "row colors", "deps", BASE, "B", "C", "departures C tracked and %s did not" % BASE))
    tot = collections.Counter()
    for day, label, c in gray_days:
        ds = [k for k, D in alldeps.items() if D["day"] == day]
        n = sum(c.values())
        mix = ", ".join("%s %d%%" % (f, round(100 * v / n)) for f, v in c.most_common(3)) if n else "-"
        row = [len([k for k in ds if k in tracked[r]]) for r in (BASE, "B", "C")]
        miss = [k[2] for k in sorted(ds) if k in tracked["C"] and k not in tracked[BASE]]
        wrong = bool(n) and c.most_common(1)[0][0] != "GRAY"
        tot["days"] += 1
        tot["deps"] += len(ds)
        for r, v in zip((BASE, "B", "C"), row):
            tot[r] += v
        if wrong:
            tot["wrong_days"] += 1
            tot["wrong_deps"] += len(ds)
            for r, v in zip(("w" + BASE, "wB", "wC"), row):
                tot[r] += v
        print("  %-11s %-22s %6d %-30s %5d %6d %5d %5d  %s" % (
            day, label, n, mix, len(ds), row[0], row[1], row[2], " ".join(miss) if miss else "-"))
    print("  %-11s %-22s %6s %-30s %5d %6d %5d %5d" % (
        "ALL %d days" % tot["days"], "", "", "", tot["deps"], tot[BASE], tot["B"], tot["C"]))
    print("  of them, the %d days whose majority row color is not gray: %d departures, baseline %d, B %d, C %d"
          % (tot["wrong_days"], tot["wrong_deps"], tot["w" + BASE], tot["wB"], tot["wC"]))

    print("\n## 7. Every service day where the row colors disagree with the timetable")
    print("  Share of rows whose upstream color family belongs to no line running that day.")
    bad_days = []
    for day in daterange(FIRST_DAY, LAST_DAY):
        label, block = timetable(day)
        if block is None:
            continue
        gs = {LINE_GROUP[lid] for lid in block}
        c = fam_day.get(day, collections.Counter())
        n = sum(c.values())
        if not n:
            continue
        off = sum(v for f, v in c.items() if f not in gs)
        if off / n > 0.10:
            bad_days.append((day, label, n, off / n, c))
    print("  service days where over 10%% of the rows carry a color no line running that day uses: %d" % len(bad_days))
    print("  %-11s %-22s %8s %7s  %s" % ("day", "block", "rows", "off", "colors"))
    for day, label, n, f, c in bad_days:
        print("  %-11s %-22s %8d %6.0f%%  %s" % (
            day, label, n, 100 * f, ", ".join("%s %d" % (k, v) for k, v in c.most_common())))


if __name__ == "__main__":
    main()
