#!/usr/bin/env python3
"""Step 1: every leave-event at a first stop over the logged year, with the inputs each candidate rule needs,
then the rule ladder and ticket 01's matching run once per rule.

Usage: RING_EXTRACT_DIR=./extract python3 starts.py > out/starts.txt

Reuses the expected-vehicle-accuracy machinery (`common.py`, and `build.py`'s row loading, outage finding,
listing splitting, `window_contains`, `align`, `match`) so the only thing that changes is how a leave-event
gets its line group.

Definitions
- Leave-event: a fix over 150 m from a first stop, immediately after a fix within 150 m of it, in the same
  listing. This is ticket 13's strict rule; the 350 m first-poll allowance is gone, live and in the import.
- Drove check: the vehicle gets 60% of the line group's farthest-stop distance away within 25 min without
  first coming back within 150 m. Unchanged from ticket 01.
- Candidates: the line groups with departures on that service day whose first stop this is.
- In-window: a candidate whose departure window ([-3,+10] SK/KAH, [-3,+15] LAC/MOR, [-3,+20] gray) contains
  the leave-event.
- Open trip: a start already accepted for this vehicle that has not yet arrived back or been lost.
- Trajectory fit: plain distance-to-path (paths.py) from the fixes after the leave-event to the candidate's
  own section and to the sections of the *other* groups running that day that pass within 150 m of this first
  stop. The first fix within 80 m of exactly one of them and over 150 m from every other decides.

Rules
- color: the baseline. `build.py`'s `detect_starts` with the 350 m allowance removed; the upstream color
  family drops mid-route passes and breaks ties.
- A: schedule only. The group whose first stop it is and whose departure window contains the event.
- B: A + per-vehicle sequencing. A vehicle with an open trip cannot start another.
- C: B + trajectory geometry.
- R: the recommended rule. C, plus: when no window contains the event and exactly one group starts here
  today, still take it (a real trip off the timetable; matching then decides whether it is a departure).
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

import build as EVABUILD  # noqa: E402
from common import (EXTRACT, FIRST_STOPS, GROUP_FIRST, LINE_GROUP, MAXDIST, STOPS,  # noqa: E402
                    daterange, departures, hm, service_day, stop_dist, timetable)
from paths import PATHS, SECTIONS  # noqa: E402

NEAR = 150
ARRIVE = 200
DROVE = 0.6
CONFIRM_WITHIN = 25 * 60
FIT_NEAR = 80.0
FIT_FAR = 150.0
FIT_WINDOW = 40 * 60
# A trip stays open until the vehicle is back within 200 m of the first stop, enters the garage, its listing
# ends, or this long has passed. Without the cap a trip lost while its listing stays open (a parked tracker
# reporting every 300 s never splits the listing) would block every later start by that vehicle for days.
# 40 min is the knee of the sweep below: 1.5x the p90 time from a Sarı-Kırmızı start to its own doguYurtlar
# pass (26.8 min, dogu.py), the point where rule B's invented trips stop falling, and where both rules track
# the most departures. Longer caps cost about one real Kahverengi start per 15 min of cap.
OPEN_CAP = int(os.environ.get("RING_OPEN_CAP", 40)) * 60

FIRST_DAY = dt.date(2025, 9, 25)
LAST_DAY = dt.date(2026, 9, 13)

RULES = {
    "color": dict(color=True),
    "A": dict(need_window=True),
    "B": dict(need_window=True, seq=True),
    "C": dict(need_window=True, seq=True, geom=True),
    "R": dict(need_window=True, seq=True, geom=True, fallback_single=True),
}
ORDER = ["color", "A", "B", "C", "R"]

# CONT[(group, first stop)]: the sections that group drives *away* from that stop. A section whose last stop
# is this one terminates here and is not a continuation, so Sarı is not a continuation at doguYurtlar but
# Kırmızı is. This is what makes the Sarı->Kırmızı section switch comparable with a Lacivert start.
CONT = collections.defaultdict(list)
for _k, _s in SECTIONS.items():
    for _pos, _st in enumerate(_s["stops"]):
        if _pos < len(_s["stops"]) - 1 and _st in FIRST_STOPS and _k not in CONT[(_s["group"], _st)]:
            CONT[(_s["group"], _st)].append(_k)

# Groups that cross a first stop without starting there: the ones a mid-route pass can belong to.
CROSSING = {fs: sorted({g for (g, f) in CONT if f == fs and GROUP_FIRST.get(g) != fs}) for fs in FIRST_STOPS}


def drove_check(P, d, i, group):
    """Ticket 01's 60% check from leave-event index i. (confirm_i, arrive_i, lost, end_i) or None."""
    T, GAR, LID = P["ts"], P["gar"], P["lid"]
    n = len(T)
    thr = DROVE * MAXDIST[group]
    conf = arr = lost = None
    j = i
    while j < n and LID[j] == LID[i]:
        if conf is None:
            if j > i and d[j] <= NEAR:
                break
            if T[j] - T[i] > CONFIRM_WITHIN:
                break
            if d[j] >= thr:
                conf = j
        else:
            if GAR[j]:
                lost = "garage"
                break
            if d[j] <= ARRIVE:
                arr = j
                break
        j += 1
    if conf is None:
        return None
    if arr is None and lost is None:
        lost = "unlisted"
    return conf, arr, lost, (arr if arr is not None else min(j, n - 1))


