#!/usr/bin/env python3
"""Step 2: stop passages and along-route positions of every tracked trip, under ticket 06's passage rules.

Usage (after trips.py; needs numpy):  python3 passages.py > out/passages.txt
Writes extract/passages.pkl.

Per trip, on its departure's line:
1. Repeated rows of the same fix are merged first: consecutive rows at the identical position are one fix, timed at
   its first row.
2. Fixes are projected with ticket 17's rule, R4(15) with the heading taken from the previous fix (variant B,
   D = 15 m), as implemented in assets/turnaround-projection/turnlib.py. Stops are placed there by the right-hand-side
   rule.
3. Stop passages as in turnlib.passages: reached = crossing the stop's s - 40 m, departed = s + 40 m, linear in time
   between the two kept fixes around the crossing. A passage whose fix gap is over 60 s is dropped.
4. The last stop is the trip's arrival (the first row back within 200 m of the first stop), not an interpolated
   passage. A lost trip has no last stop and no passages after it was lost.
5. The first stop's departed passage is the leave-event, the first row over 150 m from the first stop (ticket 13).
   The trip's rows start at the last row within 150 m, and on 74-91% of trips that row already projects past the
   40 m mark, so the interpolated passage would be missing.

Saved per trip: passage times in the line's key order (NaN when dropped or missing), and the kept fixes' times and
non-decreasing along-route positions, which are the truth for position error.
"""
import collections
import json
import multiprocessing as mp
import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, ".scratch/ring-tracker-v1/assets/turnaround-projection"))
sys.dont_write_bytecode = True      # keep the shared asset folder clean
import turnlib as tl  # noqa: E402

tl.DATA = os.path.join(REPO, "data")
EXTRACT = os.path.join(HERE, "extract")
NAME = {l["id"]: l["name"] for l in json.load(open(os.path.join(REPO, "data", "lines.json")))["lines"]}
G = {}


def init():
    G["lines"], _ = tl.build_lines()


def merge(ts, lat, lng):
    keep = [0]
    for k in range(1, len(ts)):
        if lat[k] != lat[keep[-1]] or lng[k] != lng[keep[-1]]:
            keep.append(k)
    return (np.array([ts[k] for k in keep], float), np.array([lat[k] for k in keep]),
            np.array([lng[k] for k in keep]), len(ts))


def work(item):
    n, tr = item
    Ln = G["lines"][NAME[tr["line"]]]
    P = Ln["path"]
    ts, lat, lng, nrows = merge(tr["ts"], tr["lat"], tr["lng"])
    xs, ys = tl.to_xy(lat, lng)
    M = tl.matrices(P, xs, ys)
    R = tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")
    ps, _, _ = tl.passages(ts, R.kept, R.s_cum, Ln, P.length)
    nk = 2 * len(Ln["stops"]) - 2
    if len(ps) != nk:           # fewer than 2 kept fixes: turnlib lists every kind, and nothing is usable
        ps = [p for p in ps if not ((p["kind"] == "reached" and p["k"] == 0) or
                                    (p["kind"] == "departed" and p["k"] == len(Ln["stops"]) - 1))]
        for p in ps:
            p["status"] = "missing"
    t = np.array([p["t"] if p["status"] == "ok" else np.nan for p in ps])
    st = [p["status"] for p in ps]
    keys = [(p["k"], p["stop"], p["kind"], p["s"]) for p in ps]
    # The first stop's departed passage is the leave-event (the first row over 150 m from the first stop), because
    # the trip's rows start at the last row within 150 m, which already sits past the 40 m mark on most trips.
    t[0], st[0] = tr["leave"], "leave"
    last = len(ps) - 1          # the last stop's reached passage is last in turnlib's order
    t[last] = tr["arrive"] if tr["arrive"] is not None else np.nan
    st[last] = "arrival" if tr["arrive"] is not None else "lost"
    return n, {"t": t, "status": st, "fix_t": ts[R.kept], "fix_s": R.s_cum[R.kept], "nfix": len(ts),
               "nrows": nrows, "kept": int(R.kept.sum())}, keys


def main():
    D = pickle.load(open(os.path.join(EXTRACT, "trips.pkl"), "rb"))
    trips = D["trips"]
    out, keys = [None] * len(trips), {}
    with mp.Pool(8, initializer=init) as pool:
        for n, rec, k in pool.imap_unordered(work, list(enumerate(trips)), chunksize=8):
            out[n] = rec
            keys.setdefault(trips[n]["line"], k)
    init()
    lengths = {lid: G["lines"][NAME[lid]]["path"].length for lid in NAME}
    print("# passages.py")
    print("trips %d, rows %d, fixes after merging repeated rows %d, kept by the projection %d" % (
        len(out), sum(r["nrows"] for r in out), sum(r["nfix"] for r in out), sum(r["kept"] for r in out)))
    print("\n## Passages by line: ok / dropped over 60 s (gap) / missing; first stop: leave-event; last stop: arrival")
    print("## or lost")
    for lid in sorted(keys):
        c = collections.Counter(s for r, tr in zip(out, trips) if tr["line"] == lid for s in r["status"])
        print("  %-12s keys %2d  path %6.0f m  %s" % (lid, len(keys[lid]), lengths[lid], dict(sorted(c.items()))))
        arrived = [r for r, tr in zip(out, trips) if tr["line"] == lid and tr["arrive"] is not None]
        miss = collections.Counter(q for r in arrived for q, s in enumerate(r["status"])
                                   if s != "ok" and 0 < q < len(r["status"]) - 1)
        top = [(keys[lid][q][1] + " " + keys[lid][q][2], m) for q, m in miss.most_common(3)]
        print("  %12s trips %d, arrived %d, lost %d; passages most often not ok on arrived trips: %s" % (
            "", sum(1 for tr in trips if tr["line"] == lid), len(arrived),
            sum(1 for tr in trips if tr["line"] == lid and tr["arrive"] is None), top))
    pickle.dump({"keys": keys, "lengths": lengths, "trips": out}, open(os.path.join(EXTRACT, "passages.pkl"), "wb"),
                protocol=pickle.HIGHEST_PROTOCOL)
    print("\nwritten extract/passages.pkl")


if __name__ == "__main__":
    main()
