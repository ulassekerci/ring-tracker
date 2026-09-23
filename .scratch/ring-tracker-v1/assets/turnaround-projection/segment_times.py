"""Item 5: stop-to-stop times across the turnarounds (reached A -> reached B, both passages kept by the
60 s rule), under R0, R1_25 and R2_25, on the trips where all three have both passages. Poor-fit trips
left out; all service days. Then: trips project.py's fit checks (coverage >= 0.9, <= 10% of fixes
dropped) reject under R0 but pass under R1_25, on the trip's own line and with the full line choice.
Usage: TP_DATA=... python segment_times.py > out/segment_times.txt   (after passages_all.py)
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

P = pickle.load(open(os.path.join(tl.TP_DATA, "passages.pkl"), "rb"))
RULES = ["R0", "R1_25", "R2_25"]
# (label, line, (stop, visit), (stop, visit))
PAIRS = []
for line in ["Sarı-Kırmızı Ring", "Lacivert Ring", "Mor Ring", "Gri Ring Akşam", "Gri Ring Sabah"]:
    PAIRS.append(("isaOutbound -> isaInbound", line, ("isaOutbound", 1), ("isaInbound", 1)))
for line in ["Sarı-Kırmızı Ring", "Lacivert Ring", "Mor Ring", "Gri Ring Akşam"]:
    PAIRS.append(("odtukentKavsak -> gida", line, ("odtukentKavsak", 1), ("gida", 1)))
PAIRS.append(("odtukentKavsak -> odtukentSporInbound", "Gri Ring Sabah", ("odtukentKavsak", 1), ("odtukentSporInbound", 1)))
for line in ["Gri Ring Akşam", "Gri Ring Sabah"]:
    PAIRS.append(("isaOutbound#2 -> isaInbound#2", line, ("isaOutbound", 2), ("isaInbound", 2)))
    PAIRS.append(("gidaGray -> odtukentSporInbound#2", line, ("gidaGray", 1), ("odtukentSporInbound", 2 if line == "Gri Ring Sabah" else 1)))
for line in ["Sarı-Kırmızı Ring", "Mor Ring", "Gri Ring Akşam", "Gri Ring Sabah"]:
    PAIRS.append(("ziraat -> isBank", line, ("ziraat", 1), ("isBank", 1)))
    PAIRS.append(("doguYurtlar -> isBank", line, ("doguYurtlar", 1), ("isBank", 1)))
for line in ["Gri Ring Akşam", "Gri Ring Sabah"]:
    PAIRS.append(("kkm -> iibf (after a1Kapisi)", line, ("kkm", 1), ("iibf", 2 if line == "Gri Ring Sabah" else 1)))


def qidx(line, stop, visit, kind="reached"):
    # visit number among this stop's occurrences in the line's stop order
    ks = [k for k in P["keys"][line] if k[1] == stop and k[3] == kind]
    ks = sorted({k[0] for k in ks})
    if len(ks) < visit:
        return None
    kk = ks[visit - 1]
    for q, k in enumerate(P["keys"][line]):
        if k[0] == kk and k[3] == kind:
            return q
    return None


print("== stop-to-stop times (s), reached A -> reached B; paired = trips where every rule has both passages")
print(f"  {'pair':<36}{'line':<16}{'n R0':>6}{'n R1':>6}{'n R2':>6}{'paired':>7}"
      + "".join(f"{r + ' p50/p90':>16}" for r in RULES) + f"{'|R0-R2| p90':>13}{'|R1-R2| p90':>13}")
for label, line, a, b in PAIRS:
    qa, qb = qidx(line, *a), qidx(line, *b)
    if qa is None or qb is None:
        print(f"  {label:<36}{line[:15]:<16} (stop not on this line)"); continue
    vals = {r: {} for r in RULES}
    for tid, tr in P["trips"].items():
        if tr["line"] != line or tr["how"] == "poor-fit":
            continue
        for r in RULES:
            R = tr["rules"][r]
            if R["status"][qa] == 0 and R["status"][qb] == 0:
                vals[r][tid] = R["t"][qb] - R["t"][qa]
    paired = set.intersection(*(set(v) for v in vals.values()))
    cells = []
    for r in RULES:
        x = np.array([vals[r][t] for t in paired])
        cells.append(f"{np.median(x):.0f}/{np.percentile(x, 90):.0f}" if len(x) else "-")
    d02 = [abs(vals["R0"][t] - vals["R2_25"][t]) for t in paired]
    d12 = [abs(vals["R1_25"][t] - vals["R2_25"][t]) for t in paired]
    print(f"  {label:<36}{line[:15]:<16}" + "".join(f"{len(vals[r]):>6}" for r in RULES) + f"{len(paired):>7}"
          + "".join(f"{c:>16}" for c in cells)
          + f"{np.percentile(d02, 90) if d02 else float('nan'):>13.0f}{np.percentile(d12, 90) if d12 else float('nan'):>13.0f}")

# ---- fit checks
B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
good = lambda cov, off: cov >= 0.9 and off <= 0.1
print("\n== project.py's fit checks (coverage = last s / length >= 0.9; <= 10% of fixes dropped) on the trip's own line")
c = collections.Counter(); lines_c = collections.defaultdict(collections.Counter)
why = collections.Counter()
for tid, r in B.items():
    f0 = r["fits0"][r["line"]]; f1 = r["fits1"][r["line"]]
    g0 = good(f0["cov"], f0["off"]); g1 = good(f1["cov_r1"], f1["off_r1"])
    c[(g0, g1)] += 1
    lines_c[r["line"]][(g0, g1)] += 1
    if not g0 and g1:
        why[("coverage" if f0["cov"] < 0.9 else "") + ("+" if f0["cov"] < 0.9 and f0["off"] > 0.1 else "") + ("dropped share" if f0["off"] > 0.1 else "")] += 1
print(f"  trips {len(B)}: pass both {c[(True, True)]}, R0 rejects but R1 keeps {c[(False, True)]}, "
      f"R1 rejects but R0 keeps {c[(True, False)]}, both reject {c[(False, False)]}")
print("  what R0 failed on, for the trips R1 keeps: " + ", ".join(f"{k} {v}" for k, v in why.items()))
for l, cc in sorted(lines_c.items()):
    print(f"    {l:<20} R0 rejects, R1 keeps {cc[(False, True)]:>4}   R1 rejects, R0 keeps {cc[(True, False)]:>3}   both reject {cc[(False, False)]:>3}")


def choose(fits, cline, kc, ko):
    g = lambda f: good(f[kc], f[ko])
    if cline in fits and g(fits[cline]):
        return cline, "colour"
    ok = [n for n, f in fits.items() if g(f)]
    if ok:
        return min(ok, key=lambda n: fits[n][ko]), "geometry"
    return cline, "poor-fit"


pf = collections.Counter()
for tid, r in B.items():
    a = choose(r["fits0"], r["color_line"], "cov", "off")
    b = choose(r["fits1"], r["color_line"], "cov_r1", "off_r1")
    pf[(a[1] == "poor-fit", b[1] == "poor-fit")] += 1
    pf["same line"] += a[0] == b[0]
print(f"\n== the full line choice (colour line if it passes, else the passing line with fewest dropped fixes)")
print(f"  poor-fit under R0 {pf[(True, True)] + pf[(True, False)]}, under R1_25 {pf[(True, True)] + pf[(False, True)]}; "
      f"poor-fit under R0 only {pf[(True, False)]}, under R1 only {pf[(False, True)]}; same line chosen {pf['same line']} of {len(B)}")
