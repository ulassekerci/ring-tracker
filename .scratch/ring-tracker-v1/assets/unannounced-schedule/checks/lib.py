"""Shared replay for ticket 28's checks. Imported by signals.py, upstream.py and unknown_days.py; not run on its own.

Reuses, unchanged, the Python of branch research/live-start-declined, copied by extract.sh to $RING_WORK/code
with code/data linked to main's data/:
- undecided-start-sequencing/load.py: rows -> one observation per fix, listings split at 330 s without a row
  (not across a coverage outage), post-gap listings, garage = first fix of a stay of at least 2 min (ticket 14).
- start-line-without-colors/starts.py: collect_events (leave-events at first stops: a fix over 150 m from a first
  stop whose previous fix in the listing was within 150 m; candidates, windows, rivals, step 4's trajectory fit),
  drove_check (step 5, ticket 18's 60% check), CONT (a group's continuation sections at a first stop), OPEN_CAP.
- expected-vehicle-accuracy/build.py: find_outages (coverage outages: 60-1800 s with no row from any plate while
  2+ plates have rows on both sides), match (ticket 01's order-preserving alignment of starts with departures).
- start-line-without-colors/paths.py: plain distance from a fix to a section's path.

The start rule is ticket 19's nightly C/alt: steps 1-5 with the geometry, a Lacivert (undecided) start opens no
sequencing trip. decide() below is undecided.py's decide() with one addition, the open-trip state at every
leave-event (for signal 2b); load() asserts it gives undecided.py's starts exactly. Step 5 is the 60% check,
not ticket 24's 3rd-stop check (6,387 vs 6,393 starts a year on the import).

Schedule views. common.timetable() reads data/schedule.json through common.SCHED at call time, so a view is a
copy of SCHED with some temporary entries removed:
- "inforce": schedule.json as it is. unknown days have no timetable.
- "default": every temporary entry removed, so the default schedule applies on every day that isn't a holiday.
  This is what the map would have used had no temporary entry been added.
"""
import collections
import copy
import datetime as dt
import math
import os
import pickle
import sys

WORK = os.environ.get("RING_WORK", "/private/tmp/claude-501/-Users-ulassekerci-Developer-ring-tracker/"
                      "dd9a4797-0069-47b0-afc6-f67100ce41d5/scratchpad")
RESEARCH = os.path.join(WORK, "code", ".scratch", "ring-tracker-v1", "research")
ROWS = os.path.join(WORK, "extract", "rows.csv")
CACHE = os.path.join(WORK, "extract", "ua_cache.pkl")
for _d in ("undecided-start-sequencing", "start-line-without-colors", "expected-vehicle-accuracy"):
    _p = os.path.join(RESEARCH, _d)
    if _p not in sys.path:
        sys.path.insert(0, _p)
sys.dont_write_bytecode = True

import load as LOAD  # noqa: E402
import undecided as UNDEC  # noqa: E402
import build as EVABUILD  # noqa: E402
import common as C  # noqa: E402
import starts as T18  # noqa: E402
from paths import PATHS  # noqa: E402

assert os.path.realpath(C.DATA) == os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                                 "..", "..", "..", "..", "..", "data")), C.DATA

FIRST_DAY = dt.date(2026, 2, 16)
LAST_DAY = dt.date(2026, 9, 28)
SB_DAYS = (dt.date(2026, 2, 7), dt.date(2026, 2, 15))  # Semester Break days in the extract (id holes)
NEAR, ARRIVE, OPEN_CAP = T18.NEAR, T18.ARRIVE, T18.OPEN_CAP
GROUPS = ["SK", "KAH", "LAC", "MOR", "GRAY"]
GNAME = {"SK": "Sarı-Kırmızı", "KAH": "Kahverengi", "LAC": "Lacivert", "MOR": "Mor", "GRAY": "Gri"}
FS_SHORT = {"a2Metro": "a2Metro", "a1Kapisi": "a1Kapisi", "doguYurtlar": "doguYurtlar"}

