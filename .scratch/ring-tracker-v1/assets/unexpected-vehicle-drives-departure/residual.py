"""The false ghost buses left after both adopted changes, and two rules that could reach them.

standby: a listed vehicle whose listing assigned nothing and that hasn't started a trip in it is expected for the
first departure, within `win` min of the listing opening, whose first stop is the one nearest the vehicle at that
departure's time (the idle rule's pick, applied to a vehicle that hasn't driven yet).
after: upper bound for letting a listing opened just after the departure time take the departure back.
Run with RING_EXTRACT_DIR=<scratch>/dwell120."""
import bisect, collections, os, sys
EVA = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
sys.path.insert(0, EVA)
import rule, causes
from common import FIRST, LINE_SHORT, WINDOW

S = rule.load()
BASE = dict(unlist="arrived", garage_any=True, far=1500, tie="near", tol_lo=0, tol_hi=9, idle="near_next")


def tally(R):
    c = [r for r in R if r["outcome"] != "uncovered"]
    f = [r for r in c if r["outcome"] == "false_ghost"]
    m = [r for r in c if r["outcome"] == "missed_ghost"]
    return f, m, sum(r["wrong_s"] for r in f) / 60, sum(r["delay_s"] for r in m) / 60


assigned = rule.assign_listings(S, 0, 9, "near")
assigned_lids = set()
for dep, Ls in assigned.items():
    for L in Ls:
        assigned_lids.add((L["plate"], L["k"]))

orig_idle = rule.idle_candidates
WIN = {"v": 60}


def standby(S, D):
    T = D["T"]
    out = []
    for p, Ls in S["listings"].items():
        # listing covering T
        L = None
        for L2 in Ls:
            if L2["t0"] <= T <= L2["t1"]:
                L = L2
                break
        if L is None or (p, L["k"]) in assigned_lids or L["post_gap"]:
            continue
        # no trip started in this listing before T
        k = bisect.bisect_left(S["trip_ts"].get(p, []), T) - 1
        if k >= 0 and S["trips_by_plate"][p][k]["lid"] == L["k"] and S["trips_by_plate"][p][k]["ts"] >= L["t0"]:
            continue
        nxt = [D2 for D2 in S["deps_by_day"][D["day"]] if D2["T"] >= L["t0"]]
        picked = []
        for D2 in nxt:
            if D2["T"] > min(T, L["t0"] + WIN["v"] * 60) or (picked and D2["T"] > picked[0]["T"]):
                break
            if FIRST[D2["line"]] == rule.nearest_first_stop(S, p, D2["T"]):
                picked.append(D2)
        if any(D2 is D for D2 in picked):
            out.append((p, {"lid": L["k"], "arrive": None, "dep": None, "ts": L["t0"]}, L["t0"]))
    return out


def with_standby(S, D, how):
    return orig_idle(S, D, how) + standby(S, D)


def run(tag, **kw):
    p = dict(BASE); p.update(kw)
    R = rule.replay(S, **p)
    f, m, fm, mm = tally(R)
    print("%-34s false %3d missed %3d  wrong min %4.0f + %4.0f" % (tag, len(f), len(m), fm, mm))
    return R, p


R0, p0 = run("adopted + both")
params0 = dict(rule.DEFAULTS); params0.update(p0)

# standby: patch idle_candidates; a standby vehicle rides along as kind "returning" with a stub trip (no arrival)
orig_replay_idle = rule.idle_candidates
for win in (60, 30, 20):
    WIN["v"] = win
    rule.idle_candidates = with_standby
    try:
        R1, p1 = run("+ standby (within %d min of listing)" % win)
    except Exception as ex:
        print("standby failed", repr(ex))
        R1 = None
    rule.idle_candidates = orig_replay_idle
    if R1 is None:
        continue
    b = {(r["D"]["day"], r["D"]["line"], r["D"]["T"]): r for r in R0 if r["outcome"] != "uncovered"}
    moves = collections.Counter()
    newm = []
    for r in R1:
        if r["outcome"] == "uncovered":
            continue
        o = b[(r["D"]["day"], r["D"]["line"], r["D"]["T"])]["outcome"]
        if o != r["outcome"]:
            moves[(o, r["outcome"])] += 1
            if r["outcome"] == "missed_ghost":
                newm.append(r)
    print("   moves:", dict(moves))
    if win == 60:
        for r in newm[:40]:
            D = r["D"]
            exp = ",".join("%s %s" % (e["kind"], e["plate"]) for e in r["exp"])
            print("   new missed %s %-12s %s [%s] noticed +%.1f" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], exp, r["delay_s"] / 60))

# residual false ghosts: detail for listed-after-T and listed > 9 min
print()
f0 = [r for r in R0 if r["outcome"] == "false_ghost"]
by = collections.defaultdict(list)
for r in f0:
    c, d = causes.false_cause(S, r, params0)
    by[c].append((r, d))
for c, rs in by.items():
    print("== %s: %d, wrong min %.1f" % (c, len(rs), sum(r["wrong_s"] for r, _ in rs) / 60))
    for r, d in rs:
        D = r["D"]
        print("   %s %-12s %s  shown %.1f min  %s  plate %s" % (D["day"], LINE_SHORT[D["line"]], D["hhmm"], r["wrong_s"] / 60, d, D["start"]["plate"]))

# upper bound for a listing just after the departure time taking it back: time saved = start - listing open
aft = [r for r, _ in by.get("vehicle listed after the departure time", [])]
saved = 0
for r in aft:
    s = r["D"]["start"]
    L = S["listings"][s["plate"]][s["lid"]]
    saved += (s["ts"] - L["t0"]) / 60
print("\nlisted after T: %d false ghosts, %.1f wrong min; at most %.1f min saved if the listing re-expected the departure"
      % (len(aft), sum(r["wrong_s"] for r in aft) / 60, saved))
