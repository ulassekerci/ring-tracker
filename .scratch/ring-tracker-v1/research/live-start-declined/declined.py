#!/usr/bin/env python3
"""What happens when step 5 (or step 4) later declines a start live already published? (ticket 24)

Usage: python3 declined.py > out/declined.txt      (also writes out/failures.txt and out/lost_listing.txt)

Data: ticket 08's import (the legacy tables + the 2026-01-18 backup, one observation per fix, 2-min garage
stay), service days 2025-09-25..2026-09-13, through ticket 19's code (base.py). base.reproduce() first asserts
ticket 19's numbers: live B/live-alt 6,388 starts / 1 invented / 6,387 of 10,061 tracked, nightly C/alt
6,387 / 0 / 6,387.

The live model ("publish")
- Live runs steps 1-3 at each leave-event and publishes "departed" there. That is a *published start*.
- Live cannot wait for step 5, so it opens the sequencing trip at the leave-event itself (except a Lacivert
  start, which opens none: ticket 19's live-alt policy, a start whose first stop a running rival crosses).
- The trip closes at the first of: the vehicle enters the garage (first fix of a >= 2 min stay, load.py);
  it is back within 200 m of its own first stop; its listing ends; 40 min after the leave-event.
- "Back within 200 m" needs a meaning from the leave-event on, because the leave-event fix itself can be
  150-200 m out: a later fix within 150 m, or within 200 m once the vehicle has been over 200 m out since the
  leave-event. After the confirm point it is ticket 05's arrival (any fix within 200 m), as in drove_check.
- Step 5 is ticket 18's drove_check, unchanged: 60% of the line group's farthest-stop distance within 25 min,
  in the same listing, without first coming back within 150 m. A published start that fails it is a
  *failure*; one that passes is a *success*.
- With the trip opened at the confirm point instead, the model must give B/live-alt's starts exactly; main()
  asserts that.

Triggers for taking a failure back, each measured on its own: (a) garage entry, (b) back within 200 m,
(c) listing close, (d) 25 min after the leave-event, (e) the first of a-d. (a) and (b) are looked for in the
same listing; (c) is the listing's last row (live closes it 10 polls after upstream stops listing the plate).

A failure's departure is the departure of its line group whose matching window contains the leave-event
(windows of one group never overlap). Gray is split into Gri Sabah and Gri Akşam by that departure.
"""
import bisect
import collections
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import base  # noqa: E402
from base import EVABUILD, UNDEC  # noqa: E402

from common import (DATA, GROUP_WINDOW, LINE_GROUP, LINE_SHORT, LINES, MAXDIST, STOPS, departures,  # noqa: E402
                    hm, status, stop_dist)
from starts import (ARRIVE, CONFIRM_WITHIN, DROVE, FIRST_DAY, FIRST_STOPS, LAST_DAY, NEAR, OPEN_CAP,  # noqa: E402
                    drove_check)
from paths import PATHS, SECTIONS  # noqa: E402

NOCAP = 10 ** 9
TAKEBACK = CONFIRM_WITHIN  # trigger (d)
RESUME = 15 * 60  # ticket 05: listed again within 15 min
ON_ROUTE = 80.0  # ticket 18's FIT_NEAR
TURNED = 100.0  # item 6: a last fix this far back along the first section from the farthest one is a turn-back
LINE_ORDER = ["yellow-red", "gray-day", "gray-night", "brown", "purple", "blue"]
LINE_GROUP_ORDER = {"SK": ["yellow-red"], "GRAY": ["gray-day", "gray-night"], "KAH": ["brown"], "MOR": ["purple"],
                    "LAC": ["blue"]}
OUT = os.path.join(HERE, "out")

# ---------------------------------------------------------------- geometry helpers

MLAT = 111195.0
MLNG = 111195.0 * math.cos(math.radians(39.9))


def _poly(name):
    g = json.load(open(os.path.join(DATA, "geojson", "polygons", name)))
    ft = g["features"][0] if "features" in g else g
    return ft["geometry"]["coordinates"][0]


CAMPUS = _poly("campus.geojson")
GARAGE_POLY = _poly("garage.geojson")


def in_poly(poly, lat, lng):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


class Route:
    """A polyline in local metres with along-route projection. Plain nearest-segment projection; built only on
    stretches where the route does not come back on itself, so the nearest segment is the right one."""

    def __init__(self, coords_xy):
        self.xy = coords_xy
        self.cum = [0.0]
        for (x0, y0), (x1, y1) in zip(coords_xy, coords_xy[1:]):
            self.cum.append(self.cum[-1] + math.hypot(x1 - x0, y1 - y0))

    def project(self, lat, lng):
        """(distance to the polyline, along-route metres of the nearest point)."""
        x, y = lng * MLNG, lat * MLAT
        best = (1e18, 0.0)
        for k in range(len(self.xy) - 1):
            (x0, y0), (x1, y1) = self.xy[k], self.xy[k + 1]
            dx, dy = x1 - x0, y1 - y0
            L = dx * dx + dy * dy
            t = 0.0 if L == 0 else max(0.0, min(1.0, ((x - x0) * dx + (y - y0) * dy) / L))
            dd = math.hypot(x - (x0 + t * dx), y - (y0 + t * dy))
            if dd < best[0]:
                best = (dd, self.cum[k] + t * math.sqrt(L))
        return best


def first_section_key(lid):
    l = LINES[lid]
    return lid if len(l["sections"]) == 1 else "%s:%s" % (lid, l["sections"][0]["name"])


def truncated(key, metres):
    """The first `metres` of a section's path, as a Route."""
    xy = PATHS[key].xy
    out = [xy[0]]
    run = 0.0
    for a, b in zip(xy, xy[1:]):
        seg = math.hypot(b[0] - a[0], b[1] - a[1])
        if run + seg >= metres:
            t = (metres - run) / seg if seg else 0
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            break
        out.append(b)
        run += seg
    return Route(out)


