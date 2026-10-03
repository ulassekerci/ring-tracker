#!/usr/bin/env python3
"""Step 2: what a rerun would have decided on every night of the logged year, per line and semester status.

A rerun on night D scores the rows of collect.py whose service day is D or earlier, over one of three windows:
- all: every scored trip so far;
- 182: the last 182 days, the history the profile reads;
- stretch: the latest stretch of the cell's own status (a semester for "in", a break or summer for "out").

Per line and status it gives the four numbers that decide what shows:
- trips: scored trips in the window (held to the bars from 30);
- ghost: ghost-bus arrival p90 (bar 4 min);
- <=10 / >10: tracked arrival p90 up to 10 min ahead (bar 2 min) and beyond (bar 4 min), split by the paced estimate
  the map shows (hz_own). "--ref" splits by ticket 06's unpaced estimate instead.

Printed:
1. the numbers at each month's end, window "all";
2. the numbers on the last night of spring and of the record, per window;
3. every night a verdict would have changed, per window, rerun nightly;
4. per window, cadence (nightly, Mondays, semester starts and ends) and margin: how many verdicts stop showing, and
   how many days of showing are lost against a nightly rerun with no margin. Margins (on the 4-min bars; half on the
   2-min bar): "0.2" and "0.4" both ways (starts only when under the bar by the margin, stops only when over it by
   the margin), "keep 0.2" and "keep 0.4" one way (starts at the bar, stops only when over it by the margin).

Usage (needs numpy; a few seconds):  python3 verdicts.py > out/verdicts.txt
"""
import datetime as dt
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
Z = np.load(os.path.join(HERE, "extract", "rows.npz"))
HZ = "t_hz" if "--ref" in sys.argv else "t_hz_own"
SHORT = [str(s) for s in Z["short"]]
D = lambda *x: dt.date(*x).toordinal()  # noqa: E731
BARS = (("ghost", 4.0), ("<=10", 2.0), (">10", 4.0))
MIN_TRIPS = 30
WINDOWS = ("all", "182", "stretch")
# first days of each stretch, from data/semesters.json (in semester from 2025-09-29)
STARTS = {"in": [D(2025, 9, 29), D(2026, 2, 16)], "out": [D(2025, 9, 25), D(2026, 1, 18), D(2026, 6, 20)]}
# semester starts and ends (data/semesters.json): the nights a semester-boundary rerun happens
BOUNDS = [D(2025, 9, 28), D(2026, 1, 17), D(2026, 2, 15), D(2026, 6, 19), D(2026, 9, 13)]


def p90(x):
    return float(np.percentile(x, 90)) if len(x) else float("nan")


def _by_cell():
    """Per cell, four series sorted by service day: trip days, ghost rows, tracked rows up to 10 min and beyond."""
    g_cell, g_day, g_err, g_n = Z["g_cell"], Z["g_day"], Z["g_err"], Z["g_n"]
    t_cell, t_day, t_err, t_hz = Z["t_cell"], Z["t_day"], Z["t_err"], Z[HZ]
    out = []
    for c in range(len(SHORT)):
        g = g_cell == c
        _, first = np.unique(g_n[g], return_index=True)
        parts = [(np.sort(g_day[g][first]), None)]
        for m in (g, (t_cell == c) & (t_hz == 0), (t_cell == c) & (t_hz == 1)):
            d, e = (g_day, g_err) if m is g else (t_day, t_err)
            order = np.argsort(d[m], kind="stable")
            parts.append((d[m][order], e[m][order]))
        out.append(parts)
    return out


CELL = _by_cell()


def numbers(c, night, w):
    """(trips, ghost, <=10, >10) of one cell on one night, over window w."""
    if w == "all":
        lo = -1
    elif w == "182":
        lo = night - 182
    else:
        lo = max(s for s in STARTS[SHORT[c].split()[-1]] if s <= night or s == STARTS[SHORT[c].split()[-1]][0]) - 1
    out = []
    for d, e in CELL[c]:
        a, b = np.searchsorted(d, lo, "right"), np.searchsorted(d, night, "right")
        out.append(int(b - a) if e is None else p90(e[a:b]))
    return tuple(out)


MARGINS = (("none", 0.0, 0.0), ("0.2", 0.2, 0.2), ("0.4", 0.4, 0.4), ("keep 0.2", 0.0, 0.2), ("keep 0.4", 0.0, 0.4))


def verdicts(rows, start=0.0, stop=0.0):
    """Per night, [ghost shows, <=10 shows, >10 shows]. A verdict starts when its p90 is under the bar by `start`
    and stops when it is over it by `stop` (both scaled to the bar: half on the 2-min bar)."""
    out, state = [], [False, False, False]
    for trips, *vals in rows:
        for i, (v, (_, bar)) in enumerate(zip(vals, BARS)):
            if trips < MIN_TRIPS or v != v:
                state[i] = False
            else:
                state[i] = v <= bar + (stop if state[i] else -start) * bar / 4.0
        out.append(list(state))
    return out


