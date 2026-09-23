"""Item 3: stop passage times at the turnaround stops, R1(T) vs R2(T) (and R0 vs R2), and the passages
R0 drops (gap over 60 s, or missing) that R1 recovers. Poor-fit trips excluded. All service days.
A line's first and last stop are left out (Lacivert starts and ends at doguYurtlar; its trips' first
kept fix is 110-320 m in, so those passages are trip-boundary effects, the same under every rule).
Usage: TP_DATA=... python passage_times.py > out/passage_times.txt   (after passages_all.py)
"""
import os, sys, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

P = pickle.load(open(os.path.join(tl.TP_DATA, "passages.pkl"), "rb"))
P["keys_nst"] = {l: sorted({k[0] for k in ks}) for l, ks in P["keys"].items()}
STOPS = ["odtukentKavsak", "isaOutbound", "havacilik", "isaInbound", "doguYurtlar", "isBank", "a1Kapisi"]
GRI = {"Gri Ring Sabah", "Gri Ring Akşam"}


def wanted(line, key):
    k, stop, occ, kind, s = key
    if stop not in STOPS:
        return False
    if stop == "a1Kapisi" and line not in GRI:
        return False
    if k == 0 or k == len(P["keys_nst"][line]) - 1:   # first / last stop of the line (Lacivert's doguYurtlar)
        return False
    return True


def collect(T):
    """{(line, stop, occ, kind): dict of lists/counters}"""
    acc = collections.defaultdict(lambda: {"d12": [], "d02": [], "e02": [], "late12": 0, "n": 0, "st": collections.Counter()})
    for tid, tr in P["trips"].items():
        if tr["how"] == "poor-fit":
            continue
        keys = P["keys"][tr["line"]]
        R0, R1, R2 = (tr["rules"][x] for x in ("R0", f"R1_{T}", f"R2_{T}"))
        for q, key in enumerate(keys):
            if not wanted(tr["line"], key):
                continue
            a = acc[(tr["line"], key[1], key[2], key[3])]
            a["n"] += 1
            s0, s1, s2 = R0["status"][q], R1["status"][q], R2["status"][q]
            a["st"][("R0", s0)] += 1; a["st"][("R1", s1)] += 1; a["st"][("R2", s2)] += 1
            if s1 == 0 and s2 == 0:
                a["d12"].append(abs(R1["t"][q] - R2["t"][q]))
                a["late12"] += int(R1["t"][q] - R2["t"][q] > 30)
            if s0 == 0 and s2 == 0:
                a["d02"].append(abs(R0["t"][q] - R2["t"][q]))
                a["e02"].append(R0["t"][q] - R2["t"][q])
            if s0 != 0 and s1 == 0:
                a["st"]["recovered"] += 1
                a["st"][("recovered", "gap" if s0 == 1 else "missing")] += 1
            if s0 == 0 and s1 != 0:
                a["st"]["lost"] += 1
    return acc


def row(label, groups, acc):
    d12 = sum((acc[g]["d12"] for g in groups), []); d02 = sum((acc[g]["d02"] for g in groups), [])
    n = sum(acc[g]["n"] for g in groups)
    st = collections.Counter()
    for g in groups:
        st.update(acc[g]["st"])
    q12 = tl.pct(d12, (50, 90, 99)); q02 = tl.pct(d02, (50, 90, 99))
    gt30 = f"{sum(1 for x in d12 if x > 30)}/{sum(acc[g]['late12'] for g in groups)}"
    e = np.array(sum((acc[g]["e02"] for g in groups), []))
    early = e[e < -5]
    ear = f"{len(early)} ({np.median(early):.0f})" if len(early) else "0"
    print(f"  {label:<34}{n:>6}{st[('R0', 0)]:>7}{st[('R1', 0)]:>7}{st[('R2', 0)]:>7}"
          f"   {'/'.join(q12):>16}{gt30:>14}   {'/'.join(q02):>18}   {st['recovered']:>5} ({st[('recovered', 'gap')]} gap, "
          f"{st[('recovered', 'missing')]} missing){st['lost']:>6}   {ear:>12}")


hdr = (f"  {'stop / kind':<34}{'n':>6}{'R0 ok':>7}{'R1 ok':>7}{'R2 ok':>7}   {'|R1-R2| s p50/p90/p99/max':>16}{'>30s/R1 later':>14}"
       f"   {'|R0-R2| p50/p90/p99/max':>18}   R0 not ok, R1 ok    R1 not ok, R0 ok   R0 >5 s before R2 (median s)")
for T in tl.TS:
    acc = collect(T)
    print(f"\n==================== T = {T} m  (R1 = R1_{T}, R2 = R2_{T}; R0 is the same in every block)")
    print("== by stop and kind, all lines pooled (Gri's second havacilik visit pooled with the first)")
    print(hdr)
    for stop in STOPS:
        for kind in ("reached", "departed"):
            g = [k for k in acc if k[1] == stop and k[3] == kind]
            if g:
                row(f"{stop} {kind}", g, acc)
    if T == 25:
        print("\n== per line and visit (T = 25)")
        print(hdr)
        for line in sorted({k[0] for k in acc}):
            for key in P["keys"][line]:
                g = (line, key[1], key[2], key[3])
                if g in acc:
                    row(f"{line[:10]} {key[1]}#{key[2]} {key[3][:4]}", [g], acc)
