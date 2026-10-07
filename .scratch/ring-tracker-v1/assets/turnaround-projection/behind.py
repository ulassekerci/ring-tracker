"""How often is a bus really more than 50 m behind the projection's s, and what happens then?
Rule replayed: R4 (T=15, D=15, variant B). Line of each trip: replay_all.py's choice.
behind fix = on the route (a whole-path pass within 15 m) while every whole-path pass within 80 m is more than
50 m behind s, so the window cannot place it. Trips already back within 200 m of the path's end are left out.
Ends with fix-by-fix traces of five of the runs.
Usage: TP_DATA=... python behind.py > out/behind.txt   (after replay_all.py)
"""
import os, sys, pickle, datetime, multiprocessing as mp
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

TZ = datetime.timezone(datetime.timedelta(hours=3))
TRACES = [("Mor Ring", "2025-11-05 23:36:59"), ("Mor Ring", "2026-04-01 20:44:52"), ("Mor Ring", "2026-05-05 20:45:29"),
          ("Mor Ring", "2026-06-04 23:17:57"), ("Sarı-Kırmızı Ring", "2026-10-01 14:30:36")]
G = {}


def init():
    G["lines"], _ = tl.build_lines()


def work(item):
    tid, line, how, ts, xs, ys = item
    Ln = G["lines"][line]; P = Ln["path"]
    M = tl.matrices(P, xs, ys)
    Sd, Dd = M["dense"]
    R = tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")
    n = len(ts)
    stops = np.array([p["s"] for p in Ln["stops"]])
    behind = np.zeros(n, bool); gap = np.zeros(n); place = np.zeros(n)
    for i in range(1, n):
        sp = R.s_cum[i - 1]
        if sp >= P.length - 200.0:
            continue
        wp = tl.whole_passes(Sd[i], Dd[i], 80.0)
        on = [s for s, d in wp if d <= 15.0]
        if not on or max(s for s, _ in wp) >= sp - 50.0:
            continue
        behind[i] = True; place[i] = max(on); gap[i] = sp - place[i]
    runs = []
    i = 1
    while i < n:
        if not behind[i]:
            i += 1; continue
        j = i
        while j + 1 < n and behind[j + 1]:
            j += 1
        sp = R.s_cum[i - 1]
        later = np.flatnonzero(R.s_cum[j + 1:] > R.s_cum[j] + 1.0)
        caught = float(ts[j + 1 + later[0]] - ts[i]) if len(later) else None
        lo = max(0, i - 8)
        ds = np.diff(R.s_cum[lo:i]) if i - lo >= 2 else np.zeros(1)
        k = lo + int(np.argmax(ds))
        runs.append({"tid": tid, "line": line, "how": how, "t0": float(ts[i]), "n": j - i + 1,
                     "dur": float(ts[j] - ts[i]), "gap0": float(gap[i]), "gapmax": float(gap[i:j + 1].max()),
                     "gapmin": float(gap[i:j + 1].min()), "s": float(sp), "len": float(P.length),
                     "stops": int(np.sum((stops > place[i] + 40.0) & (stops <= sp))),
                     "caught": caught, "region": tl.region_of(line, sp), "jump": float(ds.max()),
                     "jdt": float(ts[k + 1] - ts[k]) if i - lo >= 2 else 0.0, "left": float(ts[-1] - ts[j])})
        i = j + 1
    return tid, n, int(R.kept.sum()), int(behind.sum()), runs


def is_long(r):
    return r["n"] >= 5 or r["dur"] >= 60


def trace(B, lines, stops, line, when):
    t0 = datetime.datetime.strptime(when, "%Y-%m-%d %H:%M:%S").replace(tzinfo=TZ).timestamp()
    for tid, r in B.items():
        if r["line"] != line or not (r["ts"][0] <= t0 <= r["ts"][-1]):
            continue
        ts, xs, ys = r["ts"], r["xs"], r["ys"]
        i0 = int(np.argmin(np.abs(ts - t0)))
        if abs(ts[i0] - t0) > 1:
            continue
        Ln = lines[line]; P = Ln["path"]
        M = tl.matrices(P, xs, ys); Sd, Dd = M["dense"]
        R = tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=15.0, variant="B")
        first = stops[Ln["stops"][0]["stop"]]
        fx, fy = tl.to_xy(first["lat"], first["lng"])
        d1 = np.hypot(xs - fx, ys - fy)
        st = datetime.datetime.fromtimestamp(ts[0], TZ)
        print(f"\n=== {line} trip {tid} starts {st:%Y-%m-%d %H:%M:%S}, {len(ts)} fixes, lasts {ts[-1] - ts[0]:.0f} s, "
              f"path {P.length:.0f} m; run starts at fix {i0}")
        print("  fix  time      dt  kept   s_fix   s_cum   d   m from 1st stop   whole-path passes within 15 m (s)")
        for i in range(max(0, i0 - 14), min(len(ts), i0 + 4)):
            wp = [round(s) for s, d in tl.whole_passes(Sd[i], Dd[i], 15.0)]
            t = datetime.datetime.fromtimestamp(ts[i], TZ)
            print(f"  {i:>4} {t:%H:%M:%S} {ts[i] - ts[i - 1] if i else 0:>4.0f}  {'yes' if R.kept[i] else 'NO ':<4} "
                  f"{R.s_fix[i] if R.kept[i] else float('nan'):>7.0f} {R.s_cum[i]:>7.0f} {min(R.d[i], 9999):>4.0f}  "
                  f"{d1[i]:>8.0f}        {wp}")
        print("  whole trip, s_cum at every 10th fix:", [int(v) for v in R.s_cum[::10]][:60])


