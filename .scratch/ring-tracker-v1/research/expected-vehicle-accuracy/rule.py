"""The expected-vehicle rule, replayed as if live on build.py's state. Importable: `load()`, `replay(state, **params)`.

For each covered departure D (line L, departure time T, window [T+lo, T+hi], first stop fs), at time T:

1. Assigned buses. A listing that opens at t0 gets the departure due at t0 + 8 min +- tol (any line). If several
   are due, the one whose line group matches the listing's color family wins, then the one closest to +8 min;
   an unresolved tie assigns all of them. Variant `tie`: no color; among the ones closest to +8 min, a color-free
   `break_tie` mode decides. A listing marked post_gap (first seen right after a coverage outage)
   assigns nothing. D's assigned buses are the listings that got D.
2. Returning vehicles. Baseline reading, per plate P:
   - tau = P's latest trip (matched start) before T; tau's line is L (variant: same first stop), tau's departure
     is earlier than D;
   - P is still listed at T: the listing tau started in hasn't closed before T (variant `on_trip`: tau hasn't
     arrived back by T either);
   - estimate = tau's start + median trip duration (start -> arrival) of L in D's semester status, from trips of
     departures within +-30 min of tau's departure on earlier service days (walk-forward); under 8 such trips,
     all of L's earlier trips in that status; none, the other status. Variant `update`: once tau has arrived by T,
     the arrival replaces the estimate in the "back before the window closes" check (the pick below keeps the
     estimate). Variant `insample`: medians from every day of the periods.
   - estimate <= T + hi, and D is the first departure of L after tau's whose window closes at or after the
     estimate (one departure per returning vehicle; variant `multi` drops this).
   Variant `idle`: also a vehicle back from its latest trip of any line (arrived by T) and still listed at T, for
   the first departure of any line due at or after its arrival (idle="color", "first", "near_next" or a
   `break_tie` mode say which one).
3. Loss. An expected vehicle loses D at T + wait if its latest row at or before then is inside the garage polygon,
   otherwise at T + hi. Variant `unlist`: also when its listing closes (last row + 30 s), if that comes first;
   unlist="arrived" only for a returning vehicle whose trip has arrived back by then.
   Variant `garage_any`: also loses when it is inside the garage polygon at any row after T + wait in the window.
   Variant `far`: also loses at T + wait when its latest row then is over `far` metres from the first stop.
   Variant `deadline`: every expected vehicle loses D at T + deadline min if it hasn't started it, garage or not. D is called a ghost bus at T if nobody is expected, else when the last expected vehicle
   loses it. The vehicle that starts D (the matched start) drives it, at its start time s.

Outcome per departure:
- started at s <= call: correct, no ghost bus shown (s < T means it departed early).
- started at s > call: false ghost bus, shown from call to s (and to the start's 60% confirmation, live).
- never started, nobody expected: correct ghost bus from T.
- never started, somebody expected: missed ghost bus, noticed at call.
"""
import bisect
import collections
import datetime as dt
import os
import pickle
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import EXTRACT, FIRST, FIRST_STOPS, LINE_GROUP, PERIODS, WINDOW, departures, service_day, service_minute, stop_dist  # noqa: E402

OFF_DAYS = {dt.date(2026, 7, 13), dt.date(2026, 7, 14)}  # service didn't follow the timetable (ticket 01)
ASSIGN_PRE = 8


def index_trips(S):
    S["trips_by_plate"] = collections.defaultdict(list)
    for s in S["starts"]:
        if s["dep"]:
            S["trips_by_plate"][s["plate"]].append(s)
    S["trip_ts"] = {}
    for p in S["trips_by_plate"]:
        S["trips_by_plate"][p].sort(key=lambda s: s["ts"])
        S["trip_ts"][p] = [s["ts"] for s in S["trips_by_plate"][p]]


def strict_start(S):
    """Ticket 13's strict 150 m start rule, as a copy of the state: starts found only through the 350 m allowance
    are dropped (their departures become unstarted and their trips are gone), without rematching. Trip-duration
    medians keep every trip. Replay it with `replay(strict_start(S), ...)`."""
    S2 = dict(S)
    S2["starts"] = [dict(s, dep=None) if s["allow"] else s for s in S["starts"]]
    S2["deps"] = [dict(D, start=None) if D["start"] and D["start"]["allow"] else D for D in S["deps"]]
    index_trips(S2)
    index_deps(S2)
    return S2


