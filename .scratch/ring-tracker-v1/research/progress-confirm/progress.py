#!/usr/bin/env python3
"""Step 5 as progress along the line's own route, against the 60% check (ticket 24).

Usage: python3 progress.py > out/progress.txt      (needs numpy; about 3 min; also writes out/changes.txt
                                                   and out/failures.txt)

Data: ticket 08's import (legacy tables + the 2026-01-18 backup, one observation per fix, listings split at
330 s, 2-min garage stay), service days 2025-09-25..2026-09-13, read through ticket 19's code (model.py).

Runs, for every rule (model.Rule):
- live: steps 1-3 publish "departed" at the leave-event; the sequencing trip opens there (a Lacivert start opens
  none); step 5 is the rule; a failure is taken back, and its trip closed, when the rule knows it failed.
- nightly with step 4: ticket 19's C/alt with step 5 swapped for the rule.
- nightly without step 4: ticket 19's B/live-alt with step 5 swapped (no geometry, so a start whose first stop a
  running rival crosses opens no trip, as live).
Before anything else the script asserts ticket 19's and live-start-declined's numbers, and that the 60% rule run
through model.py gives them exactly.

A start's line: its group's line, gray split into Gri Sabah / Gri Akşam by the departure whose window holds the
leave-event. "Tracked" = departures ticket 01's one-to-one alignment gives a start; "invented" = starts it gives
none. Real trip (for robustness): a start nightly C/alt tracks today, or one of live-start-declined's 11 real
trips that lost their listing (its out/lost_listing.txt, "real:").
"""
import collections
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import model as M  # noqa: E402
import pclib as PC  # noqa: E402
from model import DEC, MAXDIST, base, hm  # noqa: E402

OUT = os.path.join(HERE, "out")
LINES = PC.LINE_ORDER
SH = PC.SHORT
LOST_LISTING = os.path.join(M.RESEARCH, "live-start-declined", "out", "lost_listing.txt")
WHYS = ["enters the garage", "back within 200 m", "back within 150 m", "listing closes", "25 min", "off route",
        "off route after confirm"]


def with_lines(base_n, **per):
    t = M.uniform(base_n)
    for k, v in per.items():
        for lid in {"sk": ["yellow-red", "gray-day", "gray-night"], "kah": ["brown"], "mor": ["purple"],
                    "lac": ["blue"]}[k]:
            t[lid] = v
    return M.stop_target(t)


def rules():
    R = [M.Rule("60%", "straight", q3=False, note="today: ticket 18's drove_check"),
         M.Rule("60%+Q3", "straight", q3=True, note="today's check, failing at garage entry or back within 200 m")]
    for n in (2, 3, 4, 5, 6):
        R.append(M.Rule("N=%d" % n, "progress", M.stop_target(M.uniform(n)), note="every line's Nth stop"))
    R.append(M.Rule("N=3 unseeded", "progress", M.stop_target(M.uniform(3)), seed=False,
                    note="N=3 with the projection started at the leave-event fix (ticket 17's 1,500 m first window)"))
    for f in (0.2, 0.3, 0.4, 0.5, 0.6):
        R.append(M.Rule("f=%.1f" % f, "progress", M.frac_target(f), note="f x the line's path length"))
    for n in (5, 7, 9, 10, 11):
        R.append(M.Rule("N=3, Lac %d" % n, "progress", with_lines(3, lac=n), note="Lacivert's Nth stop, others 3rd"))
    R.append(M.Rule("N=3, Kah/Mor 2, Lac 10", "progress", with_lines(3, kah=2, mor=2, lac=10),
                    note="Kahverengi and Mor at iibf"))
    R.append(M.Rule("N=3, Lac 10, off 3", "progress", with_lines(3, lac=10), offroute=3, off_lines={"blue"},
                    note="C + Lacivert fails at 3 dropped fixes in a row"))
    tek = {"blue": PC.STOP_S["blue"][9][1]}
    for k in (2, 3, 5):
        R.append(M.Rule("N=3, Lac veto %d" % k, "progress", M.stop_target(M.uniform(3)), veto=tek, veto_k=k,
                        note="N=3; a Lacivert start is taken back at %d dropped fixes in a row before teknokent" % k))
    R.append(M.Rule("N=3, veto all 3", "progress", M.stop_target(M.uniform(3)),
                    veto={lid: float("inf") for lid in PC.NAME}, veto_k=3,
                    note="N=3; any start is taken back at 3 dropped fixes in a row before it arrives or 25 min"))
    return R


