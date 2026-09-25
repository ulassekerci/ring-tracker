#!/usr/bin/env python3
"""Items 1 and 7 at doguYurtlar: can progress along Lacivert's own path do step 4's job? (ticket 24)

Usage: python3 dogu.py > out/dogu.txt      (needs numpy; about 3 min)

Every check here is the Lacivert check alone, run from the leave-event as if steps 1-3 had passed: the fixes
from the leave-event on, projected onto Lacivert's path (model.py: ticket 17's R4(15), heading B, D = 15 m, seeded), with
model.py's failure conditions (25 min, back within 200 m, garage, listing closes, and optionally off route).

Sets of leave-events at doguYurtlar, service days 2025-09-25..2026-09-13 with a timetable:
- 2026-06-10 17:58:19 06 DN 6789: live's one invented start (step 4 rejects it nightly).
- The 87: leave-events inside a Lacivert window that nightly sequencing refuses because a Sarı-Kırmızı trip is
  open (ticket 19 §2: 86 are Sarı->Kırmızı section switches, 1 a Lacivert-shaped trip after a Sarı section).
- Every leave-event at doguYurtlar, by the upstream color family of the vehicle in the 10 min after it
  (Sarı-Kırmızı, Mor, gray, Lacivert). Colors are only a reference: ticket 18 found them mostly right.
- Real Lacivert starts: nightly C/alt's Lacivert starts with a departure (ticket 19), for the cost of a trigger.

Two live take-back triggers (item 7), both on k fixes in a row that the projection drops (over 80 m from every pass
of the path in its window; with k <= 5 before the projection widens its window to 3,000 m):
- off route: the check confirms at teknokent (N=10) and fails at the k-th dropped fix before it;
- veto: the check confirms at kkm (N=3) and a start is taken back at the k-th dropped fix after the confirm,
  until s reaches teknokent (model.py's veto).
"""
import collections
import datetime as dt
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import model as M  # noqa: E402
import pclib as PC  # noqa: E402
from model import base, hm  # noqa: E402

FS = "doguYurtlar"
LAC = "blue"
CASE = (dt.date(2026, 6, 10), "17:58:19", "06 DN 6789")


def lac_rules():
    R = []
    for n in (2, 3, 5, 6, 7, 9, 10, 11):
        R.append(M.Rule("N=%d %s" % (n, PC.STOP_S[LAC][n - 1][0]), "progress", {LAC: PC.STOP_S[LAC][n - 1][1]}))
    for f in (0.2, 0.3, 0.4, 0.5, 0.6):
        R.append(M.Rule("f=%.1f" % f, "progress", {LAC: f * PC.LENGTH[LAC]}))
    t10 = {LAC: PC.STOP_S[LAC][9][1]}
    for k in (2, 3, 4, 5):
        R.append(M.Rule("N=10, off %d" % k, "progress", t10, offroute=k))
    for k in (2, 3, 4, 5):
        R.append(M.Rule("N=3, veto %d" % k, "progress", {LAC: PC.STOP_S[LAC][2][1]}, veto=t10, veto_k=k))
    R.append(M.Rule("60%", "straight", q3=False))
    R.append(M.Rule("60%+Q3", "straight", q3=True))
    return R


def res_str(D, e, r):
    P = D.plates[e["plate"]]
    if r.get("vetoed") is not None:
        return "confirms %.1f, back %.1f min" % ((P["ts"][r["vetoed"]] - e["ts"]) / 60, (r["t_known"] - e["ts"]) / 60)
    if r["conf"] is not None:
        return "confirms %.1f min" % ((P["ts"][r["conf"]] - e["ts"]) / 60)
    return "fails %.1f min (%s)" % ((r["t_known"] - e["ts"]) / 60, r["why"])


def veto_kept(D, r, e, x):
    """Why the veto let a confirmed start stand: what ended its scan first."""
    p, i = e["plate"], e["i"]
    P = D.plates[p]
    T, LID = P["ts"], P["lid"]
    S, K, _ = D.projection(p, i, LAC, r.seed)
    conf, arr, lost, end = x["tup"]
    j, off, dropped = conf + 1, 0, 0
    while True:
        if j > end or j >= len(T) or LID[j] != LID[i]:
            if arr is not None and j > arr:
                return "back at the first stop"
            return "enters the garage" if lost == "garage" else "listing closes"
        if T[j] - T[i] > M.CONFIRM_WITHIN:
            return "25 min"
        if S[j - i] >= r.veto[LAC]:
            return "reached teknokent after dropped fixes" if dropped else "reached teknokent on the path"
        if not K[j - i]:
            dropped += 1
        j += 1


