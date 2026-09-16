#!/usr/bin/env python3
"""Step 1: from extract/rows.csv, derive per plate: rows, listings, coverage outages, trip starts matched to
departures, arrivals. Saves extract/state.pkl for replay.py and prints sanity checks.

Usage: python3 build.py > out/build.txt

Definitions (all rows of a plate across ring_history and ring_archive, sorted by poll time):
- Listing: a plate's rows split where it has no row for over 330 s (as assets/logger-storage/presence.py).
  A split whose gap overlaps a coverage outage is not a split (the plate stays listed through the outage).
  A listing whose first row comes within 330 s after an outage ends, and that isn't such a continuation,
  is marked post_gap (first seen after the gap).
- Coverage outage: (a) a hole of 60-1800 s with no row from any plate while at least 2 plates have rows in the
  60 s before and the 60 s after it; (b) a whole service day with a timetable and no rows at all.
- Start (ticket 01's rule, on a plate's rows instead of a legacy trip_id): the first row over 150 m from a line's
  first stop right after a row within 150 m, in the same listing; or (the 350 m allowance) a listing's first row
  when it is 150-350 m from the first stop. It counts once the vehicle gets 60% of the line group's farthest-stop
  distance away within 25 min without first coming back within 150 m. `confirm` is the row where it does.
- Line group of a start: the running group whose first stop it is. A start whose color family is a group running
  that day with another first stop is a mid-route pass and is dropped. Between two running groups at one first stop
  (Kahverengi and Mor at a1Kapisi) the group whose departure window contains the start wins, then the color.
- Arrival: first row within 200 m of the first stop after confirm (ticket 05), unless a garage row or the listing's
  end comes first (lost).
- Matching: per service day and line group, order-preserving one-to-one alignment of starts with departures inside
  the windows [-3,+10] SK/KAH, [-3,+15] LAC/MOR, [-3,+20] gray, maximising pairs then minimising |offset| (ticket 01).
"""
import bisect
import collections
import csv
import datetime as dt
import os
import pickle
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (EXTRACT, FAMILY, FIRST, FIRST_STOPS, GROUP_FIRST, GROUP_WINDOW, LINE_GROUP, MAXDIST, PERIODS,  # noqa: E402
                    daterange, departures, hm, in_garage, local, pct, service_day, status, stop_dist, timetable)

GAP = 330
NEAR = 150
ALLOW = 350
ARRIVE = 200
DROVE = 0.6
CONFIRM_WITHIN = 25 * 60


def load_rows():
    raw = collections.defaultdict(list)
    bad = 0
    with open(os.path.join(EXTRACT, "rows.csv")) as f:
        for r in csv.DictReader(f):
            try:
                lat, lng = float(r["lat"]), float(r["lng"])
            except ValueError:
                bad += 1
                continue
            raw[r["plate"]].append((int(r["ts"]), int(r["id"]), lat, lng, FAMILY.get(r["color"], "?"), r["src"]))
    plates = {}
    for p, rs in raw.items():
        rs.sort()
        plates[p] = {
            "ts": [x[0] for x in rs], "lat": [x[2] for x in rs], "lng": [x[3] for x in rs],
            "fam": [x[4] for x in rs], "src": [x[5] for x in rs],
            "gar": [in_garage(x[2], x[3]) for x in rs],
        }
    return plates, bad


def find_outages(plates):
    allr = sorted((t, p) for p, P in plates.items() for t in P["ts"])
    ts = [x[0] for x in allr]
    holes = set()
    for p, P in plates.items():
        T = P["ts"]
        for a, b in zip(T, T[1:]):
            if 60 < b - a <= 1800:
                i, j = bisect.bisect_right(ts, a), bisect.bisect_left(ts, b)
                if j > i:
                    continue
                before = {q for _, q in allr[bisect.bisect_left(ts, a - 60):i]}
                after = {q for _, q in allr[j:bisect.bisect_right(ts, b + 60)]}
                if len(before & after) >= 2:
                    holes.add((a, b))
    out = sorted(holes)
    days_with_rows = collections.Counter(service_day(t) for t in ts)
    return out, days_with_rows