def trajectory_fit(P, i, fs, groups, d=None):
    """Which running group's continuation geometry the fixes after a leave-event fit.

    Plain distance-to-path only. A group's distance is the minimum over the sections it drives away from this
    stop. The first fix within 80 m of exactly one group and over 150 m from every other decides.
    Returns (group or None, seconds to decide, fixes looked at, metres of separation, groups compared).
    A result with one group compared is not a geometric decision: only one running group can be on this road
    at all, which the schedule already said. The scan stops when the vehicle comes back within 200 m of this
    stop, so it only ever looks at the drive that left it, never at the vehicle's next trip.
    """
    T, LAT, LNG, LID = P["ts"], P["lat"], P["lng"], P["lid"]
    n = len(T)
    keys = [(g, CONT[(g, fs)]) for g in groups if CONT[(g, fs)]]
    if len(keys) < 2:
        return (keys[0][0] if keys else None), 0, 0, None, len(keys)
    j, seen = i, 0
    while j < n and LID[j] == LID[i] and T[j] - T[i] <= FIT_WINDOW:
        if d is not None and j > i and d[j] <= ARRIVE:
            break
        ds = [(g, min(PATHS[k].d(LAT[j], LNG[j]) for k in ks)) for g, ks in keys]
        seen += 1
        near = [g for g, dd in ds if dd <= FIT_NEAR]
        if len(near) == 1 and all(dd > FIT_FAR for g, dd in ds if g != near[0]):
            other = min(dd for g, dd in ds if g != near[0])
            return near[0], T[j] - T[i], seen, other, len(keys)
        j += 1
    return None, None, seen, None, len(keys)


def collect_events(plates):
    """Every leave-event at a first stop, with the decision inputs, in time order."""
    events = []
    for p, P in sorted(plates.items()):
        T, LAT, LNG, FAM, LID = P["ts"], P["lat"], P["lng"], P["fam"], P["lid"]
        n = len(T)
        D = {fs: [stop_dist(fs, LAT[k], LNG[k]) for k in range(n)] for fs in FIRST_STOPS}
        P["D"] = D
        raw = []
        for fs in FIRST_STOPS:
            d = D[fs]
            for k in range(1, n):
                if d[k] > NEAR and d[k - 1] <= NEAR and LID[k - 1] == LID[k]:
                    raw.append((k, fs))
        raw.sort()
        for k, fs in raw:
            day = service_day(T[k])
            label, block = timetable(day)
            running = {LINE_GROUP[lid] for _, lid, _ in departures(day)}
            fams = collections.Counter(FAM[j] for j in range(k, n) if LID[j] == LID[k] and T[j] - T[k] <= 600)
            cands = sorted(g for g in running if GROUP_FIRST[g] == fs)
            rivals = sorted(g for g in running if g in CROSSING[fs])
            fit = (trajectory_fit(P, k, fs, sorted(running), D[fs]) if rivals and block is not None
                   else (None, None, 0, None, 0))
            events.append({
                "plate": p, "i": k, "ts": T[k], "fs": fs, "day": day, "label": label,
                "has_timetable": block is not None, "running": sorted(running), "rivals": rivals,
                "fam": fams.most_common(1)[0][0] if fams else "?", "cands": cands, "tfit": fit,
                "inwin": [g for g in cands if EVABUILD.window_contains(day, g, T[k])],
                "why": {}, "open": {}, "group": {},
            })
    events.sort(key=lambda e: (e["ts"], e["plate"], e["fs"]))
    for n_, e in enumerate(events):
        e["n"] = n_
    return events


