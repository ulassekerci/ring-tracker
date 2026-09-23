"""Replay every trip under R4 = R1(15) + derived heading, variants A (bearing from the previous kept fix)
and B (from the previous fix, kept or not), D = 15 and 30 m,
on the line replay_all.py chose, and derive its stop passages the same way as passages_all.py.
Also re-runs R1_15 on every 20th trip and checks it matches replay.pkl (the turnlib change is additive).
Usage: TP_DATA=... python r4_replay.py      (after replay_all.py)
Writes $TP_DATA/r4.pkl: {"fix": {tid: {rule: per-fix arrays}}, "pass": {tid: {rule: {t, gap, status, moved}}}}
"""
import os, sys, pickle, multiprocessing as mp
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

VARS = [("A", 15), ("A", 30), ("B", 15), ("B", 30)]
ST = {"ok": 0, "gap": 1, "missing": 2}
G = {}


def init():
    G["lines"], _ = tl.build_lines()


def work(item):
    tid, line, ts, xs, ys, check = item
    Ln = G["lines"][line]; P = Ln["path"]
    M = tl.matrices(P, xs, ys)
    fx, ps = {}, {}
    for v, D in VARS:
        name = f"R4{v}_{D}"
        R = tl.replay(M, P, xs, ys, ts, "R4", 15.0, D=float(D), variant=v)
        fx[name] = {"kept": R.kept, "s_fix": R.s_fix, "s_cum": R.s_cum, "d": R.d.astype(np.float32),
                    "npass": R.npass.astype(np.int8), "ncand": R.ncand.astype(np.int8), "hdg": R.hdg, "chg": R.chg,
                    "move": R.move.astype(np.float32), "passes": R.passes}
        pp, _, _ = tl.passages(ts, R.kept, R.s_cum, Ln, P.length)
        ps[name] = {"t": np.array([p["t"] for p in pp]), "gap": np.array([p["gap"] for p in pp]),
                         "status": np.array([ST[p["status"]] for p in pp], np.int8),
                         "moved": np.array([p.get("moved", False) for p in pp])}
    chk = None
    if check is not None:
        R = tl.replay(M, P, xs, ys, ts, "R1", 15.0)
        chk = bool(np.array_equal(R.kept, check[0]) and np.allclose(R.s_fix, check[1], equal_nan=True))
    return tid, fx, ps, chk


def main():
    B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
    items = []
    for n, (tid, r) in enumerate(sorted(B.items(), key=lambda kv: -len(kv[1]["ts"]))):
        chk = (r["rules"]["R1_15"]["kept"], r["rules"]["R1_15"]["s_fix"]) if n % 20 == 0 else None
        items.append((tid, r["line"], r["ts"], r["xs"], r["ys"], chk))
    del B
    out = {"fix": {}, "pass": {}}
    checks = []
    with mp.Pool(8, initializer=init) as pool:
        for k, (tid, fx, ps, chk) in enumerate(pool.imap_unordered(work, items, chunksize=4)):
            out["fix"][tid] = fx; out["pass"][tid] = ps
            if chk is not None:
                checks.append(chk)
            if k % 1000 == 0:
                print(k, len(items), file=sys.stderr)
    pickle.dump(out, open(os.path.join(tl.TP_DATA, "r4.pkl"), "wb"), protocol=5)
    print(f"trips {len(out['fix'])}; R1_15 re-run matches replay.pkl on {sum(checks)} of {len(checks)} checked trips")


if __name__ == "__main__":
    main()