def build_listings(plates, outages):
    ends = [o[1] for o in outages]
    listings = []
    for p, P in plates.items():
        T = P["ts"]
        lid = [0] * len(T)
        cur = {"plate": p, "i0": 0}
        k = 0
        for i in range(1, len(T)):
            a, b = T[i - 1], T[i]
            if b - a > GAP:
                through = any(o[0] < b and o[1] > a and b - o[1] <= GAP for o in outages)
                if not through:
                    cur["i1"] = i - 1
                    listings.append(cur)
                    cur = {"plate": p, "i0": i}
                    k += 1
            lid[i] = k
        cur["i1"] = len(T) - 1
        listings.append(cur)
        P["lid"] = lid
    for L in listings:
        P = plates[L["plate"]]
        L["t0"], L["t1"] = P["ts"][L["i0"]], P["ts"][L["i1"]]
        j = bisect.bisect_right(ends, L["t0"]) - 1
        L["post_gap"] = j >= 0 and 0 <= L["t0"] - ends[j] <= GAP
        fams = collections.Counter(P["fam"][i] for i in range(L["i0"], L["i1"] + 1) if P["ts"][i] - L["t0"] <= 300)
        L["fam"] = fams.most_common(1)[0][0]
        L["garage0"] = P["gar"][L["i0"]]
    by_plate = collections.defaultdict(list)
    for L in listings:
        by_plate[L["plate"]].append(L)
    for p in by_plate:
        by_plate[p].sort(key=lambda L: L["t0"])
        for k, L in enumerate(by_plate[p]):
            L["k"] = k
    return by_plate


def window_contains(day, group, t):
    lo, hi = GROUP_WINDOW[group]
    return any(LINE_GROUP[lid] == group and e + lo * 60 <= t <= e + hi * 60 for e, lid, _ in departures(day))


def detect_starts(plates):
    starts = []
    dropped = collections.Counter()
    for p, P in plates.items():
        T, LAT, LNG, FAM, GAR, LID = P["ts"], P["lat"], P["lng"], P["fam"], P["gar"], P["lid"]
        n = len(T)
        for fs in FIRST_STOPS:
            d = [stop_dist(fs, LAT[i], LNG[i]) for i in range(n)]
            i = 1 if n else 0
            i = 0
            while i < n:
                allow = False
                if d[i] > NEAR and i > 0 and LID[i - 1] == LID[i] and d[i - 1] <= NEAR:
                    pass
                elif d[i] > NEAR and d[i] <= ALLOW and (i == 0 or LID[i - 1] != LID[i]):
                    allow = True
                else:
                    i += 1
                    continue
                day = service_day(T[i])
                deps = departures(day)
                running = {LINE_GROUP[lid] for _, lid, _ in deps}
                # color family over the next 10 min of the listing
                fams = collections.Counter(FAM[j] for j in range(i, n) if LID[j] == LID[i] and T[j] - T[i] <= 600)
                fam = fams.most_common(1)[0][0]
                cands = [g for g in running if GROUP_FIRST[g] == fs]
                group = None
                if fam in running and GROUP_FIRST[fam] != fs:
                    group = None
                elif cands:
                    inwin = [g for g in cands if window_contains(day, g, T[i])]
                    if fam in inwin:
                        group = fam
                    elif len(inwin) == 1:
                        group = inwin[0]
                    elif fam in cands:
                        group = fam
                    elif len(cands) == 1:
                        group = cands[0]
                if group is None:
                    i += 1
                    continue
                thr = DROVE * MAXDIST[group]
                conf = arr = None
                lost = None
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
                    dropped["no drive"] += 1
                    i += 1
                    continue
                if arr is None and lost is None:
                    lost = "unlisted"
                starts.append({
                    "plate": p, "i": i, "ts": T[i], "fs": fs, "group": group, "fam": fam, "allow": allow,
                    "day": day, "confirm": T[conf], "arrive": T[arr] if arr is not None else None, "lost": lost,
                    "lid": LID[i],
                })
                i = arr if arr is not None else max(j, i + 1)
    starts.sort(key=lambda s: s["ts"])
    return starts, dropped


