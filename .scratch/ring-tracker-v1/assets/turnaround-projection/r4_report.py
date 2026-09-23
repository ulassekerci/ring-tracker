"""R4 = R1(15) + derived heading, next to R1(15), against R2(25) and R2(15).
Variants: A = bearing from the previous kept fix, B = from the previous fix (kept or not); D = 15 / 30 m.
Sections: 1 how often the heading exists and changes the pick; 2 good fixes dropped; 3 fixes more than
50 m from R2; 4 stop passage times against R2; 5 dwell clusters on the wrong pass; 6 the Sarı-Kırmızı
havacilik straddles; 7 where the heading's changes disagree with R2 (failure modes).
Scopes as before: section 2 all trips, the rest leave out poor-fit trips.
Usage: TP_DATA=... python r4_report.py > out/r4.txt      (after replay_all.py, passages_all.py, r4_replay.py)
"""
import os, sys, math, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
P = pickle.load(open(os.path.join(tl.TP_DATA, "passages.pkl"), "rb"))
R4 = pickle.load(open(os.path.join(tl.TP_DATA, "r4.pkl"), "rb"))
for tid in B:
    B[tid]["rules"].update(R4["fix"][tid])
    P["trips"][tid]["rules"].update(R4["pass"][tid])
L, STOPS = tl.build_lines()
V4 = ["R4A_15", "R4A_30", "R4B_15", "R4B_30"]
CMP = ["R1_15"] + V4
WH = ["havacilik", "doguYurtlar", "a1Kapisi", "elsewhere", "path end"]
NP = {k: v for k, v in B.items() if v["how"] != "poor-fit"}


def where(line, passes):
    c = tl.cat_of_passes(line, passes)
    return "elsewhere" if c in ("other", "none") else c


# ------------------------------------------------------------------ 1. heading use
print("== 1. ambiguous fixes (>= 2 separate passes within 15 m in the window; non-poor-fit trips): how often a heading")
print("   exists (move >= D from the previous [kept] fix), how often no pass survived it (R1(15)'s pick kept), how often")
print("   it changed the pick from the earliest pass, and of those changes how many R2(25) agrees with (within 50 m)")
print(f"   {'rule':<8}{'where':<13}{'ambiguous':>10}{'heading':>9}{'none surv.':>11}{'changed':>9}{'R2 agrees':>11}   move on ambiguous fixes p10/p50/p90 m")
for rule in V4:
    c = collections.Counter(); mv = collections.defaultdict(list)
    for r in NP.values():
        R = r["rules"][rule]; R2 = r["rules"]["R2_25"]
        for i in np.flatnonzero(R["npass"] >= 2):
            w = where(r["line"], R["passes"][i])
            for k in (w, "all"):
                c[(k, "amb")] += 1; c[(k, "hdg")] += int(R["hdg"][i] > 0); c[(k, "none")] += int(R["hdg"][i] == 2)
                if R["chg"][i]:
                    c[(k, "chg")] += 1
                    c[(k, "agree")] += int(R2["kept"][i] and abs(R["s_fix"][i] - R2["s_fix"][i]) <= 50)
                if not np.isnan(R["move"][i]):
                    mv[k].append(float(R["move"][i]))
    for k in WH + ["all"]:
        q = tl.pct(mv[k], (10, 50, 90)) if mv[k] else ["-"] * 4
        print(f"   {rule:<8}{k:<13}{c[(k, 'amb')]:>10}{c[(k, 'hdg')]:>9}{c[(k, 'none')]:>11}{c[(k, 'chg')]:>9}{c[(k, 'agree')]:>11}   {q[0]}/{q[1]}/{q[2]}")

# ------------------------------------------------------------------ 2. good fixes dropped
print("\n== 2. good fixes dropped (within 80 m of the whole path, not kept); all trips")
print(f"   {'rule':<8}{'all':>7}{'havacilik':>11}{'doguYurtlar':>13}{'a1Kapisi':>10}{'elsewhere':>11}")
for rule in CMP + ["R1_25", "R2_15", "R2_25"]:
    c = collections.Counter()
    for r in B.values():
        good = r["d_true"] <= tl.OFF; k = r["rules"][rule]["kept"]; cat = np.array(r["cat80"])
        c["all"] += int(np.sum(good & ~k))
        for x in ("havacilik", "doguYurtlar", "a1Kapisi", "other"):
            c[x] += int(np.sum(good & ~k & (cat == x)))
    print(f"   {rule:<8}{c['all']:>7}{c['havacilik']:>11}{c['doguYurtlar']:>13}{c['a1Kapisi']:>10}{c['other']:>11}")