CAND = ["60%", "60%+Q3", "N=2", "N=3", "N=3 unseeded", "N=3, Lac 10", "N=3, Lac 10, off 3", "N=3, Lac veto 3",
        "N=3, veto all 3", "f=0.2"]


# ---------------------------------------------------------------- helpers

def per_line(starts, deps):
    c = collections.Counter()
    for s in starts:
        if M.in_range(s):
            c[(s["line"], "s")] += 1
            c[(s["line"], "i")] += not s["dep"]
    for d in deps:
        c[(d["line"], "n")] += 1
        c[(d["line"], "t")] += bool(d["start"])
    for k in ("s", "i", "t", "n"):
        c[("all", k)] = sum(c[(lid, k)] for lid in LINES)
    return c


def last_stop(lid, s):
    k = 0
    for n, (_, x) in enumerate(PC.STOP_S[lid], 1):
        if x <= s + 1e-6:
            k = n
    return k


def target_str(rule, lid):
    if rule.kind == "straight":
        return "%.0f m straight-line" % (0.6 * MAXDIST[M.LINE_GROUP[lid]])
    t = rule.target[lid]
    n = last_stop(lid, t)
    return "s %.0f (%s)" % (t, "stop %d %s" % (n, PC.STOP_S[lid][n - 1][0]) if abs(PC.STOP_S[lid][n - 1][1] - t) < 1
                            else "after stop %d %s" % (n, PC.STOP_S[lid][n - 1][0]))


def chk_str(D, p, i, ts, r, rule):
    """One check result as text."""
    P = D.plates[p]
    if r is None:
        return "-"
    if r["conf"] is not None:
        return "confirms %.1f min%s" % ((P["ts"][r["conf"]] - ts) / 60,
                                        "" if rule.kind == "straight" else " at s %.0f" % r["s_max"])
    if r.get("vetoed") is not None:
        return "confirms %.1f min at s >= %.0f, taken back %.1f min (%s) at s %.0f (stop %d)" % (
            (P["ts"][r["vetoed"]] - ts) / 60, r["thr"], (r["t_known"] - ts) / 60, r["why"], r["s_max"],
            last_stop(r["lid"], r["s_max"]))
    reach = ("reached %.0f of %.0f m straight-line" % (r["d_max"], r["thr"]) if rule.kind == "straight"
             else "reached s %.0f of %.0f (stop %d)" % (r["s_max"], r["thr"], last_stop(r["lid"], r["s_max"])))
    return "fails %.1f min, %s; %s" % ((r["t_known"] - ts) / 60, r["why"], reach)


def dep_str(s):
    d = s.get("dep")
    return "%s %s" % (SH[d["line"]], d["hhmm"]) if d else "no departure (invented)"


def lost_listing_real():
    out = set()
    for ln in open(LOST_LISTING):
        if ln.startswith("#") or "| real:" not in ln:
            continue
        f = ln.split()
        out.add((f[0], f[1], " ".join(f[2:5])))
    return out


def q(xs):
    return PC.q(xs, 60.0)


# ---------------------------------------------------------------- main

