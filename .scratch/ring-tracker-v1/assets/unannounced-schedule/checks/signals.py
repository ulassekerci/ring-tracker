#!/usr/bin/env python3
"""Ticket 28: which signal tells, during a service day, that the map is on the wrong timetable?

Usage: ./extract.sh && python3 signals.py > out/signals.txt     (about 4 min the first time, then cached)

Data: ring_history ∪ ring_archive, service days 2026-02-16..2026-09-28 (plus the Semester Break days 02-08..02-15,
which have id holes and are reported apart), through lib.py (ticket 08's import rules and ticket 19's nightly start
rule C/alt, reused from branch research/live-start-declined). No web source.

Day classes (lib.evaluations). Holidays and days with no rows at all (whole-day blind spots) are skipped.
- real:   the `unknown` days (July 2026, September 2026) with rows, against the default schedule.
- sim-SS: Summer School 2026 days with rows, against the default schedule, as if the entry had never been added.
- neg:    every other non-holiday day with rows (all on the default schedule), against it.
- neg-SS: the Summer School days against the Summer School schedule, i.e. negatives too.
- sim-SB / neg-SB: the Semester Break days 02-08..02-15 the same way (id holes; listed, not in the totals).

Signals, each a list of service times at which it counts one, accumulated through the day:
1. ghost:   a departure (not blind) no vehicle started by +3 min, counted at its +3 min point: a ghost bus by the
            live rule. A start is a start of rule C/alt matched to the departure by ticket 01's alignment whose
            leave-event is at or before +3 min. "share" variants divide by the departures past +3 so far.
2. oow-a:   leave-events at a first stop that the start rule refuses at step 1 (no group starts there that day) or
            step 2 (outside every window), counted at the leave-event.
   oow-b:   oow-a without a vehicle that has an open trip under the start rule at that moment.
   oow-c:   oow-b that is trip-shaped: from the stop, the vehicle drives >= 1,000 m along one group's continuation
            path at that stop (plain distance <= 80 m to the path; hops of >= 15 m between consecutive fixes both
            within 80 m; stops at the first fix over 80 m, back within 150 m of the stop or within 200 m after
            being over 200 m out, the garage, the listing's end or 40 min). Any group counts, running or not. Counted
            once per run: a counted run suppresses the same vehicle's later leave-events until it closes under the
            open-trip conditions (back at its stop, garage, listing end, 40 min).
3. lst-a:   listings (not post-gap) opened when no departure is due 0-9 min later, counted at the opening.
   lst-b:   lst-a restricted to listings upstream opened on a minute boundary (first row at hh:mm:00-05). These
            are upstream's timetable-driven openings, 8 min before the departure upstream expects.
   lst-c:   lst-b at a minute ending in 2 or 7 (timetable-shaped: the implied departure open + 8 min is on a
            5-minute mark; see upstream.py section 0). lst-cx: lst-c without the 16:52 open (U 17:00), which upstream
            makes on 60 of 88 default weekdays.
4. late:    starts matched to a departure with the leave-event 6 min or more after the departure time.
   holes:   at each departure of the all-day group (Sarı-Kırmızı weekdays, Gri weekends) past +3 min: the ghost
            buses at +3 of that group lying between its first and latest departure started by +3 so far, and their
            share of that span. A dead tracker leaves undriven departures at the ends of the day or of a vehicle's
            shift; a thinner timetable leaves them between driven ones.
   ratio:   oow-c runs / (oow-c runs + starts) so far, fired at >= x with >= 2 oow-c runs.

For each signal and threshold: the service time it first fires on each real day, how many sim-SS days it fires on
and when, how many negative days it fires on and when, and the worst negative days. Then end-of-day totals.
"""
import bisect
import collections
import datetime as dt

import sys
sys.dont_write_bytecode = True  # keep the checks folder free of __pycache__
import lib  # noqa: E402
from lib import C

TRIP_M = 1000.0
LATE_MIN = 6.0
# unknown days whose service looks like the default (unknown_days.py's measured flag; 09-24 and 09-25 also named by
# the user). Marked '~' in the sweeps, and counted apart, so a signal quiet on them isn't read as a miss.
DEFAULT_LIKE = {"2026-09-15", "2026-09-16", "2026-09-23", "2026-09-24", "2026-09-25"}


