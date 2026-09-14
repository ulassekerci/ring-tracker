"""Follow-ups on gaps.py outputs: what is inside long gaps, end-of-trip concentration, left-after-dwell gaps, month/plate.
Usage: venv/bin/python followup.py   (reads out/passages.csv.gz, out/intervals.csv.gz, data/history.{csv,pkl})"""
import pickle, datetime, numpy as np, pandas as pd
D = '/private/tmp/claude-501/-Users-ulassekerci-Developer-ring-tracker/50c6baad-fd8e-4a27-b575-f2824f374cb2/scratchpad/fix-gaps'
P = pd.read_csv(f'{D}/out/passages.csv.gz')
I = pd.read_csv(f'{D}/out/intervals.csv.gz').sort_values(['trip_id', 'i'])
recs = {r['trip_id']: r for r in pickle.load(open(f'{D}/data/history.pkl', 'rb'))}
df = pd.read_csv(f'{D}/data/history.csv', dtype={'trip_id': str, 'plate': str, 'color': str, 'lat': str, 'lng': str})
df = df.sort_values(['trip_id', 'ts', 'id'], kind='stable')
by = {k: v for k, v in df.groupby('trip_id', sort=False) if k in set(P.trip_id)}
THR = [30, 45, 60, 90, 120, 180, 300]
nstops = P.groupby('line').stop_idx.max().to_dict()
P['end_stop'] = (P.stop_idx == P.line.map(nstops)) | (P.stop_idx == 0)
SS = P.period.isin(['spring', 'summer'])

print('== (a) what is inside passage fix pairs with gap > 60 s (raw rows strictly between the two fixes)')
G = P[P.gap > 60].groupby(['trip_id', 'fix_before']).agg(gap=('gap', 'first'), ds=('ds', 'first'), n=('stop', 'size'), t0=('t_before', 'first'), t1=('t_after', 'first'), line=('line', 'first'), period=('period', 'first'), moved=('moved', 'first')).reset_index()
cls, offd = [], []
for _, g in G.iterrows():
    rows, rec = by[g.trip_id], recs[g.trip_id]
    ts = rows.ts.to_numpy(); lat = rows.lat.to_numpy(); lng = rows.lng.to_numpy()
    rep = np.r_[False, (lat[1:] == lat[:-1]) & (lng[1:] == lng[:-1])]
    inside = (ts > g.t0) & (ts < g.t1)
    off = inside & (rec['d'] > 80) & ~rep
    maxsilence = np.max(np.diff(np.r_[g.t0, ts[inside & ~rep], g.t1]))
    if off.any():
        c = 'off-route new fixes inside (dropped by the 80 m filter)'; offd.append(np.median(rec['d'][off]))
    elif (inside & rep).any():
        c = 'only re-served copies of the before-fix inside (tracker silent)'
    else:
        c = 'no rows inside (tracker/poller silent)'
    cls.append((c, maxsilence))
G['class'] = [c for c, _ in cls]; G['max_silence'] = [m for _, m in cls]
for per, gg in [('all', G), ('spring+summer', G[G.period.isin(['spring', 'summer'])])]:
    t = gg.groupby('class').agg(pairs=('gap', 'size'), passages=('n', 'sum'), gap_p50=('gap', 'median'), gap_max=('gap', 'max'), silence_p50=('max_silence', 'median'))
    t['share pairs'] = (t.pairs / t.pairs.sum()).round(3); t['share passages'] = (t.passages / t.passages.sum()).round(3)
    print(per); print(t.to_string())
print('off-route inside: median distance off path of dropped fixes p50/p90 (m):', np.percentile(offd, [50, 90]).round(0) if offd else '-')
print('off-route class by line:', G[G['class'].str.startswith('off')].groupby('line').n.sum().to_dict())

print('\n== (b) passages at the first/last stop of a line vs the rest')
for lab, m in (('last-stop reached', P.end_stop & (P.kind == 'reached')), ('first-stop left', P.end_stop & (P.kind == 'left')), ('intermediate stops', ~P.end_stop)):
    s = P[SS & m]
    print(f'  spring+summer {lab}: n {len(s)}, gap p50 {s.gap.median():.0f} p99 {np.percentile(s.gap, 99):.0f} p99.9 {np.percentile(s.gap, 99.9):.0f}; ' + ' '.join(f'>{t}s {np.mean(s.gap > t):.2%}' for t in THR))
