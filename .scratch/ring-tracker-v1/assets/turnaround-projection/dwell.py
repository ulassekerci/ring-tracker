"""Item 7: where buses stand still near havacilik, doguYurtlar (and a1Kapisi on Gri).
Stationary cluster = consecutive merged fixes each under 5 m from the previous one, spanning >= 20 s
(first row of the first fix to last row of the last), including one fix repeated for >= 20 s.
Kept: clusters whose centroid is within 60 m of the stop, inside the trip's visit to the turnaround
(from the first fix with R1_25's s at or past the turnaround's start to the last fix with s before its end).
Pass by time order: before the visit's tip-most fix (nearest the tip) = outward, after = return, containing
it = at tip. Signed offset = centroid's offset from that pass's centerline, positive = right of travel
(at tip: relative to the return pass). The stop's own offset is given for reference.
Lacivert's doguYurtlar is its first and last stop, so it is left out. Poor-fit trips left out.
Usage: TP_DATA=... python dwell.py > out/dwell.txt
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
L, STOPS = tl.build_lines()


def tip_of(P, a, b):
    ss = np.arange(a, b, 2.0)
    x0, y0 = P.point_at(a); x1, y1 = P.point_at(b)
    pts = np.array([P.point_at(s) for s in ss])
    return float(ss[np.argmax(np.minimum(np.hypot(pts[:, 0] - x0, pts[:, 1] - y0), np.hypot(pts[:, 0] - x1, pts[:, 1] - y1)))])


def nearest_s(P, px, py, lo, hi):
    ss = np.arange(lo, hi, 1.0)
    pts = np.array([P.point_at(s) for s in ss])
    k = int(np.argmin(np.hypot(pts[:, 0] - px, pts[:, 1] - py)))
    return float(ss[k])


REG = []   # (line, name, a, b, tip, stop, stop_x, stop_y, stop offset on its pass)
for line, regs in tl.REGIONS.items():
    P = L[line]["path"]
    for name, a, b in regs:
        if line == "Lacivert Ring" and name == "doguYurtlar":
            continue
        stop = name
        sx, sy = (float(v) for v in tl.to_xy(STOPS[stop]["lat"], STOPS[stop]["lng"]))
        tip = tip_of(P, a, b)
        placed = [s for s in L[line]["stops"] if s["stop"] == stop and a <= s["s"] <= b]
        REG.append((line, name, a, b, tip, stop, sx, sy, placed[0]["s"] if placed else None))
print("turnarounds: " + "; ".join(f"{r[0][:12]} {r[1]} [{r[2]}, {r[3]}] tip {r[4]:.0f}, stop at {r[8]:.0f}" for r in REG))

rows = []
tipdist = collections.defaultdict(list)
for tid, r in B.items():
    if r["how"] == "poor-fit":
        continue
    xs, ys, ts = r["xs"], r["ys"], r["ts"]
    R1 = r["rules"]["R1_25"]; R2 = r["rules"]["R2_25"]
    cl = tl.stationary_clusters(ts, r["last_ts"], xs, ys)
    for (line, name, a, b, tip, stop, sx, sy, s_stop) in REG:
        if line != r["line"]:
            continue
        P = L[line]["path"]
        inside = np.flatnonzero((R1["s_cum"] >= a) & (R1["s_cum"] <= b))
        if len(inside) < 2:
            continue
        i0, i1 = inside[0], inside[-1]
        tx, ty = P.point_at(tip)
        seg = np.arange(i0, i1 + 1)
        k_tip = int(seg[np.argmin(np.hypot(xs[seg] - tx, ys[seg] - ty))])
        tipdist[(line, name)].append(float(np.hypot(xs[k_tip] - tx, ys[k_tip] - ty)))
        for (c0, c1, span, cx, cy) in cl:
            if c1 < i0 or c0 > i1 or np.hypot(cx - sx, cy - sy) > 60:
                continue
            cls = "outward" if c1 < k_tip else ("return" if c0 > k_tip else "at tip")
            if cls == "outward":
                s_ = nearest_s(P, cx, cy, a, tip); off = P.signed_offset(cx, cy, s_)
            else:
                s_ = nearest_s(P, cx, cy, tip, b); off = P.signed_offset(cx, cy, s_)
            # what each rule made of the cluster's fixes: outward (< tip) or return (>= tip)
            f = np.arange(c0, c1 + 1)
            r1 = "return" if np.nanmedian(R1["s_fix"][f]) >= tip else "outward"
            r2 = "return" if np.nanmedian(R2["s_fix"][f]) >= tip else "outward"
            r0 = r["rules"]["R0"]
            k0 = f[r0["kept"][f]]
            r0c = ("return" if np.nanmedian(r0["s_fix"][k0]) >= tip else "outward") if len(k0) else "dropped"
            rows.append({"line": line, "turn": name, "cls": cls, "span": span, "dstop": float(np.hypot(cx - sx, cy - sy)),
                         "off": off, "dtip": float(np.hypot(cx - tx, cy - ty)), "r1": r1, "r2": r2, "r0": r0c, "tid": tid})

print("\n== tip-most fix of each visit: distance to the tip, m (p50 / p90)")
for k, v in tipdist.items():
    print(f"  {k[0][:14]:<15}{k[1]:<12} visits {len(v):>5}   {np.percentile(v, 50):>5.0f} / {np.percentile(v, 90):.0f}")

GROUPS = [("havacilik", None), ("doguYurtlar", None), ("a1Kapisi", None)]
for turn in ["havacilik", "doguYurtlar", "a1Kapisi"]:
    sub = [x for x in rows if x["turn"] == turn]
    print(f"\n== {turn}: {len(sub)} stationary clusters within 60 m of the stop, on {len({x['tid'] for x in sub})} trips")
    print(f"  {'line':<16}{'pass (time order)':<18}{'n':>6}{'span p50/p90 s':>16}{'to stop p50 m':>15}"
          f"{'offset p10/p50/p90 m':>22}{'right of travel':>17}{'R0 out/ret/drop':>17}{'R1 out/ret':>12}{'R2 out/ret':>12}")
    for line in sorted({x["line"] for x in sub}) + ["all lines"]:
        for cls in ("outward", "at tip", "return"):
            g = [x for x in sub if x["cls"] == cls and (line == "all lines" or x["line"] == line)]
            if not g:
                continue
            sp = np.array([x["span"] for x in g]); ds = np.array([x["dstop"] for x in g]); of = np.array([x["off"] for x in g])
            c0 = collections.Counter(x["r0"] for x in g); c1 = collections.Counter(x["r1"] for x in g); c2 = collections.Counter(x["r2"] for x in g)
            print(f"  {line[:15]:<16}{cls:<18}{len(g):>6}{np.percentile(sp, 50):>9.0f}/{np.percentile(sp, 90):<6.0f}{np.percentile(ds, 50):>15.0f}"
                  f"{np.percentile(of, 10):>10.1f}/{np.percentile(of, 50):.1f}/{np.percentile(of, 90):<6.1f}{100 * np.mean(of > 0):>16.0f}%"
                  f"{c0['outward']:>7}/{c0['return']}/{c0['dropped']:<5}{c1['outward']:>6}/{c1['return']:<5}{c2['outward']:>6}/{c2['return']:<5}")
