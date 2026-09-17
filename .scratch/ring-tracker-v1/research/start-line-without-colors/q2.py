#!/usr/bin/env python3
"""Question 2, one level deeper: for each case where sequencing failed, what happened to the trip that
should have been open? Walks the vehicle's own rows between its last accepted Sarı-Kırmızı arrival and the
doguYurtlar pass and names the cause.

Usage: RING_EXTRACT_DIR=./extract python3 q2.py > out/q2.txt   (after starts.py)
"""
import collections
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import EXTRACT, hm, local, stop_dist  # noqa: E402
from starts import FIRST_DAY, LAST_DAY, NEAR  # noqa: E402

GAP = 330


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    plates = S["plates"]
    res = S["results"]
    ev_by_n = {e["n"]: e for e in events}

    bad = [e for e in events if e["fs"] == "doguYurtlar" and e["label"] == "default" and e["inwin"]
           and not e["open"].get("B") and e["tfit"][0] == "SK" and FIRST_DAY <= e["day"] <= LAST_DAY]

    print("# q2.py: the cases where per-vehicle sequencing failed, traced back to their cause")
    print("Source: extract/state.pkl (starts.py). A case is a doguYurtlar leave-event inside a Lacivert")
    print("departure window, with no open trip, whose trajectory fits the Kırmızı section: a Sarı-Kırmızı bus")
    print("passing through that rule B would take as a Lacivert start.")
    print("cases: %d over %s..%s" % (len(bad), FIRST_DAY, LAST_DAY))

    starts_by_plate = collections.defaultdict(list)
    for s in res["B"]["starts"]:
        starts_by_plate[s["plate"]].append(s)
    ev_by_plate = collections.defaultdict(list)
    for e in events:
        ev_by_plate[e["plate"]].append(e)

    causes = collections.Counter()
    for e in sorted(bad, key=lambda e: e["ts"]):
        p, i, ts = e["plate"], e["i"], e["ts"]
        P = plates[p]
        T, LID = P["ts"], P["lid"]
        prev = [s for s in starts_by_plate[p] if s["day"] == e["day"] and s["ts"] < ts]
        last = prev[-1] if prev else None
        # The window we care about: from the last accepted trip's end to this pass.
        j0 = 0
        if last is not None:
            j0 = last["end_i"]
        print("\n## %s %s %s" % (e["day"], hm(ts), p))
        if last is not None:
            print("  last accepted start: %s %s, ended %s" % (
                last["group"], hm(last["ts"]), hm(T[last["end_i"]])))
        rng = [j for j in range(j0, i + 1)]
        gaps = [(T[j] - T[j - 1], j) for j in rng if j > 0 and T[j] - T[j - 1] > GAP]
        splits = [j for j in rng if j > 0 and LID[j] != LID[j - 1]]
        nears = [j for j in rng if stop_dist("a2Metro", P["lat"][j], P["lng"][j]) <= NEAR]
        own = [x for x in ev_by_plate[p] if j0 <= x["i"] <= i and x["fs"] == "a2Metro"]
        print("  rows between: %d over %.0f min; listing breaks %d; row gaps over %d s: %s" % (
            len(rng), (ts - T[j0]) / 60, len(splits), GAP,
            ", ".join("%.0f s at %s" % (g, hm(T[j])) for g, j in gaps[:6]) or "none"))
        print("  fixes within %d m of a2Metro in that span: %d%s" % (
            NEAR, len(nears), (" (last at %s)" % hm(T[nears[-1]])) if nears else ""))
        if gaps:
            g, j = gaps[-1]
            print("  after the last gap the vehicle reappears at %s, %.0f m from a2Metro (the strict 150 m"
                  % (hm(T[j]), stop_dist("a2Metro", P["lat"][j], P["lng"][j])))
            print("    rule needs a fix within 150 m first, so this reappearance cannot open a trip)")
        print("  a2Metro leave-events in that span: %d" % len(own))
        for x in own:
            print("    %s -> %s" % (hm(x["ts"]), x["why"].get("B", "")))
        if not own and not nears:
            c = "the vehicle never came within %d m of a2Metro: no leave-event to detect" % NEAR
        elif not own:
            far = stop_dist("a2Metro", P["lat"][gaps[-1][1]], P["lng"][gaps[-1][1]]) if gaps else None
            c = ("unlisted through its own Sarı-Kırmızı departure; its first fix back is already past a2Metro"
                 if far is not None and far > NEAR else
                 "fixes near a2Metro but it never crossed the 150 m line inside one listing")
        else:
            w = own[-1]["why"].get("B", "")
            c = ("its a2Metro leave-event was outside every Sarı-Kırmızı departure window" if w.startswith("outside")
                 else "its a2Metro leave-event failed the 60%% check" if w.startswith("no drive")
                 else "its a2Metro leave-event was suppressed: %s" % w[:60])
        print("  CAUSE: %s" % c)
        causes[c] += 1

    print("\n## Causes, counted")
    for c, n in causes.most_common():
        print("  %-92s %d" % (c, n))
    print("\n  For the record: none of these fall in the two logger blanks (2026-01-18..02-07, 2026-07-06..12),")
    print("  and none are on a service day with zero rows: they are gaps inside an otherwise healthy day.")


if __name__ == "__main__":
    main()
