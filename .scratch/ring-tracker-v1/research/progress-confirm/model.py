"""The start rule with a pluggable step 5, live and nightly (ticket 24). Imported by progress.py and dogu.py.

Reuses unchanged:
- research/live-start-declined/base.py: loads ticket 08's import (ticket 19's load.py) and asserts ticket 19's
  numbers. Only its two paths are pointed at this folder (extract/union -> ticket 19's extract, never written;
  extract/cache.pkl, gitignored).
- research/live-start-declined/declined.py: scan_after, window_dep and the live model's rules, reimplemented
  here with the check as a parameter. With the 60% check the model must give declined.py's numbers (asserted).
- research/undecided-start-sequencing/undecided.py: decide(), ticket 19's nightly rule, with its module-level
  drove_check swapped for the check under test. With the 60% check it gives ticket 19's numbers (asserted).
- pclib.py: ticket 17's projection and stop positions.

A check (step 5) looks at the fixes from the leave-event on, in the same listing, and confirms at the first fix
that meets its test. Before that, the check fails at the first of:
- 25 min after the leave-event (every check);
- back: ticket 18's drove_check stops at a later fix within 150 m. The ticket's Q3 fix stops at a later fix
  within 150 m, or within 200 m once the vehicle has been over 200 m out (declined.py's trigger b);
- garage: the first fix of a >= 2 min stay in the polygon (ticket 14), only with the Q3 fix;
- off route: optional, k fixes in a row that the projection drops (over 80 m from the path in its window);
- the listing closes (the loop runs out of fixes).
After the confirm point the check is drove_check's: lost at a garage fix, arrived at a fix within 200 m.
Optional veto (a take-back after the confirm point): until s reaches the veto point, k fixes in a row that the
projection drops take the start back, as if it had failed. The listing closing or 25 min passing before the
veto point keeps the start.

The projection is ticket 17's rule, fed the fixes from the one before the leave-event (the last fix within 150 m
of the first stop) to 25 min after the leave-event, in the same listing ("seeded"). Seeding gives the
leave-event fix the window max(400 m, 30 m/s x the time since that fix) instead of the 1,500 m ticket 17 gives a
trip's first fix, which drops a leave-event fix that comes after a gap. Unseeded, the projection starts at the
leave-event fix.
"""
import collections
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RESEARCH = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(RESEARCH, "live-start-declined"))
sys.dont_write_bytecode = True

import base  # noqa: E402

base.ROWS = os.path.join(HERE, "extract", "union", "rows.csv")
base.CACHE = os.path.join(HERE, "extract", "cache.pkl")
import declined as DEC  # noqa: E402
from base import EVABUILD, UNDEC  # noqa: E402

import starts as T18  # noqa: E402
from common import GROUP_FIRST, LINE_GROUP, MAXDIST, hm  # noqa: E402
from starts import ARRIVE, CONFIRM_WITHIN, FIRST_DAY, FIRST_STOPS, LAST_DAY, NEAR, OPEN_CAP  # noqa: E402

import pclib as PC  # noqa: E402

GROUP_LINES = {"SK": ["yellow-red"], "GRAY": ["gray-day", "gray-night"], "KAH": ["brown"], "MOR": ["purple"],
               "LAC": ["blue"]}


class Rule:
    """kind: 'straight' (0.6 x the group's farthest-stop distance, straight-line) or 'progress' (s passes a target).
    target: {line id: s} for progress. q3: garage entry and back within 200 m fail the check before it confirms
    (else drove_check's back within 150 m only). garage: garage entry fails the check (defaults to q3).
    offroute: k consecutive dropped fixes fail the check (None: off); off_lines: restrict offroute to these lines.
    veto: {line id: s}, veto_k: k consecutive dropped fixes after the confirm point and before s reaches the veto
    point take the start back. seed: start the projection at the fix before the leave-event."""

    def __init__(self, name, kind, target=None, q3=True, garage=None, offroute=None, off_lines=None, veto=None,
                 veto_k=3, seed=True, note=""):
        self.name, self.kind, self.target, self.q3 = name, kind, target, q3
        self.garage = q3 if garage is None else garage
        self.offroute, self.off_lines, self.note = offroute, off_lines, note
        self.veto, self.veto_k, self.seed = veto or {}, veto_k, seed

    def thr(self, group, lid):
        return 0.6 * MAXDIST[group] if self.kind == "straight" else self.target[lid]


def stop_target(n_by_line):
    return {lid: PC.STOP_S[lid][n - 1][1] for lid, n in n_by_line.items()}


def frac_target(f):
    return {lid: f * PC.LENGTH[lid] for lid in PC.NAME}


def uniform(n):
    return {lid: n for lid in PC.NAME}


# ---------------------------------------------------------------- data

