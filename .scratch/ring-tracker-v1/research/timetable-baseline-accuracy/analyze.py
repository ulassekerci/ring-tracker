"""Stage 2: match tracked trips to departures, score the timetable-only placement, compare with a
historical median profile.

Usage: python analyze.py <DATA_DIR> > results.md
Needs <DATA_DIR>/history.pkl and <DATA_DIR>/archive.pkl from project.py.

Definitions (all times Europe/Istanbul):
- Service date = local date of (poll time - 6 h); service minute = minutes since 06:00 of that date.
- Holidays (excluded): every date in docs/ring-data/calendar/holidays.md within the logged year,
  arife half-days and the 2026-05-23..31 bridge included.
- Schedule for a date: temporary-schedule.json inside its range (names mapped, stop minutes reused
  from lines.json), else lines.json. Day rule: see DAY_RULE below.
- Trip track: stage-1 along-route distance s(t). Fixes after the vehicle first comes within 20 m of its
  final along-route position are dropped (the logger keeps trips open while the vehicle idles at the
  last stop). The track is padded with a synthetic point at s=0 (first fix time minus s_first / 4 m/s)
  and at s=L (last kept fix plus (L - s_last) / 4 m/s), because the legacy logger starts a trip ~130-160 m
  past the first stop and often ends it up to ~200 m before the last.
- Scorable trip: line fit not "poor-fit", off-route fixes <= 10 %, s_first <= 500 m,
  L - s_last <= 500 m, no gap between fixes > 300 s.
- Observed departure = time the track passes s = 300 m. Delay vs departure d = observed - (d + timetable
  minutes to 300 m).
- Matching: nearest departure of the same line on that service date; accepted if |delay| <= TOL_MIN.
  If two trips claim one departure, the smaller |delay| wins.
- Position error at minute m (integer, 0..ceil(max(timetable duration, observed end))) since the scheduled
  departure = predicted s - observed s (m). Positive = prediction ahead of the bus.
- Stop arrival error = observed time the track reaches (stop's s - 25 m) - predicted time (min).
  The 25 m keeps a vehicle that halts just short of the stop's projected point from being timed at its
  pull-away. Positive = bus later than predicted. First stop excluded.
- Evaluation minutes end at ceil(max(timetable duration, observed arrival at s=L)).
"""
import pickle, json, sys, os, datetime, zoneinfo, collections, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from geom import build_lines, RING

TZ = zoneinfo.ZoneInfo("Europe/Istanbul")
DATA = sys.argv[1]
TOL_MIN = float(os.environ.get("TOL_MIN", "10"))
V0 = 4.0
ARRIVE_BEFORE_M = 25.0

d = datetime.date
def daterange(a, b):
    while a <= b:
        yield a; a += datetime.timedelta(days=1)

HOLIDAYS = {d(2025, 10, 28), d(2025, 10, 29), d(2026, 1, 1), d(2026, 3, 19), d(2026, 3, 20), d(2026, 3, 21),
            d(2026, 3, 22), d(2026, 4, 23), d(2026, 5, 1), d(2026, 5, 19), d(2026, 7, 15), d(2026, 8, 30)}
HOLIDAYS |= set(daterange(d(2026, 5, 23), d(2026, 5, 31)))
# Legacy logger downtime and restart (check_logger_artifacts.txt section 1): zero rows 2026-01-18..02-07,
# sparse archive-only restart 02-08..15, blank 07-06..12. Excluded like holidays.
LOGGER_DOWN = set(daterange(d(2026, 1, 18), d(2026, 2, 15))) | set(daterange(d(2026, 7, 6), d(2026, 7, 12)))

SEM = json.load(open(os.path.join(RING, "calendar", "semesters.json")))["dates"]
SEM = [(n["name"], d.fromisoformat(n["start_date"]), d.fromisoformat(n["end_date"])) for n in SEM]
TEMP = json.load(open(os.path.join(RING, "calendar", "temporary-schedule.json")))
TEMP_RANGE = (d.fromisoformat(TEMP["start_date"]), d.fromisoformat(TEMP["end_date"]))
NAME_MAP = {"Gri Ring Gündüz": "Gri Ring Sabah", "Gri Ring Gece": "Gri Ring Akşam"}
LINES = build_lines()


def svc_min(hm):
    h, m = map(int, hm.replace(".", ":").split(":"))
    v = h * 60 + m - 360
    return v + 1440 if v < 0 else v


