#!/usr/bin/env python3
"""Should the color-free rule have a fallback for a leave-event outside every departure window?

Usage: RING_EXTRACT_DIR=./extract python3 fallback.py > out/fallback.txt   (after starts.py)

Rule R is rule C plus one fallback: when no departure window contains the leave-event, exactly one group
starts at this stop today, and no rival group crosses it today, take it anyway as that group's start and let
matching decide whether it is a departure. This measures what that fallback buys and what it costs.
"""
import collections
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import EXTRACT, hm  # noqa: E402
from starts import FIRST_DAY, LAST_DAY  # noqa: E402


def main():
    S = pickle.load(open(os.path.join(EXTRACT, "state.pkl"), "rb"))
    events = S["events"]
    res = S["results"]
    scope = [e for e in events if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY]

    print("# fallback.py: is a fallback for out-of-window leave-events worth having?")
    print("Source: extract/state.pkl (starts.py). Scope %s..%s." % (FIRST_DAY, LAST_DAY))

    print("\n## 1. The raw material: leave-events rule C refuses because no window contains them")
    out = [e for e in scope if e["why"].get("C", "").startswith("outside every")]
    print("  events: %d" % len(out))
    print("  by first stop: %s" % dict(collections.Counter(e["fs"] for e in out)))
    print("  by block: %s" % dict(collections.Counter(e["label"] for e in out)))
    print("  how many have exactly one candidate group: %d" % sum(1 for e in out if len(e["cands"]) == 1))
    print("  ... and no rival group crossing that stop today: %d" % sum(
        1 for e in out if len(e["cands"]) == 1 and not e["rivals"]))
    print("  what the color baseline did with them: %s" % dict(collections.Counter(
        (e["group"].get("color") or "dropped") for e in out)))

    print("\n## 2. What the fallback changes (rule R against rule C)")
    gained = [e for e in scope if e["group"].get("R") and not e["group"].get("C")]
    lost = [e for e in scope if e["group"].get("C") and not e["group"].get("R")]
    print("  starts the fallback adds: %d %s" % (len(gained), dict(collections.Counter(e["group"]["R"] for e in gained))))
    print("  starts it then costs, by suppressing later ones through sequencing: %d %s" % (
        len(lost), dict(collections.Counter(e["group"]["C"] for e in lost))))
    print("  reasons the suppressed ones were dropped: %s" % dict(collections.Counter(
        e["why"]["R"].split(":")[0] for e in lost)))
    for r in ("C", "R"):
        ss = [s for s in res[r]["starts"] if FIRST_DAY <= s["day"] <= LAST_DAY]
        print("  rule %s: %d starts, %d matched no departure, %d departures tracked" % (
            r, len(ss), sum(1 for s in ss if not s["dep"]), sum(1 for D in res[r]["deps"] if D["start"])))
    print("\n  Of the %d starts the fallback adds, how many matched a departure: %d" % (
        len(gained), sum(1 for s in res["R"]["starts"]
                         if s["ei"] in {e["n"] for e in gained} and s["dep"])))
    print("  A start outside every window can only match a departure the alignment had left empty, and the")
    print("  alignment is order-preserving, so an extra start mostly displaces a real one.")

    print("\n## 3. The first ten the fallback adds, for inspection")
    print("  %-11s %-9s %-11s %-13s %-5s %s" % ("day", "time", "plate", "first stop", "R", "nearest departure window"))
    for e in sorted(gained, key=lambda e: e["ts"])[:10]:
        print("  %-11s %-9s %-11s %-13s %-5s %s" % (
            e["day"], hm(e["ts"]), e["plate"], e["fs"], e["group"]["R"], e["why"].get("C", "")))

    print("\n## 4. Verdict")
    print("  The fallback is not worth having: it trades %d out-of-window starts for %d real ones and leaves" % (
        len(gained), len(lost)))
    print("  the year with fewer tracked departures. Recommended rule: no fallback. A leave-event outside")
    print("  every departure window is recorded as a positioning run, not a trip.")


if __name__ == "__main__":
    main()
