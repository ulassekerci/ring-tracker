"""Is 'same lat/lng as the previous row' a good proxy for 'same fix'? Uses fix_ts rows (2026-08-03 on).
age = poll ts - fix_ts. A re-served fix ages by dt each row; a new fix resets age to ~0.
Usage: venv/bin/python check_fix_identity.py data/history.csv"""
import sys, pandas as pd, numpy as np
df = pd.read_csv(sys.argv[1], dtype={'trip_id': str, 'plate': str, 'color': str, 'lat': str, 'lng': str})
df = df[df.fix_ts.notna()].sort_values(['trip_id', 'ts', 'id'], kind='stable').reset_index(drop=True)
g = df.groupby('trip_id', sort=False)
df['dt'] = g.ts.diff()
df['age'] = df.ts - df.fix_ts
df['same'] = (g.lat.shift() == df.lat) & (g.lng.shift() == df.lng)
first = df.dt.isna()
exp_age = g.age.shift() + df.dt
df['reset'] = (exp_age - df.age) > 10          # age dropped: a newer fix than the previous row's
rep = df[df.same & ~first]; chg = df[~df.same & ~first]
print(f'rows {len(df)}  trips {df.trip_id.nunique()}  repeated-position rows {len(rep)} ({len(rep)/len(df):.1%})')
print(f'repeated-position rows whose fix is newer than the previous row (age reset >10 s): {rep.reset.sum()} ({rep.reset.mean():.2%})')
print(f'  of those, age reset size p50/p90/max: {np.percentile((exp_age-df.age)[rep.index[rep.reset]], [50,90,100]) if rep.reset.any() else "-"}')
print(f'position-change rows {len(chg)}: age at first sight p50/p90/p99/p99.9/max = {np.percentile(chg.age, [50,90,99,99.9,100])}')
print(f'  share with age > 5 s {np.mean(chg.age>5):.2%}, > 10 s {np.mean(chg.age>10):.2%}, > 30 s {np.mean(chg.age>30):.2%}')
print(f'repeated-position rows: age p50/p90/p99/max = {np.percentile(rep.age, [50,90,99,100])}')
print('age value counts (position-change rows, top):', chg.age.value_counts().head(10).to_dict())
# fix-level: distinct fix_ts runs vs distinct position runs
df['newfix_by_pos'] = ~df.same
df['newfix_by_age'] = first | df.reset | (~df.same)
print(f'fixes by position runs: {df.newfix_by_pos.sum()}, by position-or-age-reset: {df.newfix_by_age.sum()}')
