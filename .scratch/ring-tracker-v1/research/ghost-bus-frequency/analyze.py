"""Ghost-bus frequency analysis. Run: python3 analyze.py > results.txt  (needs data/ from extract.sh)

Matching heuristic (stated in the findings):
  A departure D of line L is TRACKED if some logged trip (ring_history or ring_archive) of line L on the
  same service day starts in [D-9 min, D+7 min) and is still logged 2 min after D.
  Justification (explore.py offset histogram): main trips start at D+0..2 min (tail to +7), and the
  logs open a garage->first-stop fragment at exactly D-8 min. With the tightest headway (20 min) the
  window cannot reach the next departure's D-8 fragment (D+12). "Still logged 2 min after D" stops a
  pure garage->first-stop fragment from counting; trips that never leave the garage are ignored.
Colors -> lines per common.py. On temporary-schedule weekends, Sarı/Kırmızı- and Mor-colored trips are
treated as gray (they sit exactly on Gri Ring Gündüz/Gece times and no #737373 trip exists then).
Exclusions: holidays (common.HOLIDAYS); Mor 00:30 (never logged, reported separately); logger-down
days (multi-line runs of service days with zero rows) and global outages. Weekend-only zero-row days
are ambiguous (only the one gray vehicle is scheduled) and are reported both ways.
"""
import bisect
import collections
import datetime as dt
import json
import math
import statistics

from common import *

FIRST_DAY = dt.date(2025, 9, 26)  # 2025-09-25: logging started 14:01 local, partial day
LAST_DAY = dt.date(2026, 9, 12)   # 2026-09-13: extract taken mid-day
WIN_LO, WIN_HI, ALIVE_AFTER = -9, 7, 2
MOR_0030 = hhmm_to_svc_min("00:30")
TRANSITION = (dt.date(2026, 2, 8), dt.date(2026, 2, 15))  # logger restart week, see findings


def pct(a, b):
    return f"{100 * a / b:.1f}%" if b else "-"


def hav_m(p, q):
    (la1, lo1), (la2, lo2) = [tuple(map(float, x.split(","))) for x in (p, q)]
    r = math.radians
    a = math.sin(r(la2 - la1) / 2) ** 2 + math.cos(r(la1)) * math.cos(r(la2)) * math.sin(r(lo2 - lo1) / 2) ** 2
    return 12742000 * math.asin(math.sqrt(a))


sem = json.load(open(os.path.join(RING_DATA, "calendar", "semesters.json")))["dates"]
SEMESTERS = [(s["name"], dt.date.fromisoformat(s["start_date"]), dt.date.fromisoformat(s["end_date"])) for s in sem]


def period(day):
    if is_temp(day):
        return "5 temporary schedule"
    for name, a, b in SEMESTERS:
        if a <= day <= b:
            return ("1 " if "Fall" in name else "3 ") + name
    if day < dt.date(2025, 9, 29):
        return "0 before Fall 2025"
    if day < dt.date(2026, 2, 16):
        return "2 semester break"
    return "4 summer before temporary schedule"


trips = load_trips()
mins = load_minutes()

relabelled = 0
for t in trips:
    t["m1"] = t["m0"] + t["dur_min"]
    t["garage_only"] = t["a_first"] == t["a_last"] == "ODTU Garaj"
    if is_temp(t["day"]) and t["day"].weekday() >= 5 and t["line"] in ("SK", "MOR"):
        t["orig_line"] = t["line"]
        t["line"] = "GS" if t["m0"] < GRAY_SPLIT_SVC_MIN else "GA"
        relabelled += 1

by_day_line = collections.defaultdict(list)
rows_day = collections.Counter()
plates_day = collections.defaultdict(set)
by_plate = collections.defaultdict(list)
for t in trips:
    by_day_line[(t["day"], t["line"])].append(t)
    rows_day[t["day"]] += t["n"]
    plates_day[t["day"]].add(t["plate"])
    by_plate[t["plate"]].append(t)
for p in by_plate:
    by_plate[p].sort(key=lambda t: t["t0"])

minute_epochs = [m for m, *_ in mins]


def any_rows(e0, e1):
    i = bisect.bisect_left(minute_epochs, e0 - 59)
    return i < len(minute_epochs) and minute_epochs[i] <= e1