# Direction test (item 9): the first 1,000 m of each line's first section. Loop lines come back to their first
# stop at the end of the section, so the whole section would snap a fix on the incoming road to its end.
HEAD = {lid: truncated(first_section_key(lid), 1000.0) for lid in LINES}
# Route following (item 6): the first 75% of the first section, for the same reason.
FOLLOW = {}
for _lid in LINES:
    _k = first_section_key(_lid)
    _xy = PATHS[_k].xy
    _L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(_xy, _xy[1:]))
    FOLLOW[_lid] = truncated(_k, 0.75 * _L)
SECOND = {lid: LINES[lid]["sections"][0]["stops"][1] for lid in LINES}
SECOND_ALONG = {lid: FOLLOW[lid].project(STOPS[SECOND[lid]]["lat"], STOPS[SECOND[lid]]["lng"]) for lid in LINES}


def line_path_d(lid, lat, lng):
    """Plain distance from a fix to any section of the line (paths.py)."""
    return min(PATHS[k].d(lat, lng) for k, s in SECTIONS.items() if s["line"] == lid)


# ---------------------------------------------------------------- small helpers


def q(xs, unit=60.0, fmt="%.1f"):
    xs = sorted(x / unit for x in xs)
    if not xs:
        return "-"
    n = len(xs)
    return ("p50 " + fmt + " / p90 " + fmt + " / max " + fmt) % (xs[min(n - 1, int(0.5 * n))],
                                                               xs[min(n - 1, int(0.9 * n))], xs[-1])


def window_dep(day, group, t):
    """(departure epoch, line id, HH:MM) of the group's departure whose window contains t, else None."""
    lo, hi = GROUP_WINDOW[group]
    c = [(abs(t - e), e, lid, hhmm) for e, lid, hhmm in departures(day)
         if LINE_GROUP[lid] == group and e + lo * 60 <= t <= e + hi * 60]
    return min(c)[1:] if c else None


def in_scope(e):
    return e["has_timetable"] and FIRST_DAY <= e["day"] <= LAST_DAY


def where(P, fs, j):
    """Where fix j is: garage (polygon), within 150 m of the first stop, 150-200 m, on campus, off campus."""
    la, ln = P["lat"][j], P["lng"][j]
    if P["gar"][j] or in_poly(GARAGE_POLY, la, ln):
        return "in the garage"
    d = stop_dist(fs, la, ln)
    if d <= NEAR:
        return "within 150 m of the first stop"
    if d <= ARRIVE:
        return "150-200 m from the first stop"
    return "elsewhere on campus" if in_poly(CAMPUS, la, ln) else "off campus"


# ---------------------------------------------------------------- the scan after a leave-event


def scan_after(P, d, i, t_unlist):
    """From leave-event index i, in the same listing: the first garage entry, the first 'back' fix and the naive
    first fix within 200 m. Returns a dict of fix indices (None if it never happens in the listing)."""
    T, GAR, LID = P["ts"], P["gar"], P["lid"]
    n = len(T)
    out = {"garage": None, "back": None, "naive": None, "last": i}
    been_out = d[i] > ARRIVE
    j = i + 1
    while j < n and LID[j] == LID[i]:
        out["last"] = j
        if out["garage"] is None and GAR[j]:
            out["garage"] = j
        if out["back"] is None and (d[j] <= NEAR or (d[j] <= ARRIVE and been_out)):
            out["back"] = j
        if out["naive"] is None and d[j] <= ARRIVE:
            out["naive"] = j
        if d[j] > ARRIVE:
            been_out = True
        if out["garage"] is not None and out["back"] is not None and out["naive"] is not None:
            break
        j += 1
    if j >= n or LID[j] != LID[i]:
        out["last"] = j - 1
    out["unlist_t"] = t_unlist
    return out


# ---------------------------------------------------------------- the live model


def live_publish(plates, info, events, open_at="leave", cap=OPEN_CAP, close_at_takeback=False, key="live"):
    """Live steps 1-3 at each leave-event, with sequencing. Returns the published starts, in time order.
    open_at='confirm' opens the trip only for a start that confirms, at the confirm point's knowledge, closing
    as decide() does: it must give B/live-alt's starts. open_at='leave' opens it at the leave-event."""
    by_plate = collections.defaultdict(list)
    for e in events:
        by_plate[e["plate"]].append(e)
    pubs = []
    for p, evs in by_plate.items():
        P = plates[p]
        D = P["D"]
        L = info["listings"][p]
        skip_until = {fs: -1 for fs in FIRST_STOPS}
        open_until, open_by = -1, None
        for e in evs:
            rec = {"why": None, "group": None, "blocked": None, "pub": None}
            e.setdefault("L", {})[key] = rec
            i, fs = e["i"], e["fs"]
            if i < skip_until[fs]:
                rec["why"] = "already started here on this trip"
                continue
            if e["ts"] > open_until:
                open_by = None
            cands, inwin = e["cands"], e["inwin"]
            group = None
            if not cands:
                why = "no group starts here today"
            elif len(inwin) > 1:
                why = "ambiguous"
            elif inwin:
                group = inwin[0]
            else:
                why = "outside every departure window"
            if group and open_by is not None:
                rec["why"], rec["blocked"] = "sequencing", open_by
                continue
            if group is None:
                rec["why"] = why
                continue
            res = drove_check(P, D[fs], i, group)
            sc = scan_after(P, D[fs], i, L[P["lid"][i]]["t1"])
            dep = window_dep(e["day"], group, e["ts"])
            pub = {"plate": p, "i": i, "ts": e["ts"], "fs": fs, "group": group, "day": e["day"], "ei": e["n"],
                   "e": e, "res": res, "scan": sc, "lid": P["lid"][i], "fam": e["fam"],
                   "wdep": dep, "line": dep[1] if dep else LINE_GROUP_ORDER[group][0],
                   "ok": res is not None, "opens": not e["rivals"]}
            if res is not None:
                conf, arr, lost, end = res
                pub.update(confirm=P["ts"][conf], arrive=P["ts"][arr] if arr is not None else None, lost=lost,
                           end_i=end)
                skip_until[fs] = arr if arr is not None else max(end, i + 1)
            pub["takeback"] = takeback_time(P, pub)
            pubs.append(pub)
            rec["group"], rec["pub"] = group, pub
            if not pub["opens"]:
                continue
            if open_at == "confirm":
                if res is None:
                    continue
                close = min(P["ts"][end], e["ts"] + cap)
            else:
                close = live_close(P, pub, cap)
                if close_at_takeback and res is None:
                    close = min(close, pub["takeback"][0])
            open_until, open_by = close, pub
    pubs.sort(key=lambda s: s["ts"])
    return pubs