def main():
    D = M.Data()
    base.reproduce(D.plates, D.events, D.zero_days)  # asserts ticket 19; C/alt runs last, its verdicts stay
    key = ("C", "alt")
    ev = [e for e in D.events if e["fs"] == FS and e["has_timetable"] and M.FIRST_DAY <= e["day"] <= M.LAST_DAY]
    seq87 = [e for e in ev if e["inwin"] == ["LAC"] and e["why"].get(key, "").startswith("sequencing")]
    case = [e for e in ev if (e["day"], hm(e["ts"]), e["plate"]) == CASE]
    assert len(case) == 1
    case = case[0]
    night = base.UNDEC.decide(D.plates, D.events, "C", "alt")
    got, deps = M.summary(night, D.zero_days)
    assert got == (6387, 0, 6387, 10061)
    real_lac = [s for s in night if s["group"] == "LAC" and M.in_range(s) and s["dep"]]
    rules = lac_rules()

    print("# dogu.py: the Lacivert check alone at doguYurtlar (ticket 24)")
    print("Leave-events at doguYurtlar on days with a timetable: %d. The 87 (nightly sequencing refuses; asserted): %d."
          % (len(ev), len(seq87)))
    assert len(seq87) == 87
    fams = collections.Counter(e["fam"] for e in ev)
    print("By upstream color family: %s" % ", ".join("%s %d" % kv for kv in fams.most_common()))
    print("Real Lacivert starts (nightly C/alt, with a departure): %d" % len(real_lac))
    print("Lacivert stops (s along its path): %s" % ", ".join("%d %s %.0f" % (k + 1, st, s)
                                                            for k, (st, s) in enumerate(PC.STOP_S[LAC][:12])))

    # ---------------------------------------------------------------- 1. confirms per set
    print("\n## 1. How often the Lacivert check confirms, per set of leave-events")
    print("  A confirm on a vehicle that is not driving Lacivert is what step 4 exists to stop.")
    print("  real Lacivert = the check on nightly's real Lacivert starts (it should confirm all).")
    groups = ["SK", "MOR", "GRAY", "LAC", "?"]
    hdr = "  %-16s %-26s %8s %9s " % ("rule", "2026-06-10 17:58:19", "87 conf", "real LAC") + " ".join(
        "%13s" % ("fam %s" % g) for g in groups)
    print(hdr)
    by_ev = collections.defaultdict(dict)
    for r in rules:
        cnt = collections.Counter()
        tot = collections.Counter()
        for e in ev:
            res = D.check(r, e["plate"], e["i"], FS, "LAC", LAC)
            by_ev[e["n"]][r.name] = res
            tot[e["fam"]] += 1
            if res["conf"] is not None:
                cnt[e["fam"]] += 1
        c87 = sum(1 for e in seq87 if by_ev[e["n"]][r.name]["conf"] is not None)
        rl = [D.check(r, s["plate"], s["i"], FS, "LAC", LAC) for s in real_lac]
        print("  %-16s %-26s %4d/%-3d %4d/%-4d " % (r.name, res_str(D, case, by_ev[case["n"]][r.name]), c87, len(seq87),
                                                  sum(1 for x in rl if x["conf"] is not None), len(rl))
              + " ".join("%13s" % ("%d/%d" % (cnt[g], tot[g])) for g in groups))

    # ---------------------------------------------------------------- 2. the 87 and the case under N=10
    print("\n## 2. The 87 and 2026-06-10 under N=10 (teknokent), without a trigger: progress reached, and how it ended")
    r10 = [r for r in rules if r.name.startswith("N=10 ")][0]
    ends = collections.Counter()
    smax = []
    for e in seq87 + [case]:
        res = by_ev[e["n"]][r10.name]
        ends["confirms" if res["conf"] is not None else res["why"]] += 1
        smax.append(res["s_max"])
    print("  outcome: %s" % dict(ends))
    print("  the farthest s reached: %s m (fork where Kırmızı leaves Lacivert's path: s 3,420-3,490)" % PC.q(smax, 1, "%.0f"))
    print("  Confirms of non-Lacivert vehicles (upstream color) under N=10, by whether the vehicle left the path first:")
    print("  on the path = no fix dropped from the leave-event to the confirm; left and came back = some fixes dropped")
    print("  (s stalled), then a fix within 80 m of the path ahead of s (the window grows 30 m/s off the path);")
    print("  jump = that first fix back already put s past teknokent.")
    how = collections.defaultdict(list)
    listed = []
    for e in ev:
        res = by_ev[e["n"]][r10.name]
        if res["conf"] is None or e["fam"] == "LAC":
            continue
        S, K, SF = D.projection(e["plate"], e["i"], LAC)
        P = D.plates[e["plate"]]
        k = res["conf"] - e["i"]
        prev = max([S[x] for x in range(k) if K[x]] or [0.0])
        offrun = 0
        x = k - 1
        while x >= 0 and not K[x]:
            offrun += 1
            x -= 1
        mins = (P["ts"][res["conf"]] - e["ts"]) / 60
        how[(e["fam"], "left, jump" if offrun else "left and came back" if res["dropped"] else "on the path")].append(mins)
        if e["inwin"] == ["LAC"] or e in seq87:
            listed.append("    %s %s %-10s fam %-4s 87 %-3s confirms %.1f min at s %.0f; before it s %.0f, %d dropped fixes "
                          "in a row (%.1f min)" % (
                              e["day"], hm(e["ts"]), e["plate"], e["fam"], "yes" if e in seq87 else "no", mins, S[k],
                              prev, offrun,
                              (P["ts"][res["conf"]] - P["ts"][res["conf"] - offrun]) / 60 if offrun else 0.0))
    for (fam, h), xs in sorted(how.items()):
        print("    fam %-4s %-18s %5d, confirm min after the leave-event %s" % (fam, h, len(xs), PC.q(xs, 1)))
    print("  of them in a Lacivert window or among the 87 (each):")
    for ln in listed:
        print(ln)

    # ---------------------------------------------------------------- 3. the take-back triggers
    print("\n## 3. Take-back triggers: when they fire, and what they cost")
    print("  off route = N=10 fails at k dropped fixes in a row; veto = N=3 is taken back at k dropped fixes in a row")
    print("  after the confirm, before teknokent. Minutes are from the leave-event. Cost = real Lacivert starts the")
    print("  trigger fails that the same rule without it confirms.")
    r3 = [r for r in rules if r.name.startswith("N=3 ")][0]
    for r in [r for r in rules if r.offroute or r.veto]:
        plain = r10 if r.offroute else r3
        fire = [(by_ev[e["n"]][r.name]["t_known"] - e["ts"]) / 60 for e in seq87 + [case]
                if by_ev[e["n"]][r.name]["why"] in ("off route", "off route after confirm")]
        cf = by_ev[case["n"]][r.name]
        rl = [(s, D.check(r, s["plate"], s["i"], FS, "LAC", LAC), D.check(plain, s["plate"], s["i"], FS, "LAC", LAC))
              for s in real_lac]
        cost = [(s, x) for s, x, y in rl if x["conf"] is None and y["conf"] is not None]
        fam_fire = collections.Counter(e["fam"] for e in ev
                                       if by_ev[e["n"]][r.name]["why"] in ("off route", "off route after confirm"))
        print("  %-12s 2026-06-10: %s; fires on %d of the 87 + 2026-06-10, min %s; fires by fam: %s" % (
            r.name, res_str(D, case, cf), len(fire), PC.q(fire, 1), dict(fam_fire)))
        print("    cost: %d of %d real Lacivert starts" % (len(cost), len(rl)))
        if r.veto:
            kept = collections.Counter()
            for e in ev:
                x = by_ev[e["n"]][r.name]
                if x["conf"] is not None and e["fam"] in ("SK", "GRAY"):
                    kept[(e["fam"], veto_kept(D, r, e, x))] += 1
            print("    fam SK / GRAY events it keeps, by why the veto did not fire: %s" % ", ".join(
                "%s %s %d" % (f, w, c) for (f, w), c in sorted(kept.items())))
            for e in seq87 + [case]:
                x = by_ev[e["n"]][r.name]
                if x["conf"] is not None:
                    print("    kept among the 87: %s %s %s fam %s: %s" % (e["day"], hm(e["ts"]), e["plate"], e["fam"],
                                                                      veto_kept(D, r, e, x)))
        for s, x in cost:
            print("      %s %s %-10s %s, s %.0f, dropped %d, longest run %d" % (
                s["day"], hm(s["ts"]), s["plate"], res_str(D, s, x), x["s_max"], x["dropped"], x["max_off"]))

    # ---------------------------------------------------------------- 4. dropped fixes on real Lacivert trips
    print("\n## 4. Dropped fixes on real Lacivert starts before teknokent (N=10), and fix intervals")
    runs, ivs, drops = [], [], collections.Counter()
    for s in real_lac:
        x = D.check(r10, s["plate"], s["i"], FS, "LAC", LAC)
        drops[x["max_off"]] += 1
        P = D.plates[s["plate"]]
        end = x["conf"] if x["conf"] is not None else s["i"]
        for j in range(s["i"] + 1, end + 1):
            ivs.append(P["ts"][j] - P["ts"][j - 1])
    print("  longest run of dropped fixes before the confirm: %s" % ", ".join("%d: %d" % kv for kv in sorted(drops.items())))
    print("  fix interval, leave-event to confirm: %s s" % PC.q(ivs, 1, "%.0f"))
    ivs_k = collections.Counter(min(v, 61) // 10 * 10 for v in ivs)
    print("  interval buckets (s, 60 = 60+): %s" % ", ".join("%d: %d" % kv for kv in sorted(ivs_k.items())))


if __name__ == "__main__":
    main()
