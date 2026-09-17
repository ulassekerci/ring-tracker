#!/usr/bin/env python3
"""Can the recommended rule run live? The live logger has to name a start's line as it happens, at the
latest by the 60% confirm point; the nightly derivation and the legacy import can look at the whole trip.

Usage: RING_EXTRACT_DIR=./extract python3 live.py > out/live.txt   (after starts.py)

Measures, per leave-event that actually needs the geometry layer (a rival group crosses this first stop that
day), how long after the leave-event each of the three answers is available:
  - the schedule window: instantly, at the leave-event itself;
  - per-vehicle sequencing: instantly, from state the logger already holds;
  - the trajectory geometry: at the first fix within 80 m of one running group and over 150 m from every
    other, using plain distance-to-path.
and compares that with the 60% confirm point, which is when a start becomes public anyway.
"""
import collections
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import EXTRACT, MAXDIST, hm, stop_dist  # noqa: E402
from starts import DROVE, FIRST_DAY, LAST_DAY, NEAR  # noqa: E402


def q(xs, ps=(0.5, 0.9, 1.0)):
    if not xs:
        return "-"
    xs = sorted(xs)
    return " / ".join("%.1f" % (xs[min(len(xs) - 1, int(p * len(xs)) - (1 if p == 1.0 else 0))] / 60) for p in ps)


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    plates = S["plates"]
    res = S["results"]
    ev_by_n = {e["n"]: e for e in events}

    print("# live.py: when each layer's answer is available, against the 60% confirm point")
    print("Source: extract/state.pkl (starts.py). Scope %s..%s." % (FIRST_DAY, LAST_DAY))

    # Time from each accepted rule-C start to its own 60% confirm point.
    print("\n## 1. How long a start takes to confirm at all (60% of the group's farthest stop)")
    print("  %-6s %8s   %s" % ("group", "starts", "minutes from the leave-event to the confirm point p50/p90/max"))
    byg = collections.defaultdict(list)
    for s in res["C"]["starts"]:
        if FIRST_DAY <= s["day"] <= LAST_DAY:
            byg[s["group"]].append(s["confirm"] - s["ts"])
    for g in sorted(byg):
        print("  %-6s %8d   %s" % (g, len(byg[g]), q(byg[g])))
    allc = [x for v in byg.values() for x in v]
    print("  %-6s %8d   %s" % ("ALL", len(allc), q(allc)))

    print("\n## 2. When the geometry layer has an answer, for the events that need it")
    print("  'Needs it' = a group that does not start here has departures here today and its route passes")
    print("  within 150 m of this first stop, so the schedule alone cannot tell a start from a pass.")
    need = [e for e in events if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY
            and e["rivals"] and e["tfit"][4] >= 2]
    dec = [e for e in need if e["tfit"][1] is not None]
    print("  events that need it: %d, of which the geometry decides: %d (%.1f%%)" % (
        len(need), len(dec), 100 * len(dec) / max(1, len(need))))
    print("  minutes from the leave-event to the geometric decision p50/p90/max: %s" % q([e["tfit"][1] for e in dec]))
    print("  metres of separation at the deciding fix p50/p90/max: %s" % " / ".join(
        "%.0f" % v for v in (lambda xs: [xs[len(xs) // 2], xs[min(len(xs) - 1, int(0.9 * len(xs)))], xs[-1]])(
            sorted(e["tfit"][3] for e in dec))))
    print("  fixes looked at before it decided p50/p90/max: %s" % " / ".join(
        "%d" % v for v in (lambda xs: [xs[len(xs) // 2], xs[min(len(xs) - 1, int(0.9 * len(xs)))], xs[-1]])(
            sorted(e["tfit"][2] for e in dec))))

    print("\n## 3. The only case that needs the geometry to decide a start: doguYurtlar in a Lacivert window")
    print("  Per event: when the 60%% confirm point for Lacivert (%.0f m from doguYurtlar) is reached, and" %
          (DROVE * MAXDIST["LAC"]))
    print("  when the geometry has its answer. If the geometry is first, the rule works live with no delay.")
    scope = [e for e in events if e["fs"] == "doguYurtlar" and e["inwin"] and e["label"] == "default"
             and FIRST_DAY <= e["day"] <= LAST_DAY]
    thr = DROVE * MAXDIST["LAC"]
    rows = []
    for e in scope:
        P = plates[e["plate"]]
        T, LAT, LNG, LID = P["ts"], P["lat"], P["lng"], P["lid"]
        i = e["i"]
        tconf = None
        j = i
        while j < len(T) and LID[j] == LID[i] and T[j] - T[i] <= 25 * 60:
            d = stop_dist("doguYurtlar", LAT[j], LNG[j])
            if j > i and d <= NEAR:
                break
            if d >= thr:
                tconf = T[j] - T[i]
                break
            j += 1
        rows.append((e, tconf, e["tfit"][1]))
    both = [(a, b) for e, a, b in rows if a is not None and b is not None]
    print("  events: %d" % len(rows))
    print("    reach the Lacivert confirm point at all: %d" % sum(1 for e, a, b in rows if a is not None))
    print("    the geometry decides: %d" % sum(1 for e, a, b in rows if b is not None))
    print("    both: %d, of which the geometry is first: %d (%.1f%%)" % (
        len(both), sum(1 for a, b in both if b <= a), 100 * sum(1 for a, b in both if b <= a) / max(1, len(both))))
    print("  minutes to the confirm point p50/p90/max: %s" % q([a for e, a, b in rows if a is not None]))
    print("  minutes to the geometric answer p50/p90/max: %s" % q([b for e, a, b in rows if b is not None]))
    print("  minutes the geometric answer arrives AFTER the confirm point p50/p90/max: %s" %
          q([b - a for a, b in both]))
    print("  (positive means the line is still unknown when the start would otherwise be published.)")
    late = [(e, a, b) for e, a, b in rows if a is not None and b is not None and b > a]
    print("  events where the geometry answers after the confirm point: %d" % len(late))
    for e, a, b in sorted(late, key=lambda r: r[0]["ts"])[:20]:
        print("    %s %s %s confirm +%.1f min, geometry +%.1f min, fits %s" % (
            e["day"], hm(e["ts"]), e["plate"], a / 60, b / 60, e["tfit"][0]))

    print("\n## 4. What a live logger would have shown in the meantime")
    print("  Between the leave-event and the confirm point nothing is published: ticket 01's confirm check")
    print("  is what makes a start public. The question is only whether the line is known by then.")
    undec = [e for e, a, b in rows if b is None]
    print("  events in a Lacivert window whose geometry never decided: %d" % len(undec))
    print("    of them, sequencing already had an open trip: %d" % sum(1 for e in undec if e["open"].get("C")))
    print("    of them, rule C accepted as a Lacivert start: %d" % sum(1 for e in undec if e["group"].get("C")))
    print("  A Lacivert start that the geometry leaves undecided is accepted, not held: Lacivert and Mor")
    print("  share their loop, so 'undecided' is what a genuine Lacivert trip looks like. The geometry is")
    print("  only ever used to reject, never to choose between two candidates.")

    print("\n## 5. Rule C's rejections, and how long each took to establish")
    why = collections.Counter()
    when = collections.defaultdict(list)
    for e in events:
        if not (e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY):
            continue
        w = e["why"].get("C", "")
        k = ("geometry" if w.startswith("geometry") else "sequencing" if w.startswith("sequencing") else
             "schedule" if w.startswith(("no group", "outside", "ambiguous")) else
             "confirm check" if w.startswith("no drive") else
             "same trip" if w.startswith("already") else "accepted")
        why[k] += 1
        if k == "geometry":
            when[k].append(e["tfit"][1])
    print("  %-16s %8s" % ("decided by", "events"))
    for k, n in why.most_common():
        print("  %-16s %8d" % (k, n))
    print("  the geometry rejections took p50/p90/max minutes: %s" % q([x for x in when["geometry"] if x is not None]))


if __name__ == "__main__":
    main()