ls = P[P.end_stop & (P.kind == 'reached') & (P.gap > 60)]
ls = ls.assign(L=ls.line.map(lambda l: None))
Lmap = {r['line']: r['length'] for r in recs.values() if r['line_how'] != 'poor-fit'}
ls['m_before_end'] = ls.line.map(Lmap) - ls.s_before
print(f'  last-stop reached with gap > 60 s: n {len(ls)}; metres from line end at the fix before p50 {ls.m_before_end.median():.0f} p90 {np.percentile(ls.m_before_end, 90):.0f}; by line {ls.line.value_counts().to_dict()}')
print('  trip share with >=1 passage gap over T, intermediate stops only:')
for per in ['fall-early', 'fall-fast', 'spring', 'summer', 'spring+summer']:
    s = P[(P.period.isin(['spring', 'summer']) if per == 'spring+summer' else P.period == per)]
    mx = s[~s.end_stop].groupby('trip_id').gap.max().reindex(s.trip_id.unique()).fillna(0)
    print(f'    {per:14s} trips {len(mx)} ' + ' '.join(f'>{t}s {np.mean(mx > t):.1%}' for t in THR))

print('\n== (c) left passages: gap by length of the still run that ended at the fix before')
run_max = {}
for tid, g in I.groupby('trip_id', sort=False):
    dt, mv = g.dt.to_numpy(), g.moved.to_numpy()
    arr = np.zeros(len(dt) + 1)   # arr[f] = max still dt in the contiguous still run ending at fix f
    cur = 0.0
    for m in range(len(dt)):
        cur = 0.0 if mv[m] else max(cur, dt[m])
        arr[m + 1] = cur
    run_max[tid] = arr
P['still_run_before'] = [run_max[t][f] for t, f in zip(P.trip_id, P.fix_before)]
L = P[(P.kind == 'left')]
for lab, m in (('no still interval before', L.still_run_before == 0), ('still run, all gaps <= 60 s', (L.still_run_before > 0) & (L.still_run_before <= 60)), ('still run with a gap > 60 s', L.still_run_before > 60)):
    for per, pm in (('all periods', True), ('spring+summer', L.period.isin(['spring', 'summer']))):
        s = L[m & pm]
        if len(s):
            print(f'  {per:13s} {lab:30s} n {len(s):6d} gap p50 {s.gap.median():.0f} p90 {np.percentile(s.gap, 90):.0f} p99 {np.percentile(s.gap, 99):.0f} max {s.gap.max():.0f}; ds p50 {s.ds.median():.0f} m; ' + ' '.join(f'>{t}s {np.mean(s.gap > t):.1%}' for t in (30, 45, 60, 90)))

print('\n== (d) trips with >=1 passage gap > 60 s, by month and plate')
T = P.groupby('trip_id').agg(period=('period', 'first'), t=('t_before', 'min'), mx=('gap', 'max'), mx_inter=('gap', lambda g: 0)).reset_index()
T['mx_inter'] = T.trip_id.map(P[~P.end_stop].groupby('trip_id').gap.max()).fillna(0)
T['month'] = pd.to_datetime(T.t, unit='s').dt.strftime('%Y-%m')
T['plate'] = T.trip_id.map(lambda t: by[t].plate.iloc[0])
m = T.groupby('month').agg(trips=('mx', 'size'), any60=('mx', lambda x: np.mean(x > 60)), inter60=('mx_inter', lambda x: np.mean(x > 60)), inter120=('mx_inter', lambda x: np.mean(x > 120)))
print(m.round(3).to_string())
p = T[T.period.isin(['spring', 'summer'])].groupby('plate').agg(trips=('mx', 'size'), inter60=('mx_inter', lambda x: int(np.sum(x > 60)))).sort_values('inter60', ascending=False)
p['share'] = (p.inter60 / p.trips).round(3)
print(f'spring+summer: {p.trips.sum()} trips on {len(p)} plates; intermediate-stop gap>60 trips {p.inter60.sum()}; top plates:')
print(p.head(8).to_string())
