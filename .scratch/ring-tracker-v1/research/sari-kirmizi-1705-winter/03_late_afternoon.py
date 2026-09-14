#!/usr/bin/env python3
"""Step 3: every tracked Sarı-Kırmızı start from 16:00 on default-schedule weekdays, and what each day shows.

Reads extract/trips.jsonl via match.build(). Usage: python3 03_late_afternoon.py > out/03_late_afternoon.txt

Trips counted: legacy trip_ids (history + archive) of group SK that drove (ticket 01 rule), start >= 15:57 local,
on non-holiday weekdays whose timetable is the default schedule. Start = leaving 150 m of a2Metro.
Slots by start time (local):
  16:00 [15:57,16:12)  16:20 [16:17,16:32)  16:40 [16:37,16:50)  16:40+10 [16:50,16:55)
  ~17:00 [16:55,17:03:30)  17:05 [17:03:30,17:17)  ~17:30 [17:25,17:33:30)  17:35 [17:33:30,17:47)
  anything else: other
"""
import collections
import datetime as dt
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import LINE_GROUP, at, departures, hm, local, period, semester, timetable  # noqa: E402
from match import build  # noqa: E402
from slots import SLOT_NAMES, WINDOW, bucket, secs, short, slot, sod  # noqa: E402


trips, res, dep_rows = build()
sk = [t for t in trips if t["group"] == "SK" and t["drove"] and t["period"] == "default" and t["day"].weekday() < 5
      and t["fallback"] is not None]
late = [t for t in sk if sod(t["start"]) >= secs("15:57:00") and local(t["start"]).date() == t["day"]]
for t in late:
    t["slot"] = slot(t["start"])

all_days = sorted({t["day"] for t in trips})
logged = set(all_days)
first_day, last_day = all_days[0], all_days[-1]
default_wd = []
d = first_day
while d <= last_day:
    if d.weekday() < 5 and period(d) == "default":
        default_wd.append(d)
    d += dt.timedelta(days=1)

# rows before 16:30 and after 17:45 on that day, any line: the logger was up around the slots
rows_by_day = collections.defaultdict(lambda: [False, False])
for t in trips:
    if local(t["t0"]).date() != t["day"]:
        continue
    if sod(t["t0"]) < secs("16:30:00"):
        rows_by_day[t["day"]][0] = True
    if sod(t["t1"]) > secs("17:45:00"):
        rows_by_day[t["day"]][1] = True
covered = {d for d in default_wd if all(rows_by_day[d])}

by_day = collections.defaultdict(lambda: collections.defaultdict(list))
for t in late:
    by_day[t["day"]][t["slot"]].append(t)

print("# 0. Coverage")
print("  default-schedule weekdays (non-holiday) from %s to %s: %d; with any logged trip_id: %d; with rows before 16:30 and after 17:45: %d"
      % (first_day, last_day, len(default_wd), sum(1 for d in default_wd if d in logged), len(covered)))
print("  default weekdays with no rows at all:", ", ".join(str(d) for d in default_wd if d not in logged) or "-")
print("  default weekdays logged but not covered around the slots:", ", ".join(str(d) for d in default_wd if d in logged and d not in covered) or "-")
print()

# ------------------------------------------------------------------------------------------------------------
print("# 1. Sarı-Kırmızı starts from 16:00 by month (trips that drove; covered default weekdays only)")
months = sorted({d.strftime("%Y-%m") for d in default_wd})
hdr = "  %-8s %5s " % ("month", "days") + " ".join("%8s" % s for s in SLOT_NAMES)
print(hdr)
for mo in months:
    days = [d for d in default_wd if d.strftime("%Y-%m") == mo and d in covered]
    c = collections.Counter(t["slot"] for t in late if t["day"] in days)
    print("  %-8s %5d " % (mo, len(days)) + " ".join("%8d" % c[s] for s in SLOT_NAMES))
print("  (a slot count above the number of days means two trips in that slot on some day)")
print()
print("  'other' starts:")
for t in sorted(late, key=lambda t: t["start"]):
    if t["slot"] == "other" and t["day"] in covered:
        print("    %s %s %s %s %s" % (t["day"], t["day"].strftime("%a"), hm(t["start"]), short(t["plate"]), t["src"]))
print()

