#!/usr/bin/env python3
"""Step 1: tracked trips matched to departures, over the logged year, with the settled start rules.

Usage (after ./extract.sh):  python3 trips.py > out/trips.txt
Writes extract/trips.pkl.

Starts come from ticket 18's rule C (schedule window, then per-vehicle sequencing, then trajectory geometry, no
upstream color) under ticket 13's strict 150 m rule, matched to departures with ticket 01's order-preserving
alignment. That code is not copied here: it is taken with `git archive` from branch
research/start-line-without-colors (commit b70f02e), which also holds research/expected-vehicle-accuracy's
`common.py` and `build.py`, and run on this folder's extract/rows.csv, the union of ring_history, ring_archive and
the 2026-01-18 backup. `data/` is this checkout's.

On top of that, per tracked departure:
- The trip's rows: from the last row within 150 m of the first stop before the leave-event, to its arrival.
- Arrival (ticket 05): the first row back within 200 m of the first stop after the confirm point. The trip is lost
  instead if the vehicle starts a garage stay first (ticket 14: from the first row of a stay of at least 2 min
  inside the garage polygon) or its listing ends.

Blind departures (only used to leave them out of ghost-bus counts): a service day with no rows, the deleted-row
and downtime ranges 2025-09-25..26 and 2026-01-18..02-16 (map Notes), or a no-row hole of any plate
(build.py's coverage outage) overlapping the departure's matching window.
"""
import collections
import datetime as dt
import io
import os
import pickle
import subprocess
import sys
import tarfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
EXTRACT = os.path.join(HERE, "extract")
BRANCH = "b70f02e"   # research/start-line-without-colors
CODE = os.path.join(EXTRACT, "code")
SUB = ".scratch/ring-tracker-v1/research"


def fetch_code():
    if not os.path.exists(os.path.join(CODE, SUB, "start-line-without-colors", "starts.py")):
        blob = subprocess.run(["git", "archive", BRANCH, SUB + "/start-line-without-colors",
                               SUB + "/expected-vehicle-accuracy"], cwd=REPO, check=True, capture_output=True).stdout
        with tarfile.open(fileobj=io.BytesIO(blob)) as tf:
            tf.extractall(CODE, filter="data")
    link = os.path.join(CODE, "data")
    if not os.path.islink(link):
        os.symlink(os.path.join(REPO, "data"), link)


fetch_code()
os.environ["RING_EXTRACT_DIR"] = EXTRACT
sys.path.insert(0, os.path.join(CODE, SUB, "start-line-without-colors"))
sys.path.insert(0, os.path.join(CODE, SUB, "expected-vehicle-accuracy"))
import build as EVABUILD  # noqa: E402
import starts as SL  # noqa: E402
from common import FIRST, GROUP_WINDOW, LINE_GROUP, LINE_SHORT, WINDOW, daterange, departures, hm, stop_dist, \
    status, timetable  # noqa: E402

FIRST_DAY, LAST_DAY = dt.date(2025, 9, 25), dt.date(2026, 9, 13)
BLIND_RANGES = [(dt.date(2025, 9, 25), dt.date(2025, 9, 26)), (dt.date(2026, 1, 18), dt.date(2026, 2, 16))]
NEAR, ARRIVE, GARAGE_STAY = 150, 200, 120


