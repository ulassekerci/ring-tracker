"""R3(M) (nearest pass, ties within M m to the earliest pass) next to R0, R1(15), R1(25) and R2.
Sections: good fixes dropped (item 1); disagreement with R2 (item 2); stop passage times against R2
(item 3); dwell clusters on the wrong pass (item 7); fix-gap tables (item 4).
Reference: R2(25), whose ambiguity set is >= 2 separate passes within 25 m in the window; R3 has no T of
its own, so every rule is compared with that one reference. R2(15) is given as a check where it matters.
Scopes as before: section 1 all trips; the rest leave out poor-fit trips; section 5 uses fix-gaps.md's scope.
Usage: TP_DATA=... python r3_report.py > out/r3.txt      (after replay_all.py, passages_all.py, r3_replay.py)
"""
import os, sys, json, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
P = pickle.load(open(os.path.join(tl.TP_DATA, "passages.pkl"), "rb"))
R3 = pickle.load(open(os.path.join(tl.TP_DATA, "r3.pkl"), "rb"))
for tid in B:
    B[tid]["rules"].update(R3["fix"][tid])
    P["trips"][tid]["rules"].update(R3["pass"][tid])
L, STOPS = tl.build_lines()
R3S = ["R3_2", "R3_3", "R3_5"]
CMP = ["R0", "R1_15", "R1_25"] + R3S
CATS5 = ["havacilik", "doguYurtlar", "a1Kapisi", "other", "path end"]
NP = {k: v for k, v in B.items() if v["how"] != "poor-fit"}

# ------------------------------------------------------------------ 1. good fixes dropped
print("== 1. good fixes dropped (within 80 m of the whole path of the trip's line, not kept); all trips")
nfix = sum(len(r["ts"]) for r in B.values())
print(f"   trips {len(B)}, merged fixes {nfix}")
print(f"   {'rule':<7}{'all':>8}{'havacilik':>11}{'doguYurtlar':>13}{'a1Kapisi':>10}{'other':>8}{'>80 m kept':>12}")
for rule in CMP + ["R2_15", "R2_25"]:
    c = collections.Counter()
    for r in B.values():
        good = r["d_true"] <= tl.OFF; k = r["rules"][rule]["kept"]; cat = np.array(r["cat80"])
        c["all"] += int(np.sum(good & ~k)); c["off"] += int(np.sum(~good & k))
        for x in ("havacilik", "doguYurtlar", "a1Kapisi", "other"):
            c[x] += int(np.sum(good & ~k & (cat == x)))
    print(f"   {rule:<7}{c['all']:>8}{c['havacilik']:>11}{c['doguYurtlar']:>13}{c['a1Kapisi']:>10}{c['other']:>8}{c['off']:>12}")

# how often R3's rule acts
print("\n== R3's choices (non-poor-fit trips). Fixes with >= 2 separate passes within 80 m in the window; of those, ties")
print("   (>= 2 candidates within d_min + M, earliest taken), and fixes where R3 took a later pass than the earliest")
print("   although the earliest was within 25 m (where R1(25) takes the earliest), with how much nearer the pass taken was")
print(f"   {'rule':<7}{'where':<13}{'>=2 passes':>11}{'tie':>8}{'later, earliest <= 25 m':>25}   nearer by p50/p90/max m")
for rule in R3S:
    c = collections.Counter(); gain = collections.defaultdict(list)
    for r in NP.values():
        R = r["rules"][rule]
        for i in np.flatnonzero(R["npass"] >= 2):
            ps = R["passes"][i]; cat = tl.cat_of_passes(r["line"], ps)
            c[(cat, "n")] += 1
            if R["ncand"][i] >= 2:
                c[(cat, "tie")] += 1
            e = min(ps)
            if R["kept"][i] and R["s_fix"][i] > e[0] + 1e-6 and e[1] <= 25:
                c[(cat, "later")] += 1; gain[cat].append(e[1] - float(R["d"][i]))
    for cat in CATS5:
        q = tl.pct(gain[cat], (50, 90)) if gain[cat] else ["-"] * 3
        print(f"   {rule:<7}{cat:<13}{c[(cat, 'n')]:>11}{c[(cat, 'tie')]:>8}{c[(cat, 'later')]:>25}   {q[0]}/{q[1]}/{q[2]}")

