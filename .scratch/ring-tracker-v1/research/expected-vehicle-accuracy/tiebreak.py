#!/usr/bin/env python3
"""Step 4: tie-breaks that don't use upstream colors.

Upstream colors decide two things in the rule:
 (a) which departure a listing is assigned when several are due in the offset window (rule.assign_listings, tie=);
 (b) which departure an idle listed vehicle (back from a trip on any line) is expected for (rule.idle_candidates, idle=).
This counts how many covered departures color decides, how often each tie-break names the departure the vehicle
then drove, and replays the draft rule and C1 with each tie-break.

Usage: python3 tiebreak.py > out/tiebreak.txt   (about 5 s)
"""
import bisect
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rule  # noqa: E402
from common import LINE_GROUP, LINE_SHORT, hm  # noqa: E402

MODES = ["all", "none", "near", "last"]
IDLE_MODES = ["first"] + MODES + ["near_next"]
MODE_NAME = {
    "color": "color (current)",
    "first": "timetable order",
    "all": "no tie-break: all tied",
    "none": "neither when tied",
    "near": "nearest first stop",
    "last": "line of last trip",
    "near_next": "first departure from the nearest first stop",
}
C1 = {"tol_lo": 0, "tol_hi": 9, "unlist": "arrived", "idle": "color", "garage_any": True}


def covered(R):
    return [r for r in R if r["outcome"] != "uncovered"]


def key(D):
    return (D["day"], D["line"], D["T"])


def summary(R):
    rs = covered(R)
    f = [r for r in rs if r["outcome"] == "false_ghost"]
    m = [r for r in rs if r["outcome"] == "missed_ghost"]
    return len(f), len(m), sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60


def drove(S, plate, ds, t0, t1):
    """The departure among ds (keys) that the plate started between t0 and t1, else None."""
    ks = set(ds)
    for s in S["trips_by_plate"].get(plate, []):
        if t0 <= s["ts"] <= t1 and key(s["dep"]) in ks:
            return key(s["dep"])
    return None


def assign_cases(S, tol_lo, tol_hi):
    """Listings in scope whose color-free candidates (closest to +8 min) are tied."""
    cases = []
    for p, Ls in S["listings"].items():
        for L in Ls:
            if L["post_gap"]:
                continue
            day0 = rule.service_day(L["t0"])
            if not any(lo <= day0 <= hi for lo, hi in rule.PERIODS.values()) or day0 in rule.OFF_DAYS:
                continue
            cands = []
            for day in (day0 - rule.dt.timedelta(days=1), day0, day0 + rule.dt.timedelta(days=1)):
                for e, lid, hhmm in rule.departures(day):
                    if tol_lo * 60 <= e - L["t0"] <= tol_hi * 60:
                        cands.append((e, lid, day))
            if not cands:
                continue
            best = min(abs(c[0] - L["t0"] - rule.ASSIGN_PRE * 60) for c in cands)
            tied = [c for c in cands if abs(c[0] - L["t0"] - rule.ASSIGN_PRE * 60) == best]
            fam = [c for c in cands if LINE_GROUP[c[1]] == L["fam"]] or cands
            best_f = min(abs(c[0] - L["t0"] - rule.ASSIGN_PRE * 60) for c in fam)
            color = [c for c in fam if abs(c[0] - L["t0"] - rule.ASSIGN_PRE * 60) == best_f]
            cases.append({"plate": p, "L": L, "n": len(cands), "all": tied, "color": color})
    return cases


def idle_cases(S, R_all):
    """(plate, tau, tied departures, color pick) for idle listed vehicles, from the departures where they count."""
    seen = {}
    for r in covered(R_all):
        for e in r["exp"]:
            if not e.get("idle"):
                continue
            p, tau = e["plate"], e["tau"]
            if (p, id(tau)) in seen:
                continue
            D = r["D"]
            nxt = [D2 for D2 in S["deps_by_day"][D["day"]] if D2["T"] >= tau["arrive"]]
            tied = [D2 for D2 in nxt if D2["T"] == nxt[0]["T"]]
            P = S["plates"][p]
            i = bisect.bisect_right(P["ts"], D["T"]) - 1
            same = [D2 for D2 in nxt if LINE_GROUP[D2["line"]] == P["fam"][i] and D2["T"] <= tau["arrive"] + 3600]
            seen[(p, id(tau))] = {"plate": p, "tau": tau, "tied": tied, "color": same[0] if same else nxt[0],
                                  "first": nxt[0]}
    return list(seen.values())


def score(S, plate, tied_keys, picked_keys, t0, t1):
    truth = drove(S, plate, tied_keys, t0, t1)
    if truth is None:
        return "drove neither"
    if not picked_keys:
        return "picks none"
    if len(picked_keys) > 1:
        return "undecided"
    return "right" if picked_keys[0] == truth else "wrong"


