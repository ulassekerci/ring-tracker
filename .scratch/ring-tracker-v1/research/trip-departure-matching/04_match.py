#!/usr/bin/env python3
"""Step 4: match logged trips to departures and measure where matching breaks.

Reads $RING_EXTRACT_DIR/trips.jsonl (02_trips.py). Prints every table quoted in the findings file.
Usage: python3 04_match.py > out/04_match.txt

Definitions used throughout
- line group: SK (Sarı+Kırmızı colors), KAH, LAC, MOR, GRAY (Gri Ring Sabah + Gri Ring Akşam, one color).
  A trip's group is its color's group if that group has departures that service day; otherwise the running
  group whose section geometry the trip fits best ("fallback").
- start: time the vehicle leaves the group's first stop (first poll > 150 m away after the last poll
  <= 150 m that precedes the trip's farthest point). SK/GRAY: a2Metro, KAH/MOR: a1Kapisi, LAC: doguYurtlar.
- arrival: first poll back within 300 m (200 m for doguYurtlar) of the first stop after the farthest point.
- drove: the trip began at the first stop (a poll within 150 m before its farthest point, or a first poll
  within 350 m) AND got >= 60 % of the group's farthest-stop distance away from it.
"""
import collections
import datetime as dt
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, LINE_FAMILY, LINES, departures, load_trips, local, period  # noqa: E402

GROUP_FIRST_STOP = {"SK": "a2Metro", "GRAY": "a2Metro", "KAH": "a1Kapisi", "MOR": "a1Kapisi", "LAC": "doguYurtlar"}
GROUP_GEOMS = {"SK": ["SK"], "KAH": ["KAH"], "LAC": ["LAC"], "MOR": ["MOR"], "GRAY": ["GRAY_DAY", "GRAY_NIGHT"]}
GEOMS = ["SK", "KAH", "LAC", "MOR", "GRAY_DAY", "GRAY_NIGHT"]
TRANSITION = (dt.date(2026, 7, 1), dt.date(2026, 7, 12))  # reporting label only, see section 11

stops = json.load(open(os.path.join(DATA, "stops.json")))
COS = math.cos(math.radians(39.9))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111195.0, (a[1] - b[1]) * 111195.0 * COS)


MAXDIST = collections.defaultdict(float)
for line in LINES:
    g = LINE_FAMILY[line["name"]]
    s0 = stops[GROUP_FIRST_STOP[g]]
    for sec in line["sections"]:
        for st in sec["stops"]:
            s = stops[st["stop"]]
            MAXDIST[g] = max(MAXDIST[g], dist((s0["lat"], s0["lng"]), (s["lat"], s["lng"])))

DROVE_SHARE = 0.6
START_RADIUS = 350  # m, see "began at the first stop" below
WINDOWS = {"SK": (-3, 10), "KAH": (-3, 10), "LAC": (-3, 15), "MOR": (-3, 15), "GRAY": (-3, 20)}


def fmt(epoch):
    return local(epoch).strftime("%H:%M:%S") if epoch else "-"


def pct(a, b):
    return f"{100 * a / b:.2f}%" if b else "n/a"


def quant(xs, ps=(0, 0.01, 0.05, 0.5, 0.95, 0.99, 1)):
    xs = sorted(xs)
    if not xs:
        return "n=0"
    return f"n={len(xs)} " + " ".join(
        f"{'min' if p == 0 else 'max' if p == 1 else 'p' + str(int(p * 100))}={xs[min(len(xs) - 1, int(p * len(xs)))]:.1f}"
        for p in ps
    )


def bucket(day):
    per = period(day)
    if per == "default" and TRANSITION[0] <= day <= TRANSITION[1]:
        return "transition"
    return per


trips = load_trips()
_dep_cache = {}


def day_deps(day):
    if day not in _dep_cache:
        _dep_cache[day] = departures(day)
    return _dep_cache[day]


def offv(t, g):
    v = t["off_" + g]
    return 9 if v is None else v