# ------------------------------------------------------------------ 2. disagreement with R2
W2 = ["havacilik", "doguYurtlar", "a1Kapisi", "other", "path end", "all"]
for ref in ("R2_25", "R2_15"):
    print(f"\n== 2. fixes both rules keep, placed more than 50 m from {ref} (non-poor-fit trips; every fix, not only")
    print(f"   ambiguous ones); where = turnaround of the two picks; size = |s_rule - s_{ref}|, m")
    print(f"   {'rule':<7}{'where':<13}{'fixes':>7}{'p50/p90/max':>16}{'R2 later':>10}{'R2 earlier':>12}")
    for rule in CMP + (["R2_15"] if ref == "R2_25" else ["R2_25"]):
        d = collections.defaultdict(list); later = collections.Counter()
        for r in NP.values():
            A = r["rules"][rule]; Rr = r["rules"][ref]
            both = A["kept"] & Rr["kept"]
            for i in np.flatnonzero(both & (np.abs(np.nan_to_num(A["s_fix"]) - np.nan_to_num(Rr["s_fix"])) > 50)):
                cat = tl.cat_of_passes(r["line"], [(A["s_fix"][i], 0), (Rr["s_fix"][i], 0)])
                cat = "path end" if (cat == "path end" or min(A["s_fix"][i], Rr["s_fix"][i]) >= L[r["line"]]["path"].length - 200) else cat
                cat = "other" if cat == "none" else cat
                x = abs(A["s_fix"][i] - Rr["s_fix"][i])
                for k in (cat, "all"):
                    d[k].append(x); later[k] += int(Rr["s_fix"][i] > A["s_fix"][i])
        for k in W2:
            q = tl.pct(d[k], (50, 90)) if d[k] else ["-"] * 3
            print(f"   {rule:<7}{k:<13}{len(d[k]):>7}{q[0] + '/' + q[1] + '/' + q[2]:>16}{later[k]:>10}{len(d[k]) - later[k]:>12}")

# ------------------------------------------------------------------ 3. passage times against R2
P["keys_nst"] = {l: sorted({k[0] for k in ks}) for l, ks in P["keys"].items()}
PST = ["odtukentKavsak", "isaOutbound", "havacilik", "isaInbound", "doguYurtlar", "isBank", "a1Kapisi"]
GRI = {"Gri Ring Sabah", "Gri Ring Akşam"}


def wanted(line, key):
    k, stop, occ, kind, s = key
    if stop not in PST or (stop == "a1Kapisi" and line not in GRI):
        return False
    return not (k == 0 or k == len(P["keys_nst"][line]) - 1)


def ptimes(rule, ref):
    acc = collections.defaultdict(lambda: {"d": [], "e": [], "ok": 0, "n": 0, "lost": 0})
    for tid, tr in P["trips"].items():
        if tr["how"] == "poor-fit":
            continue
        A, Rr = tr["rules"][rule], tr["rules"][ref]
        for q, key in enumerate(P["keys"][tr["line"]]):
            if not wanted(tr["line"], key):
                continue
            a = acc[(key[1], key[3])]
            a["n"] += 1; a["ok"] += int(A["status"][q] == 0)
            a["lost"] += int(A["status"][q] != 0 and Rr["status"][q] == 0)
            if A["status"][q] == 0 and Rr["status"][q] == 0:
                a["d"].append(abs(A["t"][q] - Rr["t"][q])); a["e"].append(A["t"][q] - Rr["t"][q])
    return acc


print("\n== 3. stop passage times against R2 (non-poor-fit, all service days, a line's first and last stop left out,")
print("   Gri's two havacilik visits pooled); |rule - R2| s p50/p90/p99/max; >30 s = trips more than 30 s off R2")
print("   (later / earlier); ok = passages kept by the 60 s rule; R2 ok, rule not = passages R2 keeps and the rule does not")
for rule, ref in ([("R0", "R2_25"), ("R1_15", "R2_25"), ("R1_15", "R2_15"), ("R1_25", "R2_25")] + [(x, "R2_25") for x in R3S]
                  + [(x, "R2_15") for x in R3S] + [("R2_15", "R2_25")]):
    acc = ptimes(rule, ref)
    print(f"\n   {rule} against {ref}")
    print(f"   {'stop kind':<26}{'n':>6}{'ok':>7}{'p50/p90/p99/max':>20}{'>30 s (later/earlier)':>24}{'R2 ok, rule not':>17}")
    for stop in PST:
        for kind in ("reached", "departed"):
            a = acc.get((stop, kind))
            if not a:
                continue
            e = np.array(a["e"])
            print(f"   {stop + ' ' + kind:<26}{a['n']:>6}{a['ok']:>7}{'/'.join(tl.pct(a['d'])):>20}"
                  f"{f'{int(np.sum(np.abs(e) > 30))} ({int(np.sum(e > 30))}/{int(np.sum(e < -30))})':>24}{a['lost']:>17}")

# ------------------------------------------------------------------ 4. dwell clusters on the wrong pass
def tip_of(Pth, a, b):          # as in dwell.py: the point of [a, b] farthest from both ends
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
        REG.append((line, name, a, b, tip_of(L[line]["path"], a, b), name, sx, sy, None))
