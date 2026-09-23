#!/usr/bin/env python3
"""Can a geometrically undecided start open a sequencing trip? (ticket 19)

Usage: ./extract.sh && python3 union.py > out/union.txt && python3 undecided.py > out/undecided.txt
       (extract/t18/rows.csv must link to ticket 18's extract, see the findings file)

Reuses ticket 18's code on branch research/start-line-without-colors unchanged: starts.py's collect_events
(leave-events, candidates, windows, trajectory fit), drove_check (the 60% confirm check, arrival and loss) and
expected-vehicle-accuracy build.py's match (ticket 01's order-preserving alignment). The only new thing is
decide(): ticket 18's decide() for rules B and C, plus a policy for which accepted starts open a sequencing
trip. With every start opening one it reproduces ticket 18's decide() exactly, which main() asserts.

Terms
- Geometry class of an accepted start:
  - never ran: no other group running that day has a route within 150 m of this first stop (starts.CROSSING),
    so step 4 has nothing to compare;
  - undecided: it ran and no fix was within 80 m of exactly one running group and over 150 m from every other;
  - confirmed: it ran and the deciding fix fits the start's own group.
  (A start the geometry rejects is not a start.)
- Policies for opening a sequencing trip:
  - all:        every accepted start opens one (ticket 18; rules B and C)
  - alt:        an undecided start does not open one (the ticket's alternative; rule C)
  - confirmed:  only a confirmed start opens one, so neither undecided nor never-ran starts do (rule C)
  - live-alt:   the live rule B has no geometry, so every start where a rival crosses is undecided when it is
                made; such a start does not open one
- Invented trip: an accepted start that matches no departure. Tracked departure: a departure matching gave a
  start.

Data variants, all over service days 2025-09-25..2026-09-13:
- t18:        ticket 18's extract (ring_history + ring_archive rows), garage = any row in the polygon
- t18+dwell:  the same rows, garage = ticket 14's 2-min stay
- t18 merged: the same rows merged to one observation per fix, 2-min stay (the merge alone)
- union:      ticket 08's union (+ the 2026-01-18 backup), rows, 2-min stay (the backup alone)
- import:     the union merged to one observation per fix, 2-min stay: what ticket 08's import derives from

Runs in about 7 min. Prints everything to stdout.
"""
import collections
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import load as LOAD  # noqa: E402  (puts ticket 18's and expected-vehicle-accuracy's folders on sys.path)

import build as EVABUILD  # noqa: E402
import starts as T18  # noqa: E402
from common import GROUP_FIRST, daterange, hm, timetable  # noqa: E402
from starts import (ARRIVE, CONT, FIRST_DAY, FIRST_STOPS, FIT_FAR, FIT_NEAR, FIT_WINDOW, LAST_DAY,  # noqa: E402
                    OPEN_CAP, collect_events, drove_check)
from paths import PATHS  # noqa: E402

VARIANTS = [
    ("t18", os.path.join(HERE, "extract", "t18", "rows.csv"), False, False),
    ("t18+dwell", os.path.join(HERE, "extract", "t18", "rows.csv"), False, True),
    ("t18 merged", os.path.join(HERE, "extract", "t18", "rows.csv"), True, True),
    ("union", os.path.join(HERE, "extract", "union", "rows.csv"), False, True),
    ("import", os.path.join(HERE, "extract", "union", "rows.csv"), True, True),
]
RUNS = [("B", "all"), ("B", "live-alt"), ("C", "all"), ("C", "alt"), ("C", "confirmed")]
GROUPS = ["SK", "GRAY", "KAH", "MOR", "LAC"]


def geo_class(e, group):
    if not e["rivals"]:
        return "never ran"
    f = e["tfit"][0]
    return "undecided" if f is None else ("confirmed" if f == group else "rejected")


def opens(policy, rule, e, group):
    if policy == "all":
        return True
    if policy == "live-alt":
        return not e["rivals"]
    c = geo_class(e, group)
    if policy == "alt":
        return c != "undecided"
    if policy == "confirmed":
        return c == "confirmed"
    raise ValueError(policy)