# ---------------------------------------------------------------------------------------------
# 1. line group
for t in trips:
    running = {LINE_FAMILY[n] for _, n in day_deps(t["day"])}
    if t["family"] in running:
        t["group"], t["fallback"] = t["family"], False
    elif running:
        t["group"] = min(running, key=lambda g: min(offv(t, x) for x in GROUP_GEOMS[g]))
        t["fallback"] = True
    else:
        t["group"], t["fallback"] = t["family"], None
    fs = GROUP_FIRST_STOP[t["group"]]
    t["start"], t["arrive"], t["far"] = t["dep_" + fs], t["ret_" + fs], t["far_" + fs]
    # began at the first stop: a poll within 150 m before the farthest point, or a first poll within 350 m
    # (the legacy logger opens a trip_id as the vehicle pulls away, so first polls land 100-350 m out)
    t["loops"] = t["loops_" + fs]
    t["nbf"] = t["nbf_" + fs] or t["d0_" + fs] <= START_RADIUS
    t["reach"] = t["far"] is not None and t["far"] >= DROVE_SHARE * MAXDIST[t["group"]]
    t["drove"] = t["reach"] and t["nbf"]
    t["bucket"] = bucket(t["day"])

print("# 1. Line group assignment")
print("farthest stop from first stop (m):", {g: round(v) for g, v in MAXDIST.items()})
c = collections.Counter((t["period"], t["fallback"], t["family"], t["group"]) for t in trips)
for k in sorted(c, key=str):
    print("  period=%-9s fallback=%-5s color=%-4s -> group=%-4s %d" % (*k, c[k]))
print()
print("  fallback trips by weekday/time (non-holiday):")
c = collections.Counter()
for t in trips:
    if t["fallback"] and t["period"] != "holiday":
        c[(t["period"], t["day"].strftime("%a"), t["family"], t["group"])] += 1
print("   ", dict(c))
print()

print("# 1b. Route geometry: median share of route rows off each section geometry (trips that drove, >= 20 route rows)")
geo = collections.defaultdict(lambda: collections.defaultdict(list))
for t in trips:
    if not t["drove"] or t["route_rows"] < 20:
        continue
    h = local(t["start"]).hour
    key = (t["bucket"], "weekend" if t["day"].weekday() >= 5 else "weekday", "color=" + t["family"], "start<19h" if 6 <= h < 19 else "start>=19h")
    for g in GEOMS:
        geo[key][g].append(offv(t, g))
