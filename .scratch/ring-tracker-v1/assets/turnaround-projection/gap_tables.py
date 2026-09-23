"""Item 4: fix-gaps.md's passage-gap tables rerun under R0 and R1(T) (and R2_25 for reference).
Same scope as fix-gaps.md: its four periods, holidays / unknown-schedule days / logger downtime left out,
poor-fit trips left out, passages that cannot be derived (no kept fix on one side) not counted.
Intermediate stops = every stop but the line's first and last. Trips touched = share of trips with at
least one intermediate-stop passage whose gap is over the threshold.
Usage: TP_DATA=... python gap_tables.py > out/gap_tables.txt   (after passages_all.py)
"""
import os, sys, json, pickle, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

SCHED = json.load(open(os.path.join(tl.DATA, "schedule.json")))
PERIODS = [("fall-early", "2025-09-29", "2025-11-02"), ("fall-fast", "2025-11-03", "2026-01-17"),
           ("spring", "2026-02-16", "2026-06-19"), ("summer", "2026-07-13", "2026-09-13")]
DOWN = [("2026-01-18", "2026-02-15"), ("2026-07-06", "2026-07-12")]
THR = (30, 45, 60)
RULES = ["R0", "R1_15", "R1_25", "R1_40", "R2_25"]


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


P = pickle.load(open(os.path.join(tl.TP_DATA, "passages.pkl"), "rb"))
last_k = {l: max(k[0] for k in ks) for l, ks in P["keys"].items()}
REG = {l: [tl.region_of(l, k[4]) for k in ks] for l, ks in P["keys"].items()}
use = []
for tid, tr in P["trips"].items():
    if tr["how"] == "poor-fit" or excluded(tr["day"]) or period_of(tr["day"]) is None:
        continue
    use.append((tid, period_of(tr["day"])))
print(f"trips used: {len(use)} (" + ", ".join(f"{n} {sum(1 for _, p in use if p == n)}" for n, _, _ in PERIODS) + ")")

SCOPES = [("spring+summer", {"spring", "summer"})] + [(n, {n}) for n, _, _ in PERIODS] + [("all four periods", {n for n, _, _ in PERIODS})]


def table(which, label):
    print(f"\n== {label}")
    print(f"  {'scope':<18}{'rule':<7}{'passages':>9}{'missing':>9}" + "".join(f"{'>' + str(t) + ' s':>8}" for t in THR)
          + f"{'trips':>7}" + "".join(f"{'trips >' + str(t):>11}" for t in THR))
    for sname, pers in SCOPES:
        for rule in RULES:
            g = []; miss = 0; tmax = []
            for tid, per in use:
                if per not in pers:
                    continue
                tr = P["trips"][tid]; R = tr["rules"][rule]
                keys = P["keys"][tr["line"]]
                m = np.array([which(tr["line"], q, k) for q, k in enumerate(keys)])
                st = R["status"][m]; gp = R["gap"][m]
                miss += int(np.sum(st == 2))
                gg = gp[st != 2]
                g.append(gg); tmax.append(gg.max() if len(gg) else 0.0)
            g = np.concatenate(g); tmax = np.array(tmax)
            print(f"  {sname:<18}{rule:<7}{len(g):>9}{miss:>9}" + "".join(f"{100 * np.mean(g > t):>7.2f}%" for t in THR)
                  + f"{len(tmax):>7}" + "".join(f"{100 * np.mean(tmax > t):>10.1f}%" for t in THR))


table(lambda l, q, k: 0 < k[0] < last_k[l], "intermediate stops (fix-gaps.md: spring+summer R0 >45 s 0.60% / >60 s 0.38%; trips 7.9% / 4.3%)")
table(lambda l, q, k: 0 < k[0] < last_k[l] and REG[l][q] != "other", "intermediate stops inside a turnaround (havacilik, doguYurtlar, a1Kapisi stretches)")
table(lambda l, q, k: 0 < k[0] < last_k[l] and REG[l][q] == "other", "intermediate stops outside the turnarounds")