# global outages: every vehicle vanishes in the same minute and >=2 reappear together
outages = [(a + 60, b) for (a, na, pa, ca), (b, nb, pb, cb) in zip(mins, mins[1:]) if (b - a) >= 180 and pa >= 2 and pb >= 2]


def in_outage(e0, e1):
    return any(o0 < e1 and e0 < o1 for o0, o1 in outages)


# zero-row service days, grouped into runs
all_days = [FIRST_DAY + dt.timedelta(days=i) for i in range((LAST_DAY - FIRST_DAY).days + 1)]
silent = [d for d in all_days if rows_day[d] == 0 and d not in HOLIDAYS]
runs = []
for day in silent:
    if runs and (day - runs[-1][-1]).days == 1:
        runs[-1].append(day)
    else:
        runs.append([day])
DOWN_DAYS, WKND_SILENT = set(), set()
for r in runs:
    (DOWN_DAYS if any(x.weekday() < 5 for x in r) else WKND_SILENT).update(r)

# ---- departures
deps = []
for day in all_days:
    for line, times in schedule_for(day).items():
        dur = DURATION_MIN[line]
        day_trips = by_day_line.get((day, line), [])
        for k, d in enumerate(times):
            cands = [t for t in day_trips if WIN_LO <= t["m0"] - d < WIN_HI and t["m1"] > d + ALIVE_AFTER and not t["garage_only"]]
            for t in cands:
                t["assigned"] = True
            pre = [t for t in day_trips if -9 <= t["m0"] - d < -7]
            e0 = svc_epoch(day, d)
            deps.append(dict(
                day=day, line=line, k=k, n=len(times), m=d, dur=dur, e0=e0, tracked=bool(cands), cands=cands,
                pre_only=(not cands and bool(pre)), holiday=day in HOLIDAYS, temp=is_temp(day),
                down=day in DOWN_DAYS or in_outage(e0 - 480, e0 + dur * 60), wknd_silent=day in WKND_SILENT,
                transition=TRANSITION[0] <= day <= TRANSITION[1], line_absent=not day_trips,
                window_silent=not any_rows(e0 - 480, e0 + dur * 60),
                mor0030=(line == "MOR" and d == MOR_0030 and not is_temp(day)),
            ))

print(f"# Ghost-bus frequency  ({FIRST_DAY} .. {LAST_DAY}, service days 06:00-06:00 local)")
print(f"trips loaded {len(trips)}; temp-weekend SK/MOR-colored trips relabelled as gray: {relabelled}")
hol = [d for d in deps if d["holiday"]]
work = [d for d in deps if not d["holiday"]]
print(f"scheduled departures {len(deps)}; on holidays (excluded) {len(hol)}; non-holiday {len(work)}")


def show(sel, label):
    un = sum(not d["tracked"] for d in sel)
    print(f"  {label}: scheduled {len(sel)}, untracked {un} ({pct(un, len(sel))})")


print("\n## 1. Untracked share")
show(work, "A. all non-holiday departures")
m30 = [d for d in work if d["mor0030"]]
show(m30, "   Mor 00:30 only (default schedule)")
S0 = [d for d in work if not d["mor0030"]]
show(S0, "B. A without Mor 00:30")
S1 = [d for d in S0 if not d["down"]]
show(S1, "C. B without logger-down days/outages (weekend zero-row days counted as ghost)")
S2 = [d for d in S1 if not d["wknd_silent"]]
show(S2, "D. C without weekend zero-row days  <- used for breakdowns")
S3 = [d for d in S2 if not d["transition"]]
show(S3, "E. D without the 2026-02-08..15 logger restart week")

un0 = [d for d in S0 if not d["tracked"]]
cat = collections.Counter()
for d in un0:
    if d["down"]:
        cat["a. logger-down day (multi-line zero-row run) or global outage"] += 1
    elif d["wknd_silent"]:
        cat["b. weekend zero-row day (gray only scheduled; ambiguous)"] += 1
    elif d["line_absent"]:
        cat["c. line absent all day, other lines logged"] += 1
    else:
        cat["d. line logged that day, this departure missing"] += 1
print(f"\nuntracked departures in B ({len(un0)}) by kind:")
for k in sorted(cat):
    print(f"  {k}: {cat[k]} ({pct(cat[k], len(un0))})")
print(f"  (untracked with a D-8 fragment but no trip, i.e. tracker alive 8 min before: {sum(d['pre_only'] for d in un0)})")