def index_deps(S):
    S["dep_by_line_day"] = collections.defaultdict(list)
    for D in S["deps"]:
        S["dep_by_line_day"][(D["day"], D["line"])].append(D)
    S["deps_by_day"] = collections.defaultdict(list)
    for D in S["deps"]:
        S["deps_by_day"][D["day"]].append(D)
    S["dep_by_fs_day"] = collections.defaultdict(list)
    for D in S["deps"]:
        S["dep_by_fs_day"][(D["day"], D["fs"])].append(D)


def load():
    with open(os.path.join(EXTRACT, "state.pkl"), "rb") as f:
        S = pickle.load(f)
    index_trips(S)
    # trip durations for medians
    hist = collections.defaultdict(list)  # (line, status) -> [(day, dep minute, duration min)]
    for s in S["starts"]:
        D = s["dep"]
        if D and s["arrive"]:
            hist[(D["line"], D["status"])].append((D["day"], service_minute(D["day"], D["T"]), (s["arrive"] - s["ts"]) / 60))
    for k in hist:
        hist[k].sort()
    S["hist"] = hist
    index_deps(S)
    return S


def in_scope(D):
    return any(lo <= D["day"] <= hi for lo, hi in PERIODS.values()) and D["day"] not in OFF_DAYS


def period_of(D):
    for name, (lo, hi) in PERIODS.items():
        if lo <= D["day"] <= hi:
            return name
    return None


def covered(D, outages):
    if D["zero_day"]:
        return False
    if D["start"]:
        return True
    lo, hi = WINDOW[D["line"]]
    a, b = D["T"] - ASSIGN_PRE * 60, D["T"] + hi * 60
    return not any(o[0] < b and o[1] > a for o in outages)


_med_cache = {}


