"""Item 6: fixes that arrive more than 120 s after the last kept fix and have >= 2 separate passes within
T m inside the window (the window is then s_prev + 30 m/s x dt, over 3.6 km). How often R1's earliest
pass lies more than 300 m from the pass nearest s_prev + typical speed x dt, and which of the two R2 picks.
Typical speed = the line's median trip-average speed under R1_25 (first to last kept fix, poor-fit left out).
Usage: TP_DATA=... python long_gaps.py > out/long_gaps.txt
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
spd = collections.defaultdict(list)
for r in B.values():
    if r["how"] == "poor-fit":
        continue
    R = r["rules"]["R1_25"]; k = np.flatnonzero(R["kept"])
    if len(k) >= 2 and r["ts"][k[-1]] > r["ts"][k[0]]:
        spd[r["line"]].append((R["s_fix"][k[-1]] - R["s_fix"][k[0]]) / (r["ts"][k[-1]] - r["ts"][k[0]]))
V = {l: float(np.median(v)) for l, v in spd.items()}
print("typical speed (median trip average, m/s): " + ", ".join(f"{l} {v:.2f}" for l, v in sorted(V.items())))

for T in tl.TS:
    R1n, R2n = f"R1_{T}", f"R2_{T}"
    c = collections.Counter(); ex = []; mk = collections.Counter()
    long_all = 0
    for tid, r in B.items():
        if r["how"] == "poor-fit":
            continue
        R1, R2 = r["rules"][R1n], r["rules"][R2n]
        ts = r["ts"]; kept = R1["kept"]
        last = None
        for i in range(len(ts)):
            if last is not None and ts[i] - ts[last] > 120:
                long_all += 1
                if R1["npass"][i] >= 2:
                    ps = [p[0] for p in R1["passes"][i]]
                    s_prev = R1["s_cum"][last]; dt = ts[i] - ts[last]
                    pred = s_prev + V[r["line"]] * dt
                    near = min(ps, key=lambda p: abs(p - pred))
                    cat = tl.cat_of_passes(r["line"], R1["passes"][i])
                    c[("amb", cat)] += 1; c[("amb", "all")] += 1
                    if abs(ps[0] - near) > 300:
                        c[("far", cat)] += 1; c[("far", "all")] += 1
                        s2 = R2["s_fix"][i]
                        w = "R2 = earliest" if abs(s2 - ps[0]) <= 50 else ("R2 = speed-nearest" if abs(s2 - near) <= 50 else "R2 = neither")
                        c[(w, cat)] += 1; c[(w, "all")] += 1
                        if len(ex) < 12:
                            ex.append((tid, r["line"], int(ts[i] - ts[0]), int(dt), round(s_prev), [round(p) for p in ps], round(pred), round(s2)))
                    if r["line"] == "Sarı-Kırmızı Ring" and any(4700 <= p <= 5800 for p in ps) and any(9700 <= p <= 10800 for p in ps):
                        mk["both makine..mimarlik passes in window"] += 1
                        mk["R1 took the first (4854..5748)"] += int(4700 <= R1["s_fix"][i] <= 5800)
            if kept[i]:
                last = i
    print(f"\n== T = {T} m: fixes after a gap over 120 s (from the last kept fix under {R1n}): {long_all}; "
          f"with >= 2 passes within T in the window: {c[('amb', 'all')]}")
    print(f"  {'':<34}" + "".join(f"{k:>13}" for k in tl.CATS + ["path end", "all"]))
    for key in ["amb", "far", "R2 = earliest", "R2 = speed-nearest", "R2 = neither"]:
        lab = {"amb": ">= 2 passes", "far": "earliest > 300 m from speed pick"}.get(key, "  of which " + key)
        print(f"  {lab:<34}" + "".join(f"{c[(key, k)]:>13}" for k in tl.CATS + ["path end", "all"]))
    print("  Sarı-Kırmızı makine..mimarlik (s 4854..5748 and 9852..10746) both in the window: "
          + ", ".join(f"{k} {v}" for k, v in mk.items()) if mk else "  Sarı-Kırmızı makine..mimarlik: never both in the window")
    for e in ex:
        print(f"    {e[0]} {e[1][:12]} t+{e[2]} after {e[3]} s, s_prev {e[4]}, passes {e[5]}, speed pick near {e[6]}, R2 {e[7]}")
