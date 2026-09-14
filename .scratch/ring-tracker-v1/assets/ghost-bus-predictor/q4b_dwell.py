"""Q4b split by how much still (dwell) time sits inside the sparse span. Reuses gaps.analyse.
Usage: RING_DATA=ringdata venv/bin/python q4b_dwell.py data/history.csv data/history.pkl"""
import sys, numpy as np, pandas as pd
import gaps
lines = gaps.build_lines()
by_trip, recs = gaps.load(sys.argv[1], sys.argv[2])
R = gaps.analyse(by_trip, recs, lines, 'ts', want_pairs=True, rng=np.random.default_rng(11))
pr = R['pairs']
print(f'pairs {len(pr)}')
bins_s = [(30, 60), (60, 120), (120, 180), (180, 300)]
bins_w = [(-1, 0), (0, 30), (30, 60), (60, 120), (120, 1e9)]
for kind in ('reached', 'left'):
    print(f'\n{kind}: rows = gap bin, still seconds inside span; |err| p50/p90/p99/max, signed p50 (est - truth), n')
    for a, b in bins_s:
        for wa, wb in bins_w:
            s = pr[(pr.kind == kind) & (pr.span > a) & (pr.span <= b) & (pr.still_inside > wa) & (pr.still_inside <= wb)]
            if len(s) < 30:
                continue
            ae = s.err.abs()
            wl = '0' if wb == 0 else f'({wa:.0f},{wb if wb < 1e9 else "inf"}]'
            print(f'  gap ({a},{b}] still {wl:>10s}: |err| {np.percentile(ae, 50):5.1f} {np.percentile(ae, 90):5.1f} {np.percentile(ae, 99):5.1f} {ae.max():6.1f}  signed {np.percentile(s.err, 50):+5.1f}  n {len(s)}')
# error relative to still time inside: is |err| <= still time?
s = pr[pr.still_inside > 0]
print(f'\nshare of pairs with |err| > still_inside + 10 s: {np.mean(s.err.abs() > s.still_inside + 10):.2%}; with no still time, share |err| > 15 s: {np.mean(pr[pr.still_inside == 0].err.abs() > 15):.2%}')