def decide(plates, events, rule, cap=None):
    """Run one rule over the events, per vehicle in time order. Returns the accepted starts."""
    cfg = RULES[rule]
    cap = OPEN_CAP if cap is None else cap
    by_plate = collections.defaultdict(list)
    for e in events:
        by_plate[e["plate"]].append(e)
    starts = []
    for p, evs in by_plate.items():
        P = plates[p]
        D = P["D"]
        skip_until = {fs: -1 for fs in FIRST_STOPS}
        open_until, open_group, open_ts = -1, None, None
        for e in evs:
            i, fs = e["i"], e["fs"]
            if i < skip_until[fs]:
                e["why"][rule] = "already started here on this trip"
                e["group"][rule] = None
                continue
            if e["ts"] > open_until:
                open_group, open_ts = None, None
            e["open"][rule] = (open_group, open_ts) if open_group else None
            cands, inwin, fam = e["cands"], e["inwin"], e["fam"]
            group, why = None, None
            if cfg.get("color"):
                if fam in e["running"] and GROUP_FIRST[fam] != fs:
                    why = "color: mid-route pass (%s starts at %s)" % (fam, GROUP_FIRST.get(fam))
                elif not cands:
                    why = "no group starts here today"
                elif fam in inwin:
                    group, why = fam, "color: its own window"
                elif len(inwin) == 1:
                    group, why = inwin[0], "schedule: only group in window"
                elif fam in cands:
                    group, why = fam, "color: fallback, outside every window"
                elif len(cands) == 1:
                    group, why = cands[0], "schedule: only candidate, outside every window"
                else:
                    why = "ambiguous"
            else:
                if not cands:
                    why = "no group starts here today"
                elif len(inwin) > 1:
                    why = "ambiguous: %s" % "+".join(inwin)
                elif inwin:
                    group, why = inwin[0], "schedule: in window"
                elif cfg.get("fallback_single") and len(cands) == 1 and not e["rivals"]:
                    group, why = cands[0], "schedule: only candidate, no rival crosses here today"
                else:
                    why = "outside every departure window"
                if group and cfg.get("seq") and open_group is not None:
                    group, why = None, "sequencing: %s trip open since %s" % (open_group, hm(open_ts))
                if group and cfg.get("geom") and e["rivals"]:
                    fit = e["tfit"][0]
                    if fit is not None and fit != group:
                        group, why = None, "geometry: the fixes after it fit %s" % fit
            if group is None:
                e["why"][rule] = why
                e["group"][rule] = None
                continue
            res = drove_check(P, D[fs], i, group)
            if res is None:
                e["why"][rule] = "no drive: never reached 60%% of %s's farthest stop" % group
                e["group"][rule] = None
                continue
            conf, arr, lost, end = res
            e["why"][rule] = "START %s (%s)" % (group, why)
            e["group"][rule] = group
            starts.append({"plate": p, "i": i, "ts": e["ts"], "fs": fs, "group": group, "fam": fam,
                           "day": e["day"], "confirm": P["ts"][conf], "lost": lost, "end_i": end,
                           "arrive": P["ts"][arr] if arr is not None else None, "lid": P["lid"][i], "ei": e["n"]})
            skip_until[fs] = arr if arr is not None else max(end, i + 1)
            open_until = min(P["ts"][end], e["ts"] + cap)
            open_group, open_ts = group, e["ts"]
    starts.sort(key=lambda s: s["ts"])
    return starts


