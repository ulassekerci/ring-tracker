"""Item 8: fix-by-fix traces under R0, R1_25 and R2_25.
- out/trace_havacilik.txt: a Sarı-Kırmızı havacilik straddle (last outward fix and first return fix both
  more than 60 m from the tip, no fix near it), plus how often straddles happen and what R1 does with them.
- out/trace_doguyurtlar.txt: trip zxllY17eNZajbz67ixXZC (ticket 12's leapfrog trace) at the doguYurtlar
  spur and at havacilik.
Usage: TP_DATA=... python traces.py
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

HERE = os.path.dirname(os.path.abspath(__file__))
KEY = ["Columns: t+s = seconds since the trip's first fix; rows = logger rows merged into the fix;",
       "path s / path d = nearest point on the whole path (between legs drawn on top of each other this is",
       "an arbitrary one of them); R0 / R1 / R2 s = where each rule placed the fix (drop = not kept);",
       "R2 ref = the time-interpolated reference, shown when R2 had >= 2 passes to choose from.", ""]
B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
L, _ = tl.build_lines()
SK = "Sarı-Kırmızı Ring"
TIP_H, TIP_D = 3178.0, 7810.0


def fmt(v):
    return f"{v:>7.0f}" if not np.isnan(v) else "   drop"


def windows(tid):
    """Recompute R1_25's window per fix (not stored)."""
    r = B[tid]; R = r["rules"]["R1_25"]; ts = r["ts"]
    lo, hi = [], []
    s_prev, t_prev, off, first = 0.0, ts[0], 0, True
    length = L[r["line"]]["path"].length
    for i in range(len(ts)):
        dt = max(0.0, ts[i] - t_prev)
        h = s_prev + (1500.0 if first else max(400.0, 30.0 * dt))
        if off >= 5:
            h = s_prev + 3000.0
        lo.append(max(0.0, s_prev - 50.0)); hi.append(min(length, h))
        if R["kept"][i]:
            s_prev = max(s_prev, R["s_fix"][i]); t_prev = ts[i]; off = 0; first = False
        else:
            off += 1
    return lo, hi


def trace2(out, tid, lo_s, hi_s, marks):
    r = B[tid]
    R0, R1, R2 = (r["rules"][k] for k in ("R0", "R1_25", "R2_25"))
    ts = r["ts"]; wlo, whi = windows(tid)
    out.append(f"trip {tid}   {r['line']}   day {tl.service_day(ts[0])}")
    out.append("  " + marks)
    out.append(f"  {'t+s':>6}{'rows':>5}  {'R1 window':>15}{'path s':>8}{'path d':>7}{'R0 s':>8}{'R1 s':>8}{'R2 s':>8}"
               f"{'R2 ref':>8}  passes within 25 m in R1's window (s:d)")
    for i in range(len(ts)):
        st = r["s_true"][i]
        if not (lo_s <= R1["s_cum"][i] <= hi_s or lo_s <= st <= hi_s):
            continue
        ps = R1["passes"][i]
        pstr = ", ".join(f"{p[0]:.0f}:{p[1]:.0f}" for p in ps) if ps else ""
        ref = R2["ref"][i]
        out.append(f"  {ts[i] - ts[0]:>6.0f}{r['n_rows'][i]:>5}  [{wlo[i]:>6.0f},{whi[i]:>6.0f}]{st:>8.0f}{r['d_true'][i]:>7.1f}"
                   f"{fmt(R0['s_fix'][i] if R0['kept'][i] else np.nan)}{fmt(R1['s_fix'][i] if R1['kept'][i] else np.nan)}"
                   f"{fmt(R2['s_fix'][i] if R2['kept'][i] else np.nan)}{'' if np.isnan(ref) else f'{ref:.0f}':>8}  {pstr}")
    out.append("")


# ---- havacilik straddles on Sarı-Kırmızı
stats = collections.Counter(); cands = []
for tid, r in B.items():
    if r["line"] != SK or r["how"] == "poor-fit":
        continue
    R1, R2 = r["rules"]["R1_25"], r["rules"]["R2_25"]
    k = np.flatnonzero(R2["kept"] & (R2["s_fix"] >= 2600) & (R2["s_fix"] <= 3760))
    if len(k) < 2:
        continue
    stats["visits"] += 1
    s = R2["s_fix"][k]
    if np.min(np.abs(s - TIP_H)) <= 60:
        continue
    j = int(np.searchsorted(s, TIP_H))
    if j == 0 or j >= len(s):
        continue
    stats["straddles (no fix within 60 m of the tip)"] += 1
    i_out, i_ret = k[j - 1], k[j]
    lag = abs(R1["s_fix"][i_ret] - R2["s_fix"][i_ret]) > 50
    stats["of which R1 keeps the first return fix on the outward pass"] += int(lag)
    cands.append((lag, int(r["ts"][i_ret] - r["ts"][i_out]), tid, float(R2["s_fix"][i_out]), float(R2["s_fix"][i_ret])))

out = ["Sarı-Kırmızı havacilik: tip at s 3178, havacilik stop on the return pass at 3324 (its outward twin ~3023),",
       "isaOutbound 2728, isaInbound 3641. The legs are drawn on top of each other up to s ~3105 / ~3241.",
       "Straddle = the trip's fixes around the tip (R2_25's placement) are both more than 60 m (along s) from the tip.",
       ""] + KEY
for k_, v in stats.items():
    out.append(f"  {k_}: {v}")
out.append("")
lagged = sorted([c for c in cands if c[0]], key=lambda c: c[1])
plain = sorted([c for c in cands if not c[0]], key=lambda c: c[1])
pick = []
if lagged:
    pick.append(lagged[len(lagged) // 2])
if plain:
    pick.append(plain[len(plain) // 2])
for lag, gap, tid, so, sr in pick:
    out.append(f"-- {'R1 lags one fix' if lag else 'R1 follows'}: last outward fix at {so:.0f}, first return fix at {sr:.0f}, {gap} s apart")
    trace2(out, tid, 2450, 3900, "odtukentKavsak 2546, isaOutbound 2728, (havacilik twin ~3023), tip 3178, havacilik 3324, isaInbound 3641")
open(os.path.join(HERE, "out", "trace_havacilik.txt"), "w").write("\n".join(out) + "\n")

# ---- ticket 12's trip
out = ["Ticket 12's leapfrog trip under the three rules. R0 = the current projection (reproduces ticket 12's",
       "trace: t+1156 snaps to 8021 and the spur fixes after it are dropped). The window shown is R1_25's.", ""] + KEY
tid = "zxllY17eNZajbz67ixXZC"
out.append("-- doguYurtlar spur (Sarı-Kırmızı: ziraat 7361, spur tip 7810, doguYurtlar 7869 on the loop, isBank 8204)")
trace2(out, tid, 7250, 8350, "ziraat 7361, tip 7810, doguYurtlar 7869, isBank 8204")
out.append("-- havacilik out-and-back on the same trip")
trace2(out, tid, 2450, 3900, "odtukentKavsak 2546, isaOutbound 2728, (havacilik twin ~3023), tip 3178, havacilik 3324, isaInbound 3641")
open(os.path.join(HERE, "out", "trace_doguyurtlar.txt"), "w").write("\n".join(out) + "\n")