# ------------------------------------------------------------------ 3. more than 50 m from R2
for ref in ("R2_25", "R2_15"):
    print(f"\n== 3. fixes both rules keep, more than 50 m from {ref} (every fix; non-poor-fit); size = |s - s_{ref}| m")
    print(f"   {'rule':<8}{'where':<13}{'fixes':>7}{'p50/p90/max':>16}{'R2 later':>10}{'R2 earlier':>12}")
    for rule in CMP:
        d = collections.defaultdict(list); later = collections.Counter()
        for r in NP.values():
            A = r["rules"][rule]; Rr = r["rules"][ref]
            both = A["kept"] & Rr["kept"]
            length = L[r["line"]]["path"].length
            for i in np.flatnonzero(both & (np.abs(np.nan_to_num(A["s_fix"]) - np.nan_to_num(Rr["s_fix"])) > 50)):
                w = where(r["line"], [(A["s_fix"][i], 0), (Rr["s_fix"][i], 0)])
                if min(A["s_fix"][i], Rr["s_fix"][i]) >= length - 200:
                    w = "path end"
                x = abs(A["s_fix"][i] - Rr["s_fix"][i])
                for k in (w, "all"):
                    d[k].append(x); later[k] += int(Rr["s_fix"][i] > A["s_fix"][i])
        for k in WH + ["all"]:
            q = tl.pct(d[k], (50, 90)) if d[k] else ["-"] * 3
            print(f"   {rule:<8}{k:<13}{len(d[k]):>7}{q[0] + '/' + q[1] + '/' + q[2]:>16}{later[k]:>10}{len(d[k]) - later[k]:>12}")

# ------------------------------------------------------------------ 4. passage times
P["keys_nst"] = {l: sorted({k[0] for k in ks}) for l, ks in P["keys"].items()}
SEL = [("havacilik", "reached"), ("havacilik", "departed"), ("isaInbound", "reached"), ("isaInbound", "departed"),
       ("doguYurtlar", "reached"), ("doguYurtlar", "departed"), ("isBank", "reached"), ("a1Kapisi", "reached")]
GRI = {"Gri Ring Sabah", "Gri Ring Akşam"}


def ptimes(rule, ref):
    acc = collections.defaultdict(lambda: {"d": [], "e": [], "ok": 0, "n": 0, "lost": 0})
    for tid, tr in P["trips"].items():
        if tr["how"] == "poor-fit":
            continue
        A, Rr = tr["rules"][rule], tr["rules"][ref]
        nst = len(P["keys_nst"][tr["line"]])
        for q, (k, stop, occ, kind, s) in enumerate(P["keys"][tr["line"]]):
            if (stop, kind) not in SEL or k == 0 or k == nst - 1 or (stop == "a1Kapisi" and tr["line"] not in GRI):
                continue
            a = acc[(stop, kind)]
            a["n"] += 1; a["ok"] += int(A["status"][q] == 0); a["lost"] += int(A["status"][q] != 0 and Rr["status"][q] == 0)
            if A["status"][q] == 0 and Rr["status"][q] == 0:
                a["d"].append(abs(A["t"][q] - Rr["t"][q])); a["e"].append(A["t"][q] - Rr["t"][q])
    return acc


for ref in ("R2_25", "R2_15"):
    print(f"\n== 4. stop passage times against {ref} (non-poor-fit; first/last stops left out; Gri's two havacilik visits")
    print("   pooled): p99/max |rule - R2| s, and trips more than 30 s off (later/earlier)")
    print(f"   {'stop kind':<22}" + "".join(f"{r_:>20}" for r_ in CMP))
    accs = {r_: ptimes(r_, ref) for r_ in CMP}
    for key in SEL:
        cells = []
        for r_ in CMP:
            a = accs[r_][key]; e = np.array(a["e"]); q = tl.pct(a["d"], (99,))
            cells.append(f"{q[0]}/{q[1]} {int(np.sum(np.abs(e) > 30))}({int(np.sum(e > 30))}/{int(np.sum(e < -30))})")
        print(f"   {key[0] + ' ' + key[1]:<22}" + "".join(f"{c_:>20}" for c_ in cells))