def median_duration(S, line, stat, day, minute, insample=False):
    key = (line, stat, day, round(minute), insample)
    if key in _med_cache:
        return _med_cache[key]
    other = "out" if stat == "in" else "in"
    res = None
    for st, near_only in ((stat, True), (stat, False), (other, False)):
        pool = [d for (dd, mm, d) in S["hist"].get((line, st), [])
                if (insample and any(lo <= dd <= hi for lo, hi in PERIODS.values()) or (not insample and dd < day))
                and (not near_only or abs(mm - minute) <= 30)]
        if near_only and len(pool) < 8:
            continue
        if pool:
            pool.sort()
            n = len(pool)
            res = pool[n // 2] if n % 2 else (pool[n // 2 - 1] + pool[n // 2]) / 2
            break
    _med_cache[key] = res
    return res


def break_tie(S, plate, t, cands, line, how):
    """Color-free tie-break among departures a vehicle could be expected for, decided at time t.
    cands: tied items; line(item) -> line id. Returns the items kept.
    - "all": keep all (no tie-break); "none": keep none;
    - "near": the ones whose first stop is nearest the vehicle's latest row at or before t (all if one first stop);
    - "last": the one on the line of the vehicle's latest trip started before t, else all."""
    if len(cands) < 2 or how == "all":
        return cands
    if how == "none":
        return []
    if how == "last":
        k = bisect.bisect_left(S["trip_ts"].get(plate, []), t) - 1
        if k >= 0:
            keep = [c for c in cands if line(c) == S["trips_by_plate"][plate][k]["dep"]["line"]]
            if keep:
                return keep
        return cands
    P = S["plates"][plate]
    i = bisect.bisect_right(P["ts"], t) - 1
    if i < 0:
        return cands
    d = [stop_dist(FIRST[line(c)], P["lat"][i], P["lng"][i]) for c in cands]
    return [c for c, x in zip(cands, d) if x == min(d)]


def nearest_first_stop(S, plate, t):
    """The first stop (of any line) nearest the vehicle's latest row at or before t, or None."""
    P = S["plates"][plate]
    i = bisect.bisect_right(P["ts"], t) - 1
    if i < 0:
        return None
    return min(FIRST_STOPS, key=lambda fs: stop_dist(fs, P["lat"][i], P["lng"][i]))


def assign_listings(S, tol_lo, tol_hi, tie="color"):
    """listing -> [departures]; offset window is T - t0 in [tol_lo, tol_hi] minutes.
    tie="color": the listing's color family filters the candidates first; otherwise `break_tie` decides among the
    candidates closest to +8 min, at the earliest of their departure times."""
    out = {}
    for p, Ls in S["listings"].items():
        for L in Ls:
            if L["post_gap"]:
                continue
            day0 = service_day(L["t0"])
            cands = []
            for day in (day0 - dt.timedelta(days=1), day0, day0 + dt.timedelta(days=1)):
                for e, lid, hhmm in departures(day):
                    if tol_lo * 60 <= e - L["t0"] <= tol_hi * 60:
                        cands.append((e, lid, day))
            if not cands:
                continue
            if tie == "color":
                fam = [c for c in cands if LINE_GROUP[c[1]] == L["fam"]]
                if fam:
                    cands = fam
            best = min(abs(c[0] - L["t0"] - ASSIGN_PRE * 60) for c in cands)
            cands = [c for c in cands if abs(c[0] - L["t0"] - ASSIGN_PRE * 60) == best]
            if tie != "color":
                cands = break_tie(S, p, min(c[0] for c in cands), cands, lambda c: c[1], tie)
            if not cands:
                continue
            out[(p, L["k"])] = cands
    by_dep = collections.defaultdict(list)
    for (p, k), cands in out.items():
        for e, lid, day in cands:
            by_dep[(day, lid, e)].append(S["listings"][p][k])
    return by_dep


def last_row_at(S, plate, t):
    P = S["plates"][plate]
    i = bisect.bisect_right(P["ts"], t) - 1
    return i


def returning_candidates(S, D, params):
    """[(plate, tau, estimate)] of returning vehicles expected for D, plus a dict of near-misses for cause analysis."""
    T = D["T"]
    lo, hi = WINDOW[D["line"]]
    out = []
    for p, trips in S["trips_by_plate"].items():
        k = bisect.bisect_left(S["trip_ts"][p], T) - 1
        if k < 0:
            continue
        tau = trips[k]
        Dt = tau["dep"]
        if Dt is D or Dt["T"] >= T:
            continue
        if params["same"] == "line" and Dt["line"] != D["line"]:
            continue
        if params["same"] == "fs" and Dt["fs"] != D["fs"]:
            continue
        L = S["listings"][p][tau["lid"]]
        if L["t1"] < T:
            continue
        if params["on_trip"] and tau["arrive"] and tau["arrive"] <= T:
            continue
        if Dt["day"] < D["day"] - dt.timedelta(days=1):
            continue
        med = median_duration(S, Dt["line"], D["status"], D["day"], service_minute(Dt["day"], Dt["T"]), params["insample"])
        if med is None:
            continue
        est = tau["ts"] + med * 60
        back = est
        if params["update"] and tau["arrive"] and tau["arrive"] <= T:
            back = tau["arrive"]
            if params["update"] == "both":
                est = back
        if back > T + hi * 60:
            continue
        if not params["multi"]:
            key = (D["day"], D["line"]) if params["same"] == "line" else (D["day"], D["fs"])
            pool = S["dep_by_line_day"][key] if params["same"] == "line" else S["dep_by_fs_day"][key]
            first = None
            for D2 in pool:
                if D2["T"] > Dt["T"] and D2["T"] + WINDOW[D2["line"]][1] * 60 >= est:
                    first = D2
                    break
            # a trip from the previous service day (after midnight) can't precede this day's first departure
            if first is not D:
                continue
        out.append((p, tau, est))
    return out


def idle_candidates(S, D, how):
    """Variant `idle`: a vehicle back from its latest trip (arrived by T, any line) and still listed at T is expected
    for the first departure, of any line, due at or after its arrival. how="color": the first one within 60 min whose
    line group matches the vehicle's color at T, else the first one. how="first": the first in timetable order (at
    a shared time, Kahverengi before Lacivert). how="near_next": the first departure, within 60 min, whose first stop
    is the one nearest the vehicle at that departure's time. Any other `how` is a `break_tie` mode among the
    departures due at the earliest time, decided at that time."""
    T = D["T"]
    out = []
    for p, trips in S["trips_by_plate"].items():
        k = bisect.bisect_left(S["trip_ts"][p], T) - 1
        if k < 0:
            continue
        tau = trips[k]
        if tau["dep"] is D or not tau["arrive"] or tau["arrive"] > T:
            continue
        if S["listings"][p][tau["lid"]]["t1"] < T:
            continue
        nxt = [D2 for D2 in S["deps_by_day"][D["day"]] if D2["T"] >= tau["arrive"]]
        if not nxt:
            continue
        if how in ("first", "color"):
            first = nxt[0]
            if how == "color":
                P = S["plates"][p]
                i = bisect.bisect_right(P["ts"], T) - 1
                fam = P["fam"][i]
                same = [D2 for D2 in nxt if LINE_GROUP[D2["line"]] == fam and D2["T"] <= tau["arrive"] + 3600]
                if same:
                    first = same[0]
            picked = [first]
        elif how == "near_next":
            # the earliest departures, within 60 min of arriving back, whose first stop is the one nearest the
            # vehicle at their departure time; decided at each departure time, so never past T
            picked = []
            for D2 in nxt:
                if D2["T"] > min(T, tau["arrive"] + 3600) or (picked and D2["T"] > picked[0]["T"]):
                    break
                if FIRST[D2["line"]] == nearest_first_stop(S, p, D2["T"]):
                    picked.append(D2)
        else:
            tied = [D2 for D2 in nxt if D2["T"] == nxt[0]["T"]]
            picked = break_tie(S, p, nxt[0]["T"], tied, lambda D2: D2["line"], how)
        if any(D2 is D for D2 in picked):
            out.append((p, tau, tau["arrive"]))
    return out


DEFAULTS = dict(wait=3, tol_lo=7, tol_hi=9, same="line", on_trip=False, update=False, multi=False, insample=False,
                soft=0, unlist=False, idle=False, deadline=None, garage_any=False, far=None, tie="color")
UNLIST_DELAY = 30  # s: legacy rows of a listed plate are at most ~31 s apart


def replay(S, **kw):
    params = dict(DEFAULTS)
    params.update(kw)
    by_dep = assign_listings(S, params["tol_lo"], params["tol_hi"], params["tie"])
    results = []
    for D in S["deps"]:
        if not in_scope(D):
            continue
        if not covered(D, S["outages"]):
            results.append({"D": D, "outcome": "uncovered"})
            continue
        T = D["T"]
        lo, hi = WINDOW[D["line"]]
        end = T + hi * 60
        s = D["start"]
        exp = []
        for L in by_dep.get((D["day"], D["line"], T), []):
            exp.append({"plate": L["plate"], "kind": "assigned", "listing": L})
        seen = {e["plate"] for e in exp}
        for p, tau, est in returning_candidates(S, D, params):
            if p in seen:
                for e in exp:
                    if e["plate"] == p:
                        e["also_returning"] = (tau, est)
                continue
            exp.append({"plate": p, "kind": "returning", "tau": tau, "est": est})
            seen.add(p)
        if params["idle"]:
            for p, tau, est in idle_candidates(S, D, params["idle"]):
                if p not in seen:
                    exp.append({"plate": p, "kind": "returning", "tau": tau, "est": est, "idle": True})
                    seen.add(p)
        for e in exp:
            i = last_row_at(S, e["plate"], T + params["wait"] * 60)
            P = S["plates"][e["plate"]]
            e["garage"] = i >= 0 and P["gar"][i]
            e["loss"] = T + params["wait"] * 60 if e["garage"] else end
            if params["far"] and not e["garage"] and i >= 0 and (not s or s["ts"] > T + params["wait"] * 60) and \
                    stop_dist(D["fs"], P["lat"][i], P["lng"][i]) > params["far"]:
                # variant: also loses at T + wait when it is farther than `far` metres from the first stop
                e["loss"] = T + params["wait"] * 60
                e["far"] = True
            if params["garage_any"] and not e["garage"] and not e.get("far"):
                # variant: also loses when it enters the garage polygon later in the window
                j = i + 1
                while j < len(P["ts"]) and P["ts"][j] <= end:
                    if P["gar"][j]:
                        e["loss"] = P["ts"][j]
                        e["garage"] = "later"
                        break
                    j += 1
            if params["deadline"] is not None and T + params["deadline"] * 60 < e["loss"]:
                e["loss"] = T + params["deadline"] * 60
                e["deadline"] = True
            if params["unlist"]:
                L = e["listing"] if e["kind"] == "assigned" else S["listings"][e["plate"]][e["tau"]["lid"]]
                gone = max(T, L["t1"] + UNLIST_DELAY)
                if params["unlist"] == "arrived" and not (
                        e["kind"] == "returning" and e["tau"]["arrive"] and e["tau"]["arrive"] <= L["t1"] + UNLIST_DELAY):
                    gone = e["loss"]
                if gone < e["loss"]:
                    e["loss"] = gone
                    e["unlisted"] = True
        call = T if not exp else max(e["loss"] for e in exp)
        call_shown = max(call, T + params["soft"] * 60)
        kinds = sorted({e["kind"] for e in exp})
        kind = "none" if not exp else ("both" if len(kinds) == 2 else kinds[0])
        r = {"D": D, "exp": exp, "kind": kind, "call": call, "shown": call_shown, "period": period_of(D)}
        if s:
            if s["ts"] <= call_shown:
                r["outcome"] = "tracked_ok"
            else:
                r["outcome"] = "false_ghost"
                r["wrong_s"] = s["ts"] - call_shown
                r["wrong_confirm_s"] = s["confirm"] - call_shown
        else:
            if not exp:
                r["outcome"] = "ghost_ok"
                r["delay_s"] = call_shown - T
            else:
                r["outcome"] = "missed_ghost"
                r["delay_s"] = call_shown - T
        results.append(r)
    return results