print("\nzero-row non-holiday service-day runs:")
for r in runs:
    kind = "multi-line run (weekdays included): downtime or no service" if r[0] in DOWN_DAYS else "weekend only: gray vehicle only, ambiguous"
    print(f"  {r[0]} {r[0]:%a} .. {r[-1]} {r[-1]:%a}: {len(r)} days, {sum(x.weekday() < 5 for x in r)} weekdays -> {kind}")

orph = [t for t in trips if not t.get("assigned") and not t["garage_only"] and t["dur_min"] >= 10
        and FIRST_DAY <= t["day"] <= LAST_DAY and t["day"] not in HOLIDAYS]
print(f"\nheuristic check: trips >=10 min on non-holiday days not assigned to any departure: {len(orph)} "
      f"(of {sum(1 for t in trips if t['dur_min'] >= 10 and FIRST_DAY <= t['day'] <= LAST_DAY and t['day'] not in HOLIDAYS)})")
oc = collections.Counter()
for t in orph:
    times = schedule_for(t["day"]).get(t["line"])
    if not times:
        oc[(t["line"], "line not scheduled that day")] += 1
        continue
    off = min((t["m0"] - x for x in times), key=abs)
    oc[(t["line"], "<-9" if off < -9 else ">=7" if off >= 7 else "in window but ended <=D+2")] += 1
print("  orphans by (line, offset to nearest departure):", sorted(oc.items()))


def breakdown(key, label, sel=S2, order=None):
    tot, miss, absent = collections.Counter(), collections.Counter(), collections.Counter()
    for d in sel:
        k = key(d)
        tot[k] += 1
        if not d["tracked"]:
            miss[k] += 1
            absent[k] += d["line_absent"]
    print(f"\n### by {label}")
    print(f"| {label} | scheduled | untracked | share | on line-absent days | on partial days |")
    print("|---|---|---|---|---|---|")
    for k in (order or sorted(tot)):
        if tot[k]:
            print(f"| {k} | {tot[k]} | {miss[k]} | {pct(miss[k], tot[k])} | {absent[k]} | {miss[k] - absent[k]} |")


print("\n## 1b. Breakdowns (set D)")
breakdown(lambda d: d["line"], "line", order=LINE_ORDER)
breakdown(lambda d: d["line"], "line, set C (weekend zero-row days counted)", sel=S1, order=LINE_ORDER)
breakdown(lambda d: ("temporary " if d["temp"] else "default ") + d["line"], "schedule and line")
breakdown(lambda d: period(d["day"]), "period")
breakdown(lambda d: f"{(d['m'] // 60 + 6) % 24:02d}", "departure hour")
breakdown(lambda d: f"{d['day'].weekday()} {d['day']:%a}", "weekday")
breakdown(lambda d: f"{d['day']:%Y-%m}", "month")

tot, miss = collections.Counter(), collections.Counter()
for d in S2:
    if not d["temp"]:
        k = (LINE_ORDER.index(d["line"]), d["line"], f"{(d['m'] // 60 + 6) % 24:02d}:{d['m'] % 60:02d}")
        tot[k] += 1
        miss[k] += not d["tracked"]
print("\n### untracked share per default-schedule departure time (set D)")
print("; ".join(f"{k[1]} {k[2]} {pct(miss[k], tot[k])}" for k in sorted(tot)))

# ---- 2. clustering
print("\n## 2. Clustering (set D)")
dl = collections.defaultdict(list)
for d in S2:
    dl[(d["day"], d["line"])].append(d)
for dsl in dl.values():
    dsl.sort(key=lambda x: x["k"])
print("line-days by share of that day's departures tracked:")
for line in LINE_ORDER:
    c = collections.Counter()
    for (day, l), dsl in dl.items():
        if l != line:
            continue
        f = sum(x["tracked"] for x in dsl) / len(dsl)
        c["a 0% (line absent)" if f == 0 else "e 100%" if f == 1 else "b <50%" if f < 0.5 else "c 50-<80%" if f < 0.8 else "d 80-<100%"] += 1
    print(f"  {line}: line-days {sum(c.values())}: " + ", ".join(f"{k[2:]} {c[k]}" for k in sorted(c)))
un2 = [d for d in S2 if not d["tracked"]]
print(f"untracked departures on line-absent days: {sum(d['line_absent'] for d in un2)} of {len(un2)} ({pct(sum(d['line_absent'] for d in un2), len(un2))})")

