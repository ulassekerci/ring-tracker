"""Stop passages of every replayed trip under every rule (predictor rules: reached = stop - 40 m,
departed = stop + 40 m, linear in time between the two kept fixes around the crossing, dropped when
their gap is over 60 s, missing when no kept fix lies on one side). Saves $TP_DATA/passages.pkl:
{trip_id: {line, how, day, rules: {rule: {t, gap, status, moved}}}} with one entry per passage in the
line's order (tl.passages order); the passage keys per line are in P["keys"][line].
Usage: TP_DATA=... python passages_all.py
"""
import os, sys, pickle
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import turnlib as tl

RULES = ["R0", "R1_15", "R1_25", "R1_40", "R2_15", "R2_25", "R2_40"]
ST = {"ok": 0, "gap": 1, "missing": 2}
B = pickle.load(open(os.path.join(tl.TP_DATA, "replay.pkl"), "rb"))
L, _ = tl.build_lines()
out = {"keys": {}, "trips": {}}
for tid, r in B.items():
    line = L[r["line"]]
    rec = {"line": r["line"], "how": r["how"], "day": tl.service_day(r["ts"][0]), "plate": r["plate"],
           "t0": float(r["ts"][0]), "rules": {}}
    for rule in RULES:
        R = r["rules"][rule]
        ps, _, _ = tl.passages(r["ts"], R["kept"], R["s_cum"], line, line["path"].length)
        if r["line"] not in out["keys"]:
            occ = {}
            keys = []
            for p in ps:
                if p["kind"] == "reached" or (p["kind"] == "departed" and p["k"] == 0):
                    occ[p["stop"]] = occ.get(p["stop"], 0) + (1 if (p["kind"] == "reached" or p["k"] == 0) else 0)
                keys.append((p["k"], p["stop"], occ.get(p["stop"], 1), p["kind"], p["s"]))
            out["keys"][r["line"]] = keys
        rec["rules"][rule] = {"t": np.array([p["t"] for p in ps]), "gap": np.array([p["gap"] for p in ps]),
                              "status": np.array([ST[p["status"]] for p in ps], np.int8),
                              "moved": np.array([p.get("moved", False) for p in ps])}
    out["trips"][tid] = rec
pickle.dump(out, open(os.path.join(tl.TP_DATA, "passages.pkl"), "wb"), protocol=5)
for l, k in out["keys"].items():
    print(l, len(k))
