"""Cause of each wrong call. Importable: `false_cause(S, r, params)`, `missed_cause(S, r, params)`."""
import bisect
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import WINDOW, service_minute  # noqa: E402
import rule  # noqa: E402


def prev_trip(S, plate, t):
    trips = S["trips_by_plate"].get(plate, [])
    k = bisect.bisect_left(S["trip_ts"].get(plate, []), t) - 1
    return trips[k] if k >= 0 else None


def next_trip(S, plate, t):
    trips = S["trips_by_plate"].get(plate, [])
    k = bisect.bisect_right(S["trip_ts"].get(plate, []), t)
    return trips[k] if k < len(trips) else None


def lost_how(e, params):
    if e.get("unlisted"):
        return "unlisted"
    if e.get("far"):
        return "over %d m from the first stop at +%d min" % (params["far"], params["wait"])
    if e.get("deadline"):
        return "not started by +%d min" % params["deadline"]
    if e["garage"]:
        return "still in the garage at +%d min" % params["wait"]
    return "not started by window close"


def false_cause(S, r, params):
    """Why the vehicle that started D wasn't expected (or lost D before it started). Returns (cause, detail)."""
    D = r["D"]
    s = D["start"]
    V = s["plate"]
    T = D["T"]
    hi = WINDOW[D["line"]][1]
    for e in r["exp"]:
        if e["plate"] == V:
            return ("expected vehicle " + lost_how(e, params) + ", started later",
                    "%s %s, started +%.1f min" % (e["kind"], V, (s["ts"] - T) / 60))
    LV = S["listings"][V][s["lid"]]
    tau = prev_trip(S, V, T)
    lost_note = ""
    if r["exp"]:
        lost_note = "; expected %s lost it" % ",".join("%s %s (%s)" % (e["kind"], e["plate"], lost_how(e, params)) for e in r["exp"])
    if LV["t0"] > T:
        c = "first seen after a coverage gap" if LV["post_gap"] else "vehicle listed after the departure time"
        return (c, "listed +%.1f min, started +%.1f min%s" % ((LV["t0"] - T) / 60, (s["ts"] - T) / 60, lost_note))
    if tau is not None and tau["lid"] == s["lid"]:
        Dt = tau["dep"]
        if Dt["line"] != D["line"]:
            return ("back-to-back from another line (%s -> %s)" % (Dt["line"], D["line"]),
                    "prev %s %s, arrived %s%s" % (Dt["line"], Dt["hhmm"], "+%.1f" % ((tau["arrive"] - T) / 60) if tau["arrive"] else "-", lost_note))
        med = rule.median_duration(S, Dt["line"], D["status"], D["day"], service_minute(Dt["day"], Dt["T"]), params["insample"])
        est = tau["ts"] + med * 60 if med is not None else None
        arr = tau["arrive"]
        det = "prev %s, est back %+.1f min vs window end +%d, actual %s" % (
            Dt["hhmm"], (est - T) / 60 if est else float("nan"), hi, "%+.1f" % ((arr - T) / 60) if arr else "not seen")
        if est is None:
            return ("back-to-back: no median", det + lost_note)
        if est > T + hi * 60:
            return ("back-to-back: return estimate after the window closes", det + lost_note)
        return ("back-to-back: expected for an earlier departure", det + lost_note)
    off = (T - LV["t0"]) / 60
    det = "listed %.1f min before, started +%.1f min%s" % (off, (s["ts"] - T) / 60, lost_note)
    if LV["post_gap"]:
        return ("first seen after a coverage gap", det)
    if params["tol_lo"] <= off <= params["tol_hi"]:
        return ("listing assigned to another departure", det)
    if off < params["tol_lo"]:
        return ("listing offset under %g min (listed late)" % params["tol_lo"], det)
    if off <= 15:
        return ("listing offset over %g min" % params["tol_hi"], det)
    return ("listed over 15 min before, no trip in between", det)


def missed_cause(S, r, params):
    """What the expected vehicle(s) did instead. One cause per departure: the vehicle that held on longest."""
    D = r["D"]
    T = D["T"]
    lo, hi = WINDOW[D["line"]]
    end = T + hi * 60
    e = max(r["exp"], key=lambda e: (e["loss"], e["kind"] == "assigned"))
    p = e["plate"]
    P = S["plates"][p]
    nt = next_trip(S, p, T + lo * 60)
    if e["kind"] == "assigned":
        L = e["listing"]
        where = "assigned bus"
    else:
        L = S["listings"][p][e["tau"]["lid"]]
        where = "returning vehicle"
    tail = ""
    if nt:
        tail = ", next trip %s %s at %+.1f min" % (nt["dep"]["line"], nt["dep"]["hhmm"], (nt["ts"] - T) / 60)
    if e.get("far"):
        return ("%s over %d m from the first stop at +%d min" % (where, params["far"], params["wait"]), "%s%s" % (p, tail))
    if e["garage"]:
        # stayed in the garage
        if nt and nt["lid"] == (L["k"] if e["kind"] == "assigned" else L["k"]) and nt["ts"] - T <= 90 * 60:
            c = "%s in the garage at +%d min, drove a later departure" % (where, params["wait"])
        else:
            c = "%s in the garage at +%d min, drove nothing in that listing" % (where, params["wait"])
        return (c, "%s listed %s%s" % (p, rule_hm(L["t0"]), tail))
    if e["kind"] == "returning":
        tau = e["tau"]
        if not tau["arrive"] or tau["arrive"] > end:
            return ("returning vehicle back after the window closed (estimate too early)",
                    "%s prev %s est %+.1f, arrived %s%s" % (p, tau["dep"]["hhmm"], (e["est"] - T) / 60,
                                                         "%+.1f" % ((tau["arrive"] - T) / 60) if tau["arrive"] else "never", tail))
    if L["t1"] < end:
        return ("%s unlisted before the window closed" % where, "%s unlisted %+.1f min%s" % (p, (L["t1"] - T) / 60, tail))
    if nt and nt["dep"]["line"] != D["line"] and nt["ts"] <= end + 30 * 60:
        return ("%s drove another line" % where, "%s%s" % (p, tail))
    # a start after the window?
    return ("%s stayed listed, didn't start in the window" % where, "%s%s" % (p, tail))


def rule_hm(t):
    from common import hm
    return hm(t)