def decide(plates, events, rule, policy, cap=OPEN_CAP):
    """Ticket 18's decide() for rule B or C, with a policy for which starts open a sequencing trip.
    Records per event, under key (rule, policy): group, why, and blocked = the event number of the start
    whose open trip (or same-stop trip) refused it."""
    key = (rule, policy)
    geom = rule == "C"
    by_plate = collections.defaultdict(list)
    for e in events:
        by_plate[e["plate"]].append(e)
    starts = []
    for p, evs in by_plate.items():
        P = plates[p]
        D = P["D"]
        skip_until = {fs: -1 for fs in FIRST_STOPS}
        skip_by = {fs: None for fs in FIRST_STOPS}
        open_until, open_group, open_ts, open_n = -1, None, None, None
        for e in evs:
            e.setdefault("blocked", {})
            i, fs = e["i"], e["fs"]
            if i < skip_until[fs]:
                e["why"][key] = "already started here on this trip"
                e["group"][key] = None
                e["blocked"][key] = ("same stop", skip_by[fs])
                continue
            if e["ts"] > open_until:
                open_group, open_ts, open_n = None, None, None
            cands, inwin = e["cands"], e["inwin"]
            group, why, blocked = None, None, None
            if not cands:
                why = "no group starts here today"
            elif len(inwin) > 1:
                why = "ambiguous: %s" % "+".join(inwin)
            elif inwin:
                group, why = inwin[0], "schedule: in window"
            else:
                why = "outside every departure window"
            if group and open_group is not None:
                group, why = None, "sequencing: %s trip open since %s" % (open_group, hm(open_ts))
                blocked = ("sequencing", open_n)
            if group and geom and e["rivals"]:
                fit = e["tfit"][0]
                if fit is not None and fit != group:
                    group, why = None, "geometry: the fixes after it fit %s" % fit
            e["blocked"][key] = blocked
            if group is None:
                e["why"][key] = why
                e["group"][key] = None
                continue
            res = drove_check(P, D[fs], i, group)
            if res is None:
                e["why"][key] = "no drive: never reached 60%% of %s's farthest stop" % group
                e["group"][key] = None
                continue
            conf, arr, lost, end = res
            e["why"][key] = "START %s (%s)" % (group, why)
            e["group"][key] = group
            starts.append({"plate": p, "i": i, "ts": e["ts"], "fs": fs, "group": group, "fam": e["fam"],
                           "day": e["day"], "confirm": P["ts"][conf], "lost": lost, "end_i": end,
                           "arrive": P["ts"][arr] if arr is not None else None, "lid": P["lid"][i], "ei": e["n"],
                           "cls": geo_class(e, group) if geom else ("never ran" if not e["rivals"] else "no geometry")})
            skip_until[fs] = arr if arr is not None else max(end, i + 1)
            skip_by[fs] = e["n"]
            if opens(policy, rule, e, group):
                open_until = min(P["ts"][end], e["ts"] + cap)
                open_group, open_ts, open_n = group, e["ts"], e["n"]
    starts.sort(key=lambda s: s["ts"])
    return starts


def fit_trace(P, e):
    """Why the trajectory scan of a leave-event ended, replaying starts.trajectory_fit fix by fix.
    Returns (how it ended, minutes scanned, fixes scanned, Counter of which groups each fix was within 80 m of)."""
    T, LAT, LNG, LID, d = P["ts"], P["lat"], P["lng"], P["lid"], P["D"][e["fs"]]
    i, fs, n = e["i"], e["fs"], len(P["ts"])
    keys = [(g, CONT[(g, fs)]) for g in e["running"] if CONT[(g, fs)]]
    near_sets = collections.Counter()
    j = i
    while True:
        if j >= n:
            return "end of the record", (T[n - 1] - T[i]) / 60, j - i, near_sets
        if LID[j] != LID[i]:
            return "listing ended", (T[j - 1] - T[i]) / 60, j - i, near_sets
        if T[j] - T[i] > FIT_WINDOW:
            return "40 min passed", (T[j - 1] - T[i]) / 60, j - i, near_sets
        if j > i and d[j] <= ARRIVE:
            return "back within 200 m of %s" % fs, (T[j] - T[i]) / 60, j - i, near_sets
        ds = [(g, min(PATHS[k].d(LAT[j], LNG[j]) for k in ks)) for g, ks in keys]
        near = [g for g, dd in ds if dd <= FIT_NEAR]
        if len(near) == 1 and all(dd > FIT_FAR for g, dd in ds if g != near[0]):
            return "decided %s" % near[0], (T[j] - T[i]) / 60, j - i, near_sets
        near_sets["+".join(sorted(near)) or "none"] += 1
        j += 1