DEFAULT_DEPS = {n: sorted(svc_min(x) for x in L["departures"]) for n, L in LINES.items()}
TEMP_DEPS = {NAME_MAP.get(e["name"], e["name"]): sorted(svc_min(x) for x in e["departures"]) for e in TEMP["schedule"]}


def semester_of(day):
    for n, a, b in SEM:
        if a <= day <= b:
            return n
    return None


def DAY_RULE(line, day):
    """lines.json `weekend: true` = runs on Saturdays/Sundays only, `false` = weekdays only.
    (Default-schedule data: 512 of 525 gray trips are on weekends.) Same rule applied to the temporary schedule."""
    return LINES[line]["weekend"] == (day.weekday() >= 5)


def departures(line, day):
    if not DAY_RULE(line, day):
        return []
    if TEMP_RANGE[0] <= day <= TEMP_RANGE[1]:
        return TEMP_DEPS.get(line, [])
    return DEFAULT_DEPS[line]


def service_day_start(day):
    return datetime.datetime(day.year, day.month, day.day, 6, 0, tzinfo=TZ).timestamp()


# ---------------------------------------------------------------- trip preparation
class Trip:
    pass


def prepare(rec, source):
    t = Trip()
    t.id, t.source, t.line, t.plate = rec["trip_id"], source, rec["line"], rec["plate"]
    L = LINES[t.line]
    t.L = L["path"].length
    t.stop_s = np.array([x["s"] for x in L["stops"]]); t.stop_min = np.array([x["mins"] for x in L["stops"]], float)
    ts = np.asarray(rec["ts"], float); s = np.asarray(rec["s"], float)
    gaps = np.diff(ts)
    t.max_gap = float(gaps.max()) if len(gaps) else 0.0
    t.ok = (rec["line_how"] != "poor-fit" and rec["off_frac"] <= 0.10 and rec["s_first"] <= 500
            and t.L - rec["s_last"] <= 500 and t.max_gap <= 300)
    t.qc = rec["line_how"]
    # the logger keeps a trip open while the vehicle idles at the last stop: cut the track at the first
    # fix within 20 m of its final along-route position, then add the synthetic end point
    k_end = int(np.argmax(s >= s[-1] - 20.0))
    t.idle_end_s = float(ts[-1] - ts[k_end])
    ts, s = ts[:k_end + 1], s[:k_end + 1]
    T = np.concatenate([[ts[0] - s[0] / V0], ts, [ts[-1] + (t.L - s[-1]) / V0]])
    S = np.concatenate([[0.0], s, [t.L]])
    T = T + np.arange(len(T)) * 1e-6  # strictly increasing
    t.T, t.S = T, S
    t.day = datetime.datetime.fromtimestamp(ts[0] - 6 * 3600, TZ).date()
    t.day0 = service_day_start(t.day)
    return t


def time_at(t, targets):
    targets = np.atleast_1d(np.asarray(targets, float))
    idx = np.searchsorted(t.S, targets, side="left")
    idx = np.clip(idx, 1, len(t.S) - 1)
    s0, s1 = t.S[idx - 1], t.S[idx]; t0, t1 = t.T[idx - 1], t.T[idx]
    frac = np.where(s1 > s0, (targets - s0) / np.maximum(s1 - s0, 1e-9), 1.0)
    return t0 + np.clip(frac, 0, 1) * (t1 - t0)


def sched_time_to(line, s):
    L = LINES[line]
    return float(np.interp(s, [x["s"] for x in L["stops"]], [x["mins"] for x in L["stops"]]))


def match(trips):
    """Assign departures. Returns (matched trips, list of nearest-departure delays for all scorable trips)."""
    nearest = []
    claims = collections.defaultdict(list)
    for t in trips:
        t.dep = None
        if not t.ok or t.day in HOLIDAYS or t.day in LOGGER_DOWN:
            continue
        deps = departures(t.line, t.day)
        x = (time_at(t, 300.0)[0] - t.day0) / 60.0
        t.obs300 = x
        if not deps:
            nearest.append((t, None)); continue
        t300 = sched_time_to(t.line, 300.0)
        best = min(deps, key=lambda dm: abs(x - (dm + t300)))
        delay = x - (best + t300)
        nearest.append((t, delay))
        if abs(delay) <= TOL_MIN:
            claims[(t.day, t.line, best)].append((abs(delay), t, delay))
    matched = []
    dup = 0
    for k, v in claims.items():
        v.sort(key=lambda z: z[0])
        _, t, delay = v[0]
        t.dep, t.delay = k[2], delay
        matched.append(t)
        dup += len(v) - 1
    return matched, nearest, dup