def held(vs, idx, n):
    """Verdicts decided on the nights idx, held until the next one, as a per-night list of length n."""
    out, cur, j = [], [False, False, False], 0
    for i in range(n):
        if j < len(idx) and idx[j] == i:
            cur, j = vs[j], j + 1
        out.append(cur)
    return out


def fmt(trips, vals):
    if trips == 0:
        return "-"
    s = "%4d" % trips
    for v, (_, bar) in zip(vals, BARS):
        s += " %5.2f%s" % (v, "." if trips < MIN_TRIPS else "!" if v > bar else " ")
    return s


def main():
    first, last = int(Z["g_day"].min()), int(Z["g_day"].max())
    nights = list(range(first, last + 1))
    N, C = len(nights), range(len(SHORT))
    date = dt.date.fromordinal
    print("# verdicts.py: reruns over %s .. %s, tracked horizon by %s" % (
        date(first), date(last), "ticket 06's unpaced estimate" if HZ == "t_hz" else "the paced estimate"))
    print("# cells: trips | ghost | <=10 | >10  ('!' fails its bar, '.' under 30 trips)")
    S = {(w, c): [numbers(c, n, w) for n in nights] for w in WINDOWS for c in C}

    print("\n## 1. At each month's end, window all")
    ends = [n for n in nights if date(n + 1).day == 1] + [last]
    print("  %-16s %s" % ("", " ".join("%-27s" % date(n) for n in ends)))
    for c in C:
        print("  %-16s %s" % (SHORT[c], " ".join(
            "%-27s" % fmt(S[("all", c)][n - first][0], S[("all", c)][n - first][1:]) for n in ends)))

    print("\n## 2. On the last night of spring and of the record, per window")
    for n in (D(2026, 6, 19), last):
        print("  %s  %-16s %s" % (date(n), "", " ".join("%-27s" % w for w in WINDOWS)))
        for c in C:
            print("  %10s  %-16s %s" % ("", SHORT[c], " ".join(
                "%-27s" % fmt(S[(w, c)][n - first][0], S[(w, c)][n - first][1:]) for w in WINDOWS)))

    print("\n## 3. Nights a verdict changes, rerun nightly, no margin")
    for w in WINDOWS:
        print("  window %s" % w)
        for c in C:
            rows = S[(w, c)]
            vs = verdicts(rows)
            for i in range(1, N):
                for k in range(3):
                    if vs[i][k] != vs[i - 1][k]:
                        print("    %s  %-16s %-5s %s  (trips %d, p90 %.2f)" % (
                            date(nights[i]), SHORT[c], BARS[k][0],
                            "starts showing" if vs[i][k] else "stops showing", rows[i][0], rows[i][1 + k]))

    print("\n## 4. Per window, cadence and margin: verdicts that stop showing / days of showing lost against a nightly"
          " rerun with no margin on the same window (36 verdicts, %d nights)" % N)
    cad = (("nightly", lambda n: True),
           ("Mondays", lambda n: date(n).weekday() == 0),
           ("semester", lambda n: n in BOUNDS))
    print("  %-8s %-9s %s" % ("window", "cadence", " ".join("%-14s" % m[0] for m in MARGINS)))
    for w in WINDOWS:
        base = {c: verdicts(S[(w, c)]) for c in C}
        for cname, pick in cad:
            idx = [i for i, n in enumerate(nights) if pick(n)]
            cols = []
            for _, start, stop in MARGINS:
                stops = lost = 0
                for c in C:
                    vs = held(verdicts([S[(w, c)][i] for i in idx], start, stop), idx, N)
                    for k in range(3):
                        stops += sum(1 for i in range(1, N) if vs[i - 1][k] and not vs[i][k])
                        lost += sum(1 for i in range(N) if base[c][i][k] and not vs[i][k])
                cols.append("%-14s" % ("%d / %d" % (stops, lost)))
            print("  %-8s %-9s %s" % (w, cname, " ".join(cols)))

    print("\n## 5. Verdicts a margin delays, rerun nightly, window all: first night showing, no margin -> margin")
    for name, start, stop in MARGINS[1:3]:
        for c in C:
            a, b = verdicts(S[("all", c)]), verdicts(S[("all", c)], start, stop)
            for k in range(3):
                fa = next((i for i in range(N) if a[i][k]), None)
                fb = next((i for i in range(N) if b[i][k]), None)
                if fa != fb:
                    print("  margin %-4s %-16s %-5s %s -> %s" % (
                        name, SHORT[c], BARS[k][0], date(nights[fa]) if fa is not None else "never",
                        date(nights[fb]) if fb is not None else "never"))


if __name__ == "__main__":
    main()
