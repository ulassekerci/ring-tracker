"""Item 2: fixes ambiguous under R1(T) (>= 2 separate passes within T m inside the window), and how far
R1 (earliest pass) places them from R2 (pass nearest the time-interpolated reference).
Also how doubtful R2's reference is: small margins, long anchor brackets, dwell inside the bracket,
disagreement with a distance-interpolated reference, and instability between R2's two iterations.
Poor-fit trips left out. "path end" = every pass within 200 m of the end of the line's path (a bus
waiting at its last stop, where Kahverengi's and Mor's paths end in a hook); harmless, R2 has no anchor after it.
Usage: TP_DATA=... python ambiguous.py > out/ambiguous.txt
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
CATS = ["havacilik", "doguYurtlar", "a1Kapisi", "other", "path end"]
B = {k: v for k, v in B.items() if v["how"] != "poor-fit"}
nfix = sum(len(r["ts"]) for r in B.values())

# per-trip dwell flags: fix index belongs to a stationary cluster (>= 20 s)
STAT = {}
for tid, r in B.items():
    f = np.zeros(len(r["ts"]), bool)
    for i0, i1, *_ in tl.stationary_clusters(r["ts"], r["last_ts"], r["xs"], r["ys"]):
        f[i0:i1 + 1] = True
    STAT[tid] = f

print(f"trips {len(B)}, merged fixes {nfix}")
for T in tl.TS:
    r1n, r2n, r2an = f"R1_{T}", f"R2_{T}", f"R2a_{T}"
    amb = collections.Counter(); trips = collections.defaultdict(set)
    dis = collections.defaultdict(list); later = collections.Counter()
    nofall = collections.Counter()
    doubt = collections.defaultdict(collections.Counter)
    for tid, r in B.items():
        if r["how"] == "poor-fit":
            continue
        R1, R2, R2a = r["rules"][r1n], r["rules"][r2n], r["rules"][r2an]
        ts, lts = r["ts"], r["last_ts"]
        for i in np.flatnonzero(R1["npass"] >= 2):
            c = tl.cat_of_passes(r["line"], R1["passes"][i])
            amb[c] += 1; amb["all"] += 1; trips[c].add(tid); trips["all"].add(tid)
            if R2["kept"][i] and R1["kept"][i]:
                d = abs(R1["s_fix"][i] - R2["s_fix"][i])
                if d > 50:
                    for k in (c, "all"):
                        dis[k].append(d)
                    later[(c, "R2 later" if R2["s_fix"][i] > R1["s_fix"][i] else "R2 earlier")] += 1
                    later[("all", "R2 later" if R2["s_fix"][i] > R1["s_fix"][i] else "R2 earlier")] += 1
        # R2's own ambiguous fixes and their doubt flags
        a = np.flatnonzero(R2["kept"] & (R2["npass"] <= 1))
        a_s = R2["s_fix"][a]
        # distance travelled along the fix polyline, to interpolate by distance instead of time
        trav = np.concatenate([[0], np.cumsum(np.hypot(np.diff(r["xs"]), np.diff(r["ys"])))])
        for i in np.flatnonzero(R2["npass"] >= 2):
            c = tl.cat_of_passes(r["line"], R2["passes"][i])
            for k in (c, "all"):
                doubt[k]["ambiguous"] += 1
            if np.isnan(R2["ref"][i]):
                for k in (c, "all"):
                    doubt[k]["no anchor on one side (R1 used)"] += 1
                continue
            j = int(np.searchsorted(a, i, side="left"))
            ja = j + 1 if (j < len(a) and a[j] == i) else j
            ia, ib = a[j - 1], a[ja]
            flags = []
            if R2["margin"][i] < 50:
                flags.append("margin < 50 m")
            if ts[ib] - ts[ia] > 120:
                flags.append("anchor bracket > 120 s")
            if STAT[tid][ia:ib + 1].any():
                flags.append("dwell >= 20 s in bracket")
            # distance-interpolated reference, same anchors
            den = trav[ib] - trav[ia]
            if den > 1e-6:
                ref_d = a_s[j - 1] + (a_s[ja] - a_s[j - 1]) * (trav[i] - trav[ia]) / den
                ps = [p[0] for p in R2["passes"][i]]
                pick_t = int(np.argmin([abs(p - R2["ref"][i]) for p in ps]))
                pick_d = int(np.argmin([abs(p - ref_d) for p in ps]))
                if pick_t != pick_d and abs(ps[pick_t] - ps[pick_d]) > 50:
                    flags.append("distance reference picks another pass")
            if R2a["kept"][i] and abs(R2a["s_fix"][i] - R2["s_fix"][i]) > 50:
                flags.append("R2 changed between iterations")
            for k in (c, "all"):
                for f in flags:
                    doubt[k][f] += 1
                if flags:
                    doubt[k]["any flag"] += 1

    print(f"\n==================== T = {T} m")
    print("== fixes ambiguous under R1 (>= 2 separate passes within T inside the window), by turnaround of those passes")
    print(f"  {'turnaround':<12}{'fixes':>8}{'% of all':>10}{'trips':>7}{'R1 vs R2 >50 m':>16}{'p50':>6}{'p90':>6}{'max':>6}   R2 later / earlier")
    for c in CATS + ["all"]:
        d = dis[c]
        q = tl.pct(d, (50, 90)) if d else ["-", "-", "-"]
        print(f"  {c:<12}{amb[c]:>8}{100 * amb[c] / nfix:>9.2f}%{len(trips[c]):>7}{len(d):>16}{q[0]:>6}{q[1]:>6}{q[2]:>6}"
              f"   {later[(c, 'R2 later')]} / {later[(c, 'R2 earlier')]}")
    print("== R2's ambiguous fixes and doubt flags (a fix can carry several)")
    keys = ["ambiguous", "no anchor on one side (R1 used)", "margin < 50 m", "anchor bracket > 120 s",
            "dwell >= 20 s in bracket", "distance reference picks another pass", "R2 changed between iterations", "any flag"]
    print(f"  {'':<40}" + "".join(f"{c:>12}" for c in CATS + ["all"]))
    for k in keys:
        print(f"  {k:<40}" + "".join(f"{doubt[c][k]:>12}" for c in CATS + ["all"]))