_SCHED0 = copy.deepcopy(C.SCHED)


def set_view(view):
    C.SCHED.clear()
    C.SCHED.update(copy.deepcopy(_SCHED0))
    if view == "default":
        C.SCHED["temporary"] = []
    elif view != "inforce":
        raise ValueError(view)
    C._dep_cache.clear()


def label_of(day):
    """The timetable label in force: 'holiday', 'default' or the temporary schedule's name; and unknown flag."""
    set_view("inforce")
    lab, block = C.timetable(day)
    unknown = lab not in ("holiday", "default") and block is None
    return lab, unknown


def hm(epoch):
    return C.local(epoch).strftime("%H:%M")


def smin(day, epoch):
    return C.service_minute(day, epoch)


def fmt_smin(m):
    """Service minutes -> HH:MM clock."""
    if m is None:
        return "-"
    t = (int(round(m)) + 360) % 1440
    return "%02d:%02d" % (t // 60, t % 60)


# ---------------------------------------------------------------- the start rule with open-trip state


def decide(plates, events, cap=OPEN_CAP):
    """undecided.decide(plates, events, 'C', 'alt'), recording at every leave-event e["open_now"]: the vehicle has an
    open trip under the start rule (a start it opened hasn't closed: back within 200 m of its first stop, garage,
    listing end or 40 min), and e["step"]: 1 no candidate, 2 outside every window, 'amb', 'same', 3 sequencing,
    4 geometry, 5 no drive, 'start'."""
    rule, policy = "C", "alt"
    key = (rule, policy)
    by_plate = collections.defaultdict(list)
    for e in events:
        by_plate[e["plate"]].append(e)
    starts = []
    for p, evs in by_plate.items():
        P = plates[p]
        D = P["D"]
        skip_until = {fs: -1 for fs in T18.FIRST_STOPS}
        open_until, open_group, open_ts = -1, None, None
        for e in evs:
            i, fs = e["i"], e["fs"]
            if e["ts"] > open_until:
                open_group, open_ts = None, None
            e["open_now"] = open_group is not None
            if i < skip_until[fs]:
                e["step"] = "same"
                continue
            cands, inwin = e["cands"], e["inwin"]
            group, step = None, None
            if not cands:
                step = 1
            elif len(inwin) > 1:
                step = "amb"
            elif inwin:
                group = inwin[0]
            else:
                step = 2
            if group and open_group is not None:
                group, step = None, 3
            if group and e["rivals"]:
                fit = e["tfit"][0]
                if fit is not None and fit != group:
                    group, step = None, 4
            if group is None:
                e["step"] = step
                continue
            res = T18.drove_check(P, D[fs], i, group)
            if res is None:
                e["step"] = 5
                continue
            conf, arr, lost, end = res
            e["step"] = "start"
            e["sgroup"] = group
            starts.append({"plate": p, "i": i, "ts": e["ts"], "fs": fs, "group": group, "fam": e["fam"],
                           "day": e["day"], "confirm": P["ts"][conf], "lost": lost, "end_i": end,
                           "arrive": P["ts"][arr] if arr is not None else None, "lid": P["lid"][i], "ei": e["n"]})
            skip_until[fs] = arr if arr is not None else max(end, i + 1)
            if UNDEC.opens(policy, rule, e, group):
                open_until = min(P["ts"][end], e["ts"] + cap)
                open_group, open_ts = group, e["ts"]
    starts.sort(key=lambda s: s["ts"])
    return starts


# ---------------------------------------------------------------- trip shape of a leave-event

CONT_ALL = collections.defaultdict(list)  # first stop -> [(group, [section keys])], every group, running or not
for (g, fs), ks in T18.CONT.items():
    if ks:
        CONT_ALL[fs].append((g, ks))


def run_end(P, i, fs):
    """Index of the last fix of the run that left fs at index i, under the open-trip closing conditions: back within
    150 m of fs (or within 200 m once over 200 m out), garage, listing end, 40 min."""
    T, LID, GAR, d = P["ts"], P["lid"], P["gar"], P["D"][fs]
    n = len(T)
    been_out = d[i] > ARRIVE
    j = i + 1
    while j < n and LID[j] == LID[i] and T[j] - T[i] <= OPEN_CAP:
        if GAR[j] or d[j] <= NEAR or (been_out and d[j] <= ARRIVE):
            return j
        if d[j] > ARRIVE:
            been_out = True
        j += 1
    return j - 1


def trip_shape(P, i, fs, near=80.0, hop=15.0):
    """How far the vehicle drives along each group's continuation path from fs after the leave-event at i.
    Starting from the fix before the leave-event (within 150 m of fs), sums hops of at least `hop` m between
    consecutive fixes that are both within `near` m of the group's path, and stops at the first fix over `near` m
    from it, or at the run's end (run_end). Returns (best group, metres, {group: metres}, run end index,
    max straight-line metres from fs within the run)."""
    T, LAT, LNG = P["ts"], P["lat"], P["lng"]
    end = run_end(P, i, fs)
    out = {}
    for g, ks in CONT_ALL[fs]:
        tot = 0.0
        la, ln = LAT[i - 1], LNG[i - 1]
        if min(PATHS[k].d(la, ln) for k in ks) > near:
            out[g] = 0.0
            continue
        for j in range(i, end + 1):
            if min(PATHS[k].d(LAT[j], LNG[j]) for k in ks) > near:
                break
            h = C.dist(la, ln, LAT[j], LNG[j])
            if h >= hop:
                tot += h
                la, ln = LAT[j], LNG[j]
        out[g] = tot
    best = max(out, key=lambda g: out[g]) if out else None
    d = P["D"][fs]
    far = max(d[i:end + 1]) if end >= i else d[i]
    return best, (out[best] if best else 0.0), out, end, far


def best_label(out, tol=0.9):
    """Groups within 90% of the best on-path distance, e.g. 'LAC/MOR' where two paths share the road."""
    if not out:
        return "-"
    b = max(out.values())
    if b <= 0:
        return "-"
    return "/".join(g for g in GROUPS if g in out and out[g] >= tol * b)


# ---------------------------------------------------------------- loading and the two views


def _covered(D, outages):
    lo, hi = C.GROUP_WINDOW[D["group"]]
    a, b = D["T"] - 8 * 60, D["T"] + hi * 60
    return not any(o[0] < b and o[1] > a for o in outages)


def _view(plates, info, view, zero_days):
    set_view(view)
    events = T18.collect_events(plates)
    starts = decide(plates, events)
    theirs = UNDEC.decide(plates, events, "C", "alt")
    assert [(s["plate"], s["ts"], s["group"]) for s in starts] == [(s["plate"], s["ts"], s["group"]) for s in theirs]
    lo = SB_DAYS[0]
    deps = EVABUILD.match(starts, lo, LAST_DAY, zero_days)
    for D in deps:
        D["blind"] = D["zero_day"] or not _covered(D, info["outages"])
    for e in events:
        e["shape"] = None
    return {"events": events, "starts": starts, "deps": deps}


def load():
    """Returns S with plates, info (listings, outages, days_with_rows), zero_days, and V[view] = events, starts,
    deps for view in ('inforce', 'default'). Cached in $RING_WORK/extract/ua_cache.pkl."""
    here = os.path.abspath(__file__)
    if os.path.exists(CACHE) and os.path.getmtime(CACHE) > max(os.path.getmtime(ROWS), os.path.getmtime(here)):
        with open(CACHE, "rb") as f:
            return pickle.load(f)
    plates, info = LOAD.load(ROWS, merge=True, dwell=True)
    days_with_rows = info["days_with_rows"]
    zero_days = {d for d in C.daterange(SB_DAYS[0], LAST_DAY) if days_with_rows[d] == 0}
    S = {"plates": plates, "info": info, "zero_days": zero_days, "V": {}}
    for view in ("inforce", "default"):
        S["V"][view] = _view(plates, info, view, zero_days)
    # trip shape of every leave-event (it doesn't depend on the view)
    shapes = {}
    for e in S["V"]["default"]["events"]:
        shapes[(e["plate"], e["i"], e["fs"])] = trip_shape(plates[e["plate"]], e["i"], e["fs"])
    for view in S["V"]:
        for e in S["V"][view]["events"]:
            e["shape"] = shapes[(e["plate"], e["i"], e["fs"])]
    set_view("inforce")
    with open(CACHE, "wb") as f:
        pickle.dump(S, f, protocol=pickle.HIGHEST_PROTOCOL)
    return S


# ---------------------------------------------------------------- day classes


def day_classes(S):
    """{day: dict(kind, label, unknown, weekend, rows)} for every service day FIRST_DAY..LAST_DAY plus the Semester
    Break days in the extract. kind: 'real' (unknown day with rows), 'sim-SS', 'sim-SB', 'neg', or a skip reason."""
    out = {}
    rows = S["info"]["days_with_rows"]
    for day in C.daterange(SB_DAYS[0], LAST_DAY):
        lab, unknown = label_of(day)
        wk = day.weekday() >= 5
        r = rows[day]
        if lab == "holiday":
            kind = "skip: holiday"
        elif r == 0:
            kind = "skip: no rows (blind spot)"
        elif unknown:
            kind = "real"
        elif lab == "Summer School 2026":
            kind = "sim-SS"
        elif lab == "Semester Break 2026":
            kind = "sim-SB"
        else:
            kind = "neg"
        out[day] = {"kind": kind, "label": lab, "unknown": unknown, "weekend": wk, "rows": r}
    return out


def evaluations(S):
    """The (day, view, class) evaluations the signals are measured on:
    - real: unknown days with rows, against the default schedule;
    - sim-SS / sim-SB: Summer School / Semester Break days with rows, against the default schedule;
    - neg: default-schedule days against the default, and Summer School days against Summer School ('neg-SS')."""
    ev = []
    for day, c in sorted(day_classes(S).items()):
        k = c["kind"]
        if k == "real":
            ev.append((day, "default", "real"))
        elif k == "sim-SS":
            ev.append((day, "default", "sim-SS"))
            ev.append((day, "inforce", "neg-SS"))
        elif k == "sim-SB":
            ev.append((day, "default", "sim-SB"))
            ev.append((day, "inforce", "neg-SB"))
        elif k == "neg":
            ev.append((day, "inforce", "neg"))
    return ev


def by_day(S, view):
    """Per day: events, starts, deps of that view."""
    V = S["V"][view]
    E = collections.defaultdict(list)
    for e in V["events"]:
        E[e["day"]].append(e)
    St = collections.defaultdict(list)
    for s in V["starts"]:
        St[s["day"]].append(s)
    Dp = collections.defaultdict(list)
    for D in V["deps"]:
        Dp[D["day"]].append(D)
    return E, St, Dp


def listings_by_day(S):
    out = collections.defaultdict(list)
    for p, Ls in S["info"]["listings"].items():
        for L in Ls:
            out[C.service_day(L["t0"])].append(L)
    for d in out:
        out[d].sort(key=lambda L: L["t0"])
    return out


def departures_in_view(day, view):
    set_view(view)
    return C.departures(day)


def pct(xs, ps=(0.5, 0.9)):
    xs = sorted(xs)
    if not xs:
        return "-"
    return " / ".join("p%d %s" % (int(p * 100), xs[min(len(xs) - 1, int(p * len(xs)))]) for p in ps)