def garage_stays(P):
    """Per row: True from the first row of a stay of >= 2 min inside the garage polygon (same listing)."""
    T, G, L = P["ts"], P["gar"], P["lid"]
    n = len(T)
    out = [False] * n
    i = 0
    while i < n:
        if not G[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and G[j + 1] and L[j + 1] == L[i]:
            j += 1
        end = T[j + 1] if j + 1 < n and L[j + 1] == L[i] else T[j]
        if end - T[i] >= GARAGE_STAY:
            for k in range(i, j + 1):
                out[k] = True
        i = j + 1
    return out


def main():
    plates, bad = EVABUILD.load_rows()
    outages, days_with_rows = EVABUILD.find_outages(plates)
    zero_days = {d for d in daterange(FIRST_DAY, LAST_DAY) if timetable(d)[1] and days_with_rows[d] == 0}
    EVABUILD.build_listings(plates, outages)
    events = SL.collect_events(plates)
    starts = SL.decide(plates, events, "C")
    deps = EVABUILD.match(starts, FIRST_DAY, LAST_DAY, zero_days)
    src = collections.Counter(s for P in plates.values() for s in P["src"])
    print("# trips.py")
    print("rows by source (h ring_history, a ring_archive, r backup only): %s; unparseable skipped %d" % (dict(src), bad))
    ss = [s for s in starts if FIRST_DAY <= s["day"] <= LAST_DAY]
    print("rule C starts %d, matched %d; departures %d, tracked %d" % (
        len(ss), sum(1 for s in ss if s["dep"]), len(deps), sum(1 for D in deps if D["start"])))
    print("  (ticket 18 without the backup: 5,898 starts, 5,897 of 10,061 departures tracked)")

    stays = {p: garage_stays(P) for p, P in plates.items()}
    trips, out_deps = [], []
    lost = collections.Counter()
    lost_line = collections.defaultdict(collections.Counter)
    for D in deps:
        day = D["day"]
        lo, hi = WINDOW[D["line"]]
        blind = (day in zero_days or any(a <= day <= b for a, b in BLIND_RANGES)
                 or any(a < D["T"] + hi * 60 and b > D["T"] + lo * 60 for a, b in outages))
        rec = {"day": day, "T": D["T"], "line": D["line"], "hhmm": D["hhmm"], "status": D["status"],
               "label": D["label"], "blind": blind, "trip": None, "plate": None}
        s = D["start"]
        if s is not None:
            P = plates[s["plate"]]
            T, L = P["ts"], P["lid"]
            fs = FIRST[D["line"]]
            i = s["i"]
            i0 = i - 1
            ci = T.index(s["confirm"], i)
            arr, why, j = None, None, ci
            while True:
                if j >= len(T) or L[j] != L[i]:
                    why, j = "unlisted", j - 1
                    break
                if stays[s["plate"]][j]:
                    why = "garage"
                    break
                if stop_dist(fs, P["lat"][j], P["lng"][j]) <= ARRIVE:
                    arr = j
                    break
                j += 1
            lost[why or "arrived"] += 1
            lost_line[D["line"]][why or "arrived"] += 1
            rec["plate"] = s["plate"]
            rec["trip"] = len(trips)
            trips.append({"dep": len(out_deps), "plate": s["plate"], "line": D["line"], "day": day, "T": D["T"],
                          "status": D["status"], "label": D["label"], "leave": T[i], "confirm": s["confirm"],
                          "arrive": T[arr] if arr is not None else None, "lost": why, "end": T[j],
                          "ts": T[i0:j + 1], "lat": P["lat"][i0:j + 1], "lng": P["lng"][i0:j + 1]})
        out_deps.append(rec)
    print("tracked trips %d: %s" % (len(trips), dict(lost)))
    for line in sorted(lost_line):
        c = lost_line[line]
        print("  %-12s %4d trips  arrived %4d  lost: listing ended %3d, garage %2d (%.1f%%)" % (
            LINE_SHORT[line], sum(c.values()), c["arrived"], c["unlisted"], c["garage"],
            100.0 * (c["unlisted"] + c["garage"]) / sum(c.values())))
    print("\n## Departures by line and semester status (not blind / blind), tracked share of the not-blind ones")
    c = collections.defaultdict(lambda: [0, 0, 0])
    for r in out_deps:
        k = (r["line"], r["status"])
        c[k][1 if r["blind"] else 0] += 1
        if not r["blind"] and r["trip"] is not None:
            c[k][2] += 1
    for (line, st), (nb, b, tr) in sorted(c.items()):
        print("  %-12s %-3s  departures %5d  blind %4d  tracked %5d (%.1f%%)" % (
            LINE_SHORT[line], st, nb, b, tr, 100.0 * tr / max(1, nb)))
    with open(os.path.join(EXTRACT, "trips.pkl"), "wb") as f:
        pickle.dump({"deps": out_deps, "trips": trips}, f, protocol=pickle.HIGHEST_PROTOCOL)
    print("\nwritten extract/trips.pkl")


if __name__ == "__main__":
    main()