# ------------------------------------------------------------------ 5. dwell clusters
def tip_of(Pth, a, b):          # as in dwell.py
    ss = np.arange(a, b, 2.0)
    x0, y0 = Pth.point_at(a); x1, y1 = Pth.point_at(b)
    pts = np.array([Pth.point_at(s) for s in ss])
    return float(ss[np.argmax(np.minimum(np.hypot(pts[:, 0] - x0, pts[:, 1] - y0), np.hypot(pts[:, 0] - x1, pts[:, 1] - y1)))])


REG = []
for line, regs in tl.REGIONS.items():
    for name, a, b in regs:
        if line == "Lacivert Ring" and name == "doguYurtlar":
            continue
        sx, sy = (float(v) for v in tl.to_xy(STOPS[name]["lat"], STOPS[name]["lng"]))
        REG.append((line, name, a, b, tip_of(L[line]["path"], a, b), sx, sy))
DR = ["R0", "R1_15", "R1_25"] + V4 + ["R2_15", "R2_25"]
wrong = collections.defaultdict(collections.Counter)
for tid, r in NP.items():
    xs, ys, ts = r["xs"], r["ys"], r["ts"]
    V = r["rules"]["R1_25"]
    cl = tl.stationary_clusters(ts, r["last_ts"], xs, ys)
    for (line, name, a, b, tip, sx, sy) in REG:
        if line != r["line"]:
            continue
        inside = np.flatnonzero((V["s_cum"] >= a) & (V["s_cum"] <= b))
        if len(inside) < 2:
            continue
        i0, i1 = inside[0], inside[-1]
        tx, ty = L[line]["path"].point_at(tip)
        seg = np.arange(i0, i1 + 1)
        k_tip = int(seg[np.argmin(np.hypot(xs[seg] - tx, ys[seg] - ty))])
        for (c0, c1, span, cx, cy) in cl:
            if c1 < i0 or c0 > i1 or np.hypot(cx - sx, cy - sy) > 60:
                continue
            cls = "outward" if c1 < k_tip else ("return" if c0 > k_tip else "at tip")
            wrong[(name, cls)]["n"] += 1
            f = np.arange(c0, c1 + 1)
            for rule in DR:
                A = r["rules"][rule]; kk = f[A["kept"][f]]
                got = "dropped" if not len(kk) else ("return" if np.median(A["s_fix"][kk]) >= tip else "outward")
                wrong[(name, cls)][(rule, got)] += 1
print("\n== 5. stationary clusters (>= 20 s, within 60 m of the stop): pass by time order (before / containing / after the")
print("   visit's tip-most fix) and the pass each rule put them on. Cells: wrong/dropped; at tip: outward o / return r / dropped d")
print(f"   {'stop':<12}{'pass':<9}{'n':>6}" + "".join(f"{r_:>13}" for r_ in DR))
for name in ("havacilik", "doguYurtlar", "a1Kapisi"):
    for cls in ("outward", "at tip", "return"):
        w = wrong[(name, cls)]
        if not w["n"]:
            continue
        if cls == "at tip":
            cells = [f"{w[(r_, 'outward')]}o{w[(r_, 'return')]}r{w[(r_, 'dropped')]}d" for r_ in DR]
        else:
            other = "return" if cls == "outward" else "outward"
            cells = [f"{w[(r_, other)]}/{w[(r_, 'dropped')]}" for r_ in DR]
        print(f"   {name:<12}{cls:<9}{w['n']:>6}" + "".join(f"{c_:>13}" for c_ in cells))