print("  %-52s %s" % ("", " ".join("%10s" % g for g in GEOMS)))
for key in sorted(geo):
    n = len(geo[key]["SK"])
    med = [sorted(geo[key][g])[n // 2] for g in GEOMS]
    print("  %-52s %s" % (" ".join(key) + f" n={n}", " ".join("%10.3f" % m for m in med)))
print()

# ---------------------------------------------------------------------------------------------
# 2. trip_id classes


def tclass(t):
    if t["fallback"] is None:
        return "day without departures for any line"
    if not t["reach"]:
        return "fragment: never got far from first stop"
    if not t["nbf"]:
        return "starts away from first stop (positioning or tracking began mid-trip)"
    if t["loops"] >= 2:
        return "merged: >= 2 returns to first stop"
    if t["arrive"] is None:
        return "drove, never came back to first stop"
    return "full: left first stop, came back"


print("# 2. trip_id classes")
c = collections.Counter((t["period"], t["src"], tclass(t)) for t in trips)
for k in sorted(c):
    print("  %-9s %-7s %-72s %d" % (*k, c[k]))
print()

# ---------------------------------------------------------------------------------------------
# 3. offsets vs nearest departure
print("# 3. start offset vs nearest scheduled departure of the group (min), trips that drove, non-holiday")
by = collections.defaultdict(list)
for t in trips:
    if not t["drove"] or t["period"] == "holiday" or t["fallback"] is None:
        continue
    ds = [e for e, n in day_deps(t["day"]) if LINE_FAMILY[n] == t["group"]]
    e = min(ds, key=lambda e: abs(t["start"] - e))
    t["nearest_off"] = (t["start"] - e) / 60
    by[(t["period"], t["group"], t["src"])].append(t["nearest_off"])
for k in sorted(by):
    print("  %-9s %-4s %-7s %s" % (*k, quant(by[k])))
print("  history, share inside [-3, +5] / [-3, +10]:")
for k in sorted(by):
    if k[2] == "history":
        xs = by[k]
        print("    %-9s %-4s %s / %s" % (k[0], k[1], pct(sum(1 for x in xs if -3 <= x <= 5), len(xs)), pct(sum(1 for x in xs if -3 <= x <= 10), len(xs))))
print()

# ---------------------------------------------------------------------------------------------
# 4. matching


def align(ts, ds, lo, hi):
    """Order-preserving one-to-one alignment; max #pairs with lo <= offset <= hi, then min sum |offset|."""
    n, m = len(ts), len(ds)
    best = [[(0, 0.0, None)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cands = [(best[i - 1][j][0], best[i - 1][j][1], "skip_t"), (best[i][j - 1][0], best[i][j - 1][1], "skip_d")]
            off = (ts[i - 1] - ds[j - 1]) / 60
            if lo <= off <= hi:
                cands.append((best[i - 1][j - 1][0] + 1, best[i - 1][j - 1][1] + abs(off), "match"))
            best[i][j] = max(cands, key=lambda x: (x[0], -x[1]))
    out, i, j = {}, n, m
    while i > 0 and j > 0:
        mv = best[i][j][2]
        if mv == "match":
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif mv == "skip_t":
            i -= 1
        else:
            j -= 1
    return out


def run_matching(windows):
    groups = collections.defaultdict(list)
    for t in trips:
        if t["period"] != "holiday" and t["fallback"] is not None and t["drove"]:
            groups[(t["day"], t["group"])].append(t)
    res, dep_rows = [], []
    days = sorted({t["day"] for t in trips if t["period"] != "holiday"})
    for day in days:
        deps = day_deps(day)
        for g in sorted({LINE_FAMILY[n] for _, n in deps} | {gg for d, gg in groups if d == day}):
            ds = [(e, n) for e, n in deps if LINE_FAMILY[n] == g]
            ts = sorted(groups.get((day, g), []), key=lambda t: t["start"])
            m = align([t["start"] for t in ts], [e for e, _ in ds], *windows[g])
            per_dep = collections.defaultdict(list)
            for i, t in enumerate(ts):
                if i in m:
                    res.append((t, *ds[m[i]]))
                    per_dep[m[i]].append(t)
                else:
                    res.append((t, None, None))
            for j, (e, n) in enumerate(ds):
                dep_rows.append((day, g, e, n, per_dep.get(j, [])))
    return res, dep_rows


def ambiguous(t, windows):
    lo, hi = windows[t["group"]]
    return sum(1 for e, n in day_deps(t["day"]) if LINE_FAMILY[n] == t["group"] and lo <= (t["start"] - e) / 60 <= hi) >= 2


res, dep_rows = run_matching(WINDOWS)
for t, e, n in res:
    t["m_dep"], t["m_line"] = e, n

print("# 4. Rule: per (service day, line group), order-preserving one-to-one alignment of trips that drove to departures; window", WINDOWS)
tab = collections.defaultdict(collections.Counter)
for t, e, n in res:
    v = tab[(t["period"], t["group"], t["src"])]
    v["drove"] += 1
    v["matched" if e else "unmatched"] += 1
    v["amb"] += ambiguous(t, WINDOWS)
for k in sorted(tab):
    v = tab[k]
    print("  %-9s %-4s %-7s drove=%5d matched=%5d unmatched=%4d (%s) in-window-of-2-departures=%d" % (*k, v["drove"], v["matched"], v["unmatched"], pct(v["unmatched"], v["drove"]), v["amb"]))
for per in ("default", "temporary"):
    for src in ("history", "archive", None):
        sub = [x for x in res if x[0]["period"] == per and (src is None or x[0]["src"] == src)]
        um = sum(1 for x in sub if not x[1])
        print("  TOTAL %-9s %-7s unmatched %d/%d (%s)" % (per, src or "both", um, len(sub), pct(um, len(sub))))
print()
print("  every unmatched trip that drove:")
by_plate = collections.defaultdict(list)
for t in trips:
    by_plate[t["plates"][0]].append(t)
for v in by_plate.values():
    v.sort(key=lambda t: t["t0"])
prev_of = {}
for v in by_plate.values():
    for a, b in zip(v, v[1:]):
        prev_of[b["trip_id"]] = a
for t, e, n in sorted(res, key=lambda x: x[0]["start"]):
    if e:
        continue
    ds = [(x, nn) for x, nn in day_deps(t["day"]) if LINE_FAMILY[nn] == t["group"]]
    near = min(ds, key=lambda d: abs(t["start"] - d[0]))
    taken = next((o for o, oe, on in res if oe == near[0] and o["group"] == t["group"] and o["day"] == t["day"]), None)
    p = prev_of.get(t["trip_id"])
    print("    %s %-7s %s %s %-4s color=%-4s start %s nearest %s (%+.1f min) taken_by=%s prev=%s/%s end %s" % (
        t["bucket"], t["src"], t["trip_id"], t["day"].strftime("%Y-%m-%d %a"), t["group"], t["family"], fmt(t["start"]),
        fmt(near[0])[:5], (t["start"] - near[0]) / 60, (taken["trip_id"] + " start " + fmt(taken["start"])) if taken else "-",
        p["group"] if p else "-", p["src"] if p else "-", fmt(p["t1"]) if p else "-"))
    neigh = []
    for x, nn in ds:
        if abs(x - t["start"]) <= 35 * 60:
            o = next((o for o, oe, on in res if oe == x and o["group"] == t["group"] and o["day"] == t["day"]), None)
            neigh.append("%s<-%s" % (fmt(x)[:5], fmt(o["start"]) if o else "none"))
    print("        neighbouring departures (scheduled<-matched start): " + ", ".join(neigh))
print()
print("  departures by number of matched trips (0 = nothing logged that drove it):")
c = collections.Counter((period(d), g, len(ms)) for d, g, e, n, ms in dep_rows)
for k in sorted(c):
    print("    %-9s %-4s matched=%d: %d" % (*k, c[k]))
print()

print("# 5. Window sensitivity (trips that drove, non-holiday)")
for label, w in [
    ("[-2,+5] all groups", {g: (-2, 5) for g in WINDOWS}),
    ("[-3,+8] all groups", {g: (-3, 8) for g in WINDOWS}),
    ("chosen", WINDOWS),
    ("[-5, headway-5]", {"SK": (-5, 15), "KAH": (-5, 15), "LAC": (-5, 25), "MOR": (-5, 35), "GRAY": (-5, 55)}),
]:
    r, _ = run_matching(w)
    for per in ("default", "temporary"):
        sub = [x for x in r if x[0]["period"] == per]
        um = sum(1 for x in sub if not x[1])
        amb = sum(1 for x in sub if ambiguous(x[0], w))
        diff = sum(1 for x in sub if x[1] != x[0]["m_dep"])
        print("  %-22s %-9s unmatched %4d/%d (%s) in-window-of-2=%d assignments differing from chosen=%d" % (label, per, um, len(sub), pct(um, len(sub)), amb, diff))
print()

print("# 6. Naive rule (trip -> nearest departure of its group, no one-to-one): departures claimed by >1 trip that drove")
claims = collections.Counter()
for t, e, n in res:
    ds = [x for x, nn in day_deps(t["day"]) if LINE_FAMILY[nn] == t["group"]]
    claims[(t["period"], t["group"], min(ds, key=lambda x: abs(t["start"] - x)))] += 1
print("   ", dict(collections.Counter((k[0], k[1], v) for k, v in claims.items() if v > 1)))
print()

# ---------------------------------------------------------------------------------------------
# 7. gray
print("# 7. GRAY: arrival back near a2Metro vs the next gray departure (matched trips)")
gray = [t for t, e, n in res if t["group"] == "GRAY" and e]
rows = []
for t in gray:
    nxt = [(e, n) for e, n in day_deps(t["day"]) if LINE_FAMILY[n] == "GRAY" and e > t["m_dep"]]
    if not nxt:
        continue
    end = t["arrive"] or t["t1"]
    rows.append(((nxt[0][0] - end) / 60, t, nxt[0][0], nxt[0][1], bool(t["arrive"])))
for b in ("default", "transition", "temporary"):
    for src in ("history", "archive", "both"):
        sub = [r for r in rows if r[1]["bucket"] == b and (src == "both" or r[1]["src"] == src)]
        print("  %-10s %-7s slack %s | negative=%d | arrival seen=%d/%d" % (b, src, quant([r[0] for r in sub]), sum(1 for r in sub if r[0] < 0), sum(1 for r in sub if r[4]), len(sub)))
print("  same slack but using the trip_id's last poll as the end (legacy trip_id end, includes terminal wait):")
for b in ("default", "transition", "temporary"):
    sub = [(nxt_e - t["t1"]) / 60 for s, t, nxt_e, nn, ret in rows if t["bucket"] == b]
    print("    %-10s %s | negative=%d" % (b, quant(sub), sum(1 for x in sub if x < 0)))
print("  gray start->arrival duration (min):")
for b in ("default", "transition", "temporary"):
    for ln in ("Gri Ring Sabah", "Gri Ring Akşam"):
        print("    %-10s %-15s %s" % (b, ln, quant([(t["arrive"] - t["start"]) / 60 for t in gray if t["bucket"] == b and t["m_line"] == ln and t["arrive"]])))
print("  15 smallest slacks:")
for s, t, ne, nn, ret in sorted(rows, key=lambda r: r[0])[:15]:
    print("    slack=%5.1f %-10s %-7s %s %s dep %s %-14s left %s back %s | next %s %-14s | color=%s far=%s garage_rows=%s offcampus_rows=%s" % (
        s, t["bucket"], t["src"], t["trip_id"], t["day"].strftime("%Y-%m-%d %a"), fmt(t["m_dep"])[:5], t["m_line"], fmt(t["start"]),
        fmt(t["arrive"]) if ret else "unseen, last poll " + fmt(t["t1"]), fmt(ne)[:5], nn, t["family"], t["far"], t["garage_rows"], t["offcampus_rows"]))
print("  last Sabah departure of the day -> first Akşam departure:")
sub = [r for r in rows if r[1]["m_line"] == "Gri Ring Sabah" and r[3] == "Gri Ring Akşam"]
for b in ("default", "transition", "temporary"):
    print("    %-10s %s" % (b, quant([r[0] for r in sub if r[1]["bucket"] == b])))
for s, t, ne, nn, ret in sorted(sub, key=lambda r: r[0])[:5]:
    print("     slack=%.1f %s %s %s left %s back %s" % (s, t["bucket"], t["trip_id"], t["day"], fmt(t["start"]), fmt(t["arrive"]) if ret else "unseen, last poll " + fmt(t["t1"])))
print("  consecutive matched gray trips on a day where the later one leaves before the earlier one is back:")
byday = collections.defaultdict(list)
for t in gray:
    byday[t["day"]].append(t)
pairs = ov = 0
for d, ts in sorted(byday.items()):
    ts.sort(key=lambda t: t["m_dep"])
    for a, b in zip(ts, ts[1:]):
        pairs += 1
        if b["start"] < (a["arrive"] or a["t1"]):
            ov += 1
            print("    %s %s back %s / %s left %s" % (d, a["trip_id"], fmt(a["arrive"] or a["t1"]), b["trip_id"], fmt(b["start"])))
print("    overlapping pairs: %d of %d" % (ov, pairs))
print("  any two gray trips that drove (matched or not, any source) in progress at the same time on one day:")
allg = collections.defaultdict(list)
for t in trips:
    if t["group"] == "GRAY" and t["drove"] and t["period"] != "holiday":
        allg[t["day"]].append(t)
cnt = 0
for d, ts in sorted(allg.items()):
    ts.sort(key=lambda t: t["start"])
    for a, b in zip(ts, ts[1:]):
        if b["start"] < (a["arrive"] or a["t1"]):
            cnt += 1
            print("    %s %s %s %s-%s / %s %s %s-%s" % (d, a["src"], a["trip_id"], fmt(a["start"]), fmt(a["arrive"] or a["t1"]), b["src"], b["trip_id"], fmt(b["start"]), fmt(b["arrive"] or b["t1"])))
print("    count:", cnt)
print()

# ---------------------------------------------------------------------------------------------
# 8. segmentation vs departures
print("# 8. trip_id segmentation vs departures")
print("  other trip_ids of the same vehicle overlapping [scheduled departure - 15 min, arrival or last poll] of a matched trip:")
kinds = collections.Counter()
ex = collections.defaultdict(list)
for t, e, n in res:
    if not e:
        continue
    end = t["arrive"] or t["t1"]
    labels = []
    for o in by_plate[t["plates"][0]]:
        if o is t or not (o["t1"] > e - 15 * 60 and o["t0"] < end):
            continue
        if o["t0"] < t["t0"] and o["t1"] <= t["t0"] + 5:
            labels.append("previous trip_id ends as this one begins" if o["drove"] else "fragment before (approach/wait)")
        elif o["drove"]:
            labels.append("another trip that drove overlaps")
        else:
            labels.append("fragment during/after")
    key = (t["period"], t["src"], " + ".join(sorted(set(labels))) or "alone")
    kinds[key] += 1
    if len(ex[key]) < 2:
        ex[key].append(t["trip_id"])
for k in sorted(kinds):
    print("    %-9s %-7s %-75s %5d e.g. %s" % (*k, kinds[k], ex[k]))
print()
print("  matched trips whose trip_id contains more than one departure (>= 2 returns to first stop): %d" % sum(1 for t, e, n in res if e and t["loops"] >= 2))
print("  departures with >1 trip_id that drove inside [departure-3, departure+window]:",
      dict(collections.Counter((period(d), g) for d, g, e, n, ms in dep_rows
                               if sum(1 for t in trips if t["drove"] and t["group"] == g and t["day"] == d and WINDOWS[g][0] <= (t["start"] - e) / 60 <= WINDOWS[g][1]) > 1)))
print()
print("  trip_ids that drove but never came back, followed by the same vehicle within 10 min by a trip_id that starts away from its first stop:")
c = collections.Counter()
exs = []
for v in by_plate.values():
    for a, b in zip(v, v[1:]):
        if a["drove"] and a["arrive"] is None and b["t0"] - a["t1"] <= 600 and not b["nbf"] and a["period"] != "holiday":
            same = a["group"] == b["group"]
            c[(a["period"], a["src"] + "->" + b["src"], "same group" if same else "group change")] += 1
            if same and len(exs) < 6:
                exs.append((a["trip_id"], a["day"], fmt(a["t1"]), a["state1"], b["trip_id"], fmt(b["t0"]), b["state0"], b["far"]))
print("   ", dict(c))
for x in exs:
    print("    ", x)
print()

# ---------------------------------------------------------------------------------------------
# 9. Sarı-Kırmızı
print("# 9. Sarı-Kırmızı color-run patterns between start and arrival (runs >= 3 rows), matched trips")
c = collections.Counter()
for t, e, n in res:
    if t["group"] != "SK" or not e or t["family"] != "SK":
        continue
    end = t["arrive"] or t["t1"]
    seq = []
    for color, cnt_, a, b in t["runs"]:
        if b < t["start"] or a > end or cnt_ < 3:
            continue
        ch = {"#FFFF57": "Y", "#FF0000": "R"}.get(color, "?")
        if not seq or seq[-1] != ch:
            seq.append(ch)
    c[(t["period"], t["src"], "".join(seq) or "(none)")] += 1
for k in sorted(c):
    print("  %-9s %-7s %-6s %d" % (*k, c[k]))
print("  max Sarı-Kırmızı trips in progress at once per default weekday (matched, start..arrival):")
h = collections.Counter()
byday = collections.defaultdict(list)
for t, e, n in res:
    if t["group"] == "SK" and e and t["arrive"] and t["period"] == "default" and t["arrive"] - t["start"] < 2 * 3600:
        byday[t["day"]].append((t["start"], t["arrive"]))
for d, iv in byday.items():
    cur = mx = 0
    for _, x in sorted([(a, 1) for a, b in iv] + [(b, -1) for a, b in iv]):
        cur += x
        mx = max(mx, cur)
    h[mx] += 1
print("   ", dict(sorted(h.items())))
print("  Sarı-Kırmızı start->arrival (min), default:", quant([(t["arrive"] - t["start"]) / 60 for t, e, n in res if t["group"] == "SK" and e and t["arrive"] and t["period"] == "default"]))
print("  Sarı-Kırmızı start->arrival (min), temporary:", quant([(t["arrive"] - t["start"]) / 60 for t, e, n in res if t["group"] == "SK" and e and t["arrive"] and t["period"] == "temporary"]))
print()

# ---------------------------------------------------------------------------------------------
# 10. vehicles changing lines
print("# 10. Vehicles changing lines")
vd = collections.defaultdict(set)
for t, e, n in res:
    vd[(t["plates"][0], t["day"])].add(t["group"])
print("  vehicle-days (with a trip that drove): %d, serving >1 line group: %d" % (len(vd), sum(1 for v in vd.values() if len(v) > 1)))
um = tot = 0
for v in by_plate.values():
    dv = [t for t in v if t["drove"] and t["period"] != "holiday" and t["fallback"] is not None]
    for a, b in zip(dv, dv[1:]):
        if a["day"] == b["day"] and a["group"] != b["group"]:
            tot += 1
            um += b["m_dep"] is None
print("  first trip after a line change: %d, of which unmatched: %d" % (tot, um))
print()

# ---------------------------------------------------------------------------------------------
# 11. days whose trips don't look like the schedule in force
print("# 11. (day, group) with >= 4 matched trips where < 60 % of the scheduled departures got a trip, non-holiday")
per_dg = collections.defaultdict(list)
for d, g, e, n, ms in dep_rows:
    per_dg[(d, g)].append((e, len(ms)))
for (d, g), v in sorted(per_dg.items()):
    matched = sum(1 for _, k in v if k)
    if matched >= 4 and matched / len(v) < 0.6:
        mins = collections.Counter(local(e).strftime("%M") for e, k in v if k)
        print("  %s %s %-9s %-4s matched %2d/%2d departures; matched minute-of-hour: %s" % (d, d.strftime("%a"), period(d), g, matched, len(v), dict(sorted(mins.items()))))
print()
print("# 12. Matched departure times per day around the temporary schedule's start (2026-06-29..2026-07-20)")
for d in sorted({x[0] for x in dep_rows}):
    if not (dt.date(2026, 6, 29) <= d <= dt.date(2026, 7, 20)):
        continue
    for g in ("SK", "MOR", "GRAY", "KAH", "LAC"):
        got = sorted(local(e).strftime("%H:%M") for dd, gg, e, n, ms in dep_rows if dd == d and gg == g and ms)
        sched = sum(1 for dd, gg, e, n, ms in dep_rows if dd == d and gg == g)
        if sched or got:
            print("  %s %s %-9s %-4s %2d/%2d departures matched: %s" % (d, d.strftime("%a"), period(d), g, len(got), sched, " ".join(got)))
print()
print("  service days with no rows at all inside the logged range (excluding 2026-01-19..2026-02-15):")
have = {t["day"] for t in trips}
d = dt.date(2025, 9, 26)
gaps = []
while d <= dt.date(2026, 9, 12):
    if d not in have and not (dt.date(2026, 1, 19) <= d <= dt.date(2026, 2, 15)):
        gaps.append(d.strftime("%Y-%m-%d %a") + ("(hol)" if period(d) == "holiday" else ""))
    d += dt.timedelta(days=1)
print("   ", ", ".join(gaps))