def main():
    S = rule.load()
    print("# 1. How much color decides")
    print("## (a) Assigned buses: listings in scope with several departures closest to +8 min (color-free)")
    for lo, hi in ((7, 9), (0, 9)):
        cases = assign_cases(S, lo, hi)
        tied = [c for c in cases if len(c["all"]) > 1]
        overrides = [c for c in cases if len(c["all"]) == 1 and c["color"] != c["all"]]
        pairs = collections.Counter(" / ".join("%s %s" % (LINE_SHORT[x[1]], hm(x[0], False)) for x in c["all"]) for c in tied)
        print("  offset %d..%d: listings with a departure in the window %d; with two or more %d; tied %d; color picks a"
              " farther-from-+8 departure %d" % (lo, hi, len(cases), sum(1 for c in cases if c["n"] > 1), len(tied), len(overrides)))
        print("    tied sets: %s" % dict(pairs.most_common(8)))
        by = collections.defaultdict(collections.Counter)
        for c in tied:
            t = min(x[0] for x in c["all"])
            ks = [(x[2], x[1], x[0]) for x in c["all"]]
            t1 = max(x[0] for x in c["all"]) + 20 * 60
            by["color"][score(S, c["plate"], ks, [(x[2], x[1], x[0]) for x in c["color"]], c["L"]["t0"], t1)] += 1
            for m in ("near", "last"):
                pick = rule.break_tie(S, c["plate"], t, c["all"], lambda x: x[1], m)
                by[m][score(S, c["plate"], ks, [(x[2], x[1], x[0]) for x in pick], c["L"]["t0"], t1)] += 1
        for m in ("color", "near", "last"):
            print("    %-32s %s" % (MODE_NAME[m], dict(sorted(by[m].items()))))
        for tie in ("all",):
            base = {key(r["D"]): {x["plate"] for x in r["exp"] if x["kind"] == "assigned"} for r in covered(rule.replay(S, tol_lo=lo, tol_hi=hi))}
            other = {key(r["D"]): {x["plate"] for x in r["exp"] if x["kind"] == "assigned"} for r in covered(rule.replay(S, tol_lo=lo, tol_hi=hi, tie=tie))}
            print("    covered departures whose assigned buses change without color: %d of %d" % (
                sum(1 for k in base if base[k] != other[k]), len(base)))

    print("\n## (b) Idle listed vehicles (draft rule + idle): departures due at the earliest time after arriving back")
    R_all = rule.replay(S, idle="all")
    cases = idle_cases(S, R_all)
    tied = [c for c in cases if len(c["tied"]) > 1]
    print("  idle vehicle instances %d; tied at the earliest time %d; color jumps past the earliest departure %d" % (
        len(cases), len(tied), sum(1 for c in cases if c["color"]["T"] != c["first"]["T"])))
    pairs = collections.Counter(" / ".join("%s %s" % (LINE_SHORT[x["line"]], x["hhmm"]) for x in c["tied"]) for c in tied)
    print("    tied sets: %s" % dict(pairs.most_common(8)))
    by = collections.defaultdict(collections.Counter)
    for c in cases:
        t = c["tied"][0]["T"]
        t1 = t + 20 * 60
        ks = [key(x) for x in c["tied"]]
        if len(c["tied"]) > 1:
            by["color"][score(S, c["plate"], ks, [key(c["color"])] if key(c["color"]) in ks else [], c["tau"]["arrive"], t1)] += 1
            for m in ("near", "last"):
                pick = rule.break_tie(S, c["plate"], t, c["tied"], lambda x: x["line"], m)
                by[m][score(S, c["plate"], ks, [key(x) for x in pick], c["tau"]["arrive"], t1)] += 1
    for m in ("color", "near", "last"):
        print("    %-32s %s" % (MODE_NAME[m], dict(sorted(by[m].items()))))
    jumps = collections.Counter("back from %s %s, skips %s %s for %s %s" % (
        LINE_SHORT[c["tau"]["dep"]["line"]], c["tau"]["dep"]["hhmm"], LINE_SHORT[c["first"]["line"]], c["first"]["hhmm"],
        LINE_SHORT[c["color"]["line"]], c["color"]["hhmm"]) for c in cases if c["color"]["T"] != c["first"]["T"])
    print("    color jumps: %s" % dict(jumps.most_common()))
    idle_sets = {}
    for how in ["color"] + IDLE_MODES:
        RR = R_all if how == "all" else rule.replay(S, idle=how)
        idle_sets[how] = {key(r["D"]): {x["plate"] for x in r["exp"] if x.get("idle")} for r in covered(RR)}
    for how in IDLE_MODES:
        print("    covered departures whose idle vehicles differ from color's, %-28s %d" % (MODE_NAME[how] + ":", sum(
            1 for k in idle_sets["color"] if idle_sets["color"][k] != idle_sets[how][k])))

    print("\n# 2. Replays (both periods: F false, M missed ghost buses, wrong minutes shown)")
    print("  %-58s %5s %5s %7s %7s" % ("", "F", "M", "F min", "M min"))

    def row(label, **kw):
        print("  %-58s %5d %5d %7.0f %7.0f" % ((label,) + summary(rule.replay(S, **kw))))

    print("## Draft rule: (a) assignment tie-break")
    for m in ["color"] + MODES:
        row("assign: " + MODE_NAME[m], tie=m)
    print("## Draft rule + idle listed vehicle: (b) idle tie-break (assignment by color)")
    for m in ["color"] + IDLE_MODES:
        row("idle: " + MODE_NAME[m], idle=m)
    print("## C1: (a) only, (b) only, both")
    row("C1 (color, color)", **C1)
    for m in MODES:
        row("C1, assign: " + MODE_NAME[m], **dict(C1, tie=m))
    for m in IDLE_MODES:
        row("C1, idle: " + MODE_NAME[m], **dict(C1, idle=m))
    for m in MODES:
        row("C1, both: " + MODE_NAME[m], **dict(C1, tie=m, idle=m))
    row("C1, assign: nearest first stop, idle: " + MODE_NAME["near_next"], **dict(C1, tie="near", idle="near_next"))


if __name__ == "__main__":
    main()