def align(ts, ds, lo, hi):
    n, m = len(ts), len(ds)
    best = [[(0, 0.0, None)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cands = [(best[i - 1][j][0], best[i - 1][j][1], "skip_t"), (best[i][j - 1][0], best[i][j - 1][1], "skip_d")]
            off = (ts[i - 1] - ds[j - 1]) / 60
            if lo <= off <= hi:
                cands.append((best[i - 1][j - 1][0] + 1, best[i - 1][j - 1][1] + abs(off), "match"))
            best[i][j] = max(cands, key=lambda x: (x[0], -x[1]))
    out, i, j = {}, n, m
    while i > 0 and j > 0:
        mv = best[i][j][2]
        if mv == "match":
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif mv == "skip_t":
            i -= 1
        else:
            j -= 1
    return out


def match(starts, first_day, last_day, zero_days):
    by = collections.defaultdict(list)
    for s in starts:
        by[(s["day"], s["group"])].append(s)
        s["dep"] = None
    deps = []
    for day in daterange(first_day, last_day):
        label, block = timetable(day)
        if block is None:
            continue
        dd = departures(day)
        for g in sorted({LINE_GROUP[lid] for _, lid, _ in dd}):
            ds = [(e, lid, hhmm) for e, lid, hhmm in dd if LINE_GROUP[lid] == g]
            ss = sorted(by.get((day, g), []), key=lambda s: s["ts"])
            m = align([s["ts"] for s in ss], [e for e, _, _ in ds], *GROUP_WINDOW[g])
            rows = []
            for e, lid, hhmm in ds:
                rows.append({"day": day, "T": e, "line": lid, "hhmm": hhmm, "group": g, "fs": FIRST[lid],
                             "status": status(day), "label": label, "start": None, "zero_day": day in zero_days})
            for si, dj in m.items():
                rows[dj]["start"] = ss[si]
                ss[si]["dep"] = rows[dj]
            deps.extend(rows)
    deps.sort(key=lambda D: D["T"])
    return deps


GAP_BUCKETS = [(0, 0), (1, 31), (32, 60), (61, 270), (271, 299), (300, 309), (310, 330), (331, 360), (361, 600),
               (601, 1800), (1801, None)]


def print_row_gaps(plates):
    """Why listings split at GAP: gaps between a plate's consecutive rows, by month (local time of the later row)."""
    by_month = collections.defaultdict(collections.Counter)
    for P in plates.values():
        T = P["ts"]
        for a, b in zip(T, T[1:]):
            g = b - a
            k = next(k for k, (lo, hi) in enumerate(GAP_BUCKETS) if lo <= g and (hi is None or g <= hi))
            by_month[local(b).strftime("%Y-%m")][k] += 1
    labels = ["%d" % lo if lo == hi else "%d+" % lo if hi is None else "%d-%d" % (lo, hi) for lo, hi in GAP_BUCKETS]
    print("\n## Row gaps: seconds between a vehicle's consecutive rows, by month (listings split above %d s)" % GAP)
    print("  %-7s %s" % ("month", " ".join("%8s" % s for s in labels)))
    for m in sorted(by_month):
        print("  %-7s %s" % (m, " ".join("%8d" % by_month[m][k] for k in range(len(GAP_BUCKETS)))))


def main():
    plates, bad = load_rows()
    outages, days_with_rows = find_outages(plates)
    first_day = dt.date(2025, 9, 25)
    last_day = dt.date(2026, 9, 13)
    zero_days = {d for d in daterange(first_day, last_day) if timetable(d)[1] and days_with_rows[d] == 0}
    listings = build_listings(plates, outages)
    starts, dropped = detect_starts(plates)
    deps = match(starts, first_day, last_day, zero_days)
    with open(os.path.join(EXTRACT, "state.pkl"), "wb") as f:
        pickle.dump({"plates": plates, "outages": outages, "zero_days": zero_days, "listings": listings,
                     "starts": starts, "deps": deps}, f, protocol=pickle.HIGHEST_PROTOCOL)

    print("# build.py sanity checks")
    print("rows with unparseable lat/lng skipped: %d" % bad)
    print("\n## Coverage outages (a) inside the replay periods: hole with no row from any plate, >= 2 plates on both sides")
    for a, b in outages:
        d = service_day(a)
        if any(lo <= d <= hi for lo, hi in PERIODS.values()):
            print("  %s %s -> %s  %4d s" % (d, hm(a), hm(b), b - a))
    for name, (lo, hi) in PERIODS.items():
        z = sorted(d for d in zero_days if lo <= d <= hi)
        print("## (b) %s: service days with a timetable and no rows at all: %d  %s" % (name, len(z), " ".join(d.strftime("%m-%d") for d in z)))

    print("\n## Listings per period (presence.py found 1520 in spring, 534 in Summer School)")
    for name, (lo, hi) in PERIODS.items():
        ls = [L for p in listings for L in listings[p] if lo <= service_day(L["t0"]) <= hi]
        print("  %s: %d listings, %d post-gap" % (name, len(ls), sum(L["post_gap"] for L in ls)))

    print_row_gaps(plates)

    print("\n## Starts")
    print("  dropped leave events that never drove: %d" % dropped["no drive"])
    for name, (lo, hi) in PERIODS.items():
        ss = [s for s in starts if lo <= s["day"] <= hi and timetable(s["day"])[1]]
        mt = [s for s in ss if s["dep"]]
        print("  %s: starts %d, matched %d, allowance-only %d (matched %d), arrived %d, lost garage %d / unlisted %d" % (
            name, len(ss), len(mt), sum(s["allow"] for s in ss), sum(1 for s in mt if s["allow"]),
            sum(1 for s in mt if s["arrive"]), sum(1 for s in mt if s["lost"] == "garage"), sum(1 for s in mt if s["lost"] == "unlisted")))
        un = [s for s in ss if not s["dep"]]
        for s in un[:40]:
            print("    unmatched %s %s %-10s %s fam %s allow %s" % (s["day"], hm(s["ts"]), s["plate"], s["group"], s["fam"], s["allow"]))
        if len(un) > 40:
            print("    ... %d more" % (len(un) - 40))
        al = [s for s in mt if s["allow"]]
        for s in al:
            print("    allowance-only matched: %s %s %-10s %s -> %s %s" % (s["day"], hm(s["ts"]), s["plate"], s["group"], s["dep"]["line"], s["dep"]["hhmm"]))

    print("\n## Departures per period (ticket 02: spring 24.6%% untracked, temporary schedule 27.6%%)")
    for name, (lo, hi) in PERIODS.items():
        ds = [D for D in deps if lo <= D["day"] <= hi]
        tr = sum(1 for D in ds if D["start"])
        zd = sum(1 for D in ds if D["zero_day"])
        print("  %s: departures %d, started %d (%.1f%% untracked), on zero-row days %d" % (name, len(ds), tr, 100 * (1 - tr / len(ds)), zd))
        by = collections.defaultdict(lambda: [0, 0])
        for D in ds:
            by[D["line"]][0] += 1
            by[D["line"]][1] += bool(D["start"])
        for lid, (n, t) in sorted(by.items()):
            print("    %-10s %4d departures, %4d started, %.1f%% untracked" % (lid, n, t, 100 * (1 - t / n)))

    print("\n## Fresh-listing offsets (minutes from listed_at to the departure its vehicle then started, first trip of the listing)")
    for name, (lo, hi) in PERIODS.items():
        c = collections.Counter()
        kinds = collections.Counter()
        seen = set()
        for s in starts:
            if not s["dep"] or not (lo <= s["day"] <= hi):
                continue
            key = (s["plate"], s["lid"])
            L = listings[s["plate"]][s["lid"]]
            if key in seen:
                kinds["same listing as the vehicle's previous trip"] += 1
                continue
            seen.add(key)
            off = (s["dep"]["T"] - L["t0"]) / 60
            if 0 <= off <= 15:
                kinds["listed 0-15 min before the departure"] += 1
                c[round(off)] += 1
            elif off < 0:
                kinds["listed after the departure time"] += 1
            else:
                kinds["listed > 15 min before, no earlier trip in the listing"] += 1
        print("  %s: %s" % (name, dict(kinds)))
        print("    rounded offset histogram: %s" % dict(sorted(c.items())))


if __name__ == "__main__":
    main()