print("# 1b. Start-minute histogram 16:45-17:50 by month (covered default weekdays; one char per trip)")
for mo in months:
    c = collections.Counter()
    for t in late:
        if t["day"].strftime("%Y-%m") == mo and t["day"] in covered and secs("16:45:00") <= sod(t["start"]) < secs("17:50:00"):
            c[local(t["start"]).strftime("%H:%M")] += 1
    print("  %s: %s" % (mo, " ".join("%s×%d" % (k, v) for k, v in sorted(c.items()))))
print()

print("# 1c. Did the rest of the afternoon shift? Start offset (min) vs the matched departure, trips matched to a default")
print("      weekday SK departure. p10 / p50 / p90 and share with offset < 0. The ~17:00 trips are measured against 17:00.")
cols = ["09:00-12:40", "13:00-15:40", "16:00", "16:20", "16:40", "17:05", "17:35", "~17:00 vs 17:00"]


def dep_col(t):
    if t.get("slot") == "~17:00":
        return "~17:00 vs 17:00"
    if not t["m_dep"]:
        return None
    x = local(t["m_dep"]).strftime("%H:%M")
    if x in ("16:00", "16:20", "16:40", "17:05", "17:35"):
        return x
    return "09:00-12:40" if x < "13:00" else "13:00-15:40"


def q(xs):
    xs = sorted(xs)
    if not xs:
        return "-"
    p = lambda f: xs[min(len(xs) - 1, int(f * len(xs)))]  # noqa: E731
    return "n=%d %+.1f/%+.1f/%+.1f neg=%d" % (len(xs), p(0.1), p(0.5), p(0.9), sum(1 for x in xs if x < 0))


off = collections.defaultdict(list)
for t in sk:
    if t["day"] not in covered:
        continue
    c = dep_col(t)
    if not c:
        continue
    ref = at(t["day"], "17:00") if c == "~17:00 vs 17:00" else t["m_dep"]
    off[(t["day"].strftime("%Y-%m"), c)].append((t["start"] - ref) / 60)
for mo in months:
    print("  %s" % mo)
    for c in cols:
        if off[(mo, c)]:
            print("      %-16s %s" % (c, q(off[(mo, c)])))
print()
print("  For comparison, starts against a real 17:00 (temporary schedules, trips matched to 17:00):")
for t in trips:
    if t["group"] == "SK" and t["drove"] and t["m_dep"] and t["period"] == "temporary" and local(t["m_dep"]).strftime("%H:%M") == "17:00":
        off[("temp", timetable(t["day"])[0])].append((t["start"] - t["m_dep"]) / 60)
for k in sorted(k for k in off if k[0] == "temp"):
    print("      %-20s %s" % (k[1], q(off[k])))
print()

# ------------------------------------------------------------------------------------------------------------
print("# 2. Per day, 2025-09-25..2026-01-17 and every later default weekday with a ~17:00 or ~17:30 trip")
print("  day            16:40                 ~17:00                17:05                 ~17:30                17:35")


def cellfmt(ts):
    return ",".join("%s %s" % (short(t["plate"]), hm(t["start"])) for t in ts) or "."


for d in default_wd:
    s = by_day.get(d, {})
    if not (d <= dt.date(2026, 1, 17) or s.get("~17:00") or s.get("~17:30")):
        continue
    flag = "" if d in covered else ("  NO ROWS" if d not in logged else "  not covered")
    print("  %s %s  %-21s %-21s %-21s %-21s %-21s%s" % (d, d.strftime("%a"), cellfmt(s.get("16:40", [])) + cellfmt(s.get("16:40+10", [])).replace(".", ""),
                                                    cellfmt(s.get("~17:00", [])), cellfmt(s.get("17:05", [])), cellfmt(s.get("~17:30", [])), cellfmt(s.get("17:35", [])), flag))
print()
w = [d for d in default_wd if by_day.get(d, {}).get("~17:00")]
print("  default weekdays with a ~17:00 trip: %d; first %s, last %s" % (len(w), w[0] if w else "-", w[-1] if w else "-"))
print("  of which inside 2025-11-24..2026-01-09: %d; outside: %s" % (sum(1 for d in w if WINDOW[0] <= d <= WINDOW[1]),
                                                                   ", ".join(str(d) for d in w if not WINDOW[0] <= d <= WINDOW[1]) or "none"))
ww = [d for d in default_wd if WINDOW[0] <= d <= WINDOW[1] and d in covered]
print("  covered default weekdays inside 2025-11-24..2026-01-09: %d; with ~17:00: %d; without: %s" % (
    len(ww), sum(1 for d in ww if by_day.get(d, {}).get("~17:00")), ", ".join(str(d) for d in ww if not by_day.get(d, {}).get("~17:00"))))
