"""Replay every ring_history trip under R0, R1(T) and R2(T); save per-fix results.

Usage: TP_DATA=<dir with history.csv> python replay_all.py
Writes $TP_DATA/replay.pkl.

Line of a trip, two ways:
- project.py: fit each candidate line with R0; good = coverage (s_last / length) >= 0.9 and <= 10% of
  fixes more than 80 m off the path inside the window; colour line if good, else the good fit with the
  fewest off-route fixes, else the colour line flagged poor-fit.
- used here: the same choice, but judged by plain distance to the path, so it does not depend on the window:
  coverage = share of the path (sampled every 25 m) within 50 m of the trip's fix polyline (consecutive fixes
  joined when under 500 m apart); off-route = share of fixes more than 80 m from the whole path.
R2 runs twice: first with anchors from R1 (kept fixes with at most one pass within T in the window), then
with anchors from its own first run. Both are kept, to report how stable the reference is.
"""
import os, sys, pickle, multiprocessing as mp
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

CANDS = ["Sarı-Kırmızı Ring", "Kahverengi Ring", "Lacivert Ring", "Mor Ring"]
G = {}


def init():
    G["lines"], _ = tl.build_lines()


def cat_of(line, wp):
    """Turnaround category of a fix from the passes of the whole path within 80 m of it."""
    cs = {tl.region_of(line, s) for s, _ in wp}
    for c in tl.CATS:
        if c in cs:
            return c
    return "none"


def polycov(P, xs, ys, near=50.0, join=500.0):
    """Share of the path within `near` m of the trip's fix polyline."""
    ss = np.arange(0, P.length, 25.0)
    px = np.interp(ss, P.cum, P.x); py = np.interp(ss, P.cum, P.y)
    ax, ay = xs[:-1], ys[:-1]; dx, dy = np.diff(xs), np.diff(ys)
    l2 = dx ** 2 + dy ** 2
    ok = l2 <= join ** 2
    ax, ay, dx, dy, l2 = ax[ok], ay[ok], dx[ok], dy[ok], np.maximum(l2[ok], 1e-9)
    X = px[:, None]; Y = py[:, None]
    t = np.clip(((X - ax) * dx + (Y - ay) * dy) / l2, 0, 1)
    d = np.hypot(X - (ax + t * dx), Y - (ay + t * dy)).min(axis=1) if len(ax) else np.full(len(ss), np.inf)
    d = np.minimum(d, np.hypot(X - xs, Y - ys).min(axis=1))
    return float(np.mean(d <= near))


def choose(fits, cline):
    good = lambda f: f["cov"] >= 0.9 and f["off"] <= 0.1
    if cline in fits and good(fits[cline]):
        return cline, "colour"
    ok = [n for n, f in fits.items() if good(f)]
    if ok:
        return min(ok, key=lambda n: fits[n]["off"]), "geometry"
    return cline, "poor-fit"


def work(item):
    tid, tr = item
    lines = G["lines"]
    ts = tr["ts"]
    if len(ts) < 5:
        return tid, None
    xs, ys = tl.to_xy(tr["lat"], tr["lng"])
    cline = tl.color_line(tr["color"], int(ts[0]))
    cands = CANDS + [tl.gray_for(int(ts[0]))]
    fits0, fits1, mats = {}, {}, {}
    for name in cands:
        P = lines[name]["path"]
        M = tl.matrices(P, xs, ys)
        mats[name] = M
        r0 = tl.replay(M, P, xs, ys, ts, "R0")
        r1 = tl.replay(M, P, xs, ys, ts, "R1", 25.0)
        dtrue = M["dense"][1].min(axis=1)
        fits0[name] = {"cov": r0.s_cum[-1] / P.length, "off": float(np.mean(~r0.kept))}
        fits1[name] = {"cov": polycov(P, xs, ys), "off": float(np.mean(dtrue > tl.OFF)),
                       "cov_r1": r1.s_cum[-1] / P.length, "off_r1": float(np.mean(~r1.kept))}
    line0, how0 = choose(fits0, cline)
    line1, how1 = choose(fits1, cline)
    line = line1
    P = lines[line]["path"]
    M = mats[line]
    S, D = M["dense"]
    rec = {"trip_id": tid, "plate": tr["plate"], "color": tr["color"], "color_line": cline,
           "line": line, "how": how1, "line_pp": line0, "how_pp": how0,
           "fits0": fits0, "fits1": fits1,
           "ts": ts, "last_ts": tr["last_ts"], "n_rows": tr["n_rows"], "xs": xs, "ys": ys,
           "d_true": D.min(axis=1), "s_true": S[np.arange(len(ts)), D.argmin(axis=1)],
           "cat80": [cat_of(line, tl.whole_passes(S[i], D[i], tl.OFF)) for i in range(len(ts))],
           "rules": {}}
    keep = lambda R: {"kept": R.kept, "s_fix": R.s_fix, "s_cum": R.s_cum, "d": R.d.astype(np.float32),
                      "npass": R.npass.astype(np.int8), "ref": R.ref, "margin": R.choice_margin.astype(np.float32),
                      "passes": R.passes}
    rec["rules"]["R0"] = keep(tl.replay(M, P, xs, ys, ts, "R0"))
    # R0 under project.py's own line choice too (to compare with ticket 12)
    if line0 != line:
        M0 = mats[line0]
        r = tl.replay(M0, lines[line0]["path"], xs, ys, ts, "R0")
        rec["R0_pp"] = {"kept": r.kept, "d_true": M0["dense"][1].min(axis=1)}
    for T in tl.TS:
        r1 = tl.replay(M, P, xs, ys, ts, "R1", float(T))
        rec["rules"][f"R1_{T}"] = keep(r1)
        r2 = tl.replay(M, P, xs, ys, ts, "R2", float(T), anchors=tl.anchors_of(r1))
        rec["rules"][f"R2a_{T}"] = {"kept": r2.kept, "s_fix": r2.s_fix}
        r2b = tl.replay(M, P, xs, ys, ts, "R2", float(T), anchors=tl.anchors_of(r2))
        rec["rules"][f"R2_{T}"] = keep(r2b)
    return tid, rec


def main():
    trips = tl.load_trips()
    print("trips", len(trips), "fixes", sum(len(t["ts"]) for t in trips.values()),
          "rows", sum(t["raw_rows"] for t in trips.values()), file=sys.stderr)
    items = sorted(trips.items(), key=lambda kv: -len(kv[1]["ts"]))
    out = {}
    with mp.Pool(8, initializer=init) as pool:
        for k, (tid, rec) in enumerate(pool.imap_unordered(work, items, chunksize=4)):
            if rec is not None:
                out[tid] = rec
            if k % 500 == 0:
                print(k, len(items), file=sys.stderr)
    with open(os.path.join(tl.TP_DATA, "replay.pkl"), "wb") as f:
        pickle.dump(out, f, protocol=5)
    print("trips replayed", len(out))


if __name__ == "__main__":
    main()
