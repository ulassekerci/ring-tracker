#!/usr/bin/env python3
"""Ticket 28: what makes the signals fire on negative days (the timetable in force was right), from the data only.

Usage: ./extract.sh && python3 negatives.py > out/negatives.txt     (reads lib.py's cache)

For every negative day (default days against the default, Summer School days against Summer School) on which one
of the candidate thresholds below fires, prints what the data shows about the day, so the cause can be named:
- rows, plates listed, first and last row (a record that ends early can't show the evening groups; the data
  can't tell a logger stop from no vehicle being listed);
- per group: departures (not blind), driven (a matched start at any time), a group wholly undriven;
- ghost share at +3 and the time it first reached the threshold;
- oow-c runs (time, plate, first stop, path, km) and lst-b opens (open time, implied U = open + 8 min).
Plates listed on the day are compared with the negative median of the same day type: a day with few plates listed
and most departures undriven is what dead trackers (ghost buses) look like in the record.

Candidate thresholds (from signals.py):
  G70/10: ghost share at +3 >= 70% with >= 10 departures past +3
  G15:    ghost count at +3 >= 15
  OC3:    oow-c >= 3 so far
  LB2:    lst-b >= 2 so far;  LB2x: lst-b >= 2 not counting opens at 16:52 (U 17:00, seen on 60 of 88 default weekdays)
"""
import collections

import sys
sys.dont_write_bytecode = True  # keep the checks folder free of __pycache__
import lib  # noqa: E402
import signals as SG


def q(vals, p):
    vals = sorted(vals)
    return vals[min(len(vals) - 1, int(p * len(vals)))] if vals else None


def main():
    S = lib.load()
    sigs, ctx = SG.series(S)
    cls = lib.day_classes(S)
    per_view = {v: lib.by_day(S, v) for v in ("inforce", "default")}
    LBD = lib.listings_by_day(S)

    def plates_listed(day):
        return len({L["plate"] for L in LBD.get(day, [])})

    ref = collections.defaultdict(list)
    for (d, k), s in sigs.items():
        if k == "neg":
            ref["wkend" if ctx[(d, k)]["weekend"] else "wkday"].append(plates_listed(d))
    tests = {
        "G70/10": lambda s: SG.first_share(s["due"], 0.7, 10),
        "G15": lambda s: SG.first_count(s["ghost"], 15),
        "OC3": lambda s: SG.first_count(s["oow-c"], 3),
        "LB2": lambda s: SG.first_count(s["lst-b"], 2),
        "LB2x": lambda s: SG.first_count([m for m in s["lst-b"] if lib.fmt_smin(m) != "16:52"], 2),
    }
    print("# negatives.py: ticket 28, negative days on which a candidate threshold fires")
    for wk in ("wkday", "wkend"):
        print("plates listed per negative %s: p10/p50/p90 %d/%d/%d" % (wk, q(ref[wk], .1), q(ref[wk], .5),
                                                                       q(ref[wk], .9)))
    # counts per test and class
    print("\n## Fired on (days)")
    for name, f in tests.items():
        c = collections.Counter()
        n = collections.Counter()
        for (d, k), s in sigs.items():
            key = (k, "wkend" if ctx[(d, k)]["weekend"] else "wkday")
            n[key] += 1
            c[key] += f(s) is not None
        print("  %-7s " % name + "  ".join("%s %s %d/%d" % (k, w, c[(k, w)], n[(k, w)]) for k, w in sorted(n)))

    print("\n## Negative days that fire, with what the data shows")
    for (d, k), s in sorted(sigs.items()):
        if k not in ("neg", "neg-SS"):
            continue
        fired = {name: f(s) for name, f in tests.items() if f(s) is not None}
        if not fired:
            continue
        cx = ctx[(d, k)]
        view = "inforce"
        E, St, Dp = per_view[view]
        deps = [D for D in Dp.get(d, []) if not D["blind"]]
        by = collections.defaultdict(list)
        for D in deps:
            by[D["group"]].append(D)
        wk = "wkend" if cx["weekend"] else "wkday"
        ts = [t for L in LBD.get(d, []) for t in (L["t0"], L["t1"])]
        print("\n  %s %s %s (%s): %s" % (d, d.strftime("%a"), cx["label"], k, ", ".join(
            "%s at %s" % (n, lib.fmt_smin(m)) for n, m in fired.items())))
        print("    rows %d, plates listed %d (neg %s p50 %d), rows %s-%s, deps %d, blind %d, ghost at +3 %d (%.0f%%)" % (
            cx["rows"], plates_listed(d), wk, q(ref[wk], .5), lib.hm(min(ts)) if ts else "-",
            lib.hm(max(ts)) if ts else "-", cx["deps"], cx["blind"], len(s["ghost"]),
            100.0 * len(s["ghost"]) / cx["deps"] if cx["deps"] else 0))
        print("    groups: " + ", ".join("%s %d/%d%s" % (g, sum(1 for D in by[g] if D["start"] is not None), len(by[g]),
                                                         " (none driven)" if not any(D["start"] for D in by[g]) else "")
                                        for g in lib.GROUPS if by.get(g)))
        if s.get("oow-c-ev"):
            print("    oow-c: " + ", ".join("%s %s %s->%s %.1f km" % (
                lib.hm(e["ts"]), e["plate"][-4:], e["fs"], lib.best_label(e["shape"][2]), e["shape"][1] / 1000)
                for e in s["oow-c-ev"]))
        if s.get("lst-b"):
            print("    lst-b opens (U): " + ", ".join("%s (%s)" % (lib.fmt_smin(m), lib.fmt_smin(int(m) + 8))
                                                  for m in s["lst-b"]))


if __name__ == "__main__":
    main()