def dep_key(D):
    return (D["day"], D["line"], D["hhmm"])


def run_variant(name, path, merge, dwell):
    plates, info = LOAD.load(path, merge=merge, dwell=dwell)
    zero_days = {d for d in daterange(FIRST_DAY, LAST_DAY) if timetable(d)[1] and info["days_with_rows"][d] == 0}
    events = collect_events(plates)
    # starts.trajectory_fit stops at the first later fix within 200 m of the first stop. Count the scans that
    # stopped at the very next row, and whether that row is the leave-event's own fix served again.
    rivals = [e for e in events if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY and e["rivals"]]
    cut = collections.Counter()
    for e in rivals:
        P, i = plates[e["plate"]], e["i"]
        if (e["tfit"][0] is None and e["tfit"][2] == 1 and i + 1 < len(P["ts"]) and P["lid"][i + 1] == P["lid"][i]
                and P["D"][e["fs"]][i + 1] <= ARRIVE):
            same = P["lat"][i + 1] == P["lat"][i] and P["lng"][i + 1] == P["lng"][i]
            cut["the leave-event's fix served again" if same else "a new fix"] += 1
    info["scans"] = (len(rivals), cut)
    res = {}
    for rule, policy in RUNS:
        st = decide(plates, events, rule, policy)
        deps = EVABUILD.match(st, FIRST_DAY, LAST_DAY, zero_days)
        ss = [s for s in st if FIRST_DAY <= s["day"] <= LAST_DAY]
        res[(rule, policy)] = {"starts": st, "scope": ss, "deps": deps,
                               "unmatched": [s for s in ss if not s["dep"]],
                               "tracked": {dep_key(D): D for D in deps if D["start"]}}
    # Ticket 18's own decide() must agree with ours under the "all" policy.
    for rule in ("B", "C"):
        theirs = T18.decide(plates, events, rule)
        a = [(s["plate"], s["ts"], s["group"]) for s in theirs]
        b = [(s["plate"], s["ts"], s["group"]) for s in res[(rule, "all")]["starts"]]
        assert a == b, "decide() does not reproduce ticket 18's rule %s on %s" % (rule, name)
    return {"name": name, "plates": plates, "info": info, "events": events, "zero_days": zero_days, "res": res}


def ev_index(V):
    return {e["n"]: e for e in V["events"]}


def summary_row(V, run):
    r = V["res"][run]
    return len(r["scope"]), len(r["unmatched"]), len(r["tracked"]), len(r["deps"])


def print_ladder(VS):
    print("## 1. The baseline, and whether the union changes it")
    print("  Rule B is the live rule (schedule + sequencing), rule C the nightly and import rule (+ geometry).")
    print("  %-10s %9s %9s %7s %6s | %-11s %7s %9s %8s" % (
        "variant", "rows", "obs", "listings", "0-days", "rule", "starts", "invented", "tracked"))
    for V in VS:
        inf = V["info"]
        first = True
        for run in (("B", "all"), ("C", "all")):
            s, u, t, n = summary_row(V, run)
            lead = ("%-10s %9d %9d %7d %6d" % (V["name"], inf["rows"], inf["observations"],
                                               sum(len(v) for v in inf["listings"].values()), len(V["zero_days"]))
                    if first else " " * 46)
            print("  %s | %-11s %7d %9d %8d of %d" % (lead, "%s/%s" % run, s, u, t, n))
            first = False
    print("  Rule C starts by geometry class (never ran / undecided / confirmed), per variant:")
    for V in VS:
        c = collections.Counter(s["cls"] for s in V["res"][("C", "all")]["scope"])
        print("    %-10s %5d / %4d / %d" % (V["name"], c["never ran"], c["undecided"], c["confirmed"]))
    print("  obs = what the rules read: rows, or observations after the merge to one per fix.")
    print("  0-days = service days with a timetable and no row at all.")
    for V in VS:
        st = V["info"]["stays"]
        if st:
            print("  %s: garage stays of >= 2 min %d, shorter runs inside the polygon ignored %d" % (
                V["name"], st["kept"], st["too short"]))
    print("\n  Geometry scans cut at the very next row. starts.trajectory_fit stops at the first later fix within")
    print("  200 m of the first stop. A leave-event fix lies over 150 m out; if it is 150-200 m out and the next row")
    print("  serves the same fix again, the scan stops there after one fix and the start stays undecided.")
    for V in VS:
        n, cut = V["info"]["scans"]
        print("    %-10s leave-events with a rival %5d; scan stopped at the next row: %4d (%s)" % (
            V["name"], n, sum(cut.values()), ", ".join("%s %d" % kv for kv in sorted(cut.items())) or "-"))