class Data:
    def __init__(self):
        self.plates, self.info, self.events, self.zero_days = base.load_import()
        self.plate_of = {id(P): p for p, P in self.plates.items()}
        self.proj = {}
        self.ev_by_key = {(e["plate"], e["i"]): e for e in self.events}

    def line_for(self, p, i, group):
        """The line a start of this group would drive: the one whose departure window holds the leave-event
        (gray splits into Gri Sabah and Gri Akşam this way). Gray outside every window: Gri Sabah."""
        if len(GROUP_LINES[group]) == 1:
            return GROUP_LINES[group][0]
        P = self.plates[p]
        e = self.ev_by_key.get((p, i))
        day = e["day"] if e else T18.service_day(P["ts"][i])
        dep = DEC.window_dep(day, group, P["ts"][i])
        return dep[1] if dep else GROUP_LINES[group][0]

    def projection(self, p, i, lid, seed=True):
        """Ticket 17's projection of the fixes from leave-event index i on, in the same listing, up to 25 min,
        seeded with the fix before the leave-event (see the module docstring). Returns (s_cum, kept, s_fix)
        indexed by j - i."""
        key = (p, i, lid, seed)
        if key not in self.proj:
            P = self.plates[p]
            T, LID = P["ts"], P["lid"]
            n = len(T)
            j = i
            while j < n and LID[j] == LID[i] and T[j] - T[i] <= CONFIRM_WITHIN:
                j += 1
            a = i - 1 if seed and i > 0 and LID[i - 1] == LID[i] else i
            R = PC.project(lid, P["lat"][a:j], P["lng"][a:j], T[a:j])
            k = i - a
            self.proj[key] = (R.s_cum[k:].copy(), R.kept[k:].copy(), R.s_fix[k:].copy())
        return self.proj[key]

    def unlist_t(self, p, i):
        P = self.plates[p]
        return self.info["listings"][p][P["lid"][i]]["t1"]

    # ------------------------------------------------------------ the check

    def check(self, rule, p, i, fs, group, lid):
        """Run step 5 from leave-event index i. Returns a dict:
        conf (fix index or None), why (failure reason), t_known (when the failure is known), tup (drove_check's
        (conf, arr, lost, end) or None), s_max (progress reached before the check ended), dropped (fixes the
        projection dropped before it ended), max_off (longest run of dropped fixes), d_max (farthest straight-line
        distance from the first stop before it ended), end_j (the fix it ended at: confirm, or the failing fix;
        the listing's last fix when the listing closes)."""
        P = self.plates[p]
        T, GAR, LID, d = P["ts"], P["gar"], P["lid"], P["D"][fs]
        n = len(T)
        thr = rule.thr(group, lid)
        if rule.kind == "progress":
            S, K, _ = self.projection(p, i, lid, rule.seed)
        been_out = d[i] > ARRIVE
        conf = why = t_known = None
        off = max_off = dropped = 0
        s_max = d_max = 0.0
        use_off = rule.offroute and rule.kind == "progress" and (rule.off_lines is None or lid in rule.off_lines)
        j = i
        while j < n and LID[j] == LID[i]:
            if T[j] - T[i] > CONFIRM_WITHIN:
                why, t_known = "25 min", T[i] + CONFIRM_WITHIN
                break
            if j > i:
                if d[j] <= NEAR or (rule.q3 and d[j] <= ARRIVE and been_out):
                    why, t_known = ("back within 200 m" if rule.q3 else "back within 150 m"), T[j]
                    break
            if rule.garage and GAR[j]:
                why, t_known = "enters the garage", T[j]
                break
            d_max = max(d_max, d[j])
            if rule.kind == "straight":
                ok = d[j] >= thr
            else:
                s_max = S[j - i]
                ok = S[j - i] >= thr
                if not K[j - i]:
                    off += 1
                    dropped += 1
                    max_off = max(max_off, off)
                else:
                    off = 0
            if ok:
                conf = j
                break
            if use_off and off >= rule.offroute:
                why, t_known = "off route", T[j]
                break
            if d[j] > ARRIVE:
                been_out = True
            j += 1
        else:
            why, t_known = "listing closes", self.unlist_t(p, i)
            j -= 1
        out = {"conf": conf, "why": why, "t_known": t_known, "s_max": s_max, "dropped": dropped, "max_off": max_off,
               "tup": None, "thr": thr, "lid": lid, "d_max": d_max, "end_j": min(j, n - 1)}
        if conf is None:
            return out
        arr = lost = None
        j = conf + 1
        while j < n and LID[j] == LID[i]:
            if GAR[j]:
                lost = "garage"
                break
            if d[j] <= ARRIVE:
                arr = j
                break
            j += 1
        if arr is None and lost is None:
            lost = "unlisted"
        end = arr if arr is not None else min(j, n - 1)
        if rule.kind == "progress" and lid in rule.veto:
            off = 0
            j = conf + 1
            while (j <= end and j < n and LID[j] == LID[i] and T[j] - T[i] <= CONFIRM_WITHIN
                   and S[j - i] < rule.veto[lid]):
                off = 0 if K[j - i] else off + 1
                if off >= rule.veto_k:
                    out.update(conf=None, why="off route after confirm", t_known=T[j], vetoed=conf,
                               s_max=S[j - i], end_j=j)
                    return out
                j += 1
        out["tup"] = (conf, arr, lost, end)
        return out

    # ------------------------------------------------------------ nightly (ticket 19's decide, check swapped)

    def nightly(self, rule, step4=True):
        """Nightly: rule C/alt (steps 1-5) or, without step 4, B/live-alt. Returns (starts, verdicts): decide()'s
        start dicts, each with 'chk' (the check's result) and 'line'; verdicts = {event number: (why, check result
        or None)}, copied because the next decide() run overwrites the events' own record."""
        res = {}

        def drove(P, d, i, group):
            p = self.plate_of[id(P)]
            fs = GROUP_FIRST[group]
            r = self.check(rule, p, i, fs, group, self.line_for(p, i, group))
            res[(p, i)] = r
            return r["tup"]

        saved = UNDEC.drove_check
        UNDEC.drove_check = drove
        try:
            run = ("C", "alt") if step4 else ("B", "live-alt")
            st = UNDEC.decide(self.plates, self.events, *run)
        finally:
            UNDEC.drove_check = saved
        for s in st:
            s["chk"] = res[(s["plate"], s["i"])]
            s["line"] = s["chk"]["lid"]
        verdicts = {e["n"]: (e["why"].get(run), res.get((e["plate"], e["i"]))) for e in self.events}
        return st, verdicts

    # ------------------------------------------------------------ live (declined.py's model, check swapped)

    def live(self, rule, cap=OPEN_CAP):
        """Live: steps 1-3 at each leave-event publish "departed"; the sequencing trip opens there (a start whose
        first stop a running rival crosses opens none: Lacivert); step 5 runs as the fixes come. A published start
        that fails is taken back when the failure is known, and its trip closes then. Returns the published
        starts, each with 'ok', 'chk' and the declined.py fields used by the report."""
        by_plate = collections.defaultdict(list)
        for e in self.events:
            by_plate[e["plate"]].append(e)
        pubs = []
        for p, evs in by_plate.items():
            P = self.plates[p]
            D = P["D"]
            T = P["ts"]
            skip_until = {fs: -1 for fs in FIRST_STOPS}
            open_until, open_by = -1, None
            for e in evs:
                rec = {"why": None, "blocked": None, "pub": None}
                e.setdefault("M", {})[rule.name] = rec
                i, fs = e["i"], e["fs"]
                if i < skip_until[fs]:
                    rec["why"] = "already started here on this trip"
                    continue
                if e["ts"] > open_until:
                    open_by = None
                cands, inwin = e["cands"], e["inwin"]
                group, why = None, None
                if not cands:
                    why = "no group starts here today"
                elif len(inwin) > 1:
                    why = "ambiguous"
                elif inwin:
                    group = inwin[0]
                else:
                    why = "outside every departure window"
                if group and open_by is not None:
                    rec["why"], rec["blocked"] = "sequencing", open_by
                    continue
                if group is None:
                    rec["why"] = why
                    continue
                lid = self.line_for(p, i, group)
                r = self.check(rule, p, i, fs, group, lid)
                sc = DEC.scan_after(P, D[fs], i, self.unlist_t(p, i))
                pub = {"plate": p, "i": i, "ts": e["ts"], "fs": fs, "group": group, "day": e["day"], "ei": e["n"],
                       "e": e, "chk": r, "scan": sc, "lid": P["lid"][i], "line": lid,
                       "wdep": DEC.window_dep(e["day"], group, e["ts"]), "ok": r["conf"] is not None,
                       "opens": not e["rivals"]}
                if pub["ok"]:
                    conf, arr, lost, end = r["tup"]
                    pub.update(confirm=T[conf], arrive=T[arr] if arr is not None else None, lost=lost, end_i=end)
                    skip_until[fs] = arr if arr is not None else max(end, i + 1)
                pubs.append(pub)
                rec["pub"] = pub
                if not pub["opens"]:
                    continue
                cands_t = [e["ts"] + cap]
                if pub["ok"]:
                    cands_t.append(T[pub["end_i"]])
                    for k in ("garage", "back"):
                        if sc[k] is not None and sc[k] < r["conf"]:
                            cands_t.append(T[sc[k]])
                else:
                    cands_t += [sc["unlist_t"], r["t_known"]]
                    for k in ("garage", "back"):
                        if sc[k] is not None:
                            cands_t.append(T[sc[k]])
                open_until, open_by = min(cands_t), pub
        pubs.sort(key=lambda s: s["ts"])
        return pubs


def in_range(s):
    return FIRST_DAY <= s["day"] <= LAST_DAY


def summary(starts, zero_days):
    """(starts, invented, tracked, departures), deps — base.summary on copies, so the inputs keep no 'dep'."""
    cp = [dict(s) for s in starts]
    got, deps = base.summary(cp, zero_days)
    for s, c in zip(starts, cp):
        s["dep"] = c["dep"]
    return got, deps
