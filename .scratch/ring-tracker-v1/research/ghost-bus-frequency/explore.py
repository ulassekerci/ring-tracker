"""Exploration: start-offset distribution, off-schedule running days, logger silence gaps."""
import collections
import datetime as dt

from common import *

trips = load_trips()
print("trips", len(trips), collections.Counter(t["line"] for t in trips))

# 1. offset of trip start to nearest departure of same line on that day's schedule source
print("\n## offset (trip start - nearest departure, minutes), 1-min bins, history|archive")
hist = collections.defaultdict(collections.Counter)
for t in trips:
    deps = all_departures_any_day(t["day"]).get(t["line"])
    if not deps:
        continue
    off = min((t["m0"] - d for d in deps), key=abs)
    t["off"] = off
    b = int(off // 1) if -30 <= off < 30 else ("<-30" if off < -30 else ">=30")
    hist[(t["line"], t["src"])][b] += 1
for line in LINE_ORDER:
    for src in "ha":
        c = hist[(line, src)]
        tot = sum(c.values())
        if not tot:
            continue
        keys = ["<-30"] + list(range(-30, 30)) + [">=30"]
        print(line, src, tot, " ".join(f"{k}:{c[k]}" for k in keys if c[k]))

# 2. days on which lines ran outside their weekend flag
print("\n## off-schedule days (line ran on a day its weekend flag excludes)")
byday = collections.defaultdict(lambda: collections.defaultdict(list))
for t in trips:
    byday[t["day"]][t["line"]].append(t)
for day in sorted(byday):
    sched = schedule_for(day)
    for line, ts in byday[day].items():
        if line in ("MIXED", "?"):
            continue
        if line not in sched:
            hs = sum(1 for x in ts if x["src"] == "h")
            print(day, day.strftime("%a"), line, "trips", len(ts), "history", hs,
                  "holiday" if day in HOLIDAYS else "", "temp" if is_temp(day) else "",
                  "plates", sorted({x["plate"] for x in ts}))

# 3. logger silence: gaps between consecutive logged minutes >= 90 min
print("\n## gaps >= 90 min between logged minutes (local times)")
mins = load_minutes()
for (a, *_), (b, *_) in zip(mins, mins[1:]):
    g = (b - a) / 60
    if g >= 90:
        la = dt.datetime.fromtimestamp(a, LOCAL)
        lb = dt.datetime.fromtimestamp(b, LOCAL)
        print(f"{la:%Y-%m-%d %a %H:%M} -> {lb:%Y-%m-%d %a %H:%M}  {g/60:.1f} h")