for line in ("SK", "MOR", "GS"):
    print(f"\n{line} days with some but not all departures tracked: P(untracked at i+j | untracked at i); plate shared by tracked i and i+j")
    for j in (1, 2, 3):
        a = b = pa = pb = 0
        for (day, l), dsl in dl.items():
            if l != line or dsl[0]["temp"]:
                continue
            partial = 0 < sum(x["tracked"] for x in dsl) < len(dsl)
            for i, x in enumerate(dsl[:-j]):
                y = dsl[i + j]
                if partial and not x["tracked"]:
                    a += 1
                    b += not y["tracked"]
                if x["tracked"] and y["tracked"]:
                    pa += 1
                    pb += bool({t["plate"] for t in x["cands"]} & {t["plate"] for t in y["cands"]})
        print(f"  j={j}: P(untracked) {pct(b, a)} (n={a}); same plate {pct(pb, pa)} (n={pa})")
base = [d for d in S2 if d["line"] == "SK" and not d["temp"]]
print(f"  (SK unconditional untracked share, default schedule: {pct(sum(not d['tracked'] for d in base), len(base))})")

cnt = collections.Counter(sum(not x["tracked"] for x in dsl) for (day, l), dsl in dl.items() if l == "SK" and not dsl[0]["temp"])
print("default-schedule SK days by number of untracked departures (of 26):", sorted(cnt.items()))
print("  median:", statistics.median([k for k, v in cnt.items() for _ in range(v)]))

print("\nruns of consecutive scheduled days (set D) with the line entirely absent: {run length: count}")
for line in LINE_ORDER:
    days_sched = sorted({d["day"] for d in S2 if d["line"] == line})
    absent_days = {d["day"] for d in S2 if d["line"] == line and d["line_absent"]}
    rr, cur = collections.Counter(), 0
    for day in days_sched + [None]:
        if day in absent_days:
            cur += 1
        elif cur:
            rr[cur] += 1
            cur = 0
    print(f"  {line}: absent line-days {len(absent_days)} of {len(days_sched)}; runs {dict(sorted(rr.items()))}")

# ---- 3. logger downtime
print("\n## 3. Logger downtime")
print(f"global outages (all vehicles vanish in the same minute, >=2 reappear together, >=3 min): {len(outages)}")
for o0, o1 in outages:
    print(f"  {dt.datetime.fromtimestamp(o0, LOCAL):%Y-%m-%d %a %H:%M} -> {dt.datetime.fromtimestamp(o1, LOCAL):%H:%M} ({(o1 - o0) / 60:.0f} min)")
print("longest stretch with zero rows from any line between 09:00 and 18:15 on default-schedule weekdays in set D:")
wdays = sorted({d["day"] for d in S2 if d["day"].weekday() < 5 and not d["temp"]})
hist = collections.Counter()
long_ones = []
for day in wdays:
    a, b = svc_epoch(day, 3 * 60), svc_epoch(day, 12 * 60 + 15)
    i, j = bisect.bisect_left(minute_epochs, a), bisect.bisect_right(minute_epochs, b)
    pts = [a] + minute_epochs[i:j] + [b]
    g = max((y - x) / 60 for x, y in zip(pts, pts[1:]))
    hist["<10" if g < 10 else "10-<30" if g < 30 else "30-<60" if g < 60 else "60-<180" if g < 180 else ">=180"] += 1
    if g >= 60:
        long_ones.append((str(day), round(g)))
print("  ", dict(hist), " days with >=60 min:", long_ones)
cad = collections.defaultdict(list)
for t in trips:
    if t["dur_min"] > 5 and t["n"] > 5:
        iso = t["day"].isocalendar()
        cad[f"{iso[0]}-W{iso[1]:02d}"].append((t["t1"] - t["t0"]) / (t["n"] - 1))
print("median seconds between rows within a trip, per ISO week (logger configuration fingerprint):")
print("  " + "; ".join(f"{k} {statistics.median(v):.1f}" for k, v in sorted(cad.items())))
ws = [d for d in un2 if d["window_silent"]]
print(f"untracked departures (set D) with zero rows from ANY line in [D-8, D+duration]: {len(ws)} of {len(un2)}; by line {sorted(collections.Counter(d['line'] for d in ws).items())}")

