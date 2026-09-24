import bisect, datetime as dt, os, sys
sys.path.insert(0, os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy"))
import rule
from common import TZ, hm, stop_dist, LINE_SHORT, STOPS, FIRST_STOPS
S = rule.load()
def nearest_stop(lat, lng):
    k = min(STOPS, key=lambda s: stop_dist(s, lat, lng)); return k, stop_dist(k, lat, lng)
for plate, day, a, b, fs in [("06 GE 5354", "2026-06-11", "14:50", "15:40", "a2Metro"), ("06 DN 6789", "2026-06-16", "16:30", "17:40", "a2Metro"),
                             ("06 BR 2698", "2026-08-17", "12:50", "13:30", "a2Metro"), ("06 DV 5326", "2026-04-03", "17:50", "18:35", "doguYurtlar"),
                             ("06 DV 5326", "2026-06-19", "21:40", "22:10", "a1Kapisi")]:
    d = dt.date.fromisoformat(day)
    ta = int(dt.datetime.combine(d, dt.time.fromisoformat(a), TZ).timestamp()); tb = int(dt.datetime.combine(d, dt.time.fromisoformat(b), TZ).timestamp())
    P = S["plates"][plate]; i = bisect.bisect_left(P["ts"], ta); last = None
    print("==", plate, day, a, "-", b, "from", fs)
    while i < len(P["ts"]) and P["ts"][i] <= tb:
        t = P["ts"][i]
        if last is None or t - last >= 60 or i + 1 == len(P["ts"]) or P["ts"][i + 1] - t > 90:
            ns, nd = nearest_stop(P["lat"][i], P["lng"][i])
            print("  %s listing %3s %5.0f m from %-11s near %-18s %4.0f m %s %s" % (hm(t), P["lid"][i], stop_dist(fs, P["lat"][i], P["lng"][i]), fs, ns, nd, "GARAGE" if P["gar"][i] else "", P["fam"][i]))
            last = t
        i += 1
    for s in S["trips_by_plate"].get(plate, []):
        if ta - 3600 <= s["ts"] <= tb + 3600:
            print("  trip start %s -> %s %s, arrive %s" % (hm(s["ts"]), LINE_SHORT[s["dep"]["line"]], s["dep"]["hhmm"], hm(s["arrive"])))
    # any other vehicle's starts of departures on that line around then
    for D in S["deps_by_day"][d]:
        if ta <= D["T"] <= tb and D["fs"] == fs:
            st = D["start"]
            print("  dep %s %s: %s" % (LINE_SHORT[D["line"]], D["hhmm"], "started %s by %s" % (hm(st["ts"]), st["plate"]) if st else "no tracked start"))