def series(S):
    """{(day, class): dict(signal -> sorted service minutes, plus 'due' for the ghost share)} and the context
    per evaluation."""
    cls = lib.day_classes(S)
    LBD = lib.listings_by_day(S)
    per_view = {v: lib.by_day(S, v) for v in ("inforce", "default")}
    out = {}
    ctx = {}
    for day, view, k in lib.evaluations(S):
        E, St, Dp = per_view[view]
        deps = [D for D in Dp.get(day, [])]
        cov = [D for D in deps if not D["blind"]]
        sm = lambda t: lib.smin(day, t)  # noqa: E731
        sig = collections.defaultdict(list)
        # 1. ghost buses at +3
        for D in cov:
            m = sm(D["T"]) + 3
            started = D["start"] is not None and D["start"]["ts"] <= D["T"] + 180
            sig["due"].append((m, 0 if started else 1))
            if not started:
                sig["ghost"].append(m)
            if D["start"] is None:
                sig["never"].append(sm(D["T"]))
        sig["due"].sort()
        # 4b. holes: undriven departures of the all-day group (Sarı-Kırmızı on weekdays, Gri on weekends) inside the
        # span between its first and latest driven departure so far, at each of its departures' +3 min point
        grp = "GRAY" if cls[day]["weekend"] else "SK"
        seq = [(sm(D["T"]) + 3, D["start"] is not None and D["start"]["ts"] <= D["T"] + 180)
               for D in sorted(cov, key=lambda D: D["T"]) if D["group"] == grp]
        for i, (m, ok) in enumerate(seq):
            idx = [j for j in range(i + 1) if seq[j][1]]
            if len(idx) >= 2:
                span = seq[idx[0]:idx[-1] + 1]
                sig["holes"].append((m, sum(1 for _, o in span if not o), len(span)))
        # 2. out-of-window leave-events
        evs = sorted(E.get(day, []), key=lambda e: e["ts"])
        run_until = {}
        for e in evs:
            if e["step"] not in (1, 2):
                continue
            sig["oow-a"].append(sm(e["ts"]))
            if e["open_now"]:
                continue
            sig["oow-b"].append(sm(e["ts"]))
            g, metres, per, end, far = e["shape"]
            if metres < TRIP_M:
                continue
            P = S["plates"][e["plate"]]
            if e["ts"] <= run_until.get(e["plate"], -1):
                continue
            run_until[e["plate"]] = P["ts"][end]
            sig["oow-c"].append(sm(e["ts"]))
            sig["oow-c-ev"].append(e)
        # starts on this day, for the ratio and the late-start signal
        for s in St.get(day, []):
            sig["start"].append(sm(s["ts"]))
            if s.get("dep") is not None:
                off = (s["ts"] - s["dep"]["T"]) / 60
                if off >= LATE_MIN:
                    sig["late"].append(sm(s["ts"]))
        # 3. listings that assign nothing
        dd = []
        for d2 in (day - dt.timedelta(days=1), day, day + dt.timedelta(days=1)):
            dd += [e for e, lid, hhmm in lib.departures_in_view(d2, view)]
        dd.sort()
        for L in LBD.get(day, []):
            if L["post_gap"]:
                continue
            j = bisect.bisect_left(dd, L["t0"])
            assigned = j < len(dd) and dd[j] - L["t0"] <= 540
            if assigned:
                continue
            sig["lst-a"].append(sm(L["t0"]))
            loc = C.local(L["t0"])
            if loc.second <= 5:
                sig["lst-b"].append(sm(L["t0"]))
                sig["lst-b-ev"].append(L)
                if loc.minute % 5 == 2:
                    sig["lst-c"].append(sm(L["t0"]))
                    if loc.strftime("%H:%M") != "16:52":
                        sig["lst-cx"].append(sm(L["t0"]))
        for key in list(sig):
            if not key.endswith("-ev") and key not in ("due", "holes"):
                sig[key].sort()
        out[(day, k)] = sig
        ctx[(day, k)] = {"weekend": cls[day]["weekend"], "deps": len(cov), "blind": len(deps) - len(cov),
                         "rows": cls[day]["rows"], "label": cls[day]["label"]}
    return out, ctx