def live_close(P, pub, cap):
    """When a trip opened at the leave-event closes live (see the module docstring)."""
    T = P["ts"]
    sc, t0 = pub["scan"], pub["ts"]
    cands = [t0 + cap]
    if pub["ok"]:
        conf = pub["res"][0]
        end = pub["end_i"]
        cands.append(T[end])
        for k in ("garage", "back"):
            if sc[k] is not None and sc[k] < conf:
                cands.append(T[sc[k]])
    else:
        cands.append(sc["unlist_t"])
        for k in ("garage", "back"):
            if sc[k] is not None:
                cands.append(T[sc[k]])
    return min(cands)


def triggers(P, pub):
    """Moments each trigger fires for this published start: {a, b, c, d} epoch or None."""
    sc, T, t0 = pub["scan"], P["ts"], pub["ts"]
    return {"a": T[sc["garage"]] if sc["garage"] is not None else None,
            "b": T[sc["back"]] if sc["back"] is not None else None,
            "c": sc["unlist_t"], "d": t0 + TAKEBACK}


def takeback_time(P, pub):
    """Trigger (e) for a failure: (moment, which of a-d fired first). For a success: (None, None)."""
    if pub["ok"]:
        return (None, None)
    tr = triggers(P, pub)
    k = min((v, k) for k, v in tr.items() if v is not None)
    return k


def shape(P, pub):
    """Item 2: what a failure looks like after the leave-event, first of garage / back / listing closes, within
    25 min. Returns (label, seconds after the leave-event or None)."""
    tr = triggers(P, pub)
    t0 = pub["ts"]
    firsts = sorted((v, k) for k, v in tr.items() if k in "abc" and v is not None and v - t0 <= TAKEBACK)
    names = {"a": "enters the garage", "b": "back within 200 m", "c": "listing closes"}
    if not firsts:
        return "none of these by 25 min", None
    v, k = firsts[0]
    return names[k], v - t0


def fix_at(P, i, t):
    """Index of the last fix of i's listing at or before time t."""
    T, LID = P["ts"], P["lid"]
    j = bisect.bisect_right(T, t) - 1
    while j > i and LID[j] != LID[i]:
        j -= 1
    return max(j, i)


# ---------------------------------------------------------------- item 6 and 9 geometry


def follows_route(P, pub):
    """(fraction of fixes leave-event..last fix of the listing within 80 m of the line's path, whether the last
    fix is past the second stop along the first section, along metres of the last fix)."""
    lid, i, last = pub["line"], pub["i"], pub["scan"]["last"]
    js = range(i, last + 1)
    on = sum(1 for j in js if line_path_d(lid, P["lat"][j], P["lng"][j]) <= ON_ROUTE)
    far = max(js, key=lambda j: FOLLOW[lid].project(P["lat"][j], P["lng"][j])[1]
              if FOLLOW[lid].project(P["lat"][j], P["lng"][j])[0] <= ON_ROUTE else -1)
    dd, along = FOLLOW[lid].project(P["lat"][last], P["lng"][last])
    dmax, amax = FOLLOW[lid].project(P["lat"][far], P["lng"][far])
    past = dd <= ON_ROUTE and along > SECOND_ALONG[lid][1] + 50
    return on / len(js), past, along, amax if dmax <= ON_ROUTE else None


def relisted(plates, info, pub):
    """The same vehicle's next listing, if it starts within 15 min of this listing's last row: (seconds after,
    its first fix index, distance to the line's path, along metres on the first section, distance to the
    first stop)."""
    p = pub["plate"]
    P = plates[p]
    Ls = info["listings"][p]
    k = pub["lid"]
    if k + 1 >= len(Ls):
        return None
    nxt = Ls[k + 1]
    gap = nxt["t0"] - Ls[k]["t1"]
    if gap > RESUME:
        return None
    j = bisect.bisect_left(P["lid"], k + 1)
    if j >= len(P["ts"]) or P["lid"][j] != k + 1:
        return None
    lid = pub["line"]
    la, ln = P["lat"][j], P["lng"][j]
    return gap, j, line_path_d(lid, la, ln), FOLLOW[lid].project(la, ln), stop_dist(pub["fs"], la, ln)


def resume_confirms(P, pub, j0):
    """Would the 60% check confirm if it carried on into the next listing from fix j0, still within 25 min of
    the leave-event? Returns the confirm time or None."""
    thr = DROVE * MAXDIST[pub["group"]]
    d = P["D"][pub["fs"]]
    T, LID = P["ts"], P["lid"]
    j = j0
    while j < len(T) and LID[j] == LID[j0] and T[j] - pub["ts"] <= CONFIRM_WITHIN:
        if d[j] <= NEAR:
            return None
        if d[j] >= thr:
            return T[j]
        j += 1
    return None


def heading(P, pub, which):
    """Item 9. which='next': the first fix after the leave-event against the leave-event fix. which='leave': the
    leave-event fix against the fix before it. Returns 'on route, heading away', 'on route, not heading away',
    'off route' or 'no next fix'."""
    i, lid = pub["i"], pub["line"]
    a, b = (i, i + 1) if which == "next" else (i - 1, i)
    if b >= len(P["ts"]) or P["lid"][b] != P["lid"][i]:
        return "no next fix"
    R = HEAD[lid]
    db, ab = R.project(P["lat"][b], P["lng"][b])
    da, aa = R.project(P["lat"][a], P["lng"][a])
    if db > ON_ROUTE:
        return "off route"
    return "on route, heading away" if ab > aa else "on route, not heading away"


# ---------------------------------------------------------------- report


