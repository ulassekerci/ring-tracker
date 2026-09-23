"""Item 1: good fixes dropped (within 80 m of the whole path but not kept), per rule and turnaround.
Also the line assignment, and R0 under project.py's own line choice (ticket 12's 14,742).
Usage: TP_DATA=... python dropped.py > out/dropped.txt
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
RULES = ["R0", "R1_15", "R1_25", "R1_40", "R2_15", "R2_25", "R2_40"]
CUT = "2026-09-13"

nfix = sum(len(r["ts"]) for r in B.values())
days = sorted(tl.service_day(r["ts"][0]) for r in B.values())
print(f"trips replayed: {len(B)} (>= 5 merged fixes), merged fixes: {nfix}, service days {days[0]}..{days[-1]}")
print(f"trips to {CUT}: {sum(1 for r in B.values() if tl.service_day(r['ts'][0]) <= CUT)}")

print("\n== line of each trip")
c = collections.Counter((r["line"], r["how"]) for r in B.values())
for (l, h), n in sorted(c.items()):
    print(f"  {l:<20} {h:<9} {n:>5}")
agree = sum(1 for r in B.values() if r["line"] == r["line_pp"])
print(f"  same line as project.py's choice (R0 fits): {agree} of {len(B)}")
dis = collections.Counter((r["line_pp"], r["how_pp"], r["line"], r["how"]) for r in B.values() if r["line"] != r["line_pp"])
for k, n in dis.most_common(12):
    print(f"    project.py {k[0]} ({k[1]}) -> here {k[2]} ({k[3]}): {n}")
pf = collections.Counter((r["how_pp"] == "poor-fit", r["how"] == "poor-fit") for r in B.values())
print(f"  poor-fit: project.py {pf[(True, True)] + pf[(True, False)]}, here {pf[(True, True)] + pf[(False, True)]}, "
      f"both {pf[(True, True)]}")


def count(sel):
    """good fixes dropped per rule and category, over trips selected."""
    out = {r: collections.Counter() for r in RULES}
    tot = collections.Counter()
    for rec in B.values():
        if not sel(rec):
            continue
        good = rec["d_true"] <= tl.OFF
        cat = np.array(rec["cat80"])
        for c_ in tl.CATS:
            tot[c_] += int(np.sum(good & (cat == c_)))
        tot["off-route (>80 m)"] += int(np.sum(~good))
        for rule in RULES:
            k = rec["rules"][rule]["kept"]
            for c_ in tl.CATS:
                out[rule][c_] += int(np.sum(good & ~k & (cat == c_)))
            out[rule]["all"] += int(np.sum(good & ~k))
            out[rule]["off kept"] += int(np.sum(~good & k))
    return out, tot


for label, sel in (("all trips", lambda r: True),
                   (f"trips to {CUT}", lambda r: tl.service_day(r["ts"][0]) <= CUT)):
    out, tot = count(sel)
    print(f"\n== good fixes dropped ({label}); good = within 80 m of the whole path of the trip's line")
    print(f"  fixes by where they sit: " + ", ".join(f"{k} {v}" for k, v in tot.items()))
    print(f"  {'rule':<7}{'all':>8}{'havacilik':>11}{'doguYurtlar':>13}{'a1Kapisi':>10}{'other':>8}   {'>80 m fixes kept':>16}")
    for rule in RULES:
        o = out[rule]
        print(f"  {rule:<7}{o['all']:>8}{o['havacilik']:>11}{o['doguYurtlar']:>13}{o['a1Kapisi']:>10}{o['other']:>8}   {o['off kept']:>16}")

# R0 under project.py's line choice: the ticket-12 comparison
print("\n== R0 with project.py's own line choice (what ticket 12 measured: 14,742 good fixes dropped of 14,876)")
for label, sel in (("all trips", lambda r: True),
                   (f"trips to {CUT}", lambda r: tl.service_day(r["ts"][0]) <= CUT)):
    g = dr = 0
    for rec in B.values():
        if not sel(rec):
            continue
        if "R0_pp" in rec:
            k, dt = rec["R0_pp"]["kept"], rec["R0_pp"]["d_true"]
        else:
            k, dt = rec["rules"]["R0"]["kept"], rec["d_true"]
        dr += int(np.sum(~k)); g += int(np.sum(~k & (dt <= tl.OFF)))
    print(f"  {label}: dropped {dr}, of which good {g}")

# per line, R0 vs R1_25
print("\n== good fixes dropped per line (all trips)")
print(f"  {'line':<20}{'fixes':>8}" + "".join(f"{r:>8}" for r in RULES))
per = collections.defaultdict(lambda: collections.Counter())
for rec in B.values():
    good = rec["d_true"] <= tl.OFF
    per[rec["line"]]["fixes"] += len(good)
    for rule in RULES:
        per[rec["line"]][rule] += int(np.sum(good & ~rec["rules"][rule]["kept"]))
for l, c_ in sorted(per.items(), key=lambda kv: -kv[1]["fixes"]):
    print(f"  {l:<20}{c_['fixes']:>8}" + "".join(f"{c_[r]:>8}" for r in RULES))

# why R1 still drops good fixes: position relative to the window
print("\n== the good fixes R1_25 still drops, by where the fix's whole-path passes sit relative to its window")
why = collections.Counter(); where = collections.Counter()
for rec in B.values():
    R = rec["rules"]["R1_25"]
    good = rec["d_true"] <= tl.OFF
    idx = np.flatnonzero(good & ~R["kept"])
    if not len(idx):
        continue
    ts = rec["ts"]; s_prev = 0.0; t_prev = ts[0]
    for i in idx:
        # recompute the window this fix saw
        j = np.flatnonzero(R["kept"][:i])
        sp = R["s_cum"][j[-1]] if len(j) else 0.0
        tp = ts[j[-1]] if len(j) else ts[0]
        lo = max(0.0, sp - 50)
        st = rec["s_true"][i]
        why["behind the window" if st < lo else "ahead of the window"] += 1
        where[rec["cat80"][i]] += 1
print("  " + ", ".join(f"{k} {v}" for k, v in why.items()) + "   by turnaround: " + ", ".join(f"{k} {v}" for k, v in where.items()))

# kinds of good fixes each rule drops
print("\n== kinds of good fixes dropped (all trips)")
print("  end wrap = the trip had already reached within 200 m of its path's end (fix back at the first stop);")
print("  stuck = part of a run of >= 5 consecutive good fixes dropped; single/short = the rest")
L, _ = tl.build_lines()
print(f"  {'rule':<7}{'end wrap':>10}{'stuck fixes':>13}{'stuck trips':>13}{'single/short':>14}  single/short by turnaround")
for rule in ["R0", "R1_25", "R2_25"]:
    c = collections.Counter(); ct = collections.Counter(); stuck_trips = set()
    for tid, rec in B.items():
        R = rec["rules"][rule]
        good = rec["d_true"] <= tl.OFF
        drop = good & ~R["kept"]
        if not drop.any():
            continue
        length = L[rec["line"]]["path"].length
        idx = np.flatnonzero(drop)
        runs = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1)
        for r in runs:
            for i in r:
                if R["s_cum"][i] >= length - 200:
                    c["end"] += 1
                elif len(r) >= 5:
                    c["stuck"] += 1; stuck_trips.add(tid)
                else:
                    c["single"] += 1; ct[rec["cat80"][i]] += 1
    print(f"  {rule:<7}{c['end']:>10}{c['stuck']:>13}{len(stuck_trips):>13}{c['single']:>14}  "
          + ", ".join(f"{k} {ct[k]}" for k in tl.CATS))
