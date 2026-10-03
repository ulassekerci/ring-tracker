#!/usr/bin/env python3
"""Step 4: how wide the range is, to choose when a range is marked as wide instead of the line being hidden.

The range is ticket 21's: the pool's p10-p90, stretched by the pace for a tracked bus (counted from the latest fix),
scaled per line, semester status and horizon. Here the factors are fitted on all weeks, as a nightly refit would,
so each line and status holds about 80% by construction.

Per line and semester status with at least 30 scored trips, and by how far the estimate reaches (tracked: minutes
ahead; ghost bus: minutes into the trip):
- the median width (min) and the share of estimates wider than 4, 5, 6 and 8 min;
- the share of true arrivals inside the range, among estimates at or under 5 min wide and among wider ones.

Then, over all those lines, how wrong the estimate is by how wide its range is: median and p90 |arrival error|.

Needs numpy and research/profile-tuning (commit 5abefec) checked out with its extract/ (see its ptlib.py).

Usage (about 1 min):  PT=<.../research/profile-tuning> python3 widths.py > out/widths.txt
"""
import importlib.util
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PT = os.environ.get("PT", os.path.join(HERE, "..", "..", "research", "profile-tuning"))
sys.path.insert(0, PT)
import ptlib as P  # noqa: E402

_spec = importlib.util.spec_from_file_location("pt_range", os.path.join(PT, "range.py"))
RG = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(RG)

BANDS = ((0, 10), (10, 20), (20, 30), (30, 999))
CUTS = (4, 5, 6, 8)
MARK = 5
MIN_TRIPS = 30


def report(title, cell, n, reach, true, lo, hi):
    w = (hi - lo) / 60.0
    inside = (true >= lo) & (true <= hi)
    held = [c for c in range(len(P.CELLS)) if len(np.unique(n[cell == c])) >= MIN_TRIPS]
    names = ["%s %s" % (P.SHORT.get(P.CELLS[c][0], P.CELLS[c][0]), P.CELLS[c][1]) for c in held]
    print("\n## %s" % title)
    print("  median width (min) | share wider than %s min" % " / ".join(map(str, CUTS)))
    print("  %-18s %-26s %s" % ("", "all", " ".join(
        "%-26s" % ("%d-%d min" % b if b[1] < 999 else "over %d min" % b[0]) for b in BANDS)))

    def cellstr(m):
        if m.sum() < 50:
            return "%-26s" % "-"
        return "%-26s" % ("%4.1f | %s" % (np.median(w[m]), " ".join("%3.0f%%" % (100 * (w[m] > c).mean()) for c in CUTS)))

    rows = [(nm, cell == c) for nm, c in zip(names, held)] + [("all shown lines", np.isin(cell, held))]
    for nm, m in rows:
        print("  %-18s %s %s" % (nm, cellstr(m), " ".join(cellstr(m & (reach > lo_) & (reach <= hi_)) for lo_, hi_ in BANDS)))
    print("  inside the range: at or under %d min wide / wider (share of estimates wider)" % MARK)
    for nm, m in rows:
        a, b = m & (w <= MARK), m & (w > MARK)
        print("  %-18s %3.0f%% / %s  (%4.1f%%)" % (nm, 100 * inside[a].mean(),
                                                 "%3.0f%%" % (100 * inside[b].mean()) if b.sum() >= 50 else "  -",
                                                 100 * b.sum() / m.sum()))


WIDTHS = ((0, 2), (2, 4), (4, 5), (5, 6), (6, 8), (8, 999))


def by_width(title, cell, n, est, true, lo, hi):
    """How wrong the estimate is, by how wide its range is: share of estimates, median and p90 |error| (min)."""
    w = (hi - lo) / 60.0
    err = np.abs(est - true) / 60.0
    held = [c for c in range(len(P.CELLS)) if len(np.unique(n[cell == c])) >= MIN_TRIPS]
    m = np.isin(cell, held)
    print("\n## %s: error by range width, all shown lines" % title)
    print("  %-14s %7s %8s %8s" % ("width", "share", "median", "p90"))
    for a, b in WIDTHS:
        k = m & (w > a) & (w <= b)
        print("  %-14s %6.1f%% %8.2f %8.2f" % ("%d-%d min" % (a, b) if b < 999 else "over %d min" % a,
                                              100 * k.sum() / m.sum(), np.median(err[k]), np.percentile(err[k], 90)))


def main():
    RG.init()
    _, T, H = RG.run("182 days")
    T["tune"] = np.ones(len(T["tune"]), bool)       # fit the factors on all weeks
    H["tune"] = np.ones(len(H["tune"]), bool)
    tr, _, _, _ = RG.tracked_ranges(T, "seg", "estf")
    lo, hi = tr["cal. per cell"]
    print("# widths.py: width of the p10-p90 range, factors fitted on all weeks, lines with at least 30 scored trips")
    report("Tracked bus, by minutes ahead", T["cell"], T["n"], T["estf"] / 60.0, T["true"], lo, hi)
    by_width("Tracked bus", T["cell"], T["n"], T["estf"], T["true"], lo, hi)
    gh, _, _ = RG.ghost_ranges(H)
    lo, hi = gh["cal. per cell"]
    report("Ghost bus, by minutes into the trip", H["cell"], H["n"], H["med"] / 60.0, H["true"], lo, hi)
    by_width("Ghost bus", H["cell"], H["n"], H["med"], H["true"], lo, hi)


if __name__ == "__main__":
    main()
