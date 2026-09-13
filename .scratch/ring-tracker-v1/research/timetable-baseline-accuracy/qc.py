"""QC summary of stage-1 output: line assignment (colour vs geometry vs poor fit) by schedule period,
weekday/weekend and colour-implied line, plus coverage / off-route / start / end-gap quantiles.

Usage: python qc.py <DATA_DIR>/history.pkl [<DATA_DIR>/archive.pkl ...]
"""
import pickle, sys, collections, datetime, zoneinfo
import numpy as np

TZ = zoneinfo.ZoneInfo("Europe/Istanbul")
for fn in sys.argv[1:]:
    T = pickle.load(open(fn, "rb"))
    print("==", fn, len(T))
    c = collections.Counter()
    for t in T:
        sd = datetime.datetime.fromtimestamp(t["ts0"] - 6 * 3600, TZ).date()
        per = "temp" if datetime.date(2026, 7, 13) <= sd <= datetime.date(2026, 9, 13) else "default"
        wk = "wkend" if sd.weekday() >= 5 else "wkday"
        c[(per, wk, t["color_line"], t["line"], t["line_how"])] += 1
    for k in sorted(c, key=str):
        print("  ", k, c[k])
    cov = np.array([t["cov"] for t in T]); off = np.array([t["off_frac"] for t in T])
    print("  coverage quantiles p1/p5/p10/p50", np.round(np.quantile(cov, [.01, .05, .1, .5]), 3))
    print("  off-route share quantiles p50/p90/p95/p99", np.round(np.quantile(off, [.5, .9, .95, .99]), 3))
    print("  s_first (m) p10/p50/p90/p95/p99", np.round(np.quantile([t["s_first"] for t in T], [.1, .5, .9, .95, .99])))
    print("  end gap L - s_last (m) p10/p50/p90/p95", np.round(np.quantile([t["length"] - t["s_last"] for t in T], [.1, .5, .9, .95])))