def main():
    print("# starts.py: leave-events at first stops, and the rule ladder")
    print("Extract: %s   Scope: service days %s..%s" % (EXTRACT, FIRST_DAY, LAST_DAY))
    plates, bad = EVABUILD.load_rows()
    print("rows with unparseable lat/lng skipped: %d" % bad)
    outages, days_with_rows = EVABUILD.find_outages(plates)
    zero_days = {d for d in daterange(FIRST_DAY, LAST_DAY) if timetable(d)[1] and days_with_rows[d] == 0}
    listings = EVABUILD.build_listings(plates, outages)
    print("plates %d, listings %d, coverage outages %d, zero-row service days with a timetable %d" % (
        len(plates), sum(len(v) for v in listings.values()), len(outages), len(zero_days)))

    events = collect_events(plates)
    scope = [e for e in events if e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY]
    print("leave-events at a first stop (strict 150 m rule): %d, of them on a day with a timetable: %d" % (
        len(events), len(scope)))

    print("\n## Leave-events by first stop and timetable block (days with a timetable)")
    by = collections.Counter((e["fs"], e["label"]) for e in scope)
    for (fs, label), n in sorted(by.items()):
        print("  %-14s %-22s %6d" % (fs, label, n))

    print("\n## Candidates and windows: rule A's raw material")
    tab = collections.Counter((e["fs"], len(e["cands"]), len(e["inwin"])) for e in scope)
    print("  %-14s %10s %10s %8s" % ("first stop", "candidates", "in window", "events"))
    for (fs, nc, ni), n in sorted(tab.items()):
        print("  %-14s %10d %10d %8d" % (fs, nc, ni, n))
    print("  events two groups' windows both contain (rule A ambiguous): %d" % sum(1 for e in scope if len(e["inwin"]) > 1))

    print("\n## Trajectory fit, for the events where a rival group crosses this first stop that day")
    riv = [e for e in scope if e["rivals"]]
    print("  events with a rival crossing: %d (%s)" % (
        len(riv), dict(collections.Counter(e["fs"] for e in riv))))
    print("  %-14s %7s %-8s %8s  %s" % ("first stop", "groups", "fits", "events", "minutes to decide p50/p90/max"))
    for fs in FIRST_STOPS:
        for key in sorted({(e["tfit"][4], str(e["tfit"][0])) for e in riv if e["fs"] == fs}):
            sel = [e for e in riv if e["fs"] == fs and (e["tfit"][4], str(e["tfit"][0])) == key]
            xs = sorted(e["tfit"][1] for e in sel if e["tfit"][1] is not None)
            q = "-" if not xs else "%.1f / %.1f / %.1f" % (
                xs[len(xs) // 2] / 60, xs[min(len(xs) - 1, int(0.9 * len(xs)))] / 60, xs[-1] / 60)
            print("  %-14s %7d %-8s %8d  %s" % (fs, key[0], key[1], len(sel), q))

    print("\n## How long a trip stays open: sensitivity of the sequencing cap (rule C)")
    print("  Longest trip start -> arrival in the logs: 51.9 min. Without a cap a trip lost inside a listing")
    print("  that never closes blocks every later start by that vehicle, for days.")
    print("  Both the live rule (B) and the import rule (C) use it, so both are swept.")
    print("  %8s | %8s %8s %8s | %8s %8s %8s  %s" % (
        "cap min", "B starts", "B unmat", "B track", "C starts", "C unmat", "C track", "C starts by group"))
    for cap in (25, 30, 35, 40, 45, 55, 60, 75, 90, 120, 240, 100000):
        row = []
        for rule in ("B", "C"):
            st = decide(plates, events, rule, cap=cap * 60)
            dp = EVABUILD.match(st, FIRST_DAY, LAST_DAY, zero_days)
            ss = [s for s in st if FIRST_DAY <= s["day"] <= LAST_DAY]
            row.append((len(ss), len(ss) - sum(1 for s in ss if s["dep"]), sum(1 for D in dp if D["start"]),
                        dict(sorted(collections.Counter(s["group"] for s in ss).items()))))
        print("  %8s | %8d %8d %8d | %8d %8d %8d  %s" % (
            cap if cap < 100000 else "none", row[0][0], row[0][1], row[0][2],
            row[1][0], row[1][1], row[1][2], row[1][3]))
    print("  chosen: %d min" % (OPEN_CAP // 60))

    results = {}
    for rule in ORDER:
        starts = decide(plates, events, rule)
        deps = EVABUILD.match(starts, FIRST_DAY, LAST_DAY, zero_days)
        results[rule] = {"starts": starts, "deps": deps}
        ss = [s for s in starts if FIRST_DAY <= s["day"] <= LAST_DAY]
        mt = [s for s in ss if s["dep"]]
        tr = sum(1 for D in deps if D["start"])
        print("\n## Rule %s  (%s)" % (rule, RULES[rule]))
        print("  starts %d, matched %d, unmatched %d (%.2f%%)" % (
            len(ss), len(mt), len(ss) - len(mt), 100 * (len(ss) - len(mt)) / max(1, len(ss))))
        print("  starts by group: %s" % dict(sorted(collections.Counter(s["group"] for s in ss).items())))
        print("  departures %d, tracked %d (%.1f%% untracked)" % (len(deps), tr, 100 * (1 - tr / len(deps))))

    for e in events:
        e.pop("D", None)
    slim = {p: {k: P[k] for k in ("ts", "lat", "lng", "fam", "src", "gar", "lid")} for p, P in plates.items()}
    with open(os.path.join(EXTRACT, "state.pkl"), "wb") as f:
        pickle.dump({"events": events, "results": results, "zero_days": zero_days, "outages": outages,
                     "days_with_rows": dict(days_with_rows), "listings": listings, "plates": slim},
                    f, protocol=pickle.HIGHEST_PROTOCOL)
    print("\nstate written to %s/state.pkl" % EXTRACT)


if __name__ == "__main__":
    main()