def diff_runs(V, a, b, label):
    """Every leave-event decided differently, and every departure tracked differently, between runs a and b."""
    E = ev_index(V)
    ra, rb = V["res"][a], V["res"][b]
    evs = [e for e in V["events"] if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY
           and e["group"].get(a) != e["group"].get(b)]
    sa = {s["ei"]: s for s in ra["starts"]}
    sb = {s["ei"]: s for s in rb["starts"]}
    print("  leave-events decided differently: %d" % len(evs))
    for e in evs:
        s = sb.get(e["n"]) or sa.get(e["n"])
        dep = s["dep"] if s else None
        print("    %s %s %-10s %-11s %-4s -> %-4s  %s%s" % (
            e["day"], hm(e["ts"]), e["plate"], e["fs"], e["group"].get(a) or "-", e["group"].get(b) or "-",
            e["why"].get(b) if e["group"].get(b) else e["why"].get(a) if e["group"].get(a) else e["why"].get(b),
            ("  matches %s %s" % (dep["line"], dep["hhmm"])) if dep else ("  matches nothing" if s else "")))
    ka, kb = set(ra["tracked"]), set(rb["tracked"])
    gained, lost = sorted(kb - ka), sorted(ka - kb)
    print("  departures %s tracks that %s/%s does not: %d; the other way round: %d" % (
        label, a[0], a[1], len(gained), len(lost)))
    for k in gained:
        s = rb["tracked"][k]["start"]
        print("    + %s %s %s by %s at %s" % (k[0], k[1], k[2], s["plate"], hm(s["ts"])))
    for k in lost:
        s = ra["tracked"][k]["start"]
        print("    - %s %s %s by %s at %s" % (k[0], k[1], k[2], s["plate"], hm(s["ts"])))
    # Same departure tracked by a different start: matching moved it.
    moved = [k for k in ka & kb if ra["tracked"][k]["start"]["ei"] != rb["tracked"][k]["start"]["ei"]]
    for k in sorted(moved):
        x, y = ra["tracked"][k]["start"], rb["tracked"][k]["start"]
        print("    ~ %s %s %s: %s %s -> %s %s" % (k[0], k[1], k[2], x["plate"], hm(x["ts"]), y["plate"], hm(y["ts"])))