def main():
    plates, info, events, zero_days = base.load_import()
    # The no-cap runs first: decide() writes its verdicts into the events under (rule, policy), and the
    # reproduction below must leave the 40-min verdicts there.
    nocap = {}
    for run in (("C", "alt"), ("B", "live-alt")):
        st = UNDEC.decide(plates, events, *run, cap=NOCAP)
        nocap[run] = ({e["n"]: e["group"].get(run) for e in events}, base.summary(st, zero_days)[0])
    rep = base.reproduce(plates, events, zero_days)
    print("# declined.py: live starts that step 5 or step 4 later declines (ticket 24)")
    print("Scope: service days %s..%s, ticket 08's import. Sequencing cap %d min." % (FIRST_DAY, LAST_DAY,
                                                                                    OPEN_CAP // 60))
    print("Reproduced ticket 19 (asserted): starts / invented / tracked of departures")
    for run, (st, deps) in rep.items():
        print("  %s/%-9s %s" % (run[0], run[1], "%d / %d / %d of %d" % base.summary(st, zero_days)[0]))
    night_st, night_deps = rep[("C", "alt")]
    night_dep = {(D["day"], D["line"], D["hhmm"]): D for D in night_deps}
    live_st = rep[("B", "live-alt")][0]

    # The model with the trip opened at the confirm point must give B/live-alt.
    chk = live_publish(plates, info, events, open_at="confirm", key="chk")
    a = [(s["plate"], s["ts"], s["group"]) for s in chk if s["ok"]]
    b = [(s["plate"], s["ts"], s["group"]) for s in live_st]
    assert a == b, "live_publish(open_at='confirm') does not reproduce B/live-alt"
    print("live_publish(open_at='confirm') gives B/live-alt's starts exactly (asserted).")

    pubs_all = live_publish(plates, info, events, open_at="leave", key="live")
    pubs = [s for s in pubs_all if FIRST_DAY <= s["day"] <= LAST_DAY]
    fails = [s for s in pubs if not s["ok"]]
    succ = [s for s in pubs if s["ok"]]
    for s in pubs:
        s["status"] = status(s["day"])
        s["P"] = plates[s["plate"]]

    # ---------------------------------------------------------------- 0. the model
    print("\n## 0. The live model: trips opened at the leave-event")
    conf_pubs = [s for s in pubs_all if s["ok"]]
    got, deps_live = base.summary([dict(s) for s in conf_pubs], zero_days)
    print("  published starts (steps 1-3 pass): %d; of them confirm (step 5): %d; fail: %d" % (
        len(pubs), len(succ), len(fails)))
    print("  confirmed published starts as starts: %d / %d invented / %d of %d tracked" % got)
    print("  against B/live-alt (trip opened at the confirm point): 6,388 / 1 / 6,387")
    ka = {(s["plate"], s["ts"]) for s in live_st if FIRST_DAY <= s["day"] <= LAST_DAY}
    kb = {(s["plate"], s["ts"]) for s in conf_pubs if FIRST_DAY <= s["day"] <= LAST_DAY}
    for k in sorted(ka - kb, key=lambda x: x[1]):
        e = [s for s in live_st if (s["plate"], s["ts"]) == k][0]
        ev = [x for x in events if x["n"] == e["ei"]][0]
        rec = ev["L"]["live"]
        bl = rec["blocked"]
        print("    - lost when the trip opens at the leave-event: %s %s %s %s at %s; %s%s" % (
            e["day"], hm(e["ts"]), e["plate"], e["group"], e["fs"], rec["why"],
            (" by the %s %s start at %s (%s)" % (bl["group"], "confirmed" if bl["ok"] else "failed", hm(bl["ts"]),
                                                 bl["fs"])) if bl else ""))
    for k in sorted(kb - ka, key=lambda x: x[1]):
        print("    + gained: %s %s" % (k[0], hm(k[1])))
    naive = sum(1 for s in pubs if s["scan"]["naive"] is not None and s["scan"]["naive"] == s["i"] + 1)
    print("  'back within 200 m' read naively (any later fix within 200 m) would close the trip at the very next")
    print("  fix for %d of %d published starts (%d of them confirm): the leave-event fix is 150-200 m out and so is" % (
        naive, len(pubs), sum(1 for s in succ if s["scan"]["naive"] == s["i"] + 1)))
    print("  the next one. This model counts 'back' only within 150 m, or within 200 m after being over 200 m out.")
    pre = collections.Counter()
    for s in succ:
        for k in ("garage", "back"):
            if s["scan"][k] is not None and s["scan"][k] < s["res"][0]:
                pre[k] += 1
    print("  successes whose live trip closes before their confirm point: garage %d, back within 200 m %d" % (
        pre["garage"], pre["back"]))

    # ---------------------------------------------------------------- 1. how many fail
    print("\n## 1. Published starts that fail step 5, per line and semester status")
    print("  %-14s %9s %9s %7s | %9s %9s | %9s %9s" % ("line", "published", "fail", "fail %", "in: pub", "in: fail",
                                                      "out: pub", "out: fail"))
    tot = collections.Counter()
    for lid in LINE_ORDER:
        sel = [s for s in pubs if s["line"] == lid]
        f = [s for s in sel if not s["ok"]]
        row = [len(sel), len(f)]
        for st_ in ("in", "out"):
            row += [sum(1 for s in sel if s["status"] == st_), sum(1 for s in f if s["status"] == st_)]
        tot.update(dict(zip(("p", "f", "ip", "if", "op", "of"), row)))
        print("  %-14s %9d %9d %6.1f%% | %9d %9d | %9d %9d" % (LINE_SHORT[lid], row[0], row[1],
                                                            100 * row[1] / max(1, row[0]), *row[2:]))
    print("  %-14s %9d %9d %6.1f%% | %9d %9d | %9d %9d" % ("all", tot["p"], tot["f"], 100 * tot["f"] / tot["p"],
                                                        tot["ip"], tot["if"], tot["op"], tot["of"]))
    nodep = [s for s in pubs if not s["wdep"]]
    print("  published starts with no departure window around them (should be 0): %d" % len(nodep))
    print("  failures by timetable block: %s" % dict(collections.Counter(s["e"]["label"] for s in fails)))
    geo_rej = [s for s in succ if s["e"]["rivals"] and s["e"]["tfit"][0] not in (None, s["group"])]
    geo_rej_f = [s for s in fails if s["e"]["rivals"] and s["e"]["tfit"][0] not in (None, s["group"])]
    print("\n  Step 4 (nightly geometry) rejects %d of the %d published starts that pass step 5, and %d failures." % (
        len(geo_rej), len(succ), len(geo_rej_f)))
    for s in geo_rej:
        t = s["e"]["tfit"]
        print("    %s %s %-10s %s at %s: the fixes fit %s %.1f min after the leave-event; confirm came at %.1f min;"
              " claims %s %s" % (s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["line"]], s["fs"], t[0], t[1] / 60,
                                 (s["confirm"] - s["ts"]) / 60, LINE_SHORT[s["wdep"][1]], s["wdep"][2]))

    # ---------------------------------------------------------------- 2. shape
    print("\n## 2. What each failure looks like after the leave-event (first of, within 25 min)")
    shp = collections.defaultdict(list)
    for s in fails:
        lab, t = shape(s["P"], s)
        s["shape"] = (lab, t)
        shp[lab].append(t)
    for lab in ("enters the garage", "back within 200 m", "listing closes", "none of these by 25 min"):
        xs = [t for t in shp.get(lab, []) if t is not None]
        print("  %-26s %4d   minutes after the leave-event: %s" % (lab, len(shp.get(lab, [])), q(xs)))
    print("  By line:")
    c = collections.Counter((s["line"], s["shape"][0]) for s in fails)
    for lid in LINE_ORDER:
        print("    %-14s %s" % (LINE_SHORT[lid], ", ".join("%s %d" % (lab, c[(lid, lab)]) for lab in (
            "enters the garage", "back within 200 m", "listing closes", "none of these by 25 min") if c[(lid, lab)])))
    none25 = [s for s in fails if s["shape"][0] == "none of these by 25 min"]
    print("  Where the 'none by 25 min' failures sit at 25 min (their last fix by then):")
    for s in none25:
        P = s["P"]
        j = fix_at(P, s["i"], s["ts"] + TAKEBACK)
        dmax = max(P["D"][s["fs"]][s["i"]:j + 1])
        print("    %s %s %-10s %-12s %s: %s, %.0f m from %s, farthest %.0f m of %.0f needed; garage later: %s" % (
            s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["line"]], s["wdep"][2], where(P, s["fs"], j),
            P["D"][s["fs"]][j], s["fs"], dmax, DROVE * MAXDIST[s["group"]],
            "%.0f min" % ((P["ts"][s["scan"]["garage"]] - s["ts"]) / 60) if s["scan"]["garage"] else "no"))

    # ---------------------------------------------------------------- 3. triggers
    print("\n## 3. When the failure could be known, per trigger")
    print("  Each trigger alone: failures it fires on, minutes after the leave-event, whether that is before the")
    print("  departure's +3 min point and whether the departure's window is still open. False take-backs: successes")
    print("  on which the trigger fires before their confirm point (they would be taken back wrongly).")
    print("  %-22s %6s  %-30s %8s %8s %9s %9s %7s" % ("trigger", "fires", "minutes after the leave-event",
                                                     "< +3", ">= +3", "win open", "win shut", "false"))
    names = {"a": "(a) garage entry", "b": "(b) back within 200 m", "c": "(c) listing close", "d": "(d) 25 min",
             "e": "(e) first of a-d"}
    for k in "abcde":
        xs, pre3, post3, wo, ws = [], 0, 0, 0, 0
        for s in fails:
            tr = triggers(s["P"], s)
            t = s["takeback"][0] if k == "e" else tr[k]
            if t is None:
                continue
            dep_t = s["wdep"][0]
            hi = GROUP_WINDOW[s["group"]][1]
            xs.append(t - s["ts"])
            if t < dep_t + 180:
                pre3 += 1
            else:
                post3 += 1
            if t <= dep_t + hi * 60:
                wo += 1
            else:
                ws += 1
        false = 0
        if k in "ab":
            for s in succ:
                t = triggers(s["P"], s)[k]
                if t is not None and t < s["confirm"]:
                    false += 1
        print("  %-22s %6d  %-30s %8d %8d %9d %9d %7s" % (names[k], len(xs), q(xs), pre3, post3, wo, ws,
                                                         false if k in "ab" else "0"))
    print("  (c) cannot fire before a success's confirm point: the 60% check needs the same listing. (d) fires only")
    print("  once 25 min pass unconfirmed. So (e)'s false take-backs are those of (a) and (b).")
    fired = collections.Counter(s["takeback"][1] for s in fails)
    print("  (e) fires first by: %s" % {names[k]: v for k, v in sorted(fired.items())})
    print("  (e), by line: minutes after the leave-event, and after the departure time")
    for lid in LINE_ORDER:
        sel = [s for s in fails if s["line"] == lid]
        if sel:
            print("    %-14s %3d  after leave-event %-28s after departure time %s" % (
                LINE_SHORT[lid], len(sel), q([s["takeback"][0] - s["ts"] for s in sel]),
                q([s["takeback"][0] - s["wdep"][0] for s in sel])))
    print("  Minutes the map shows 'departed' for a failure under (e), from the leave-event: %s" % q(
        [s["takeback"][0] - s["ts"] for s in fails]))
    byc = [s for s in fails if s["takeback"][1] == "c"]
    if byc:
        print("  The %d failures (e) takes back at the listing close: the listing's last fix to its close %s;" % (
            len(byc), q([s["scan"]["unlist_t"] - s["P"]["ts"][s["scan"]["last"]] for s in byc])))
        print("    the leave-event to 60 s after the last fix (the map's stale-fix rule) %s" % q(
            [s["P"]["ts"][s["scan"]["last"]] + 60 - s["ts"] for s in byc]))
    print("  Leave-event against the departure time, failures: %s; successes: %s" % (
        q([s["ts"] - s["wdep"][0] for s in fails]), q([s["ts"] - s["wdep"][0] for s in succ])))
    fal = [s for s in succ if any(triggers(s["P"], s)[k] is not None and triggers(s["P"], s)[k] < s["confirm"]
                                  for k in "ab")]
    if fal:
        print("  Successes a garage or back trigger would take back before they confirm:")
    for s in fal:
        tr = triggers(s["P"], s)
        print("    %s %s %-10s %-12s %s: garage %s, back %s, confirm %.1f min, arrived %s" % (
            s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["line"]], s["wdep"][2],
            "%.1f min" % ((tr["a"] - s["ts"]) / 60) if tr["a"] and tr["a"] < s["confirm"] else "-",
            "%.1f min" % ((tr["b"] - s["ts"]) / 60) if tr["b"] and tr["b"] < s["confirm"] else "-",
            (s["confirm"] - s["ts"]) / 60, "%.1f min" % ((s["arrive"] - s["ts"]) / 60) if s["arrive"] else s["lost"]))

    # ---------------------------------------------------------------- 4. departure outcome
    print("\n## 4. What the failure's departure ends up as")
    print("  Nightly (rule C, Lacivert opens no trip): who started the departure whose window holds the leave-event.")
    live_dep = {(D["day"], D["line"], D["hhmm"]): D for D in deps_live}
    outc = collections.Counter()
    outc_live = collections.Counter()
    for s in fails:
        k = (s["day"], s["wdep"][1], s["wdep"][2])
        for dd, cnt, tag in ((night_dep, outc, "night"), (live_dep, outc_live, "live")):
            D = dd[k]
            st = D["start"]
            if st is None:
                lab = "no start: ghost bus"
            elif st["plate"] == s["plate"]:
                lab = "same vehicle, %s" % ("later" if st["ts"] > s["ts"] else "earlier")
            else:
                lab = "another vehicle, %s" % ("later" if st["ts"] > s["ts"] else "earlier")
            cnt[lab] += 1
            s["out_" + tag] = (lab, st)
    print("  %-30s %8s %8s" % ("", "nightly", "live"))
    for lab in sorted(set(outc) | set(outc_live)):
        print("  %-30s %8d %8d" % (lab, outc[lab], outc_live[lab]))
    print("  By line (nightly):")
    c = collections.Counter((s["line"], s["out_night"][0]) for s in fails)
    for lid in LINE_ORDER:
        print("    %-14s %s" % (LINE_SHORT[lid], ", ".join("%s %d" % (lab, c[(lid, lab)]) for lab in sorted(outc)
                                                         if c[(lid, lab)])))
    later = [s for s in fails if s["out_night"][1] is not None and s["out_night"][1]["ts"] > s["ts"]]
    print("  Later start after the failed leave-event, minutes: %s" % q([s["out_night"][1]["ts"] - s["ts"]
                                                                          for s in later]))
    print("  ... and against (e), the moment the failure is known: start before (e) %d, after %d" % (
        sum(1 for s in later if s["out_night"][1]["ts"] < s["takeback"][0]),
        sum(1 for s in later if s["out_night"][1]["ts"] >= s["takeback"][0])))

    print("\n  Refusals by a failed start's live-opened trip (trip rules only: garage, back, listing end, 40 min):")
    for key, label in (("live", "trip rules only"),):
        refused = [e for e in events if in_scope(e) and e["L"][key]["why"] == "sequencing"
                   and not e["L"][key]["blocked"]["ok"]]
        print("    %s: %d leave-events refused by a failed start's trip" % (label, len(refused)))
        for e in refused:
            bl = e["L"][key]["blocked"]
            ng = e["group"].get(("C", "alt"))
            ns = [s for s in night_st if s["ei"] == e["n"]]
            print("      %s %s %-10s %s at %s, refused by the failed %s start at %s (%s, %.1f min earlier);"
                  " nightly: %s" % (
                      e["day"], hm(e["ts"]), e["plate"], e["inwin"][0], e["fs"], bl["group"], hm(bl["ts"]),
                      bl["fs"], (e["ts"] - bl["ts"]) / 60,
                      ("START, matches %s %s" % (LINE_SHORT[ns[0]["dep"]["line"]], ns[0]["dep"]["hhmm"])
                       if ns and ns[0]["dep"] else "START, matches nothing") if ng else
                      "refused (%s)" % e["why"].get(("C", "alt"))))
    alt = live_publish(plates, info, events, open_at="leave", close_at_takeback=True, key="live_tb")
    refused_tb = [e for e in events if in_scope(e) and e["L"]["live_tb"]["why"] == "sequencing"
                  and not e["L"]["live_tb"]["blocked"]["ok"]]
    print("    with the trip also closed at (e): %d refused" % len(refused_tb))
    got_tb = base.summary([dict(s) for s in alt if s["ok"]], zero_days)[0]
    print("    confirmed published starts, trip closed at (e) as well: %d / %d / %d of %d" % got_tb)

    # ---------------------------------------------------------------- 5. where
    print("\n## 5. Where the vehicle is when the failure becomes known (trigger e)")
    loc = collections.Counter()
    for s in fails:
        t, k = s["takeback"]
        if k == "c":
            lab = "unlisted"
        elif k == "a":
            lab = "in the garage"
        else:
            lab = where(s["P"], s["fs"], fix_at(s["P"], s["i"], t))
        s["where"] = lab
        loc[lab] += 1
    for lab, n in loc.most_common():
        print("  %-32s %4d" % (lab, n))
    c = collections.Counter((s["line"], s["where"]) for s in fails)
    print("  By line:")
    for lid in LINE_ORDER:
        print("    %-14s %s" % (LINE_SHORT[lid], ", ".join("%s %d" % (lab, c[(lid, lab)]) for lab, _ in
                                                         loc.most_common() if c[(lid, lab)])))
    print("  Unlisted failures, where their last fix was: %s" % dict(collections.Counter(
        where(s["P"], s["fs"], s["scan"]["last"]) for s in fails if s["where"] == "unlisted")))

    # ---------------------------------------------------------------- 6. listing closes before 60%
    print("\n## 6. Failures whose listing closes before 60% (first of within 25 min: listing closes)")
    lc = [s for s in fails if s["shape"][0] == "listing closes"]
    lcx = [s for s in fails if s["scan"]["unlist_t"] - s["ts"] <= TAKEBACK and s["scan"]["back"] is None
           and s["scan"]["garage"] is None]
    print("  %d failures; %d whose listing closes inside 25 min with no garage entry or return at all." % (
        len(lc), len(lcx)))
    rows6 = []
    kinds = collections.Counter()
    for s in lc:
        P = s["P"]
        frac, past, along, amax = follows_route(P, s)
        rl = relisted(plates, info, s)
        ahead = False
        rc = None
        if rl:
            gap, j, dpath, (dfoll, a2), dfs = rl
            ahead = dpath <= ON_ROUTE and dfoll <= ON_ROUTE and a2 > along and dfs > ARRIVE
            if ahead:
                rc = resume_confirms(P, s, j)
        followed = frac >= 0.9 and past
        back = amax is not None and along < amax - TURNED
        if ahead:
            kind = "real: listed again ahead"
        elif followed and not back:
            kind = "real: followed the route past its second stop"
        elif back:
            kind = "turn-back: last fix 100 m or more back along the route"
        elif frac < 0.9:
            kind = "off the route (under 90% of fixes within 80 m)"
        else:
            kind = "unclear: on the route, listing closed before the second stop"
        kinds[kind] += 1
        s["lc"] = (kind, frac, past, along, amax, rl, ahead, rc)
        rows6.append(s)
    for k, n in kinds.most_common():
        print("  %-48s %4d" % (k, n))
    real = [s for s in rows6 if s["lc"][0].startswith("real")]
    print("  Real trips the 60%% check declines this way: %d. Nightly stores each as no start; its departure:" % (
        len(real)))
    print("    %s" % dict(collections.Counter(s["out_night"][0] for s in real)))
    print("  Of those listed again ahead, the 60%% check would confirm if it carried on into the next listing"
          " (within 25 min): %d of %d" % (sum(1 for s in real if s["lc"][7]), sum(1 for s in real if s["lc"][6])))
    print("  By line: %s" % dict(collections.Counter((LINE_SHORT[s["line"]], s["lc"][0].split(":")[0].split(" (")[0])
                                                     for s in rows6)))

    # ---------------------------------------------------------------- 7. confirm timing
    print("\n## 7. How long a success is unconfirmed: leave-event to the 60% point")
    for lid in LINE_ORDER:
        sel = [s for s in succ if s["line"] == lid]
        print("  %-14s %5d  %s   (60%% = %.0f m)" % (LINE_SHORT[lid], len(sel), q([s["confirm"] - s["ts"]
                                                                              for s in sel]),
                                                    DROVE * MAXDIST[LINE_GROUP[lid]]))
    print("  %-14s %5d  %s" % ("all", len(succ), q([s["confirm"] - s["ts"] for s in succ])))
    for st_ in ("in", "out"):
        print("  %-14s %5d  %s" % (st_ + " semester", sum(1 for s in succ if s["status"] == st_),
                                   q([s["confirm"] - s["ts"] for s in succ if s["status"] == st_])))

    # ---------------------------------------------------------------- 8. cap vs trip length
    print("\n## 8. The 40-min sequencing cap against trip length (nightly starts, rule C)")
    print("  %-14s %6s %-30s %8s %9s %9s %9s" % ("line", "starts", "start -> arrival, minutes", "arr<=40",
                                                  "arr>40", "lost<=40", "lost>40"))
    ns = [s for s in night_st if FIRST_DAY <= s["day"] <= LAST_DAY]
    for lid in LINE_ORDER:
        sel = [s for s in ns if (s["dep"]["line"] if s["dep"] else LINE_GROUP_ORDER[s["group"]][0]) == lid]
        arr = [s["arrive"] - s["ts"] for s in sel if s["arrive"]]
        P_ = plates
        lost = [P_[s["plate"]]["ts"][s["end_i"]] - s["ts"] for s in sel if not s["arrive"]]
        print("  %-14s %6d %-30s %8d %9d %9d %9d" % (LINE_SHORT[lid], len(sel), q(arr),
                                                    sum(1 for x in arr if x <= OPEN_CAP),
                                                    sum(1 for x in arr if x > OPEN_CAP),
                                                    sum(1 for x in lost if x <= OPEN_CAP),
                                                    sum(1 for x in lost if x > OPEN_CAP)))
    long_ = [s for s in ns if s["arrive"] and s["arrive"] - s["ts"] > OPEN_CAP]
    for s in long_:
        print("    arrived after 40 min: %s %s %-10s %s %s, %.1f min" % (
            s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["dep"]["line"]] if s["dep"] else s["group"],
            s["dep"]["hhmm"] if s["dep"] else "-", (s["arrive"] - s["ts"]) / 60))
    print("\n  Does the cap let a leave-event through that would otherwise be refused? Starts with a 40-min cap")
    print("  against no cap at all:")
    for run in (("C", "alt"), ("B", "live-alt")):
        g_nc, summ = nocap[run]
        diff = [e for e in events if in_scope(e) and (e["group"].get(run) is not None) != (g_nc[e["n"]] is not None)]
        print("    %s/%s: no cap gives %d / %d / %d of %d; leave-events decided differently: %d" % (
            run[0], run[1], *summ, len(diff)))
        for e in diff:
            print("      %s %s %-10s %s at %s: 40-min cap %s, no cap %s; %s" % (
                e["day"], hm(e["ts"]), e["plate"], e["inwin"][0] if e["inwin"] else "-", e["fs"],
                e["group"].get(run) or "refused", g_nc[e["n"]] or "refused", e["why"].get(run)))
    lnc = live_publish(plates, info, events, open_at="leave", cap=NOCAP, key="live_nc")
    diff = [e for e in events if in_scope(e) and (e["L"]["live"]["group"] is not None)
            != (e["L"]["live_nc"]["group"] is not None)]
    print("    live model (trip opened at the leave-event): no cap gives %d / %d / %d of %d; leave-events"
          " published differently: %d" % (*base.summary([dict(s) for s in lnc if s["ok"]], zero_days)[0], len(diff)))
    for e in diff:
        r1, r2 = e["L"]["live"], e["L"]["live_nc"]
        bl = r2["blocked"]
        print("      %s %s %-10s %s at %s: 40-min cap %s, no cap %s%s" % (
            e["day"], hm(e["ts"]), e["plate"], e["inwin"][0] if e["inwin"] else "-", e["fs"],
            ("published, " + ("confirms" if r1["pub"]["ok"] else "fails")) if r1["group"] else r1["why"],
            ("published" if r2["group"] else r2["why"]),
            (" by the %s %s start at %s (%.0f min earlier)" % (bl["group"], "confirmed" if bl["ok"] else "failed",
                                                               hm(bl["ts"]), (e["ts"] - bl["ts"]) / 60))
            if bl else ""))

    # ---------------------------------------------------------------- 9. direction
    print("\n## 9. Direction at the leave-event: on the first section's first 1,000 m (within 80 m), heading away")
    for which, label in (("next", "first fix after the leave-event, against the leave-event fix"),
                         ("leave", "the leave-event fix, against the fix before it")):
        print("  %s:" % label)
        c = collections.Counter((s["ok"], heading(s["P"], s, which)) for s in pubs)
        labs = ["on route, heading away", "on route, not heading away", "off route", "no next fix"]
        print("    %-30s %9s %9s" % ("", "failures", "successes"))
        for lab in labs:
            print("    %-30s %9d %9d" % (lab, c[(False, lab)], c[(True, lab)]))
        tp = c[(False, "off route")] + c[(False, "on route, not heading away")] + c[(False, "no next fix")]
        fp = c[(True, "off route")] + c[(True, "on route, not heading away")] + c[(True, "no next fix")]
        print("    a rule 'not on route heading away -> do not publish' would hold back %d of %d failures and %d of"
              " %d successes" % (tp, len(fails), fp, len(succ)))
        by = collections.Counter((s["line"], s["ok"], heading(s["P"], s, which) == labs[0]) for s in pubs)
        for lid in LINE_ORDER:
            print("      %-14s failures on route heading away %d of %d; successes %d of %d" % (
                LINE_SHORT[lid], by[(lid, False, True)], by[(lid, False, True)] + by[(lid, False, False)],
                by[(lid, True, True)], by[(lid, True, True)] + by[(lid, True, False)]))
    print("\n  Geometry take-back for the live/nightly disagreements: see item 1's list (minutes after the"
          " leave-event).")

    write_cases(fails, plates)