def main():
    D = M.Data()
    rep = base.reproduce(D.plates, D.events, D.zero_days)
    ref = {run: [(s["plate"], s["ts"], s["group"]) for s in st] for run, (st, _) in rep.items()}
    night_ref = rep[("C", "alt")][0]
    real_night = {(s["plate"], s["i"]) for s in night_ref if M.in_range(s) and s["dep"]}
    real_ll = lost_listing_real()
    assert len(real_ll) == 11, len(real_ll)

    RULES = rules()
    RES = {}
    for rule in RULES:
        pubs = D.live(rule)
        conf = [s for s in pubs if s["ok"]]
        got_l, deps_l = M.summary(conf, D.zero_days)
        n4, v4 = D.nightly(rule, True)
        got4, deps4 = M.summary(n4, D.zero_days)
        n0, v0 = D.nightly(rule, False)
        got0, deps0 = M.summary(n0, D.zero_days)
        RES[rule.name] = {"rule": rule, "pubs": pubs, "conf": conf, "live": (got_l, per_line(conf, deps_l)),
                          "n4": (got4, per_line(n4, deps4)), "n0": (got0, per_line(n0, deps0)),
                          "st4": n4, "st0": n0, "v4": v4, "v0": v0}

    # ---------------------------------------------------------------- 0. baseline
    r60 = RES["60%"]
    assert [(s["plate"], s["ts"], s["group"]) for s in r60["st4"]] == ref[("C", "alt")]
    assert [(s["plate"], s["ts"], s["group"]) for s in r60["st0"]] == ref[("B", "live-alt")]
    pub60 = [s for s in r60["pubs"] if M.in_range(s)]
    fail60 = [s for s in pub60 if not s["ok"]]
    assert (len(pub60), len(fail60)) == (6416, 28)
    assert r60["live"][0] == (6388, 1, 6387, 10061) and r60["n4"][0] == (6387, 0, 6387, 10061)
    dec = DEC.live_publish(D.plates, D.info, D.events, open_at="leave", close_at_takeback=True, key="chk_tb")
    assert [(s["plate"], s["i"], s["ok"]) for s in dec] == [(s["plate"], s["i"], s["ok"]) for s in r60["pubs"]]
    q3 = RES["60%+Q3"]
    fq3 = collections.Counter(s["chk"]["why"] for s in q3["pubs"] if M.in_range(s) and not s["ok"])
    assert fq3 == {"enters the garage": 11, "back within 200 m": 2, "listing closes": 15}, fq3

    print("# progress.py: step 5 as progress along the line's own route (ticket 24)")
    print("Scope: service days %s..%s, ticket 08's import, sequencing cap %d min." % (M.FIRST_DAY, M.LAST_DAY,
                                                                                    M.OPEN_CAP // 60))
    print("\n## 0. Baseline (all asserted)")
    for run in (("B", "live-alt"), ("C", "alt")):
        print("  ticket 19 %s/%-8s %d / %d / %d of %d" % (run + base.summary([dict(s) for s in rep[run][0]],
                                                                            D.zero_days)[0]))
    print("  model.py with the 60% rule: nightly with step 4 = C/alt, without = B/live-alt, start for start;")
    print("  live publishes %d, %d fail step 5; confirmed %d / %d / %d of %d; the same published starts and"
          " outcomes as declined.py's live model (closing at take-back)." % ((len(pub60), len(fail60)) +
                                                                            r60["live"][0]))
    print("  60%+Q3 fails the same 28, split garage 11 / back within 200 m 2 / listing closes 15 (declined.py §2).")

    print("\n## Rules")
    print("  Progress: s along the line's own path (ticket 17's projection, seeded with the fix before the leave-event)")
    print("  reaches the target, within 25 min, before garage entry or back within 200 m (Q3), in the same listing.")
    for rule in RULES:
        print("  %-24s %s. Targets: %s" % (rule.name, rule.note, "; ".join(
            "%s %s" % (SH[lid], target_str(rule, lid)) for lid in LINES)))

    # ---------------------------------------------------------------- 1. totals
    print("\n## 1. Starts / invented / departures tracked of 10,061")
    print("  %-24s %-22s %6s | %-22s | %-22s" % ("rule", "live", "fail", "nightly with step 4", "nightly without step 4"))
    for rule in RULES:
        R = RES[rule.name]
        nf = sum(1 for s in R["pubs"] if M.in_range(s) and not s["ok"])
        print("  %-24s %-22s %6d | %-22s | %-22s" % (rule.name, "%d / %d / %d" % R["live"][0][:3], nf,
                                                     "%d / %d / %d" % R["n4"][0][:3], "%d / %d / %d" % R["n0"][0][:3]))
    print("\n  Per line: starts / invented / tracked (departures)")
    for lid in LINES + ["all"]:
        nd = r60["live"][1][(lid, "n")]
        print("  %s (%d departures)" % (SH.get(lid, "all lines"), nd))
        for rule in RULES:
            R = RES[rule.name]
            cells = ["%4d / %d / %4d" % (R[k][1][(lid, "s")], R[k][1][(lid, "i")], R[k][1][(lid, "t")])
                     for k in ("live", "n4", "n0")]
            print("    %-24s live %s | with 4: %s | without 4: %s" % (rule.name, *cells))

    print("\n  Invented starts, candidate rules (live / with step 4 / without step 4):")
    for name in CAND:
        R = RES[name]
        for mode, st in (("live", R["conf"]), ("with4", R["st4"]), ("w/o4", R["st0"])):
            for s in st:
                if M.in_range(s) and not s["dep"]:
                    same = [x for x in st if M.in_range(x) and x["dep"] and x["group"] == s["group"]
                            and x["day"] == s["day"] and abs(x["ts"] - s["ts"]) <= 30 * 60]
                    print("    %-24s %-5s %s %s %-10s %-12s %s; the group's starts within 30 min: %s" % (
                        name, mode, s["day"], hm(s["ts"]), s["plate"], SH[s["line"]],
                        chk_str(D, s["plate"], s["i"], s["ts"], s["chk"], R["rule"]),
                        ", ".join("%s %s -> %s" % (hm(x["ts"]), x["plate"], x["dep"]["hhmm"]) for x in same) or "none"))

    # ---------------------------------------------------------------- 2. gained / lost
    print("\n## 2. Starts gained (+) and lost (-) against the 60% check, same mode. Every case: out/changes.txt")
    print("  %-24s %-14s %-14s %-14s" % ("rule", "live", "with step 4", "without step 4"))
    ch = open(os.path.join(OUT, "changes.txt"), "w")
    ch.write("# Starts gained (+) and lost (-) against the 60%% check (progress.py), %s..%s\n" % (M.FIRST_DAY, M.LAST_DAY))
    ch.write("# mode: live / with4 (nightly C/alt) / w/o4 (nightly B/live-alt). dep = the departure the start is matched\n")
    ch.write("# to in the run that has it. Then what each rule did with the leave-event: its check's outcome, or why\n")
    ch.write("# steps 1-3 refused it. real = nightly C/alt tracks it today, or one of live-start-declined's 11\n")
    ch.write("# lost-listing real trips. min = minutes after the leave-event.\n")
    ev_by_n = {e["n"]: e for e in D.events}
    for rule in RULES[1:]:
        R = RES[rule.name]
        cnt = []
        ch.write("\n## %s\n" % rule.name)
        for mode in ("live", "with4", "w/o4"):
            if mode == "live":
                a = {(s["plate"], s["i"]): s for s in r60["conf"] if M.in_range(s)}
                b = {(s["plate"], s["i"]): s for s in R["conf"] if M.in_range(s)}
            else:
                k = "st4" if mode == "with4" else "st0"
                a = {(s["plate"], s["i"]): s for s in r60[k] if M.in_range(s)}
                b = {(s["plate"], s["i"]): s for s in R[k] if M.in_range(s)}
            gained = sorted(set(b) - set(a), key=lambda x: b[x]["ts"])
            lost = sorted(set(a) - set(b), key=lambda x: a[x]["ts"])
            cnt.append("+%d -%d" % (len(gained), len(lost)))
            for sign, keys, src in (("+", gained, b), ("-", lost, a)):
                for key in keys:
                    s = src[key]
                    real = key in real_night or (str(s["day"]), hm(s["ts"]), s["plate"]) in real_ll
                    ch.write("%-5s %s %s %s %-10s %-12s %-24s real %-3s | 60%%: %s | %s: %s\n" % (
                        mode, sign, s["day"], hm(s["ts"]), s["plate"], SH[s["line"]], dep_str(s), "yes" if real else "no",
                        outcome(D, r60, mode, s, ev_by_n), rule.name, outcome(D, R, mode, s, ev_by_n)))
        print("  %-24s %-14s %-14s %-14s" % (rule.name, *cnt))
    ch.close()

    # ---------------------------------------------------------------- 3. failures, live
    print("\n## 3. Live: published starts that fail, by what ends the check, and minutes from the leave-event to then")
    print("  (60% without Q3 knows a failure only by back within 150 m, the listing closing, or 25 min.)")
    print("  %-24s %6s | %s" % ("rule", "fails", " | ".join("%-28s" % w for w in WHYS)))
    fo = open(os.path.join(OUT, "failures.txt"), "w")
    fo.write("# Live failures per rule (progress.py). min = minutes after the leave-event when the check fails.\n")
    fo.write("# real = nightly C/alt tracks it today, or one of live-start-declined's 11 lost-listing real trips.\n")
    for rule in RULES:
        R = RES[rule.name]
        fl = [s for s in R["pubs"] if M.in_range(s) and not s["ok"]]
        by = collections.defaultdict(list)
        for s in fl:
            by[s["chk"]["why"]].append(s["chk"]["t_known"] - s["ts"])
        print("  %-24s %6d | %s" % (rule.name, len(fl), " | ".join(
            "%-28s" % ("%d: %s" % (len(by[w]), q(by[w])) if by[w] else "0") for w in WHYS)))
        alltk = [s["chk"]["t_known"] - s["ts"] for s in fl]
        print("  %-24s        all: %s" % ("", q(alltk)))
        fo.write("\n## %s: %d failures, known p50/p90/max %s min\n" % (rule.name, len(fl), q(alltk)))
        for s in fl:
            key = (s["plate"], s["i"])
            real = key in real_night or (str(s["day"]), hm(s["ts"]), s["plate"]) in real_ll
            fo.write("%s %s %-10s %-12s %-6s real %-3s %s\n" % (
                s["day"], hm(s["ts"]), s["plate"], SH[s["line"]], s["wdep"][2] if s["wdep"] else "-",
                "yes" if real else "no", chk_str(D, s["plate"], s["i"], s["ts"], s["chk"], rule)))
    fo.close()
    print("  By line, candidate rules (failures: garage / back / listing closes / 25 min / off route):")
    for name in CAND:
        R = RES[name]
        fl = [s for s in R["pubs"] if M.in_range(s) and not s["ok"]]
        c = collections.Counter((s["line"], s["chk"]["why"]) for s in fl)
        print("    %-24s %s" % (name, ", ".join("%s %d (%s)" % (SH[lid], sum(c[(lid, w)] for w in WHYS), "/".join(
            str(c[(lid, w)]) for w in ("enters the garage", "back within 200 m", "listing closes", "25 min", "off route")))
            for lid in LINES)))

    # ---------------------------------------------------------------- 4. time to confirm
    print("\n## 4. Live: minutes from the leave-event to the confirm point, p50 / p90 / max")
    print("  %-24s %s" % ("rule", " ".join("%-18s" % SH.get(lid, "all") for lid in LINES + ["all"])))
    for rule in RULES:
        R = RES[rule.name]
        cells = []
        for lid in LINES + ["all"]:
            xs = [s["confirm"] - s["ts"] for s in R["conf"] if M.in_range(s) and (lid == "all" or s["line"] == lid)]
            cells.append("%-18s" % q(xs))
        print("  %-24s %s" % (rule.name, " ".join(cells)))

    # ---------------------------------------------------------------- 5. robustness
    print("\n## 5. Robustness: real trips the rule fails live that the 60% check confirms, and the other way")
    print("  real = nightly C/alt tracks it today (6,387), or one of the 11 lost-listing real trips.")
    print("  physically past = a fix within 80 m of the line's path between the target and 1 km beyond it, before")
    print("  the check ended: the vehicle got there but the projection did not credit it.")
    pub_by = {}
    for name in ("60%",):
        for s in RES[name]["pubs"]:
            pub_by[(s["plate"], s["i"])] = s
    for rule in RULES[1:]:
        R = RES[rule.name]
        lost, gained = [], []
        for s in R["pubs"]:
            if not M.in_range(s):
                continue
            key = (s["plate"], s["i"])
            s60 = pub_by.get(key)
            real = key in real_night or (str(s["day"]), hm(s["ts"]), s["plate"]) in real_ll
            if not real or s60 is None:
                continue
            if s60["ok"] and not s["ok"]:
                lost.append(s)
            if s["ok"] and not s60["ok"]:
                gained.append(s)
        causes = collections.Counter()
        for s in lost:
            c = s["chk"]
            if rule.kind == "progress":
                P = D.plates[s["plate"]]
                js = range(s["i"], c["end_j"] + 1)
                lat = [P["lat"][j] for j in js]
                lng = [P["lng"][j] for j in js]
                t = c["thr"]
                near = PC.dist_to_path(c["lid"], lat, lng, t, t + 1000.0).min() <= 80.0
                causes["%s (%s)" % (c["why"], "physically past: projection" if near else "not past")] += 1
            else:
                causes[c["why"]] += 1
        print("  %-24s real trips lost %3d (%s); gained %d" % (rule.name, len(lost), ", ".join(
            "%s %d" % kv for kv in causes.most_common()) or "-", len(gained)))

    print("\n  The 11 lost-listing real trips (live-start-declined item 6): progress along the line before the listing")
    print("  closed, and the rules that confirm them.")
    ll = [s for s in pub60 if (str(s["day"]), hm(s["ts"]), s["plate"]) in real_ll]
    assert len(ll) == 11
    for s in ll:
        S, K, _ = D.projection(s["plate"], s["i"], s["line"])
        c = s["chk"]
        P = D.plates[s["plate"]]
        k = min(len(S), c["end_j"] - s["i"] + 1)
        smax = float(S[:k].max())
        n = last_stop(s["line"], smax)
        who = [rule.name for rule in RULES[1:] if [x for x in RES[rule.name]["pubs"]
                                                   if (x["plate"], x["i"]) == (s["plate"], s["i"]) and x["ok"]]]
        print("    %s %s %-10s %-12s %s: %d fixes, dropped %d; s %.0f = past stop %d %s (%.0f m straight-line); "
              "listing closes %.1f min | confirmed by: %s" % (
                  s["day"], hm(s["ts"]), s["plate"], SH[s["line"]], s["wdep"][2], k, int((~K[:k]).sum()), smax, n,
                  PC.STOP_S[s["line"]][n - 1][0], c["d_max"], (c["t_known"] - s["ts"]) / 60, ", ".join(who) or "none"))

    print("\n  Dropped fixes (over 80 m from the path in the projection's window) before the confirm, real starts,")
    print("  N=3, Lac 10: longest run of dropped fixes, and starts with any")
    R = RES["N=3, Lac 10"]
    for lid in LINES:
        sel = [s for s in R["conf"] if M.in_range(s) and s["line"] == lid and (s["plate"], s["i"]) in real_night]
        runs = collections.Counter(min(s["chk"]["max_off"], 5) for s in sel)
        print("    %-14s %4d starts; longest run 0: %d, 1: %d, 2: %d, 3: %d, 4: %d, 5+: %d" % (
            SH[lid], len(sel), *[runs[k] for k in range(6)]))

    # ---------------------------------------------------------------- 6. garage
    print("\n## 6. The garage hole: the same rules without the explicit garage rule (back within 200 m kept)")
    print("  Starts whose outcome changes when garage entry no longer fails the check, live.")
    for name in ("60%+Q3", "N=2", "N=3", "N=3, Lac 10", "f=0.2"):
        rule = RES[name]["rule"]
        ng = M.Rule(name + " no garage", rule.kind, rule.target, q3=True, garage=False, offroute=rule.offroute,
                    off_lines=rule.off_lines)
        pubs = D.live(ng)
        conf = [s for s in pubs if s["ok"]]
        got, _ = M.summary(conf, D.zero_days)
        a = {(s["plate"], s["i"]): s for s in RES[name]["pubs"] if M.in_range(s)}
        b = {(s["plate"], s["i"]): s for s in pubs if M.in_range(s)}
        diff = [k for k in set(a) | set(b) if (k in a and a[k]["ok"]) != (k in b and b[k]["ok"])]
        print("  %-24s without the garage rule: %d / %d / %d; changes %d" % (name, *got[:3], len(diff)))
        for k in sorted(diff, key=lambda k: (a.get(k) or b.get(k))["ts"]):
            s = b.get(k) or a.get(k)
            P = D.plates[s["plate"]]
            ga = s["scan"]["garage"]
            print("    %s %s %-10s %-12s %s: with the rule %s | without: %s; garage entry %s" % (
                s["day"], hm(s["ts"]), s["plate"], SH[s["line"]], s["wdep"][2] if s["wdep"] else "-",
                chk_str(D, s["plate"], s["i"], s["ts"], a[k]["chk"], rule) if k in a else "not published",
                chk_str(D, s["plate"], s["i"], s["ts"], b[k]["chk"], ng) if k in b else "not published",
                "%.1f min" % ((P["ts"][ga] - s["ts"]) / 60) if ga is not None else "none in the listing"))
    print("\n  Confirmed live starts whose next event is garage entry, not arrival (lost = garage), by rule and line:")
    for name in ("60%", "60%+Q3", "N=2", "N=3", "N=3, Lac 10"):
        c = collections.Counter(s["line"] for s in RES[name]["conf"] if M.in_range(s) and s["lost"] == "garage")
        fast = [s for s in RES[name]["conf"] if M.in_range(s) and s["lost"] == "garage"
                and D.plates[s["plate"]]["ts"][s["end_i"]] - s["confirm"] <= 300]
        print("    %-24s %d (%s); garage entry within 5 min of the confirm: %d%s" % (
            name, sum(c.values()), ", ".join("%s %d" % (SH[k], v) for k, v in c.items()), len(fast),
            "".join("\n      %s %s %-10s %-12s confirms %.1f min, garage %.1f min after it, %s" % (
                s["day"], hm(s["ts"]), s["plate"], SH[s["line"]], (s["confirm"] - s["ts"]) / 60,
                (D.plates[s["plate"]]["ts"][s["end_i"]] - s["confirm"]) / 60, dep_str(s)) for s in fast)))


def outcome(D, R, mode, s, ev_by_n):
    """What run R did with the leave-event of start s, in this mode."""
    rule = R["rule"]
    key = (s["plate"], s["i"])
    e = ev_by_n[s["ei"]]
    if mode == "live":
        rec = e["M"].get(rule.name)
        pub = rec["pub"] if rec else None
        if pub is None:
            why = rec["why"] if rec else "-"
            bl = rec.get("blocked") if rec else None
            if bl:
                why += " (trip of the %s start at %s, %s)" % (SH[bl["line"]], hm(bl["ts"]), "confirmed" if bl["ok"] else "failed")
            return "not published: " + why
        return chk_str(D, s["plate"], s["i"], s["ts"], pub["chk"], rule)
    v = R["v4" if mode == "with4" else "v0"][e["n"]]
    why, c = v
    if c is None or (why and not why.startswith("START") and not why.startswith("no drive")):
        return "refused: %s" % why
    return chk_str(D, s["plate"], s["i"], s["ts"], c, rule)


if __name__ == "__main__":
    main()