print()

# ------------------------------------------------------------------------------------------------------------
print("# 3. Day patterns (covered default weekdays). Columns: trips in ~17:00 / 17:05 / ~17:30 / 17:35")
tracked = collections.defaultdict(dict)  # day -> {(group, HH:MM): n trips matched}
for day, g, e, n, ms in dep_rows:
    tracked[day][(g, local(e).strftime("%H:%M"))] = len(ms)


def afternoon_full(d):
    """every SK departure 15:00-16:40 has a matched trip"""
    return all(tracked[d].get(("SK", x), 0) for x in ("15:00", "15:20", "15:40", "16:00", "16:20", "16:40"))


def day_full(d):
    """every departure of the day has a matched trip, except SK 17:05, SK 17:35 and Mor 00:30"""
    ks = [k for k in tracked[d] if k not in {("SK", "17:05"), ("SK", "17:35"), ("MOR", "00:30")}]
    return bool(ks) and all(tracked[d][k] for k in ks)


def pattern(d):
    s = by_day.get(d, {})
    return "%d/%d/%d/%d" % tuple(len(s.get(x, [])) for x in ("~17:00", "17:05", "~17:30", "17:35"))


for label, pred in (("all covered days", lambda d: True), ("SK 15:00-16:40 all tracked", afternoon_full), ("whole day tracked (except SK 17:05/17:35, Mor 00:30)", day_full)):
    print("  -- %s" % label)
    per_b = collections.defaultdict(collections.Counter)
    for d in default_wd:
        if d in covered and pred(d):
            per_b[bucket(d)][pattern(d)] += 1
    for b in sorted(per_b):
        tot = sum(per_b[b].values())
        print("    %-44s days=%3d  %s" % (b, tot, "  ".join("%s:%d" % kv for kv in sorted(per_b[b].items(), key=lambda kv: -kv[1]))))
print()
print("  hypothesis signatures inside 2025-11-24..2026-01-09 (covered days):")
sig = collections.Counter()
for d in ww:
    s = by_day.get(d, {})
    a, b, c, e = (len(s.get(x, [])) > 0 for x in ("~17:00", "17:05", "~17:30", "17:35"))
    if a and not b and c and not e:
        k = "(a) 17:00 + 17:30, no 17:05/17:35"
    elif a and not b and e:
        k = "(b) 17:00, no 17:05, 17:35 as usual"
    elif a and not b and not c and not e:
        k = "17:00 only, nothing at 17:30/17:35"
    elif a and b:
        k = "(c) 17:00 and 17:05 both"
    elif not a and b:
        k = "17:05, no 17:00"
    else:
        k = "neither 17:00 nor 17:05"
    sig[(k, afternoon_full(d), day_full(d))] += 1
for k in sorted(sig):
    print("    %-40s SK-afternoon-full=%-5s day-full=%-5s %d" % (*k, sig[k]))
print()

print("  tracked share of SK departures 09:00-16:40 per bucket (matched / scheduled), covered default weekdays:")
tb = collections.defaultdict(lambda: [0, 0])
for d in default_wd:
    if d not in covered:
        continue
    for (g, x), n in tracked[d].items():
        if g == "SK" and x <= "16:40":
            tb[bucket(d)][0] += n > 0
            tb[bucket(d)][1] += 1
for b in sorted(tb):
    print("    %-44s %d/%d (%.0f%%)" % (b, tb[b][0], tb[b][1], 100 * tb[b][0] / tb[b][1]))
print()

print("# 3b. Semester Break 2026 and Summer School 2026 weekdays: starts from 16:25 (temporary timetable ends with 16:30, 17:00)")
c = collections.Counter()
for t in trips:
    if t["group"] == "SK" and t["drove"] and t["period"] == "temporary" and t["day"].weekday() < 5 and sod(t["start"]) >= secs("16:25:00") and local(t["start"]).date() == t["day"]:
        m = local(t["start"])
        k = "16:30" if m.strftime("%H:%M") < "16:50" else "~17:00" if m.strftime("%H:%M:%S") < "17:15:00" else "~17:30" if m.strftime("%H:%M:%S") < "17:33:30" else "17:35" if m.strftime("%H:%M") < "17:47" else "other"
        c[(timetable(t["day"])[0], k)] += 1
for k in sorted(c):
    print("  %-20s %-7s %d" % (*k, c[k]))