def write_cases(fails, plates):
    with open(os.path.join(OUT, "failures.txt"), "w") as f:
        f.write("# Every published start that fails step 5 (declined.py), service days %s..%s\n" % (FIRST_DAY,
                                                                                                  LAST_DAY))
        f.write("# min = minutes after the leave-event. trig = trigger (e): which of a garage / b back / c listing"
                " close / d 25 min fired first.\n")
        f.write("# dep+ = the trigger's moment against the departure time, in minutes; win = departure window"
                " still open then.\n")
        f.write("# night = who starts the departure nightly. far = farthest distance from the first stop reached"
                " before the trigger, of the 60% needed.\n")
        f.write("%-10s %-8s %-10s %-12s %-5s %-4s %-28s %6s %4s %6s %4s %-32s %-11s %s\n" % (
            "date", "leave", "plate", "line", "dep", "sem", "shape (within 25 min)", "min", "trig", "dep+", "win",
            "where at (e)", "far/need", "night"))
        for s in fails:
            P = plates[s["plate"]]
            t, k = s["takeback"]
            hi = GROUP_WINDOW[s["group"]][1]
            j = fix_at(P, s["i"], t)
            far = max(P["D"][s["fs"]][s["i"]:j + 1])
            lab, st = s["out_night"]
            night = lab if st is None else "%s %s %s" % (lab, st["plate"], hm(st["ts"]))
            f.write("%-10s %-8s %-10s %-12s %-5s %-4s %-28s %6s %4s %+6.1f %4s %-32s %5.0f/%-5.0f %s\n" % (
                s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["line"]], s["wdep"][2], s["status"], s["shape"][0],
                "%.1f" % (s["shape"][1] / 60) if s["shape"][1] is not None else "-", k,
                (t - s["wdep"][0]) / 60, "yes" if t <= s["wdep"][0] + hi * 60 else "no", s["where"], far,
                DROVE * MAXDIST[s["group"]], night))
    with open(os.path.join(OUT, "lost_listing.txt"), "w") as f:
        f.write("# Failures whose listing closes first within 25 min (item 6), declined.py\n")
        f.write("# fixes = fixes from the leave-event to the listing's last fix. gap = time from the fix before the"
                " leave-event (within 150 m) to it.\n")
        f.write("# on = share of fixes leave-event..last fix within 80 m of the line's path. past2 = last fix past"
                " the second stop along the first section.\n")
        f.write("# relist = the next listing within 15 min: gap, distance to path, along first section vs the"
                " last fix's along. conf = the 60% point if the check carried on into it.\n")
        for s in fails:
            if "lc" not in s:
                continue
            kind, frac, past, along, amax, rl, ahead, rc = s["lc"]
            P = plates[s["plate"]]
            last = s["scan"]["last"]
            rls = "-"
            if rl:
                gap, j, dpath, (dfoll, a2), dfs = rl
                rls = "%.1f min later, %.0f m off path, along %.0f vs %.0f, %.0f m from %s%s" % (
                    gap / 60, dpath, a2, along, dfs, s["fs"], ", ahead" if ahead else "")
            i = s["i"]
            f.write("%s %s %-10s %-12s %s | %s | fixes %d, gap before the leave-event %.1f min | on %.0f%% past2 %s"
                    " last fix %.1f min, %.0f m from %s, %s, along %.0f of farthest %s | relist: %s | conf %s | night: %s\n" % (
                        s["day"], hm(s["ts"]), s["plate"], LINE_SHORT[s["line"]], s["wdep"][2], kind, last - i + 1,
                        (P["ts"][i] - P["ts"][i - 1]) / 60, 100 * frac,
                        "yes" if past else "no", (P["ts"][last] - s["ts"]) / 60, P["D"][s["fs"]][last], s["fs"],
                        where(P, s["fs"], last), along, "%.0f" % amax if amax is not None else "-", rls, "%.1f min" % ((rc - s["ts"]) / 60) if rc else "-",
                        s["out_night"][0]))


if __name__ == "__main__":
    main()
