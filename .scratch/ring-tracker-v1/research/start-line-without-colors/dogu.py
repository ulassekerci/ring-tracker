#!/usr/bin/env python3
"""Questions 1 and 2: doguYurtlar. Does per-vehicle sequencing settle it, and what happens when the
vehicle's earlier trip was never detected?

Usage: RING_EXTRACT_DIR=./extract python3 dogu.py > out/dogu.txt   (after starts.py)

doguYurtlar is the Sarı section's last stop and the Kırmızı section's first, so every Sarı-Kırmızı trip
passes through it, and Mor and both gray lines cross it too. Only Lacivert starts there.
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

from common import EXTRACT, GROUP_FIRST, LINE_GROUP, departures, hm, local, pct, stop_dist, timetable  # noqa: E402
from starts import CROSSING, FIRST_DAY, LAST_DAY, NEAR, OPEN_CAP  # noqa: E402

BLANKS = [(dt.date(2026, 1, 18), dt.date(2026, 2, 7)), (dt.date(2026, 7, 6), dt.date(2026, 7, 12))]


def _hhmm(m):
    return "%02d:%02d" % ((m // 60) % 24, m % 60)


def in_blank(d):
    return any(a <= d <= b for a, b in BLANKS)


def prev_row_gap(P, i):
    return P["ts"][i] - P["ts"][i - 1] if i > 0 else None


def cause(S, e, ev_by_plate, start_by_ei):
    """Why this vehicle had no open trip when it passed doguYurtlar. One label per event."""
    p, i, ts = e["plate"], e["i"], e["ts"]
    P = S["plates"][p]
    day = e["day"]
    # Its own earlier leave-events, same service day, before this one.
    earlier = [x for x in ev_by_plate[p] if x["day"] == day and x["i"] < i]
    a2 = [x for x in earlier if x["fs"] == "a2Metro"]
    last_a2 = a2[-1] if a2 else None
    lid = P["lid"][i]
    first_of_listing = not any(x["i"] < i and P["lid"][x["i"]] == lid for x in earlier)
    # How far back inside this listing does the vehicle's own data go?
    j = i
    while j > 0 and P["lid"][j - 1] == lid:
        j -= 1
    listing_span = (ts - P["ts"][j]) / 60
    near_a2 = min((stop_dist("a2Metro", P["lat"][k], P["lng"][k]) for k in range(j, i + 1)), default=None)
    gap = max((P["ts"][k] - P["ts"][k - 1] for k in range(j + 1, i + 1)), default=0)
    if last_a2 is not None:
        w = last_a2["why"].get("B", "")
        if w.startswith("no drive"):
            return "start at a2Metro rejected by the 60% check", last_a2
        if w.startswith("outside every"):
            return "start at a2Metro outside every departure window", last_a2
        if w.startswith("already"):
            return "a2Metro leave-event skipped as the same trip", last_a2
        s = start_by_ei.get(last_a2["n"])
        if s is None:
            return "a2Metro leave-event gave no start (%s)" % w[:40], last_a2
        endts = P["ts"][s["end_i"]]
        how = ("arrived back at a2Metro" if s["arrive"] else
               "lost in the garage" if s["lost"] == "garage" else "listing ended")
        if endts >= s["ts"] + OPEN_CAP:
            how = "%d-min sequencing cap" % (OPEN_CAP // 60)
            endts = s["ts"] + OPEN_CAP
        return ("its %s trip (started %s) had already closed: %s at %s, %.1f min before this pass"
                % (s["group"], hm(s["ts"]), how, hm(endts), (ts - endts) / 60)), last_a2
    if first_of_listing and listing_span < 30 and (near_a2 is None or near_a2 > NEAR):
        return "listing opened after the vehicle had left a2Metro (no fix within 150 m of it)", None
    if gap > 330:
        return "gap of %d s in the vehicle's rows inside this listing" % gap, None
    if near_a2 is not None and near_a2 > NEAR:
        return "vehicle in this listing never came within 150 m of a2Metro (%.0f m closest)" % near_a2, None
    return "no earlier leave-event at a2Metro in this listing", None


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    ev_by_plate = collections.defaultdict(list)
    for e in events:
        ev_by_plate[e["plate"]].append(e)
    scope = [e for e in events if e["fs"] == "doguYurtlar" and e["has_timetable"]
             and FIRST_DAY <= e["day"] <= LAST_DAY]

    print("# dogu.py: every leave-event at doguYurtlar, %s..%s" % (FIRST_DAY, LAST_DAY))
    print("Source: extract/state.pkl (starts.py). Sequencing cap %d min." % (OPEN_CAP // 60))
    print("Groups that cross doguYurtlar without starting there: %s. Only Lacivert starts there." %
          ", ".join(CROSSING["doguYurtlar"]))

    print("\n## 1. All %d leave-events at doguYurtlar on a service day with a timetable" % len(scope))
    print("  %-22s %8s %8s %8s %8s" % ("timetable block", "events", "LAC runs", "in window", "fits SK"))
    for label in sorted({e["label"] for e in scope}):
        sel = [e for e in scope if e["label"] == label]
        print("  %-22s %8d %8d %8d %8d" % (
            label, len(sel), sum(1 for e in sel if e["cands"]), sum(1 for e in sel if e["inwin"]),
            sum(1 for e in sel if e["tfit"][0] == "SK")))

    print("\n## 2. What the trajectory says each one is (color-free truth)")
    print("  The fixes after the leave-event, against the continuation geometry of each running group.")
    print("  Lacivert and Mor share their whole loop apart from the last two stops, so a genuine Lacivert")
    print("  trip is 'undecided', not 'LAC': the geometry can only rule the Kırmızı section in or out.")
    tab = collections.Counter((e["label"], str(e["tfit"][0])) for e in scope)
    for (label, fit), n in sorted(tab.items()):
        print("  %-22s fits %-6s %6d" % (label, fit, n))

    dflt = [e for e in scope if e["label"] == "default"]
    print("\n## 3. Question 1: does per-vehicle sequencing settle doguYurtlar?")
    print("  Over the %d default-schedule events (the only block where Lacivert runs):" % len(dflt))
    openB = [e for e in dflt if e["open"].get("B")]
    print("    the vehicle already had an open trip: %d (%s)" % (
        len(openB), dict(collections.Counter(e["open"]["B"][0] for e in openB))))
    print("    no open trip: %d" % (len(dflt) - len(openB)))
    inwin = [e for e in dflt if e["inwin"]]
    print("\n  Of the %d that fall inside a Lacivert departure window (what rule A would take):" % len(inwin))
    ob = [e for e in inwin if e["open"].get("B")]
    print("    explained as an open trip's section switch or mid-route pass: %d  (%s)" % (
        len(ob), dict(collections.Counter(e["open"]["B"][0] for e in ob))))
    print("      of those, the trajectory then fits: %s" % dict(collections.Counter(str(e["tfit"][0]) for e in ob)))
    nob = [e for e in inwin if not e["open"].get("B")]
    print("    no open trip, so rule B takes them as Lacivert starts: %d" % len(nob))
    print("      of those, the trajectory fits: %s" % dict(collections.Counter(str(e["tfit"][0]) for e in nob)))
    print("    Lacivert starts finally accepted: rule A %d, rule B %d, rule C %d (color baseline %d)" % (
        sum(1 for e in dflt if e["group"].get("A") == "LAC"), sum(1 for e in dflt if e["group"].get("B") == "LAC"),
        sum(1 for e in dflt if e["group"].get("C") == "LAC"), sum(1 for e in dflt if e["group"].get("color") == "LAC")))

    print("\n  Every Sarı-Kırmızı trip passes doguYurtlar. Does sequencing see it?")
    skpass = [e for e in dflt if e["tfit"][0] == "SK"]
    print("    events whose trajectory fits the Kırmızı section: %d" % len(skpass))
    print("      with an open SK trip at that moment: %d" % sum(1 for e in skpass if (e["open"].get("B") or ("", ""))[0] == "SK"))
    print("      with an open trip of another group: %d" % sum(
        1 for e in skpass if e["open"].get("B") and e["open"]["B"][0] != "SK"))
    print("      with no open trip at all: %d" % sum(1 for e in skpass if not e["open"].get("B")))
    print("      ... and of those, inside a Lacivert window: %d" % sum(
        1 for e in skpass if not e["open"].get("B") and e["inwin"]))
    lag = sorted((e["ts"] - e["open"]["B"][1]) / 60 for e in skpass if (e["open"].get("B") or ("",))[0] == "SK")
    print("    minutes from the open SK trip's start to the doguYurtlar pass: %s, min %.1f, max %.1f" % (
        pct(lag, (0.1, 0.5, 0.9)), lag[0], lag[-1]))

    print("\n  How long must a trip stay open to cover these passes? Unconditional: for every doguYurtlar")
    print("  event whose trajectory fits the Kırmızı section, the time since that vehicle's own last")
    print("  accepted Sarı-Kırmızı start on the same service day, ignoring the cap entirely.")
    lastsk = {}
    for st in sorted(S["results"]["C"]["starts"], key=lambda s: s["ts"]):
        if st["group"] == "SK":
            lastsk.setdefault((st["plate"], st["day"]), []).append(st["ts"])
    gaps = []
    orphan = 0
    for e in skpass:
        prev = [t for t in lastsk.get((e["plate"], e["day"]), []) if t < e["ts"]]
        if not prev:
            orphan += 1
            continue
        gaps.append((e["ts"] - prev[-1]) / 60)
    gaps.sort()
    print("    events measured: %d (%d had no accepted Sarı-Kırmızı start earlier that day)" % (len(gaps), orphan))
    print("    minutes since that start: %s, min %.1f, max %.1f" % (pct(gaps, (0.5, 0.9, 0.99)), gaps[0], gaps[-1]))
    print("    the cap must exceed this maximum, or a genuine mid-route pass stops being covered.")
    for c in (35, 40, 45, 50, 60, 75):
        print("      cap %2d min would leave %4d of these %d passes uncovered" % (
            c, sum(1 for g in gaps if g > c), len(gaps)))

    print("\n  Mor also crosses doguYurtlar. When?")
    mor = [e for e in dflt if e["tfit"][0] == "MOR"]
    mins = sorted((local(e["ts"]).hour * 60 + local(e["ts"]).minute + (1440 if local(e["ts"]).hour < 6 else 0))
                  for e in mor)
    print("    events whose trajectory fits Mor: %d, clock time min %s, p50 %s, max %s" % (
        len(mor), _hhmm(mins[0]), _hhmm(mins[len(mins) // 2]), _hhmm(mins[-1])))
    print("    of them inside a Lacivert departure window: %d" % sum(1 for e in mor if e["inwin"]))
    print("    (Lacivert's last window closes at 20:15; Mor's first departure is 20:30 from a1Kapisi.)")

    print("\n## 4. Question 2: when sequencing fails")
    print("  A default-schedule event inside a Lacivert window, no open trip, and the trajectory fits the")
    print("  Kırmızı section: rule B calls it a Lacivert start and it is not one.")
    bad = [e for e in nob if e["tfit"][0] == "SK"]
    print("  cases: %d over the logged year, on %d service days" % (len(bad), len({e["day"] for e in bad})))
    start_by_ei = {s["ei"]: s for s in S["results"]["B"]["starts"]}
    causes = collections.Counter()
    rows = []
    for e in bad:
        c, ref = cause(S, e, ev_by_plate, start_by_ei)
        causes[c] += 1
        rows.append((e, c, ref))
    for c, n in causes.most_common():
        print("    %-96s %4d" % (c, n))
    print("\n  Every case:")
    print("  %-11s %-9s %-11s %-6s %-11s %s" % ("day", "time", "plate", "rule B", "claimed", "cause"))
    for e, c, ref in sorted(rows, key=lambda r: r[0]["ts"]):
        s = start_by_ei.get(e["n"])
        dep = s.get("dep") if s else None
        print("  %-11s %-9s %-11s %-6s %-11s %s" % (
            e["day"], hm(e["ts"]), e["plate"], e["group"].get("B") or "-",
            (dep["line"] + " " + dep["hhmm"]) if dep else "-", c))

    claimed = [e for e, c, r in rows if start_by_ei.get(e["n"], {}).get("dep")]
    print("\n  Does it claim a Lacivert departure? %d of %d did (rule B): %s" % (
        len(claimed), len(rows), ", ".join("%s %s" % (e["day"], start_by_ei[e["n"]]["dep"]["hhmm"]) for e in claimed)))
    print("  Rule C rejects %d of them on geometry." % sum(1 for e, c, r in rows if e["group"].get("C") is None))

    print("\n  Blanks and coverage, for the record:")
    print("    service days with a timetable and no rows at all: %d" % len(S["zero_days"]))
    print("    the two logger blanks (2026-01-18..02-07, 2026-07-06..12) hold %d doguYurtlar events" %
          sum(1 for e in scope if in_blank(e["day"])))
    print("    coverage outages found inside listings: %d" % len(S["outages"]))

    print("\n## 5. The same question from the other side: Lacivert starts the rules disagree about")
    diff = [e for e in dflt if len({e["group"].get(r) for r in ("color", "A", "B", "C")}) > 1]
    print("  events where the four rules do not all agree: %d" % len(diff))
    print("  %-11s %-9s %-11s %-5s %-6s %-6s %-6s %-6s %-6s %s" % (
        "day", "time", "plate", "fam", "color", "A", "B", "C", "fits", "why (rule C)"))
    for e in sorted(diff, key=lambda x: x["ts"]):
        print("  %-11s %-9s %-11s %-5s %-6s %-6s %-6s %-6s %-6s %s" % (
            e["day"], hm(e["ts"]), e["plate"], e["fam"], e["group"].get("color") or "-",
            e["group"].get("A") or "-", e["group"].get("B") or "-", e["group"].get("C") or "-",
            str(e["tfit"][0]), e["why"].get("C", "")[:60]))


if __name__ == "__main__":
    main()
