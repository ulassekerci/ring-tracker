#!/usr/bin/env python3
"""Step 6: the recency rules at a semester start. Spring 2026 (from 16 Feb 2026) is the only semester start with history
before it; Fall 2025 began days after the data does.

Usage (needs numpy; about 1 min):  python3 semester_start.py > out/semester_start.txt

Rules: ticket 06 (all in-semester history) and +-30 min, 8 trips, then widen, over the last 42, 91 or 182 days. On 16
Feb 2026 the last 42 days (from 5 Jan) hold only the last two weeks of Fall 2025 in semester, then the first days of
Spring 2026 take over; the last 91 days reach back to mid-November; the last 182 days hold all of Fall 2025.

Scored as judge.py does (ghost-bus arrival and position p90; tracked p90 with the pace, horizon from ticket 06's
estimate), all weeks, in-semester trips only, per line, in the first three weeks (16 Feb - 8 Mar 2026) and the rest of
Spring 2026 (9 Mar - 19 Jun).
"""
import datetime as dt
import importlib.util
import os

import numpy as np
import ptlib as P

# this folder's judge.py (ptlib puts ticket 20's folder, which has its own judge.py, first on the path)
_spec = importlib.util.spec_from_file_location("pt_judge", os.path.join(P.HERE, "judge.py"))
_judge = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_judge)
collect, cellmask = _judge.collect, _judge.cellmask

RULES = {"ticket 06": P.REF, "42 days": dict(W=30, MIN=8, fb="widen", days=42),
         "91 days": dict(W=30, MIN=8, fb="widen", days=91), "182 days": dict(W=30, MIN=8, fb="widen", days=182)}
PERIODS = [("first 3 weeks", dt.date(2026, 2, 16), dt.date(2026, 3, 8)),
           ("rest of spring", dt.date(2026, 3, 9), dt.date(2026, 6, 19))]


def main():
    Dt, ref, scored = P.reference()
    hor_ref = {}
    for n in scored:
        C = P.L.case(Dt, ref, n)
        if C is not None:
            hor_ref[n] = C["hor"]
    R = {name: collect(Dt, scored, hor_ref, r) for name, r in RULES.items()}
    print("# semester_start.py: in-semester trips at the start of Spring 2026, %s" % " -> ".join(RULES))
    print("# ghost arrival p90 (min), position p90 (m), tracked p90 with the pace up to 10 min / beyond (min); trips")
    lines = [lid for lid, st in P.cell_rows() if st == "in"]
    for title, d0, d1 in PERIODS:
        o0, o1 = d0.toordinal(), d1.toordinal()
        print("\n## %s (%s .. %s)" % (title, d0, d1))
        for lid in lines:
            cols = []
            for name in RULES:
                G, T = R[name]
                ma = cellmask(G["a_cell"], lid, "in") & (G["a_day"] >= o0) & (G["a_day"] <= o1)
                mp = cellmask(G["p_cell"], lid, "in") & (G["p_day"] >= o0) & (G["p_day"] <= o1)
                mt = cellmask(T["cell"], lid, "in") & (T["day"] >= o0) & (T["day"] <= o1)
                if not ma.any():
                    cols.append("-")
                    continue
                s = "%4.1f %5.0f" % (P.pct(G["a"][ma]), P.pct(G["p"][mp]))
                for z in (0, 1):
                    mz = mt & (T["hz"] == z)
                    s += " %4.2f" % P.pct(T["pace"][mz]) if mz.any() else "    -"
                cols.append(s)
                ntr = len(np.unique(G["a_n"][ma]))
            print("  %-12s %4d | %s" % (P.SHORT.get(lid, lid), ntr, " -> ".join(cols)))


if __name__ == "__main__":
    main()