def main():
    B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
    items = [(tid, r["line"], r["how"], r["ts"], r["xs"], r["ys"]) for tid, r in B.items()]
    tot_fix = tot_kept = tot_behind = 0
    runs = []; trips = set()
    with mp.Pool(8, initializer=init) as pool:
        for tid, n, k, b, rr in pool.imap_unordered(work, items, chunksize=8):
            tot_fix += n; tot_kept += k; tot_behind += b; runs += rr
            if rr:
                trips.add(tid)
    runs.sort(key=lambda r: (-r["dur"], r["t0"]))
    print(f"trips {len(items)}, fixes {tot_fix}, kept {tot_kept}")
    print(f"behind fixes (on route, every possible place > 50 m behind s): {tot_behind} in {len(runs)} runs on "
          f"{len(trips)} trips")
    for name, sel in (("all lines", runs), ("good-fit trips only", [r for r in runs if r["how"] != "poor-fit"])):
        print(f"\n== {name}: runs by length")
        long_ = [r for r in sel if is_long(r)]
        short = [r for r in sel if not is_long(r)]
        if short:
            g = [r["gapmax"] for r in short]
            print(f"  short (under 5 fixes and under 60 s): {len(short)} runs, {sum(r['n'] for r in short)} fixes, "
                  f"on {len({r['tid'] for r in short})} trips; gap p50/p90/max "
                  f"{np.percentile(g, 50):.0f}/{np.percentile(g, 90):.0f}/{max(g):.0f} m")
        print(f"  long (5+ fixes or 60+ s): {len(long_)} runs, {sum(r['n'] for r in long_)} fixes, on "
              f"{len({r['tid'] for r in long_})} trips")
        if long_:
            print(f"    caught up later: {sum(1 for r in long_ if r['caught'] is not None)}, never: "
                  f"{sum(1 for r in long_ if r['caught'] is None)}")
            print("    stops between the bus and s at the run's start: "
                  + ", ".join(f"{k} stops: {sum(1 for r in long_ if r['stops'] == k)}"
                              for k in sorted({r['stops'] for r in long_})))
    print("\n== every long run (5+ fixes or 60+ s), longest first")
    print("  day time            line                how       fixes  dur s  gap first/min/max m  s at start/len  "
          "stops  caught up after s  s jump before (m in s)  trip went on s  region")
    for r in runs:
        if not is_long(r):
            continue
        d = datetime.datetime.fromtimestamp(r["t0"], TZ)
        print(f"  {d:%Y-%m-%d %H:%M:%S} {r['line']:<19} {r['how']:<8} {r['n']:>5} {r['dur']:>6.0f}  "
              f"{r['gap0']:>6.0f}/{r['gapmin']:>5.0f}/{r['gapmax']:>5.0f}   {r['s']:>6.0f}/{r['len']:>5.0f}  {r['stops']:>5}  "
              f"{(str(round(r['caught'])) if r['caught'] is not None else 'never'):>8}  {r['jump']:>7.0f} in {r['jdt']:>4.0f}  "
              f"{r['left']:>8.0f}  {r['region']}")
    print("\n== short runs: gap of each, by size")
    sh = [r for r in runs if not is_long(r)]
    for a, b in ((50, 100), (100, 200), (200, 500), (500, 1e9)):
        c = [r for r in sh if a <= r["gapmax"] < b]
        print(f"  {a}-{b if b < 1e9 else '...'} m: {len(c)} runs, {sum(1 for r in c if r['caught'] is not None)} caught up later, "
              f"median s jump before {np.median([r['jump'] for r in c]) if c else 0:.0f} m")
    print("\n== traces: the 14 fixes before the run and its first 4")
    lines, stops = tl.build_lines()
    for line, when in TRACES:
        trace(B, lines, stops, line, when)


if __name__ == "__main__":
    main()
