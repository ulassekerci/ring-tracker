#!/usr/bin/env python3
"""Every trip and off-route run on the prototype's scenario days, which src/scenarios.js is scripted from, and how
soon the route alone tells a trip's line group on a day without a timetable.

Usage: RING_ROWS=... python3 days.py > out/days.txt   (same rows as colors.py)

Part 1 lists, per scenario day and plate, each listing, and in it each trip (colors.py's trips and groups) and
each run that isn't one: time, first stop, driven group, upstream's color family per section, where it ended.

Part 2 is variant C's rule. With no timetable, every group starting at a first stop is a candidate there. A
leave-event names its trip's group at once when one group starts at that stop; otherwise at the first fix within
80 m of exactly one candidate's route and over 150 m from every other one's (ticket 18's thresholds, applied to
whole routes). Kahverengi's route lies within 131 m of Mor's everywhere, so at A1 Kapısı that names Mor only; a bus
that reaches İnşaat Mühendisliği (within 100 m) first is Kahverengi, since Mor turns off to Ziraat before it.
Measured over every trip colors.py classifies, on all days, as minutes after the leave-event and share of the
trip's length driven by then.
"""
import collections
import datetime as dt
import math
import os

from colors import (FAMILY, FIRST, STOPS, TZ, classify, day_kind, dgroup, in_garage, near, observations, read_rows,
                    service_day, trips, xy)

INSAAT = xy(STOPS["insaat"]["lat"], STOPS["insaat"]["lng"])

DAYS = ["2026-03-19", "2026-03-20", "2026-04-23", "2026-08-30", "2026-09-24"]


def hm(ts):
    return dt.datetime.fromtimestamp(ts, TZ).strftime("%H:%M:%S")


def where(o):
    for s in FIRST:
        if near(o, s):
            return s
    return "garage" if in_garage(o[3], o[4]) else "%.5f,%.5f" % (o[3], o[4])


def decide(s, obs):
    """Seconds after the leave-event, and index, of the fix that names the group; 0 when one group starts at s."""
    cands = sorted(FIRST[s])
    if len(cands) == 1:
        return cands[0], 0, 1
    for k, o in enumerate(obs[1:], 1):
        d = {g: dgroup(g, o[1], o[2]) for g in cands}
        inside = [g for g in cands if d[g] <= 80]
        if len(inside) == 1 and all(d[g] > 150 for g in cands if g != inside[0]):
            return inside[0], o[0] - obs[1][0], k
        if "KAH" in cands and math.hypot(o[1] - INSAAT[0], o[2] - INSAAT[1]) <= 100:
            return "KAH", o[0] - obs[1][0], k
    return None, None, None


def main():
    rows = read_rows(os.environ["RING_ROWS"].split(":"))
    print("# days.py: the scenario days, and how soon the route names a trip's line group")
    print("\n## 1. Scenario days")
    for day in DAYS:
        kind, name = day_kind(dt.date.fromisoformat(day))
        print("\n### %s %s · %s · %s" % (day, dt.date.fromisoformat(day).strftime("%a"), kind, name))
        n = 0
        for plate, rs in sorted(rows.items()):
            for lst in observations(rs):
                if service_day(lst[0][0]).isoformat() != day:
                    continue
                n += 1
                fams = collections.Counter(o[5] for o in lst)
                print("  %s listed %s–%s (%d fixes) from %s to %s" % (
                    plate, hm(lst[0][0]), hm(lst[-1][0]), len(lst), where(lst[0]), where(lst[-1])))
                for s, obs, back in trips(lst):
                    g = classify(s, obs)
                    cols = []
                    for o in obs:
                        c = FAMILY.get(o[5], o[5]) + ("/" + o[5] if o[5] in ("#FFFF57", "#FF0000") else "")
                        if not cols or cols[-1] != c:
                            cols.append(c)
                    print("    %s %s–%s from %-11s %-9s colors %s%s" % (
                        "trip" if g else "run ", hm(obs[0][0]), hm(obs[-1][0]), s, g or "off-route",
                        " → ".join(cols), "" if back else " (ends at %s)" % where(obs[-1])))
        if not n:
            print("  no listing all day")

    print("\n## 2. How soon the route names the group, every classified trip")
    res = collections.defaultdict(list)
    wrong = collections.Counter()
    for plate, rs in rows.items():
        for lst in observations(rs):
            for s, obs, back in trips(lst):
                g = classify(s, obs)
                if not g or not back:
                    continue
                named, secs, k = decide(s, obs)
                key = (s, g)
                if named is None:
                    wrong[(key, "never")] += 1
                elif named != g:
                    wrong[(key, "wrong: " + named)] += 1
                else:
                    res[key].append((secs / 60, k / max(1, len(obs) - 1)))
    print("  %-12s %-5s %6s %22s %22s %s" % ("first stop", "group", "trips", "min after leave p50/p90",
                                            "share of trip p50/p90", "not named right"))
    for (s, g), v in sorted(res.items()):
        mins = sorted(x[0] for x in v)
        share = sorted(x[1] for x in v)
        q = lambda a, p: a[min(len(a) - 1, int(p * len(a)))]
        bad = ", ".join("%s %d" % (w, c) for (k, w), c in wrong.items() if k == (s, g))
        print("  %-12s %-5s %6d %13.1f / %4.1f %15.0f%% / %3.0f%% %s" % (
            s, g, len(v), q(mins, .5), q(mins, .9), 100 * q(share, .5), 100 * q(share, .9), bad or "0"))
    print("  A trip leaving doguYurtlar is always Lacivert here: an open Sarı-Kırmızı or Mor trip passing it is")
    print("  sequencing's business (ticket 18 step 3), and colors.py's trips never start there mid-trip.")


if __name__ == "__main__":
    main()
