"""Loss-condition matrix for ticket 14, on the expected-vehicle replay's state. Color-free throughout (tie=near)."""
import bisect, sys, os
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import WINDOW, stop_dist

S = rule.load()

def free_from(e):
    tau = e.get("tau") or (e.get("also_returning") or (None,))[0]
    if e["kind"] == "assigned" and not e.get("also_returning"):
        return -1e18
    return tau["arrive"] if tau and tau["arrive"] else 1e18

def relose(R, far=None, far_from=3, deadline=None, unlist_free=False):
    out = []
    for r in R:
        if r["outcome"] == "uncovered" or not r["exp"]:
            out.append(r); continue
        D = r["D"]; T = D["T"]; end = T + WINDOW[D["line"]][1] * 60
        s = D["start"]; stop_at = s["ts"] if s else 1e18
        losses = []
        for e in r["exp"]:
            loss = e["loss"]
            ff = max(T, free_from(e))
            P = S["plates"][e["plate"]]
            if far is not None and ff < end:
                t0 = max(T + far_from * 60, ff)
                j = bisect.bisect_left(P["ts"], t0)
                # latest row at t0 counts too
                j = max(0, j - 1) if j > 0 and (j >= len(P["ts"]) or P["ts"][j] > t0) else j
                while j < len(P["ts"]) and P["ts"][j] <= min(end, loss, stop_at):
                    if stop_dist(D["fs"], P["lat"][j], P["lng"][j]) > far:
                        loss = min(loss, max(t0, P["ts"][j])); break
                    j += 1
            if deadline is not None and ff < end:
                loss = min(loss, ff + deadline * 60)
            if unlist_free and e["kind"] == "assigned" and not e.get("also_returning"):
                L = e["listing"]
                loss = min(loss, max(T, L["t1"] + rule.UNLIST_DELAY))
            losses.append(loss)
        call = max(losses)
        r2 = dict(r, call=call, shown=call)
        for k in ("wrong_s", "delay_s", "wrong_confirm_s"):
            r2.pop(k, None)
        if s:
            if s["ts"] <= call: r2["outcome"] = "tracked_ok"
            else: r2["outcome"] = "false_ghost"; r2["wrong_s"] = s["ts"] - call
        else:
            r2["outcome"] = "missed_ghost"; r2["delay_s"] = call - T
        out.append(r2)
    return out

def tally(R):
    c = [r for r in R if r["outcome"] != "uncovered"]
    f = [r for r in c if r["outcome"] == "false_ghost"]
    m = [r for r in c if r["outcome"] == "missed_ghost"]
    return len(c), len(f), len(m), sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60

F15 = dict(tol_lo=0, tol_hi=9, idle="near_next")
rows = []
for bname, base in (("draft", {}), ("+15 (0-9, idle near)", F15)):
    for lname, kw, extra in (
        ("no new loss", {}, {}),
        ("unlisted after arriving", dict(unlist="arrived"), {}),
        ("  + back in garage later", dict(unlist="arrived", garage_any=True), {}),
        ("  + >1.5 km at +3 (as measured)", dict(unlist="arrived", garage_any=True, far=1500), {}),
        ("  + >1.5 km any time from +3, free only", dict(unlist="arrived", garage_any=True), dict(far=1500)),
        ("  + >1 km any time from +3, free only", dict(unlist="arrived", garage_any=True), dict(far=1000)),
        ("  + >1.5 km any time from T, free only", dict(unlist="arrived", garage_any=True), dict(far=1500, far_from=0)),
        ("  + >1.5 km +3 + assigned unlisted", dict(unlist="arrived", garage_any=True), dict(far=1500, unlist_free=True)),
        ("  + >1.5 km +3 + free 5 min deadline", dict(unlist="arrived", garage_any=True), dict(far=1500, deadline=5)),
        ("  + >1.5 km +3 + free 7 min deadline", dict(unlist="arrived", garage_any=True), dict(far=1500, deadline=7)),
        ("  + deadline 5, crude (as measured)", dict(unlist="arrived", garage_any=True, far=1500, deadline=5), {}),
    ):
        R = rule.replay(S, tie="near", **base, **kw)
        if extra:
            R = relose(R, **extra)
        n, f, m, fm, mm = tally(R)
        print("%-22s %-42s n=%d false %3d missed %3d  wrong min %4.0f + %5.0f = %5.0f" % (bname, lname, n, f, m, fm, mm, fm + mm))