# ---- 4. mid-trip tracking loss
print("\n## 4. Losing tracking mid-trip (tracked departures in set D)")
holes = collections.defaultdict(list)
for r in csv.DictReader(open(os.path.join(DATA, "holes.csv"))):
    holes[(r["src"], r["trip_id"])].append(r)
tracked = [d for d in S2 if d["tracked"]]
ratios, short = [], []
hole_kind = collections.Counter()
dep_with_moving_hole = 0
for d in tracked:
    main = min(d["cands"], key=lambda t: abs(t["m0"] - d["m"]))
    frags = [t for t in by_plate[main["plate"]] if t["line"] == d["line"] and main["t0"] <= t["t0"] <= d["e0"] + d["dur"] * 60]
    end = max(t["t1"] for t in frags)
    r = (end - d["e0"]) / 60 / d["dur"]
    ratios.append(r)
    if r < 0.6:
        short.append((d, main, frags))
    moving = False
    for t in frags:
        for h in holes.get((t["src"], t["trip_id"]), []):
            mv = h["a_before"] != h["a_after"] or hav_m(h["p_before"], h["p_after"]) > 300
            pos = "start" if int(h["since_trip_start"]) < 120 else "end" if int(h["until_trip_end"]) < 120 else "mid"
            hole_kind[(pos, "moved" if mv else "stationary")] += 1
            moving |= mv and pos == "mid"
    for x, y in zip(frags, frags[1:]):
        if y["t0"] - x["t1"] > 180:
            hole_kind[("between trip ids", "-")] += 1
            moving = True
    dep_with_moving_hole += moving
    d["lost_mid"] = moving or r < 0.6
qs = statistics.quantiles(ratios, n=20)
print(f"tracked departures {len(tracked)}. coverage = (last row of that vehicle's trip fragments - D) / scheduled duration")
print("  5%,10%,..,95% quantiles: " + " ".join(f"{q:.2f}" for q in qs))
print(f"  logging stops before 60% of scheduled duration: {len(short)} ({pct(len(short), len(tracked))}); by line "
      f"{sorted(collections.Counter(d['line'] for d, *_ in short).items())} vs tracked {sorted(collections.Counter(d['line'] for d in tracked).items())}")
print("  last stop reported by those:", collections.Counter(m["a_last"] for _, m, _ in short).most_common(6))
later = sum(1 for d, m, fr in short if any(t["day"] == d["day"] and t["t0"] > max(f["t1"] for f in fr) + 600 for t in by_plate[m["plate"]]))
print(f"  of which the same plate is logged again later that service day: {later}")
print(f"polling holes >3 min inside those departures' trips, by (position, moved?): {sorted(hole_kind.items())}")
print(f"tracked departures with a mid-trip hole where the vehicle moved (or a >3 min gap between its trip ids): {dep_with_moving_hole} ({pct(dep_with_moving_hole, len(tracked))})")
lost = [d for d in tracked if d["lost_mid"]]
print(f"UNION (stops before 60% or moving mid-trip hole): {len(lost)} ({pct(len(lost), len(tracked))}); by line "
      + ", ".join(f"{l} {pct(sum(d['line'] == l for d in lost), sum(d['line'] == l for d in tracked))}" for l in LINE_ORDER))
print("short (<60%) trips by (line, schedule, last stop):",
      collections.Counter((d["line"], "temp" if d["temp"] else "default", m["a_last"]) for d, m, _ in short).most_common(12))

# ---- 5. which vehicle
print("\n## 5. Vehicle signal (default-schedule weekdays in set D)")
unt_day = collections.Counter(d["day"] for d in un2)
agg = collections.defaultdict(list)
for x in wdays:
    agg[len(plates_day[x])].append(unt_day[x])
print("plates logged that weekday -> (weekdays, mean untracked departures of 43):",
      {k: (len(v), round(statistics.mean(v), 1)) for k, v in sorted(agg.items())})
res = collections.Counter()
for day in wdays:
    near = [x for x in wdays if x != day and abs((x - day).days) <= 14]
    if len(near) < 4:
        continue
    seen = collections.Counter(p for x in near for p in plates_day[x])
    regular = {p for p, c in seen.items() if c >= 0.5 * len(near)}
    grp = "0 untracked" if unt_day[day] == 0 else "1-3 untracked" if unt_day[day] <= 3 else ">=4 untracked"
    res[(grp, bool(regular - plates_day[day]))] += 1
