#!/usr/bin/env python3
"""Question 3: a1Kapisi. Ticket 05's loader guard covers Kahverengi against Mor. Does anything cover a gray
bus passing a1Kapisi mid-trip?

Usage: RING_EXTRACT_DIR=./extract python3 a1kapisi.py > out/a1kapisi.txt   (after starts.py)

Two separate checks:
- the timetables: can gray and Kahverengi/Mor have departures on the same service day at all?
- the logs: did a gray bus ever run on a service day whose timetable has Kahverengi or Mor?
"""
import collections
import datetime as dt
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import (EXTRACT, FIRST_STOPS, GROUP_FIRST, GROUP_WINDOW, LINE_GROUP, LINE_SHORT,  # noqa: E402
                    daterange, departures, hm, local, service_day, timetable)
from paths import PATHS  # noqa: E402
from starts import CONT, CROSSING, FIRST_DAY, LAST_DAY  # noqa: E402


def windows(day):
    """[(group, lo, hi)] in epoch seconds, per departure."""
    out = []
    for e, lid, hhmm in departures(day):
        g = LINE_GROUP[lid]
        lo, hi = GROUP_WINDOW[g]
        out.append((g, lid, hhmm, e + lo * 60, e + hi * 60))
    return out


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    plates = S["plates"]

    print("# a1kapisi.py: is a gray bus crossing a1Kapisi mid-trip covered?  %s..%s" % (FIRST_DAY, LAST_DAY))
    print("Source: data/schedule.json and extract/state.pkl (starts.py).")
    print("Groups whose route crosses a1Kapisi without starting there: %s" % ", ".join(CROSSING["a1Kapisi"]))

    print("\n## 1. Do gray and Kahverengi/Mor ever have departures on the same service day?")
    combos = collections.Counter()
    clash_days = []
    for day in daterange(FIRST_DAY, LAST_DAY):
        label, block = timetable(day)
        if block is None:
            combos[(label, "no timetable")] += 1
            continue
        gs = frozenset(LINE_GROUP[lid] for lid in block)
        combos[(label, ",".join(sorted(gs)))] += 1
        if "GRAY" in gs and ({"KAH", "MOR"} & gs):
            clash_days.append(day)
    print("  %-22s %-24s %6s" % ("timetable block", "line groups running", "days"))
    for (label, gs), n in sorted(combos.items()):
        print("  %-22s %-24s %6d" % (label, gs, n))
    print("  service days whose timetable has gray together with Kahverengi or Mor: %d %s" % (
        len(clash_days), clash_days if clash_days else ""))

    print("\n## 2. Every first stop shared by two groups on one service day, and the gap between their windows")
    print("  Ticket 05's loader guard rejects a timetable whose departure windows overlap for lines sharing a")
    print("  first stop. Measured over every service day in range, per first stop.")
    worst = {}
    for day in daterange(FIRST_DAY, LAST_DAY):
        label, block = timetable(day)
        if block is None:
            continue
        for fs in FIRST_STOPS:
            ws = [w for w in windows(day) if GROUP_FIRST.get(LINE_GROUP[w[1]]) == fs]
            gs = {w[0] for w in ws}
            if len(gs) < 2:
                continue
            for a in ws:
                for b in ws:
                    if a[0] >= b[0]:
                        continue
                    # Separation between two intervals; negative means they overlap.
                    gap = max(b[3] - a[4], a[3] - b[4])
                    key = (label, fs, a[0], b[0])
                    if key not in worst or gap < worst[key][0]:
                        worst[key] = (gap, day, a, b)
    print("  %-22s %-14s %-12s %10s  %s" % ("block", "first stop", "groups", "gap (min)", "tightest pair"))
    for key in sorted(worst):
        gap, day, a, b = worst[key]
        print("  %-22s %-14s %-12s %9.1f    %s %s %s vs %s %s" % (
            key[0], key[1], "%s/%s" % (key[2], key[3]), gap / 60, day,
            LINE_SHORT[a[1]], a[2], LINE_SHORT[b[1]], b[2]))
    print("  (minutes: the separation between the two groups' windows; negative would mean they overlap.)")
    print("  overlapping pairs anywhere in the year: %d" % sum(1 for k in worst if worst[k][0] < 0))

    print("\n## 3. The a1Kapisi leave-events the logs actually hold")
    a1 = [e for e in events if e["fs"] == "a1Kapisi" and e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY]
    print("  %-22s %8s %8s %8s %8s" % ("block", "events", "0 cands", "1 in win", "2 cands"))
    for label in sorted({e["label"] for e in a1}):
        sel = [e for e in a1 if e["label"] == label]
        print("  %-22s %8d %8d %8d %8d" % (label, len(sel), sum(1 for e in sel if not e["cands"]),
                                           sum(1 for e in sel if len(e["inwin"]) == 1),
                                           sum(1 for e in sel if len(e["cands"]) == 2)))
    nocand = [e for e in a1 if not e["cands"]]
    print("  events where no group starts at a1Kapisi that day: %d" % len(nocand))
    print("    weekday of those events: %s" % dict(collections.Counter(
        e["day"].strftime("%a") for e in nocand)))
    print("    trajectory fit: %s" % dict(collections.Counter(str(e["tfit"][0]) for e in nocand)))
    print("    every one is dropped by the schedule alone ('no group starts here today'): %d" %
          sum(1 for e in nocand if all(e["group"].get(r) is None for r in ("A", "B", "C"))))
    print("    the color baseline drops them because: %s" % dict(collections.Counter(
        e["why"].get("color", "")[:40] for e in nocand)))

    print("\n## 4. Did a gray bus ever run on a day whose timetable has Kahverengi or Mor?")
    print("  Two tests, neither of which uses the upstream color to decide the line.")
    print("  (a) rows tagged #737373 by upstream, by service day type:")
    tag = collections.Counter()
    daytag = collections.defaultdict(set)
    for p, P in plates.items():
        for k in range(len(P["ts"])):
            if P["fam"][k] != "GRAY":
                continue
            d = service_day(P["ts"][k])
            label, block = timetable(d)
            gs = frozenset(LINE_GROUP[lid] for lid in (block or {}))
            kind = "no timetable" if block is None else (",".join(sorted(gs)))
            tag[(label, kind)] += 1
            daytag[(label, kind)].add(d)
    for key, n in sorted(tag.items()):
        ds = sorted(daytag[key])
        print("    %-22s %-16s %8d rows on %3d service days%s" % (
            key[0], key[1], n, len(ds), ("  " + " ".join(d.isoformat() for d in ds)) if len(ds) <= 6 else ""))
    print("  (b) trips whose geometry fits a gray ring and NOT the group the schedule gave them.")
    print("      Per fix: on a gray path if within 80 m of gray-day or gray-night; off its own group if")
    print("      farther than 150 m from every section that group drives away from its first stop.")
    print("      The gray rings share most of their tarmac with the other lines, so 'on a gray path'")
    print("      alone means nothing; only fixes that are on gray and off the bus's own route count.")
    GRAYP = ("gray-day", "gray-night")
    hits = []
    worst = 0.0
    for st in S["results"]["C"]["starts"]:
        block = timetable(st["day"])[1]
        if not block:
            continue
        gs = {LINE_GROUP[lid] for lid in block}
        if not ({"KAH", "MOR"} & gs) or st["group"] == "GRAY":
            continue
        own = CONT.get((st["group"], GROUP_FIRST[st["group"]]), [])
        if not own:
            continue
        P = plates[st["plate"]]
        i = st["i"]
        js = [j for j in range(i, len(P["ts"])) if P["lid"][j] == P["lid"][i] and P["ts"][j] - P["ts"][i] <= 2400]
        if len(js) < 10:
            continue
        n = 0
        for j in js:
            if min(PATHS[k].d(P["lat"][j], P["lng"][j]) for k in GRAYP) <= 80 and \
               min(PATHS[k].d(P["lat"][j], P["lng"][j]) for k in own) > 150:
                n += 1
        f = n / len(js)
        worst = max(worst, f)
        if f > 0.5:
            hits.append((st, f))
    print("    starts checked: every rule-C start on a day whose timetable has Kahverengi or Mor")
    print("    starts where more than half the fixes are on gray and off their own route: %d" % len(hits))
    print("    the highest such share reached by any of them: %.1f%%" % (100 * worst))
    for st, f in sorted(hits, key=lambda h: -h[1])[:20]:
        print("      %s %s %s %s %.2f" % (st["day"], hm(st["ts"]), st["plate"], st["group"], f))

    print("\n## 5. Holidays and unknown temporary schedules")
    print("  These have no timetable, so no departures and no matching: a gray bus on one cannot claim a")
    print("  Kahverengi or Mor departure, because there are none to claim.")
    nod = [e for e in events if not e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY]
    print("  leave-events on such days: %d, at %s" % (len(nod), dict(collections.Counter(e["fs"] for e in nod))))
    print("  service days involved: %s" % " ".join(sorted({e["day"].isoformat() for e in nod})))


if __name__ == "__main__":
    main()
