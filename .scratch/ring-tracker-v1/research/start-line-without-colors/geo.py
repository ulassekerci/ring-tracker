#!/usr/bin/env python3
"""The static geography behind the ticket: which lines cross which first stop, how far a line group's
60%-of-farthest-stop threshold sits from each first stop, and where the Kırmızı section and Lacivert part.

Uses plain distance-to-path only (see paths.py). Reads data/ only, no logs.

Usage: python3 geo.py > out/geo.txt
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
EVA = os.path.join(os.path.dirname(HERE), "expected-vehicle-accuracy")
sys.path.insert(0, EVA)

from common import (FIRST, FIRST_STOPS, GROUP_FIRST, GROUP_WINDOW, LINE_GROUP, LINE_SHORT, MAXDIST,  # noqa: E402
                    SCHED, STOPS, departures)
from paths import PATHS, SECTIONS, d_stops, stop_to_path  # noqa: E402

SEC_ORDER = ["yellow-red:Sarı", "yellow-red:Kırmızı", "brown", "blue", "purple", "gray-day", "gray-night"]


def sec_label(k):
    s = SECTIONS[k]
    return "%s / %s" % (LINE_SHORT[s["line"]], s["name"]) if ":" in k else LINE_SHORT[s["line"]]


def main():
    print("# geo.py: the static geography of the three first stops")
    print("Source: data/lines.json, data/stops.json, data/geojson/, data/schedule.json.")
    print("Distances are plain point-to-polyline (paths.py), never an along-route projection.")

    print("\n## 1. First stops and the sections that come within 150 m of them")
    print("  %-14s %-42s %s" % ("first stop", "starts there", "sections within 150 m (distance)"))
    for fs in FIRST_STOPS:
        starts = sorted({LINE_SHORT[lid] for lid, f in FIRST.items() if f == fs})
        near = []
        for k in SEC_ORDER:
            if SECTIONS[k]["stops"][0] == fs:
                continue  # its own start
            d = stop_to_path(fs, k)
            if d <= 150:
                near.append("%s %.0f m" % (sec_label(k), d))
        print("  %-14s %-42s %s" % (fs, ", ".join(starts), "; ".join(near) or "none"))

    print("\n  Full matrix, metres from each first stop to each section's path:")
    print("  %-22s %s" % ("section", " ".join("%14s" % f for f in FIRST_STOPS)))
    for k in SEC_ORDER:
        print("  %-22s %s" % (sec_label(k), " ".join("%14.0f" % stop_to_path(f, k) for f in FIRST_STOPS)))

    print("\n## 2. The 60%-of-farthest-stop 'drove' threshold per line group")
    print("  A leave-event only becomes a start once the vehicle gets this far from the first stop.")
    for g in sorted(MAXDIST):
        print("  %-5s first stop %-14s farthest stop %6.0f m  ->  60%% = %6.0f m" % (
            g, GROUP_FIRST[g], MAXDIST[g], 0.6 * MAXDIST[g]))
    print("\n  Distance from doguYurtlar to the Kırmızı section's own stops (a Sarı-Kırmızı bus that")
    print("  passes doguYurtlar mid-trip keeps driving; does it clear Lacivert's 60% threshold?):")
    for s in SECTIONS["yellow-red:Kırmızı"]["stops"]:
        print("    %-14s %6.0f m" % (s, d_stops("doguYurtlar", s)))

    print("\n## 3. Where the Kırmızı section and Lacivert part")
    K = SECTIONS["yellow-red:Kırmızı"]["stops"]
    L = SECTIONS["blue"]["stops"]
    shared = 0
    while shared < min(len(K), len(L)) and K[shared] == L[shared]:
        shared += 1
    print("  Shared stop prefix from doguYurtlar: %d stops -> %s" % (shared, " ".join(K[:shared])))
    print("  Then Kırmızı goes to %s and Lacivert to %s, %.0f m apart." % (
        K[shared], L[shared], d_stops(K[shared], L[shared])))
    print("\n  Each stop's distance to the *other* line's path (how exclusive the stop really is):")
    print("  %-16s %10s %10s" % ("stop", "to Kırmızı", "to Lacivert"))
    for s in K:
        print("  K%-15s %10.0f %10.0f" % (s, stop_to_path(s, "yellow-red:Kırmızı"), stop_to_path(s, "blue")))
    print("  --")
    for s in L[shared:]:
        print("  L%-15s %10.0f %10.0f" % (s, stop_to_path(s, "yellow-red:Kırmızı"), stop_to_path(s, "blue")))

    print("\n## 4. Which line groups run on the same service day (from data/schedule.json)")
    print("  A first stop is only contested when two groups that start there, or a group that crosses it,")
    print("  have departures on the same service day.")
    blocks = [("default", "weekdays", SCHED["default"]["weekdays"]), ("default", "weekends", SCHED["default"]["weekends"])]
    for t in SCHED["temporary"]:
        if t.get("unknown"):
            blocks.append((t["name"], "-", None))
            continue
        for wk in ("weekdays", "weekends"):
            if wk in t:
                blocks.append((t["name"], wk, t[wk]))
    for name, wk, block in blocks:
        if block is None:
            print("  %-22s %-9s unknown timetable: treated like a holiday, no departures" % (name, wk))
            continue
        gs = sorted({LINE_GROUP[lid] for lid in block})
        byfs = {}
        for lid in block:
            byfs.setdefault(FIRST[lid], []).append(LINE_SHORT[lid])
        print("  %-22s %-9s groups %-22s | %s" % (
            name, wk, ",".join(gs), "  ".join("%s: %s" % (f, "+".join(v)) for f, v in sorted(byfs.items()))))

    print("\n## 5. Departure windows per first stop, per timetable block")
    print("  Ticket 05's loader guard rejects a timetable whose windows overlap for lines sharing a first stop.")
    for name, wk, block in blocks:
        if block is None:
            continue
        for fs in FIRST_STOPS:
            ls = [lid for lid in block if FIRST[lid] == fs]
            if len(ls) < 2:
                continue
            spans = []
            for lid in ls:
                lo, hi = GROUP_WINDOW[LINE_GROUP[lid]]
                # Sort by service time, not by the clock string: a 00:30 departure belongs to the end of the
                # service day, not the start, so sorting "00:30" first would invert the span.
                ts = sorted(block[lid], key=lambda t: _svc(t))
                spans.append((LINE_SHORT[lid], ts[0], lo, ts[-1], hi))
            print("  %-22s %-9s %-14s %s" % (name, wk, fs, "; ".join(
                "%s %s%+d .. %s%+d" % (n, a, lo, b, hi) for n, a, lo, b, hi in spans)))

    print("\n## 6. Lacivert's departure windows on a default weekday, and what else is on the road")
    import datetime as dt
    day = dt.date(2026, 3, 2)  # a default Monday
    for e, lid, hhmm in departures(day):
        g = LINE_GROUP[lid]
        lo, hi = GROUP_WINDOW[g]
        if FIRST[lid] == "doguYurtlar":
            print("  Lacivert %s window %s .. %s" % (hhmm, _clock(e + lo * 60), _clock(e + hi * 60)))
    print("  Sarı-Kırmızı's last departure is 17:35; Mor's first is 20:30 from a1Kapisi.")


def _svc(hhmm):
    """Minutes since 06:00, the start of a service day."""
    h, m = int(hhmm[:2]), int(hhmm[3:])
    return (h * 60 + m - 360) % 1440


def _clock(e):
    import datetime as dt
    from zoneinfo import ZoneInfo
    return dt.datetime.fromtimestamp(e, ZoneInfo("Europe/Istanbul")).strftime("%H:%M")


if __name__ == "__main__":
    main()