# ---------------------------------------------------------------- predictors
class Timetable:
    name = "timetable"
    def pos(self, t, m):
        return np.interp(m, t.stop_min, t.stop_s)
    def arr(self, t):
        return t.stop_min


GRID_STEP = 100.0


def grid_for(line):
    L = LINES[line]
    g = np.arange(0, L["path"].length, GRID_STEP)
    return np.unique(np.concatenate([g, [x["s"] for x in L["stops"]], [L["path"].length]]))


def trip_profile_times(t):
    g = grid_for(t.line)
    dep_epoch = t.day0 + t.dep * 60
    return (time_at(t, g) - dep_epoch) / 60.0


class Profile:
    """Median minutes-since-scheduled-departure to reach each point of a 100 m grid (plus stops),
    keyed by (line, scheduled departure hour). Falls back to (line) when a key has < MIN_N trips."""
    MIN_N = 8
    def __init__(self, name, train):
        self.name = name
        by = collections.defaultdict(list); by_line = collections.defaultdict(list)
        for t in train:
            v = trip_profile_times(t)
            by[(t.line, self.hour(t))].append(v); by_line[t.line].append(v)
        self.tab = {k: self.med(v) for k, v in by.items() if len(v) >= self.MIN_N}
        self.tab_line = {k: self.med(v) for k, v in by_line.items()}
        self.n_train = len(train)
        self.fallbacks = 0
    @staticmethod
    def hour(t):
        return ((t.dep + 360) // 60) % 24
    @staticmethod
    def med(v):
        p = np.median(np.vstack(v), axis=0)
        return np.maximum.accumulate(p) + np.arange(len(p)) * 1e-6
    def prof(self, t):
        p = self.tab.get((t.line, self.hour(t)))
        if p is None:
            self.fallbacks += 1
            p = self.tab_line.get(t.line)
        return p
    def pos(self, t, m):
        p = self.prof(t)
        return np.interp(m, p, grid_for(t.line))
    def arr(self, t):
        return np.interp(t.stop_s, grid_for(t.line), self.prof(t))


def evaluate(trips, pred):
    """Returns dict of arrays: per trip-minute (tidx, m, err_m) and per stop (tidx, stop, err_min)."""
    P_t, P_m, P_e, A_t, A_i, A_e = [], [], [], [], [], []
    for k, t in enumerate(trips):
        dep_epoch = t.day0 + t.dep * 60
        end_min = (t.T[-1] - dep_epoch) / 60.0
        M = int(math.ceil(max(t.stop_min[-1], end_min)))
        m = np.arange(0, M + 1, dtype=float)
        obs = np.interp(dep_epoch + 60 * m, t.T, t.S)
        err = pred.pos(t, m) - obs
        P_t.append(np.full(len(m), k)); P_m.append(m); P_e.append(err)
        obs_arr = (time_at(t, np.maximum(t.stop_s[1:] - ARRIVE_BEFORE_M, 0)) - dep_epoch) / 60.0
        A_t.append(np.full(len(obs_arr), k)); A_i.append(np.arange(1, len(t.stop_s))); A_e.append(obs_arr - pred.arr(t)[1:])
    cat = lambda x: np.concatenate(x) if x else np.array([])
    return {"pt": cat(P_t).astype(int), "pm": cat(P_m), "pe": cat(P_e),
            "at": cat(A_t).astype(int), "ai": cat(A_i).astype(int), "ae": cat(A_e)}


# ---------------------------------------------------------------- reporting helpers
def q(x, ps=(50, 75, 90, 95)):
    x = np.asarray(x)
    if len(x) == 0:
        return ["-"] * len(ps)
    return list(np.percentile(x, ps))


def row_pos(label, e, ntrips):
    a = np.abs(e)
    return f"| {label} | {ntrips} | " + " | ".join(f"{v:.0f}" for v in q(a)) + f" | {np.median(e):+.0f} |"


def row_arr(label, e, ntrips):
    a = np.abs(e)
    return f"| {label} | {ntrips} | " + " | ".join(f"{v:.1f}" for v in q(a)) + f" | {np.median(e):+.1f} |"


POS_HDR = "| group | trips | median | p75 | p90 | p95 | signed median |\n|---|---|---|---|---|---|---|"


def breakdown(title, trips, ev, keyf, order=None):
    keys = [keyf(t) for t in trips]
    kp = np.array([keys[i] for i in ev["pt"]], dtype=object)
    ka = np.array([keys[i] for i in ev["at"]], dtype=object)
    groups = order or sorted(set(keys), key=str)
    out = [f"\n#### {title}\n", "Position error (m, |predicted - observed| per trip-minute):\n", POS_HDR]
    for g in groups:
        sel = kp == g
        if sel.any():
            out.append(row_pos(g, ev["pe"][sel], sum(1 for k in keys if k == g)))
    out += ["\nStop arrival error (min, |observed - predicted| per stop passage):\n", POS_HDR]
    for g in groups:
        sel = ka == g
        if sel.any():
            out.append(row_arr(g, ev["ae"][sel], sum(1 for k in keys if k == g)))
    return "\n".join(out)


def by_minute(label, ev, buckets=(0, 5, 10, 15, 20, 25, 30, 35, 40)):
    out = [f"\n#### {label}\n", "| minutes since scheduled departure | trip-minutes | median | p75 | p90 | p95 | signed median |",
           "|---|---|---|---|---|---|---|"]
    for i, b in enumerate(buckets):
        hi = buckets[i + 1] if i + 1 < len(buckets) else 1e9
        sel = (ev["pm"] >= b) & (ev["pm"] < hi)
        if sel.any():
            a = np.abs(ev["pe"][sel])
            lab = f"{b}-{hi - 1:.0f}" if hi < 1e9 else f"{b}+"
            out.append(f"| {lab} | {sel.sum()} | " + " | ".join(f"{v:.0f}" for v in q(a)) + f" | {np.median(ev['pe'][sel]):+.0f} |")
    return "\n".join(out)


def line_order(trips):
    order = ["Sarı-Kırmızı Ring", "Kahverengi Ring", "Lacivert Ring", "Mor Ring", "Gri Ring Sabah", "Gri Ring Akşam"]
    return [o for o in order if any(t.line == o for t in trips)]


def main():
    hist = [prepare(r, "history") for r in pickle.load(open(os.path.join(DATA, "history.pkl"), "rb"))]
    arch = [prepare(r, "archive") for r in pickle.load(open(os.path.join(DATA, "archive.pkl"), "rb"))]
    P = print

    P(f"# Results: timetable baseline accuracy\n\nGenerated by analyze.py (TOL_MIN={TOL_MIN}).\n")
    # ---- QC and matching
    P("## Trip selection (ring_history)\n")
    qc = collections.Counter()
    for t in hist:
        qc["all"] += 1
        if t.qc == "geometry": qc["line from geometry, not colour"] += 1
        if t.qc == "poor-fit": qc["poor geometry fit (dropped)"] += 1
        if not t.ok: qc["not scorable (fit/coverage/gap QC)"] += 1
        elif t.day in HOLIDAYS: qc["scorable but on a holiday (dropped)"] += 1
        elif t.day in LOGGER_DOWN: qc["scorable but in logger downtime/restart 2026-01-18..02-15 or 07-06..12 (dropped)"] += 1
    matched, nearest, dup = match(hist)
    qc["no departure of that line on that service date"] = sum(1 for _, dl in nearest if dl is None)
    qc[f"nearest departure beyond +-{TOL_MIN:.0f} min"] = sum(1 for _, dl in nearest if dl is not None and abs(dl) > TOL_MIN)
    qc["lost a duplicate claim on a departure"] = dup
    qc["matched"] = len(matched)
    for k, v in qc.items():
        P(f"- {k}: {v}")
    reasons = collections.Counter()
    for t in hist:
        if t.qc == "poor-fit":
            continue
        if t.ok:
            continue
        # which QC failed
        reasons["gap > 300 s" if t.max_gap > 300 else "coverage/off-route"] += 1
    P(f"- not-scorable breakdown (excluding poor fit): {dict(reasons)}")
    P("\nGeometry-assigned lines (colour disagreed with path) by service date period and colour-implied line:\n")
    ga = collections.Counter()
    for r in pickle.load(open(os.path.join(DATA, "history.pkl"), "rb")):
        if r["line_how"] == "geometry":
            sd = datetime.datetime.fromtimestamp(r["ts0"] - 6 * 3600, TZ).date()
            per = "temporary" if TEMP_RANGE[0] <= sd <= TEMP_RANGE[1] else "default"
            ga[(per, "weekend" if sd.weekday() >= 5 else "weekday", r["color_line"], r["line"])] += 1
    for k, v in sorted(ga.items(), key=str):
        P(f"- {k}: {v}")

    P("\n### Nearest-departure delay histogram (scorable, non-holiday trips; minutes, 1-min bins)\n")
    dl = np.array([x for _, x in nearest if x is not None])
    by_line_dl = collections.defaultdict(list)
    for t, x in nearest:
        if x is not None:
            by_line_dl[t.line].append(x)
    bins = list(range(-30, 31))
    P("| bin [a, a+1) | " + " | ".join(line_order(hist)) + " |")
    P("|---|" + "---|" * len(line_order(hist)))
    for a in bins:
        cells = [str(int(np.sum((np.array(by_line_dl[l]) >= a) & (np.array(by_line_dl[l]) < a + 1)))) for l in line_order(hist)]
        if any(c != "0" for c in cells):
            P(f"| {a} | " + " | ".join(cells) + " |")
    P(f"\nOutside [-30, 31): {int(np.sum((dl < -30) | (dl >= 31)))}")

    # ---- tracked coverage of departures (context only)
    # ---- departure lateness and duration
    P("\n## Departure lateness (matched trips; observed passage of s=300 m minus scheduled)\n")
    P("| line | trips | p5 | p10 | p25 | median | p75 | p90 | p95 | share > 2 min late | share > 5 min late | share > 1 min early |")
    P("|---|---|---|---|---|---|---|---|---|---|---|---|")
    def late_row(lab, ts_):
        x = np.array([t.delay for t in ts_])
        qs = np.percentile(x, [5, 10, 25, 50, 75, 90, 95])
        return (f"| {lab} | {len(x)} | " + " | ".join(f"{v:+.1f}" for v in qs) +
                f" | {np.mean(x > 2):.0%} | {np.mean(x > 5):.0%} | {np.mean(x < -1):.0%} |")
    for l in line_order(matched):
        P(late_row(l, [t for t in matched if t.line == l]))
    P(late_row("all", matched))
    P("\nBy semester status and schedule:\n")
    P("| group | trips | p5 | p10 | p25 | median | p75 | p90 | p95 | share > 2 min late | share > 5 min late | share > 1 min early |")
    P("|---|---|---|---|---|---|---|---|---|---|---|---|")
    for lab, f in [("in semester", lambda t: semester_of(t.day) is not None),
                   ("out of semester, default schedule", lambda t: semester_of(t.day) is None and not (TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1])),
                   ("temporary schedule", lambda t: TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1])]:
        sub = [t for t in matched if f(t)]
        if sub:
            P(late_row(lab, sub))

    P("\nSarı-Kırmızı lateness by scheduled departure (default schedule, weekday, non-holiday):\n")
    P("| departure | trips | p10 | median | p90 | share > 2 min late |")
    P("|---|---|---|---|---|---|")
    sk = [t for t in matched if t.line == "Sarı-Kırmızı Ring" and not (TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1])]
    for dm in sorted({t.dep for t in sk}):
        x = np.array([t.delay for t in sk if t.dep == dm])
        hm = f"{(dm + 360) // 60 % 24:02d}:{(dm + 360) % 60:02d}"
        P(f"| {hm} | {len(x)} | {np.percentile(x, 10):+.1f} | {np.median(x):+.1f} | {np.percentile(x, 90):+.1f} | {np.mean(x > 2):.0%} |")

    P("\n## Trip duration (matched trips; s=300 m to s=L-300 m)\n")
    P("| line | trips | timetable (min) | p5 | p10 | p25 | median | p75 | p90 | p95 | IQR | median observed / timetable |")
    P("|---|---|---|---|---|---|---|---|---|---|---|---|")
    for l in line_order(matched):
        sub = [t for t in matched if t.line == l]
        x = np.array([(time_at(t, t.L - 300)[0] - time_at(t, 300)[0]) / 60 for t in sub])
        sch = sched_time_to(l, LINES[l]["path"].length - 300) - sched_time_to(l, 300)
        qs = np.percentile(x, [5, 10, 25, 50, 75, 90, 95])
        P(f"| {l} | {len(x)} | {sch:.1f} | " + " | ".join(f"{v:.1f}" for v in qs) + f" | {qs[4]-qs[2]:.1f} | {qs[3]/sch:.2f} |")
    P("\nDuration by line and semester status (median [p10, p90], min):\n")
    P("| line | in semester | out of semester, default schedule | temporary schedule |")
    P("|---|---|---|---|")
    for l in line_order(matched):
        cells = []
        for f in [lambda t: semester_of(t.day) is not None,
                  lambda t: semester_of(t.day) is None and not (TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1]),
                  lambda t: TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1]]:
            x = np.array([(time_at(t, t.L - 300)[0] - time_at(t, 300)[0]) / 60 for t in matched if t.line == l and f(t)])
            cells.append(f"{np.median(x):.1f} [{np.percentile(x, 10):.1f}, {np.percentile(x, 90):.1f}] (n={len(x)})" if len(x) >= 5 else f"n={len(x)}")
        P(f"| {l} | " + " | ".join(cells) + " |")
    P("\nSarı-Kırmızı duration by departure hour (all schedules):\n")
    P("| hour | trips | p10 | median | p90 |")
    P("|---|---|---|---|---|")
    sk = [t for t in matched if t.line == "Sarı-Kırmızı Ring"]
    for h in sorted({Profile.hour(t) for t in sk}):
        x = np.array([(time_at(t, t.L - 300)[0] - time_at(t, 300)[0]) / 60 for t in sk if Profile.hour(t) == h])
        P(f"| {h:02d} | {len(x)} | {np.percentile(x, 10):.1f} | {np.median(x):.1f} | {np.percentile(x, 90):.1f} |")

    # ---- timetable baseline, all matched history trips
    tt = Timetable()
    ev = evaluate(matched, tt)
    P("\n## Timetable-only baseline (all matched ring_history trips, non-holiday)\n")
    P(f"Trip-minutes scored: {len(ev['pe'])}; stop passages scored: {len(ev['ae'])}\n")
    P(POS_HDR)
    P(row_pos("position error (m)", ev["pe"], len(matched)))
    P(row_arr("stop arrival error (min)", ev["ae"], len(matched)))
    P("\nShare within thresholds, by line (position: trip-minutes within 250 / 500 / 1000 m; arrival: stop passages within 1 / 2 / 3 min):\n")
    P("| line | trips | pos <=250 m | <=500 m | <=1000 m | arr <=1 min | <=2 min | <=3 min | per-trip worst position error: median | p90 |")
    P("|---|---|---|---|---|---|---|---|---|---|")
    for l in line_order(matched) + ["all"]:
        idx = [i for i, t in enumerate(matched) if l == "all" or t.line == l]
        sp = np.isin(ev["pt"], idx); sa = np.isin(ev["at"], idx)
        pe, ae = np.abs(ev["pe"][sp]), np.abs(ev["ae"][sa])
        worst = np.array([np.max(np.abs(ev["pe"][ev["pt"] == i])) for i in idx])
        P(f"| {l} | {len(idx)} | {np.mean(pe <= 250):.0%} | {np.mean(pe <= 500):.0%} | {np.mean(pe <= 1000):.0%} | "
          f"{np.mean(ae <= 1):.0%} | {np.mean(ae <= 2):.0%} | {np.mean(ae <= 3):.0%} | {np.median(worst):.0f} | {np.percentile(worst, 90):.0f} |")
    P(by_minute("Position error by minutes since scheduled departure (all lines)", ev))
    for l in line_order(matched):
        sub = [t for t in matched if t.line == l]
        P(by_minute(f"Position error by minute: {l}", evaluate(sub, tt)))
    P("\n### Stop arrival error by minutes since scheduled departure (timetable stop minute bucket)\n")
    P("| timetable minute | passages | median | p75 | p90 | p95 | signed median |")
    P("|---|---|---|---|---|---|---|")
    stop_min_of = np.array([matched[k].stop_min[i] for k, i in zip(ev["at"], ev["ai"])])
    for b in range(0, 45, 5):
        sel = (stop_min_of >= b) & (stop_min_of < b + 5)
        if sel.any():
            a = np.abs(ev["ae"][sel])
            P(f"| {b}-{b+4} | {sel.sum()} | " + " | ".join(f"{v:.1f}" for v in q(a)) + f" | {np.median(ev['ae'][sel]):+.1f} |")

    P("\n### Breakdowns (timetable baseline)")
    P(breakdown("By line", matched, ev, lambda t: t.line, line_order(matched)))
    P(breakdown("By scheduled departure hour (all lines)", matched, ev, lambda t: f"{Profile.hour(t):02d}"))
    P(breakdown("By weekday / weekend", matched, ev, lambda t: "weekend" if t.day.weekday() >= 5 else "weekday"))
    P(breakdown("By semester status", matched, ev,
                lambda t: "in semester" if semester_of(t.day) else ("out of semester, temporary schedule" if TEMP_RANGE[0] <= t.day <= TEMP_RANGE[1] else "out of semester, default schedule")))
    P(breakdown("By month", matched, ev, lambda t: t.day.strftime("%Y-%m")))
    P(breakdown("By line x semester status", matched, ev, lambda t: f"{t.line} / {'in' if semester_of(t.day) else 'out'}"))

    # per-stop arrival error, every line
    for l in line_order(matched):
        P(f"\n### Stop arrival error per stop: {l} (signed, min; + = later than timetable)\n")
        P("| # | stop | timetable min | passages | p10 | median | p90 | median abs | p90 abs |")
        P("|---|---|---|---|---|---|---|---|---|")
        ksel = np.array([matched[k].line == l for k in ev["at"]])
        stops = LINES[l]["stops"]
        for i in range(1, len(stops)):
            sel = ksel & (ev["ai"] == i)
            e = ev["ae"][sel]
            P(f"| {i} | {stops[i]['stop']} | {stops[i]['mins']} | {len(e)} | {np.percentile(e, 10):+.1f} | {np.median(e):+.1f} | "
              f"{np.percentile(e, 90):+.1f} | {np.median(np.abs(e)):.1f} | {np.percentile(np.abs(e), 90):.1f} |")

    # ---- archive sensitivity
    P("\n## Sensitivity: adding complete ring_archive trips\n")
    am, anear, adup = match(arch)
    keyset = {(t.day, t.line, t.dep) for t in matched}
    am_new = [t for t in am if (t.day, t.line, t.dep) not in keyset]
    P(f"- archive trips: {len(arch)}; scorable (same QC): {sum(1 for t in arch if t.ok)}; matched to a departure: {len(am)}; "
          f"of which the departure has no history trip: {len(am_new)}")
    eva = evaluate(am_new, tt)
    P("\n" + POS_HDR)
    P(row_pos("archive-only trips: position (m)", eva["pe"], len(am_new)))
    P(row_arr("archive-only trips: stop arrival (min)", eva["ae"], len(am_new)))
    evc = {k: np.concatenate([ev[k], eva[k]]) for k in ["pe", "ae"]}
    P(row_pos("history + archive: position (m)", evc["pe"], len(matched) + len(am_new)))
    P(row_arr("history + archive: stop arrival (min)", evc["ae"], len(matched) + len(am_new)))
    if am_new:
        x = np.array([t.delay for t in am_new])
        P(f"\nArchive-only matched trips: departure delay median {np.median(x):+.1f}, p90 {np.percentile(x, 90):+.1f} min; "
          f"lines {dict(collections.Counter(t.line for t in am_new))}")

    # ---- historical profile comparison
    P("\n## Historical median profile vs timetable\n")
    P("Profile = median minutes since scheduled departure to reach each 100 m of the path (and each stop), "
      f"keyed by (line, scheduled departure hour); key needs >= {Profile.MIN_N} training trips, else line-wide median.\n")
    in_range = lambda a, b: (lambda t: a <= t.day <= b)
    fall = [t for t in matched if semester_of(t.day) == "2025-2026 Fall"]
    spring = [t for t in matched if semester_of(t.day) == "2025-2026 Spring"]
    summer_all = [t for t in matched if t.day >= d(2026, 6, 20)]
    summer_early = [t for t in summer_all if t.day <= d(2026, 7, 31)]
    summer_late = [t for t in summer_all if t.day >= d(2026, 8, 1)]
    spring_early = [t for t in spring if t.day <= d(2026, 4, 15)]
    spring_late = [t for t in spring if t.day >= d(2026, 4, 16)]
    P(f"- Fall 2025 semester trips: {len(fall)}; Spring 2026 semester: {len(spring)}; out-of-semester 2026-06-20..07-31: {len(summer_early)}; "
      f"2026-08-01..09-13: {len(summer_late)}; out-of-semester 2026-06-20..09-13: {len(summer_all)}")
    P(f"- Out-of-semester days before the Fall semester (2025-09-25..28) and 2026-01-18 are not used for profiles.\n")

    experiments = [
        ("A. test Spring 2026 (in semester)", spring,
         [("timetable", tt), ("profile trained Fall 2025 (in semester)", Profile("fall", fall)),
          ("profile trained summer 2026-06-20..09-13 (out of semester)", Profile("summer", summer_all))]),
        ("B. test 2026-08-01..09-13 (out of semester, temporary schedule)", summer_late,
         [("timetable", tt), ("profile trained Fall 2025 (in semester)", Profile("fall", fall)),
          ("profile trained 2026-06-20..07-31 (out of semester)", Profile("early summer", summer_early))]),
        ("C. adjacency control: test 2026-04-16..06-19 (late Spring, in semester)", spring_late,
         [("timetable", tt), ("profile trained Fall 2025 (in semester)", Profile("fall", fall)),
          ("profile trained 2026-02-16..04-15 (early Spring, in semester)", Profile("early spring", spring_early))]),
    ]
    for title, test, preds in experiments:
        P(f"\n### {title}\n")
        lines_in_test = line_order(test)
        P(f"Test trips: {len(test)} ({', '.join(f'{l}: {sum(1 for t in test if t.line == l)}' for l in lines_in_test)})\n")
        P("| predictor | metric | trips | median | p75 | p90 | p95 | signed median |")
        P("|---|---|---|---|---|---|---|---|")
        evs = {}
        for pname, pr in preds:
            e = evaluate(test, pr)
            evs[pname] = e
            P(f"| {pname} | position (m) | {len(test)} | " + " | ".join(f"{v:.0f}" for v in q(np.abs(e['pe']))) + f" | {np.median(e['pe']):+.0f} |")
            P(f"| {pname} | stop arrival (min) | {len(test)} | " + " | ".join(f"{v:.1f}" for v in q(np.abs(e['ae']))) + f" | {np.median(e['ae']):+.1f} |")
        P("\n| predictor | pos <=250 m | <=500 m | <=1000 m | arr <=1 min | <=2 min | <=3 min | per-trip worst position error: median | p90 |")
        P("|---|---|---|---|---|---|---|---|---|")
        for pname, _ in preds:
            e = evs[pname]
            pe, ae = np.abs(e["pe"]), np.abs(e["ae"])
            worst = np.zeros(len(test))
            np.maximum.at(worst, e["pt"], pe)
            P(f"| {pname} | {np.mean(pe <= 250):.0%} | {np.mean(pe <= 500):.0%} | {np.mean(pe <= 1000):.0%} | "
              f"{np.mean(ae <= 1):.0%} | {np.mean(ae <= 2):.0%} | {np.mean(ae <= 3):.0%} | {np.median(worst):.0f} | {np.percentile(worst, 90):.0f} |")
        for pname, pr in preds:
            if isinstance(pr, Profile):
                P(f"\n{pname}: {pr.n_train} training trips; test trips using the line-wide fallback: {pr.fallbacks // 2} (counted per evaluate call pair)")
                pr.fallbacks = 0
        # by line
        P("\nPosition error p90 (m) / stop arrival p90 (min) by line:\n")
        P("| line | trips | " + " | ".join(p for p, _ in preds) + " |")
        P("|---|---|" + "---|" * len(preds))
        for l in lines_in_test:
            idx = [i for i, t in enumerate(test) if t.line == l]
            idxs = set(idx)
            cells = []
            for pname, _ in preds:
                e = evs[pname]
                sp = np.isin(e["pt"], idx); sa = np.isin(e["at"], idx)
                cells.append(f"{np.percentile(np.abs(e['pe'][sp]), 90):.0f} m / {np.percentile(np.abs(e['ae'][sa]), 90):.1f} min")
            P(f"| {l} | {len(idx)} | " + " | ".join(cells) + " |")
        P("\nPosition error by minutes since scheduled departure (median / p90, m):\n")
        buckets = (0, 5, 10, 15, 20, 25, 30, 35, 40)
        P("| minutes | " + " | ".join(p for p, _ in preds) + " |")
        P("|---|" + "---|" * len(preds))
        for i, b in enumerate(buckets):
            hi = buckets[i + 1] if i + 1 < len(buckets) else 1e9
            cells = []
            for pname, _ in preds:
                e = evs[pname]
                sel = (e["pm"] >= b) & (e["pm"] < hi)
                cells.append(f"{np.median(np.abs(e['pe'][sel])):.0f} / {np.percentile(np.abs(e['pe'][sel]), 90):.0f}" if sel.any() else "-")
            lab = f"{b}-{hi - 1:.0f}" if hi < 1e9 else f"{b}+"
            P(f"| {lab} | " + " | ".join(cells) + " |")


if __name__ == "__main__":
    main()