for grp in ("0 untracked", "1-3 untracked", ">=4 untracked"):
    a, b = res[(grp, True)], res[(grp, True)] + res[(grp, False)]
    print(f"  weekdays with {grp}: {b}; a regular plate (logged on >=50% of weekdays within +-14 d) absent all day: {a} ({pct(a, b)})")

print("\nline absent all day (KAH/LAC/MOR/SK, default weekdays): what was its usual vehicle doing?")
line_plates = {}
for (day, line), dsl in dl.items():
    ps = collections.Counter(t["plate"] for x in dsl for t in x["cands"])
    if ps:
        line_plates[(day, line)] = ps
stab = collections.Counter()
outcome = collections.Counter()
for line in ("SK", "KAH", "LAC", "MOR"):
    days_l = sorted({day for (day, l) in dl if l == line and day.weekday() < 5 and not is_temp(day)})
    prev = None
    for day in days_l:
        cur = line_plates.get((day, line))
        if cur and prev:
            stab[(line, bool(set(cur) & set(prev)))] += 1
        if cur:
            prev = cur
    for day in days_l:
        if (day, line) in line_plates or not dl[(day, line)][0]["line_absent"]:
            continue
        before = [x for x in days_l if x < day and (x, line) in line_plates and (day - x).days <= 7]
        after = [x for x in days_l if x > day and (x, line) in line_plates and (x - day).days <= 7]
        usual = set()
        if before:
            usual |= {p for p, _ in line_plates[(before[-1], line)].most_common(1)}
        if after:
            usual |= {p for p, _ in line_plates[(after[0], line)].most_common(1)}
        if not usual:
            outcome[(line, "no usual vehicle within 7 days")] += 1
            continue
        dsl = dl[(day, line)]
        w0, w1 = dsl[0]["e0"] - 480, dsl[-1]["e0"] + dsl[-1]["dur"] * 60
        states = []
        for p in usual:
            ts = [t for t in by_plate[p] if t["day"] == day]
            if not ts:
                states.append("absent all day")
            elif any(t["t0"] < w1 and t["t1"] > w0 for t in ts):
                states.append("logged on another line during this line's hours")
            else:
                states.append("logged earlier/later that day, not during this line's hours")
        outcome[(line, "any usual vehicle absent all day" if "absent all day" in states else "usual vehicle seen elsewhere" if states[0].startswith("logged on") else states[0])] += 1
print("  same plate as previous tracked day:", sorted(stab.items()))
for k in sorted(outcome):
    print(f"  {k}: {outcome[k]}")

print("\nplate activity: service days logged per plate (non-holiday) and lines driven")
for p in sorted(by_plate):
    ds = {t["day"] for t in by_plate[p] if t["day"] not in HOLIDAYS}
    lc = collections.Counter(t["line"] for t in by_plate[p] if t.get("assigned"))
    print(f"  {p}: days {len(ds)}, first {min(ds)}, last {max(ds)}, assigned trips by line {dict(lc)}")

# ---- 6. off-schedule running
print("\n## 6. Lines logged on days their weekend flag excludes")
for (day, line), ts in sorted(by_day_line.items()):
    if line not in schedule_for(day) and "orig_line" not in ts[0]:
        print(f"  {day} {day:%a} {line}: trips {len(ts)}, holiday={day in HOLIDAYS}, plates {sorted({t['plate'] for t in ts})}")
relab = collections.defaultdict(collections.Counter)
for t in trips:
    if "orig_line" in t:
        relab[t["day"]][t["orig_line"]] += 1
print("temporary-schedule weekend days with Sarı-Kırmızı/Mor-colored trips (treated as gray):")
for day in sorted(relab):
    dsl = [d for d in deps if d["day"] == day]
    print(f"  {day} {day:%a}: colored-as {dict(relab[day])}; gray departures tracked {sum(d['tracked'] for d in dsl)}/{len(dsl)}; "
          f"plates {sorted({t['plate'] for t in trips if t['day'] == day})}")
print("#737373 trips during the temporary schedule:", sum(1 for t in trips if is_temp(t["day"]) and "#737373" in t["colors"]))
print("Sarı-Kırmızı/Mor-colored trips on default-schedule weekends:",
      sum(1 for t in trips if not is_temp(t["day"]) and t["day"].weekday() >= 5 and t["line"] in ("SK", "MOR", "KAH", "LAC")))