# ------------------------------------------------------------------ 6. Sarı-Kırmızı havacilik straddles
SK, TIP_H = "Sarı-Kırmızı Ring", 3178.0
print("\n== 6. Sarı-Kırmızı havacilik straddles (as in traces.py: no fix within 60 m of the tip at s 3178, by R2_25's")
print("   placement). First way-back fix: where each rule put it (s), and the move behind the heading (A / B), m")
print(f"   {'trip':<23}{'gap s':>6}{'R2_25':>7}{'R1_15':>7}" + "".join(f"{r_:>8}" for r_ in V4) + f"{'move A':>8}{'move B':>8}")
tally = collections.Counter()
for tid, r in sorted(B.items()):
    if r["line"] != SK or r["how"] == "poor-fit":
        continue
    R2 = r["rules"]["R2_25"]
    k = np.flatnonzero(R2["kept"] & (R2["s_fix"] >= 2600) & (R2["s_fix"] <= 3760))
    if len(k) < 2:
        continue
    s = R2["s_fix"][k]
    if np.min(np.abs(s - TIP_H)) <= 60:
        continue
    j = int(np.searchsorted(s, TIP_H))
    if j == 0 or j >= len(s):
        continue
    i_out, i_ret = k[j - 1], k[j]
    row = [r["rules"][x]["s_fix"][i_ret] for x in ["R2_25", "R1_15"] + V4]
    for x, v in zip(["R1_15"] + V4, row[1:]):
        tally[(x, "return" if v >= TIP_H else "outward")] += 1
    mA = r["rules"]["R4A_15"]["move"][i_ret]; mB = r["rules"]["R4B_15"]["move"][i_ret]
    print(f"   {tid:<23}{r['ts'][i_ret] - r['ts'][i_out]:>6.0f}" + "".join(f"{v:>7.0f} " if i < 2 else f"{v:>8.0f}" for i, v in enumerate(row))
          + f"{mA:>8.1f}{mB:>8.1f}")
print("   first way-back fix placed on the return pass: " + ", ".join(f"{x} {tally[(x, 'return')]}/{tally[(x, 'return')] + tally[(x, 'outward')]}" for x in ["R1_15"] + V4))

# ------------------------------------------------------------------ 7. failure modes
print("\n== 7. where the heading changed the pick and R2(25) disagrees by more than 50 m (non-poor-fit), and what follows")
print("   near tip = the fix is within 60 m of the out-and-back's tip; curve = elsewhere; dropped after = good fixes the rule")
print("   dropped among the next 5; examples list trip, t+s, move, the passes (s:d) and the picks")
for rule in V4:
    c = collections.Counter(); ex = []
    for tid, r in NP.items():
        R = r["rules"][rule]; R2 = r["rules"]["R2_25"]; R1 = r["rules"]["R1_15"]
        good = r["d_true"] <= tl.OFF
        for i in np.flatnonzero(R["chg"] == 1):
            if not (R2["kept"][i] and abs(R["s_fix"][i] - R2["s_fix"][i]) > 50):
                continue
            w = where(r["line"], R["passes"][i])
            near = ""
            for (line, name, a, b, tip, sx, sy) in REG:
                if line == r["line"] and a <= R["s_fix"][i] <= b:
                    tx, ty = L[line]["path"].point_at(tip)
                    near = "near tip" if math.hypot(r["xs"][i] - tx, r["ys"][i] - ty) <= 60 else "not near tip"
            key = (w, near or "-", "R4 later" if R["s_fix"][i] > R2["s_fix"][i] else "R4 earlier")
            c[key] += 1
            nxt = np.arange(i + 1, min(len(good), i + 6))
            c[(key, "dropped after")] += int(np.sum(good[nxt] & ~R["kept"][nxt]))
            if len(ex) < 6:
                ex.append(f"      {tid} t+{r['ts'][i] - r['ts'][0]:.0f} move {R['move'][i]:.0f} passes "
                          + ", ".join(f"{p[0]:.0f}:{p[1]:.0f}" for p in R["passes"][i])
                          + f" -> {rule} {R['s_fix'][i]:.0f}, R1_15 {R1['s_fix'][i]:.0f}, R2_25 {R2['s_fix'][i]:.0f}")
    print(f"\n   {rule}: {sum(v for k_, v in c.items() if len(k_) == 3)} fixes")
    for k_ in sorted(k for k in c if len(k) == 3):
        print(f"      {k_[0]:<12}{k_[1]:<13}{k_[2]:<11}{c[k_]:>5}   dropped after {c[(k_, 'dropped after')]}")
    print("\n".join(ex))