DR =["R0", "R1_15", "R1_25", "R2_25"] + R3S
wrong = collections.defaultdict(collections.Counter)
for tid, r in NP.items():
    xs, ys, ts = r["xs"], r["ys"], r["ts"]
    V = r["rules"]["R1_25"]
    cl = tl.stationary_clusters(ts, r["last_ts"], xs, ys)
    for (line, name, a, b, tip, stop, sx, sy, s_stop) in REG:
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
                if not len(kk):
                    got = "dropped"
                else:
                    got = "return" if np.median(A["s_fix"][kk]) >= tip else "outward"
                wrong[(name, cls)][(rule, got)] += 1
print("\n== 4. stationary clusters (>= 20 s, within 60 m of the stop) and the pass each rule put them on")
print("   pass by time order (before / containing / after the visit's tip-most fix); wrong = the other pass; kept fixes only")
print(f"   {'stop':<13}{'pass':<9}{'n':>6}" + "".join(f"{r_ + ' wrong/drop':>18}" for r_ in DR))
for name in ("havacilik", "doguYurtlar", "a1Kapisi"):
    for cls in ("outward", "at tip", "return"):
        w = wrong[(name, cls)]
        if not w["n"]:
            continue
        if cls == "at tip":
            cells = [f"{w[(r_, 'outward')]}o/{w[(r_, 'return')]}r/{w[(r_, 'dropped')]}d" for r_ in DR]
        else:
            other = "return" if cls == "outward" else "outward"
            cells = [f"{w[(r_, other)]}/{w[(r_, 'dropped')]}" for r_ in DR]
        print(f"   {name:<13}{cls:<9}{w['n']:>6}" + "".join(f"{c:>18}" for c in cells))

# ------------------------------------------------------------------ 5. fix-gap tables
SCHED = json.load(open(os.path.join(tl.DATA, "schedule.json")))
PERIODS = [("fall-early", "2025-09-29", "2025-11-02"), ("fall-fast", "2025-11-03", "2026-01-17"),
           ("spring", "2026-02-16", "2026-06-19"), ("summer", "2026-07-13", "2026-09-13")]
DOWN = [("2026-01-18", "2026-02-15"), ("2026-07-06", "2026-07-12")]


def excluded(d):
    if any(h["start"] <= d <= h["end"] for h in SCHED["holidays"]):
        return True
    if any(t.get("unknown") and t["start"] <= d <= t["end"] for t in SCHED["temporary"]):
        return True
    return any(a <= d <= b for a, b in DOWN)


def period_of(d):
    for n, a, b in PERIODS:
        if a <= d <= b:
            return n
    return None


last_k = {l: max(k[0] for k in ks) for l, ks in P["keys"].items()}
REGK = {l: [tl.region_of(l, k[4]) for k in ks] for l, ks in P["keys"].items()}
use = [(tid, period_of(tr["day"])) for tid, tr in P["trips"].items()
       if tr["how"] != "poor-fit" and not excluded(tr["day"]) and period_of(tr["day"]) is not None]
print(f"\n== 5. fix-gap tables, fix-gaps.md's scope ({len(use)} trips); % of passages with a gap over 30/45/60 s,")
print("   and % of trips with at least one such passage (> 45 / > 60 s)")
for label, which in (("intermediate stops", lambda l, q, k: 0 < k[0] < last_k[l]),
                     ("intermediate stops inside a turnaround", lambda l, q, k: 0 < k[0] < last_k[l] and REGK[l][q] != "other")):
    for sname, pers in (("spring+summer", {"spring", "summer"}), ("all four periods", {n for n, _, _ in PERIODS})):
        print(f"\n   {label}, {sname}")
        print(f"   {'rule':<7}{'passages':>9}{'>30 s':>8}{'>45 s':>8}{'>60 s':>8}{'trips >45':>11}{'trips >60':>11}")
        for rule in ["R0", "R1_15", "R1_25", "R2_25"] + R3S:
            g = []; tmax = []
            for tid, per in use:
                if per not in pers:
                    continue
                tr = P["trips"][tid]; R = tr["rules"][rule]
                m = np.array([which(tr["line"], q, k) for q, k in enumerate(P["keys"][tr["line"]])])
                st = R["status"][m]; gg = R["gap"][m][st != 2]
                g.append(gg); tmax.append(gg.max() if len(gg) else 0.0)
            g = np.concatenate(g); tmax = np.array(tmax)
            print(f"   {rule:<7}{len(g):>9}" + "".join(f"{100 * np.mean(g > t):>7.2f}%" for t in (30, 45, 60))
                  + "".join(f"{100 * np.mean(tmax > t):>10.1f}%" for t in (45, 60)))