def first_count(ms, k):
    return ms[k - 1] if len(ms) >= k else None


def first_rolling(ms, k, w=60):
    for i in range(k - 1, len(ms)):
        if ms[i] - ms[i - k + 1] <= w:
            return ms[i]
    return None


def first_share(due, x, nmin):
    n = g = 0
    for m, v in due:
        n += 1
        g += v
        if n >= nmin and g / n >= x:
            return m
    return None


def first_holes(hs, k, x=0.0):
    for m, h, n in hs:
        if h >= k and h / n >= x:
            return m
    return None


def first_any(*ms):
    ms = [m for m in ms if m is not None]
    return min(ms) if ms else None


def first_ratio(oc, st, x, kmin=2):
    evs = sorted([(m, 1) for m in oc] + [(m, 0) for m in st])
    a = b = 0
    for m, v in evs:
        a += v
        b += 1 - v
        if a >= kmin and a / (a + b) >= x:
            return m
    return None


def fmt(m):
    return lib.fmt_smin(m) if m is not None else "  -  "


CLASS_ORDER = ["real", "sim-SS", "neg", "neg-SS"]


def sweep(sigs, ctx, name, fire, note):
    """fire(sig) -> service minute of first firing or None."""
    print("\n### %s" % name)
    if note:
        print("  %s" % note)
    real = sorted((d, fire(s)) for (d, k), s in sigs.items() if k == "real")
    print("  real days, first fired: " + "  ".join("%s%s %s" % (d.strftime("%m-%d%a")[:7], "~" if str(d) in DEFAULT_LIKE
                                                                  else "", fmt(m)) for d, m in real))
    other = [(d, m) for d, m in real if str(d) not in DEFAULT_LIKE]
    print("  real fired: %d of %d; of the %d not default-like: %d" % (
        sum(1 for _, m in real if m is not None), len(real), len(other), sum(1 for _, m in other if m is not None)))
    for k in ("sim-SS", "neg", "neg-SS", "sim-SB", "neg-SB"):
        for wk in (False, True):
            xs = [(d, fire(s)) for (d, kk), s in sigs.items() if kk == k and ctx[(d, kk)]["weekend"] == wk]
            if not xs:
                continue
            f = sorted((m, d) for d, m in xs if m is not None)
            lab = "%-6s %s" % (k, "wkend" if wk else "wkday")
            if f:
                med = f[len(f) // 2][0]
                print("  %s fired %3d of %3d  earliest %s (%s)  median %s  latest %s" % (
                    lab, len(f), len(xs), fmt(f[0][0]), f[0][1].strftime("%m-%d"), fmt(med), fmt(f[-1][0])))
            else:
                print("  %s fired %3d of %3d" % (lab, 0, len(xs)))
    neg = sorted((m, d, k) for (d, k), s in sigs.items() if k in ("neg", "neg-SS")
                 for m in [fire(s)] if m is not None)
    if neg:
        print("  negative days fired (earliest first): " + ", ".join(
            "%s%s %s" % (d.strftime("%m-%d"), "*" if k == "neg-SS" else "", fmt(m)) for m, d, k in neg[:25])
              + (" ... +%d" % (len(neg) - 25) if len(neg) > 25 else ""))


def eod_table(sigs, ctx, keys):
    print("\n## End-of-day totals per day class (min / p50 / p90 / max over days)")
    print("  %-14s %-6s %4s  %s" % ("class", "days", "n", "  ".join("%-22s" % k for k in keys)))
    for k in ("real", "sim-SS", "neg", "neg-SS", "sim-SB", "neg-SB"):
        for wk in (False, True):
            xs = [(d, s) for (d, kk), s in sigs.items() if kk == k and ctx[(d, kk)]["weekend"] == wk]
            if not xs:
                continue
            cells = []
            for key in keys:
                vals = sorted(tot(s, key, ctx[(d, k)]) for d, s in xs)
                n = len(vals)
                q = lambda p: vals[min(n - 1, int(p * n))]  # noqa: E731
                if key.endswith("%"):
                    cells.append("%3.0f/%3.0f/%3.0f/%3.0f" % (vals[0], q(0.5), q(0.9), vals[-1]))
                else:
                    cells.append("%3d/%3d/%3d/%3d" % (vals[0], q(0.5), q(0.9), vals[-1]))
            print("  %-14s %-6s %4d  %s" % (k, "wkend" if wk else "wkday", len(xs), "  ".join("%-22s" % c for c in cells)))


def tot(s, key, cx):
    if key == "ghost%":
        return 100.0 * len(s["ghost"]) / cx["deps"] if cx["deps"] else 0.0
    if key == "ratio%":
        a, b = len(s["oow-c"]), len(s["start"])
        return 100.0 * a / (a + b) if a + b else 0.0
    if key == "deps":
        return cx["deps"]
    return len(s[key])


def per_day_table(sigs, ctx, klass):
    print("\n## Per day, %s: end-of-day counts" % klass)
    print("  %-10s %-3s %5s %4s %5s %6s %6s %5s %5s %5s %5s %5s %5s %5s %6s" % (
        "day", "", "rows", "deps", "blind", "ghost", "ghost%", "oowa", "oowb", "oowc", "lsta", "lstb", "lstcx", "late",
        "starts"))
    for (d, k), s in sorted(sigs.items()):
        if k != klass:
            continue
        cx = ctx[(d, k)]
        print("  %-10s %-3s %5d %4d %5d %6d %5.0f%% %5d %5d %5d %5d %5d %5d %5d %6d%s" % (
            d, d.strftime("%a"), cx["rows"], cx["deps"], cx["blind"], len(s["ghost"]), tot(s, "ghost%", cx),
            len(s["oow-a"]), len(s["oow-b"]), len(s["oow-c"]), len(s["lst-a"]), len(s["lst-b"]), len(s["lst-cx"]),
            len(s["late"]), len(s["start"]), "  looks like default service" if str(d) in DEFAULT_LIKE else ""))


def worst(sigs, ctx, S, key, n=12):
    print("\n## Worst negative days by end-of-day %s" % key)
    xs = sorted(((tot(s, key, ctx[(d, k)]), d, k) for (d, k), s in sigs.items() if k in ("neg", "neg-SS")),
                reverse=True)[:n]
    for v, d, k in xs:
        s, cx = sigs[(d, k)], ctx[(d, k)]
        plates = len({e["plate"] for e in s.get("oow-c-ev", [])})
        extra = ""
        if key in ("oow-c", "ratio%"):
            extra = "; runs: " + ", ".join("%s %s %s->%s %.1f km" % (
                lib.hm(e["ts"]), e["plate"][-4:], e["fs"], lib.best_label(e["shape"][2]), e["shape"][1] / 1000)
                for e in s["oow-c-ev"][:8])
        if key.startswith("lst"):
            extra = "; opens: " + " ".join(fmt(m) for m in s[key.rstrip("%")][:14])
        print("  %s%s %s %-3s %s=%s  deps %d, ghost %d (%.0f%%), starts %d, rows %d%s" % (
            d, "*" if k == "neg-SS" else " ", cx["label"][:14], d.strftime("%a"), key,
            ("%.0f" % v) if isinstance(v, float) else v, cx["deps"], len(s["ghost"]), tot(s, "ghost%", cx),
            len(s["start"]), cx["rows"], extra))


def main():
    S = lib.load()
    sigs, ctx = series(S)
    cls = lib.day_classes(S)
    print("# signals.py: ticket 28, signals that the map is on the wrong timetable")
    print("Service days %s..%s (+ Semester Break 02-08..02-15, id holes). * = a Summer School day against its own"
          " schedule (neg-SS)." % (lib.FIRST_DAY, lib.LAST_DAY))
    cnt = collections.Counter((v["kind"], v["weekend"]) for d, v in cls.items())
    print("\n## Day classes (days)")
    for (k, wk), n in sorted(cnt.items()):
        print("  %-28s %-6s %3d" % (k, "wkend" if wk else "wkday", n))
    for k in ("skip: holiday", "skip: no rows (blind spot)"):
        print("  %s: %s" % (k, " ".join(d.strftime("%m-%d") for d, v in sorted(cls.items()) if v["kind"] == k)))

    eod_table(sigs, ctx, ["deps", "ghost", "ghost%", "oow-a", "oow-b", "oow-c", "lst-a", "lst-b", "lst-c", "lst-cx",
                          "late", "start", "ratio%"])
    for k in ("real", "sim-SB"):
        per_day_table(sigs, ctx, k)

    print("\n## 1. Undriven departures (ghost buses at +3 min)")
    for k in (3, 5, 8, 10, 12, 15, 20):
        sweep(sigs, ctx, "ghost count >= %d so far" % k, lambda s, k=k: first_count(s["ghost"], k), "")
    for k in (3, 4, 5, 6):
        sweep(sigs, ctx, "ghost >= %d in the last 60 min" % k, lambda s, k=k: first_rolling(s["ghost"], k), "")
    for x, nmin in ((0.5, 6), (0.6, 6), (0.7, 6), (0.8, 6), (0.6, 10), (0.7, 10)):
        sweep(sigs, ctx, "ghost share >= %.0f%% with >= %d departures past +3" % (100 * x, nmin),
              lambda s, x=x, nmin=nmin: first_share(s["due"], x, nmin), "")

    print("\n## 2. Out-of-window leave-events")
    for key in ("oow-a", "oow-b", "oow-c"):
        for k in (1, 2, 3, 4, 5, 8):
            sweep(sigs, ctx, "%s count >= %d so far" % (key, k), lambda s, k=k, key=key: first_count(s[key], k), "")
    for k in (2, 3):
        sweep(sigs, ctx, "oow-c >= %d in the last 60 min" % k, lambda s, k=k: first_rolling(s["oow-c"], k), "")

    print("\n## 3. Listings that assign nothing")
    for key in ("lst-a", "lst-b"):
        for k in (1, 2, 3, 4, 5, 8):
            sweep(sigs, ctx, "%s count >= %d so far" % (key, k), lambda s, k=k, key=key: first_count(s[key], k), "")
    for k in (2, 3):
        sweep(sigs, ctx, "lst-b >= %d in the last 60 min" % k, lambda s, k=k: first_rolling(s["lst-b"], k), "")
    for key in ("lst-c", "lst-cx"):
        for k in (1, 2, 3, 4):
            sweep(sigs, ctx, "%s count >= %d so far" % (key, k), lambda s, k=k, key=key: first_count(s[key], k), "")

    print("\n## 4. Other signals")
    for k in (1, 2, 3, 4, 6):
        sweep(sigs, ctx, "late starts (>= %d min after the departure) count >= %d" % (LATE_MIN, k),
              lambda s, k=k: first_count(s["late"], k), "")
    for x in (0.25, 0.4, 0.5):
        sweep(sigs, ctx, "ratio oow-c / (oow-c + starts) >= %.0f%%, >= 2 oow-c runs" % (100 * x),
              lambda s, x=x: first_ratio(s["oow-c"], s["start"], x), "")
    for k, x in ((4, 0.0), (6, 0.0), (8, 0.0), (4, 0.5), (4, 0.6), (6, 0.6)):
        sweep(sigs, ctx, "holes >= %d with holes >= %.0f%% of the driven span (all-day group)" % (k, 100 * x),
              lambda s, k=k, x=x: first_holes(s["holes"], k, x), "")
    sweep(sigs, ctx, "holes >= 4 at >= 60% OR oow-c >= 3 OR lst-cx >= 2 (any)", lambda s: first_any(
        first_holes(s["holes"], 4, 0.6), first_count(s["oow-c"], 3), first_count(s["lst-cx"], 2)), "")
    sweep(sigs, ctx, "oow-c >= 2 OR lst-b >= 2 (either)", lambda s: min(
        [m for m in (first_count(s["oow-c"], 2), first_count(s["lst-b"], 2)) if m is not None], default=None), "")
    sweep(sigs, ctx, "oow-c >= 1 AND lst-b >= 1 (both)", lambda s: (
        max(first_count(s["oow-c"], 1), first_count(s["lst-b"], 1))
        if first_count(s["oow-c"], 1) is not None and first_count(s["lst-b"], 1) is not None else None), "")

    for key in ("ghost", "ghost%", "oow-a", "oow-b", "oow-c", "lst-a", "lst-b", "lst-cx", "late"):
        worst(sigs, ctx, S, key)


if __name__ == "__main__":
    main()