def print_census(V):
    run = ("C", "all")
    ss = V["res"][run]["scope"]
    E = ev_index(V)
    P = V["plates"]
    print("\n## 2. How many starts are geometrically undecided (rule C, %s)" % V["name"])
    print("  %-6s %-12s %8s %10s %10s %10s" % ("group", "first stop", "starts", "never ran", "undecided", "confirmed"))
    tot = collections.Counter()
    for g in GROUPS:
        c = collections.Counter(s["cls"] for s in ss if s["group"] == g)
        n = sum(c.values())
        tot.update(c)
        print("  %-6s %-12s %8d %10d %10d %10d" % (g, GROUP_FIRST[g], n, c["never ran"], c["undecided"], c["confirmed"]))
    print("  %-6s %-12s %8d %10d %10d %10d" % ("ALL", "", sum(tot.values()), tot["never ran"], tot["undecided"],
                                               tot["confirmed"]))
    print("\n  By timetable block:")
    c = collections.Counter((timetable(s["day"])[0], s["group"], s["cls"]) for s in ss)
    for (label, g, cls), n in sorted(c.items()):
        print("    %-22s %-5s %-10s %6d" % (label, g, cls, n))

    print("\n  Why 'never ran': the groups running that day whose route comes within 150 m of the first stop")
    cr = collections.Counter((s["fs"], ",".join(E[s["ei"]]["rivals"]) or "none") for s in ss if s["cls"] == "never ran")
    for (fs, rv), n in sorted(cr.items()):
        print("    %-12s crossing groups running: %-10s %6d" % (fs, rv, n))
    print("    (starts.CROSSING: a2Metro none; a1Kapisi GRAY, which never runs on a day KAH or MOR does;")
    print("     doguYurtlar GRAY, MOR, SK, of which MOR and SK run on every Lacivert day.)")

    und = [s for s in ss if s["cls"] == "undecided"]
    print("\n  The %d undecided starts, by the crossing groups running that day:" % len(und))
    for (fs, rv), n in sorted(collections.Counter((s["fs"], ",".join(E[s["ei"]]["rivals"])) for s in und).items()):
        print("    %-12s crossing groups running: %-10s %6d" % (fs, rv, n))
    print("\n  How the scan ended for the %d undecided starts" % len(und))
    ends = collections.Counter()
    near = collections.Counter()
    mins = collections.defaultdict(list)
    sep = collections.Counter()
    shape = collections.Counter()
    for s in und:
        e = E[s["ei"]]
        how, m, nfix, ns = fit_trace(P[s["plate"]], e)
        e["trace"] = (how, m, nfix, ns)
        ends[how] += 1
        mins[how].append(m)
        near[ns.most_common(1)[0][0] if ns else "no fix"] += 1
        sp = separated(P[s["plate"]], e, s["group"], nfix)
        sep[",".join(sorted(sp)) or "none"] += 1
        shape[(how.startswith("back"), bool(sp))] += 1
    for how, n in ends.most_common():
        xs = sorted(mins[how])
        print("    %-32s %5d   minutes scanned p50 %.1f, max %.1f" % (how, n, xs[len(xs) // 2], xs[-1]))
    print("    groups most fixes were within 80 m of: %s" % dict(near.most_common()))
    print("\n  Which rivals the scan did separate the start from: some scanned fix within 80 m of the start's own")
    print("  route and over 150 m from that rival's (the geometry decides only when one fix does this for every rival")
    print("  at once): %s" % dict(sep.most_common()))
    print("  back within 200 m of the first stop / separated from at least one rival:")
    for (back, sp), n in sorted(shape.items(), reverse=True):
        print("    back %-5s separated %-5s %5d" % (back, sp, n))
    return und


def separated(P, e, group, nfix):
    """The rivals that at least one of the nfix scanned fixes separates this start's group from."""
    fs, i = e["fs"], e["i"]
    own = CONT[(group, fs)]
    rv = [(g, CONT[(g, fs)]) for g in e["rivals"] if CONT[(g, fs)]]
    out = set()
    for j in range(i, i + nfix):
        la, ln = P["lat"][j], P["lng"][j]
        if min(PATHS[k].d(la, ln) for k in own) > FIT_NEAR:
            continue
        for g, ks in rv:
            if min(PATHS[k].d(la, ln) for k in ks) > FIT_FAR:
                out.add(g)
    return out


def suspicious(V, s):
    """Signs an undecided Lacivert start is not a Lacivert trip. For diagnosis only: the upstream color is
    printed, never used by any rule."""
    E = ev_index(V)
    P = V["plates"][s["plate"]]
    e = E[s["ei"]]
    signs = []
    if not s["dep"]:
        signs.append("matches nothing")
    if s["arrive"] is None:
        signs.append("never back at %s (%s)" % (s["fs"], s["lost"]))
    other = [x for x in V["events"] if x["plate"] == s["plate"] and x["fs"] != s["fs"]
             and 0 < x["ts"] - s["ts"] <= 60 * 60]
    if other:
        signs.append("leave-events %s min later" % ", ".join(
            "at %s %d" % (x["fs"], (x["ts"] - s["ts"]) / 60) for x in other[:4]))
    if s["fam"] != "LAC":
        signs.append("upstream color %s" % s["fam"])
    return signs


BLOCKER = {"C": {"never ran": ("never ran", "confirmed"), "undecided": ("undecided", "alt"),
                  "confirmed": ("confirmed", None)},
           "B": {"never ran": ("no rival crosses", None), "no geometry": ("a rival crosses", "live-alt")}}


def print_suppressions(V, rule):
    """Every leave-event refused by sequencing, by what kind of start held the open trip, and what the
    leave-event becomes under the policy that frees that kind of start."""
    base = V["res"][(rule, "all")]
    by_ei = {s["ei"]: s for s in base["starts"]}
    pols = sorted({p for _, p in BLOCKER[rule].values() if p})
    freed = {pol: {s["ei"]: s for s in V["res"][(rule, pol)]["starts"]} for pol in pols}
    print("\n## 3%s. What each start's open trip suppresses (rule %s, %s)" % ("a" if rule == "C" else "b", rule, V["name"]))
    if rule == "C":
        print("  A leave-event is suppressed by sequencing when it is inside a window but its vehicle has an open")
        print("  trip. 'Matches once freed' = the same leave-event, re-decided under the policy that stops that kind")
        print("  of start from opening a trip, is a start that matching gives a departure.")
    else:
        print("  Live there is no geometry: a start where a running rival's route crosses the first stop is undecided")
        print("  when it is made. live-alt stops such a start from opening a trip.")
    rows = collections.defaultdict(list)
    same_stop = collections.Counter()
    for e in V["events"]:
        if not (e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY):
            continue
        b = e.get("blocked", {}).get((rule, "all"))
        if not b or b[1] is None:
            continue
        s0 = by_ei[b[1]]
        if b[0] == "same stop":
            same_stop[BLOCKER[rule][s0["cls"]][0]] += 1
            continue
        rows[s0["cls"]].append((s0, e))
    print("  %-17s %7s %11s %12s %20s" % ("blocker", "starts", "suppressed", "by N starts", "matches once freed"))
    for cls, (label, pol) in BLOCKER[rule].items():
        n_st = sum(1 for s in base["scope"] if s["cls"] == cls)
        xs = rows.get(cls, [])
        if pol:
            m = sum(1 for s0, e in xs if e["n"] in freed[pol] and freed[pol][e["n"]]["dep"])
            mm = "%d (under %s)" % (m, pol)
        else:
            mm = "- (no policy frees it)"
        print("  %-17s %7d %11d %12d   %s" % (label, n_st, len(xs), len({s0["ei"] for s0, _ in xs}), mm))
    print("  Leave-events refused as 'already started here on this trip' (the same-stop rule, not sequencing;")
    print("  no policy here changes it): %s" % dict(same_stop))

    print("\n  Every suppression, by blocker group -> suppressed group at its first stop, and what it becomes once freed:")
    tab = collections.Counter()
    for cls, xs in rows.items():
        label, pol = BLOCKER[rule][cls]
        for s0, e in xs:
            s1 = freed[pol].get(e["n"]) if pol else None
            fate = ("-" if not pol else "start, matched" if s1 and s1["dep"] else "start, matches nothing" if s1
                    else "refused: " + (e["why"].get((rule, pol)) or "").split(":")[0])
            tab[(label, s0["group"], e["inwin"][0], e["fs"], fate)] += 1
    for (label, g0, g1, fs, fate), n in sorted(tab.items(), key=lambda kv: -kv[1]):
        print("    %-17s %-5s -> %-5s at %-12s %5d  %s" % (label, g0, g1, fs, n, fate))
    free = [(s0, e, freed[BLOCKER[rule][cls][1]][e["n"]]) for cls, xs in rows.items() for s0, e in xs
            if BLOCKER[rule][cls][1] and e["n"] in freed[BLOCKER[rule][cls][1]]]
    if free:
        print("\n  Every suppressed leave-event that becomes a start once freed, with how its own geometry scan ended:")
    for s0, e, s1 in sorted(free, key=lambda x: x[1]["ts"]):
        P = V["plates"][e["plate"]]
        how, m, nfix, _ = fit_trace(P, e) if e["rivals"] else ("no rival", 0, 0, None)
        sp = separated(P, e, s1["group"], nfix) if e["rivals"] else set()
        scan = ("%s after %.1f min, separated from %s" % (how, m, ",".join(sorted(sp)) or "none") if e["rivals"]
                else "none, no rival crosses %s" % e["fs"])
        print("    %s %-10s %s start %s at %s (%s) -> %s at %s %s, %s; scan: %s" % (
            s0["day"], s0["plate"], s0["group"], s0["fs"], hm(s0["ts"]), BLOCKER[rule][s0["cls"]][0], s1["group"],
            e["fs"], hm(e["ts"]), ("matches %s %s" % (s1["dep"]["line"], s1["dep"]["hhmm"])) if s1["dep"]
            else "matches nothing", scan))

    for cls, (label, pol) in BLOCKER[rule].items():
        if not pol or cls == "never ran":
            continue
        print("\n  Every suppression by a start that is %s:" % label)
        for s0, e in sorted(rows.get(cls, []), key=lambda x: x[1]["ts"]):
            s1 = freed[pol].get(e["n"])
            print("    %s %-10s %s start %s at %s -> suppressed %s at %s %s, %.0f min later; under %s: %s" % (
                s0["day"], s0["plate"], s0["group"], s0["fs"], hm(s0["ts"]), e["inwin"][0], e["fs"], hm(e["ts"]),
                (e["ts"] - s0["ts"]) / 60, pol,
                ("start, matches %s %s" % (s1["dep"]["line"], s1["dep"]["hhmm"]) if s1 and s1["dep"] else
                 "start, matches nothing" if s1 else e["why"].get((rule, pol)))))
        if not rows.get(cls):
            print("    none")


def print_undecided_list(V, und):
    print("\n## 4. Every undecided start that shows a sign of not being its line (%s)" % V["name"])
    print("  Signs: matches no departure; never back at its first stop; a leave-event at another first stop within")
    print("  60 min; upstream color not Lacivert (printed for diagnosis only, no rule reads it).")
    n = 0
    real_like = collections.Counter()
    for s in und:
        signs = suspicious(V, s)
        colour_only = signs == ["upstream color %s" % s["fam"]]
        if not signs:
            real_like["no sign"] += 1
            continue
        if colour_only:
            real_like["color only"] += 1
        n += 1
        tr = ev_index(V)[s["ei"]].get("trace", ("?", 0, 0, {}))
        print("    %s %s %-10s %s%s  scan: %s after %.1f min  | %s" % (
            s["day"], hm(s["ts"]), s["plate"], s["group"],
            (" -> %s %s" % (s["dep"]["line"], s["dep"]["hhmm"])) if s["dep"] else " -> -",
            tr[0], tr[1], "; ".join(signs)))
    print("  undecided starts with no sign at all: %d; with only an off color: %d; listed: %d of %d" % (
        real_like["no sign"], real_like["color only"], n, len(und)))


def print_alternatives(VS):
    print("\n## 5. The alternatives against the baseline")
    print("  %-10s %-14s %7s %9s %8s   %s" % ("variant", "rule/policy", "starts", "invented", "tracked", "vs the variant's baseline"))
    for V in VS:
        for run in RUNS:
            base = ("B", "all") if run[0] == "B" else ("C", "all")
            s, u, t, n = summary_row(V, run)
            s0, u0, t0, _ = summary_row(V, base)
            print("  %-10s %-14s %7d %9d %8d   %s" % (
                V["name"], "%s/%s" % run, s, u, t,
                "-" if run == base else "starts %+d, invented %+d, tracked %+d" % (s - s0, u - u0, t - t0)))
    print("\n  Invented trips (starts matching no departure), per variant and run:")
    for V in VS:
        for run in RUNS:
            for s in V["res"][run]["unmatched"]:
                print("    %-10s %-12s %s %s %-10s %s at %s (%s)" % (
                    V["name"], "%s/%s" % run, s["day"], hm(s["ts"]), s["plate"], s["group"], s["fs"], s["cls"]))


def main():
    print("# undecided.py: can a geometrically undecided start open a sequencing trip?")
    print("Scope: service days %s..%s. Sequencing cap %d min. Code: ticket 18's starts.py, unchanged." % (
        FIRST_DAY, LAST_DAY, OPEN_CAP // 60))
    VS = [run_variant(*v) for v in VARIANTS]
    print("decide() reproduces ticket 18's decide() for rules B and C on every variant: yes (asserted)\n")
    print_ladder(VS)
    by = {V["name"]: V for V in VS}

    print("\n  What the merge and the backup change against ticket 18's extract. 'gained' = departures only the")
    print("  second variant tracks; '~' = a departure both track, by different starts; '-' = only the first tracks.")
    diff_runs_across(by["t18"], by["t18 merged"])
    diff_runs_across(by["t18 merged"], by["import"])
    diff_runs_across(by["t18"], by["import"])

    for name in ("import", "t18"):
        V = by[name]
        und = print_census(V)
        print_suppressions(V, "C")
        print_suppressions(V, "B")
        print_undecided_list(V, und)

    print_alternatives(VS)
    for name in ("import", "t18"):
        V = by[name]
        for a, b, label in ((("C", "all"), ("C", "alt"), "C/alt"), (("C", "all"), ("C", "confirmed"), "C/confirmed"),
                            (("B", "all"), ("B", "live-alt"), "B/live-alt"), (("C", "all"), ("B", "all"), "B/all"),
                            (("C", "all"), ("B", "live-alt"), "B/live-alt")):
            print("\n### %s: %s/%s -> %s" % (name, a[0], a[1], label))
            diff_runs(V, a, b, label)


def diff_runs_across(Va, Vb):
    """Departures rule C tracks on one variant and not the other, and starts that differ."""
    run = ("C", "all")
    print("\n  %s -> %s (rule C):" % (Va["name"], Vb["name"]))
    ka, kb = set(Va["res"][run]["tracked"]), set(Vb["res"][run]["tracked"])
    print("    departures tracked only on %s: %d; only on %s: %d" % (Vb["name"], len(kb - ka), Va["name"], len(ka - kb)))
    gained = collections.Counter((k[0].strftime("%Y-%m"), k[1]) for k in kb - ka)
    lines = sorted({ln for _, ln in gained})
    if gained:
        print("      gained, by month and line: %-8s %s  total" % ("month", " ".join("%10s" % ln for ln in lines)))
        for m in sorted({m for m, _ in gained}):
            print("      %28s %s  %5d" % (m, " ".join("%10d" % gained[(m, ln)] for ln in lines),
                                         sum(gained[(m, ln)] for ln in lines)))
    moved = [k for k in ka & kb
             if (Va["res"][run]["tracked"][k]["start"]["plate"], Va["res"][run]["tracked"][k]["start"]["ts"])
             != (Vb["res"][run]["tracked"][k]["start"]["plate"], Vb["res"][run]["tracked"][k]["start"]["ts"])]
    for k in sorted(moved):
        x, y = Va["res"][run]["tracked"][k]["start"], Vb["res"][run]["tracked"][k]["start"]
        print("      ~ %s %s %s tracked by another start: %s %s -> %s %s" % (
            k[0], k[1], k[2], x["plate"], hm(x["ts"]), y["plate"], hm(y["ts"])))
    for k in sorted(ka - kb):
        s = Va["res"][run]["tracked"][k]["start"]
        print("      - %s %s %s by %s at %s (%s)" % (k[0], k[1], k[2], s["plate"], hm(s["ts"]), why_gone(Vb, s)))
    ua = {(s["plate"], s["ts"]) for s in Va["res"][run]["unmatched"]}
    ub = {(s["plate"], s["ts"]) for s in Vb["res"][run]["unmatched"]}
    for s in Vb["res"][run]["unmatched"]:
        print("      invented on %s: %s %s %s %s at %s%s" % (Vb["name"], s["day"], s["plate"], s["group"], s["fs"],
                                                          hm(s["ts"]), "" if (s["plate"], s["ts"]) in ua else " (new)"))
    for s in Va["res"][run]["unmatched"]:
        if (s["plate"], s["ts"]) not in ub:
            print("      invented on %s only: %s %s %s %s at %s" % (Va["name"], s["day"], s["plate"], s["group"],
                                                                   s["fs"], hm(s["ts"])))


def why_gone(V, s):
    """What happened on variant V to the leave-event behind start s from another variant."""
    run = ("C", "all")
    cands = [e for e in V["events"] if e["plate"] == s["plate"] and e["fs"] == s["fs"] and abs(e["ts"] - s["ts"]) <= 120]
    if not cands:
        return "no leave-event there"
    e = min(cands, key=lambda e: abs(e["ts"] - s["ts"]))
    st = [x for x in V["res"][run]["starts"] if x["ei"] == e["n"]]
    if st:
        return "still a start at %s, %s" % (hm(e["ts"]), "matched elsewhere" if st[0]["dep"] else "matches nothing")
    return "leave-event at %s: %s" % (hm(e["ts"]), e["why"].get(run))


if __name__ == "__main__":
    main()
