"""Fix gaps in legacy ring_history: during trips, around interpolated stop passages, after long dwells.

Usage:
  ./extract.sh                                                    # data/history.csv (read-only SELECT)
  cd lib && RING_DATA=../ringdata ../venv/bin/python project.py ../data/history.csv ../data/history.pkl
  RING_DATA=ringdata venv/bin/python gaps.py data/history.csv data/history.pkl out/

lib/geom.py and lib/project.py are research/timetable-baseline-accuracy's files, unchanged; ringdata/ is
data/ with stop mins taken from that branch's geometry.txt (make_ringdata.py), giving identical stop positions.

Definitions
- Fix: a run of consecutive rows of a trip with identical lat/lng (the legacy logger re-writes a re-served fix
  while a vehicle stands still). Fix time = poll ts of the run's first row (or its fix_ts in fix_ts mode).
  Fixes more than 80 m off the path (project.py's off-route rule) are dropped. A trip is cut at its first fix
  with s >= length - 40 m (reached the last stop).
- Moved: along-route s grew by more than 50 m between two consecutive fixes.
- Passage: reached = interpolated moment s crosses stop_s - 40 m, left = crosses stop_s + 40 m, linear in time
  between the last fix before and the first fix at/after the crossing. Gap = time between those two fixes.
"""
import sys, os, json, pickle, datetime
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'lib'))
from geom import build_lines  # noqa: E402

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
SCHED = json.load(open(f'{ROOT}/data/schedule.json'))
PERIODS = [('fall-early', '2025-09-29', '2025-11-02'),   # before the 11 s cadence
           ('fall-fast', '2025-11-03', '2026-01-17'),    # 11 s cadence (switched on 2025-11-03)
           ('spring', '2026-02-16', '2026-06-19'),
           ('summer', '2026-07-13', '2026-09-13')]
DOWN = [('2026-01-18', '2026-02-15'), ('2026-07-06', '2026-07-12')]
R_STOP, MOVE_M, OFF_M = 40.0, 50.0, 80.0
THR = [30, 45, 60, 90, 120, 180, 300]
PCT = [50, 90, 95, 99, 99.9]


def excluded(iso):
    for h in SCHED['holidays']:
        if h['start'] <= iso <= h['end']:
            return 'holiday'
    for t in SCHED['temporary']:
        if t.get('unknown') and t['start'] <= iso <= t['end']:
            return 'unknown schedule'
    for a, b in DOWN:
        if a <= iso <= b:
            return 'downtime'
    return None


def period_of(iso):
    for name, a, b in PERIODS:
        if a <= iso <= b:
            return name
    return None


def q(x, pcts=PCT):
    x = np.asarray(x, float)
    if len(x) == 0:
        return {'n': 0}
    out = {'n': len(x)}
    for p in pcts:
        out[f'p{p:g}'] = np.percentile(x, p)
    out['max'] = x.max()
    return out


def fmt_table(rows, cols, title):
    lines = [f'\n### {title}', '| ' + ' | '.join(cols) + ' |', '|' + '---|' * len(cols)]
    for r in rows:
        cells = []
        for c in cols:
            v = r.get(c, '')
            if isinstance(v, float):
                v = f'{v:.1%}' if c.startswith('>') or c.startswith('share') else (f'{v:.0f}' if abs(v) >= 10 or v == int(v) else f'{v:.1f}')
            cells.append(str(v))
        lines.append('| ' + ' | '.join(cells) + ' |')
    return '\n'.join(lines)


def load(csv_path, pkl_path):
    df = pd.read_csv(csv_path, dtype={'trip_id': str, 'plate': str, 'color': str, 'lat': str, 'lng': str})
    df = df.sort_values(['trip_id', 'ts', 'id'], kind='stable')
    by_trip = {k: v for k, v in df.groupby('trip_id', sort=False)}
    recs = pickle.load(open(pkl_path, 'rb'))
    return by_trip, recs


def build_fixes(rows, rec, clock):
    """Return dict with T, S arrays of fixes (dedup by position, on-route, cut at last stop)."""
    assert len(rows) == rec['n'] and np.array_equal(rows.ts.to_numpy(float), rec['ts'])
    lat, lng = rows.lat.to_numpy(), rows.lng.to_numpy()
    new = np.ones(len(rows), bool)
    new[1:] = (lat[1:] != lat[:-1]) | (lng[1:] != lng[:-1])
    keep = new & (rec['d'] <= OFF_M)
    if clock == 'fix_ts':
        t = rows.fix_ts.to_numpy(float)
        if np.isnan(t[keep]).any():
            return None
    elif clock == 'rows':          # raw rows, no dedup (for comparison with the brief's row gaps)
        keep = rec['d'] <= OFF_M
        t = rec['ts']
    else:
        t = rec['ts']
    T, S = t[keep], rec['s'][keep]
    if len(T) < 2:
        return None
    nonmono = int(np.sum(np.diff(T) < 0))
    T = np.maximum.accumulate(T)
    end = np.searchsorted(S, rec['length'] - R_STOP, side='left')
    if end < len(S):
        T, S = T[:end + 1], S[:end + 1]
    return {'T': T, 'S': S, 'nonmono': nonmono}


def analyse(by_trip, recs, lines, clock='ts', date_from=None, want_pairs=False, rng=None):
    trips, intervals, passages, dwell_events, pairs = [], [], [], [], []
    skipped = {}
    for rec in recs:
        tid = rec['trip_id']
        sd = (datetime.datetime.fromtimestamp(rec['ts0'], datetime.timezone.utc) - datetime.timedelta(hours=3)).date().isoformat()
        if rec['line_how'] == 'poor-fit':
            skipped['poor-fit'] = skipped.get('poor-fit', 0) + 1; continue
        why = excluded(sd)
        per = period_of(sd)
        if why or per is None or (date_from and sd < date_from):
            k = why or ('before ' + date_from if per and date_from else 'outside periods')
            skipped[k] = skipped.get(k, 0) + 1; continue
        fx = build_fixes(by_trip[tid], rec, clock)
        if fx is None:
            skipped['<2 fixes / no fix_ts'] = skipped.get('<2 fixes / no fix_ts', 0) + 1; continue
        T, S = fx['T'], fx['S']
        dT, dS = np.diff(T), np.diff(S)
        mv = dS > MOVE_M
        trips.append({'trip_id': tid, 'period': per, 'date': sd, 'line': rec['line'], 'n_fix': len(T), 'nonmono': fx['nonmono']})
        intervals.append(pd.DataFrame({'trip_id': tid, 'period': per, 'i': np.arange(len(dT)), 'dt': dT, 'ds': dS, 'moved': mv}))
        # ---- passages
        st = lines[rec['line']]['stops']
        L = rec['length']
        for k, stop in enumerate(st):
            for kind, x in (('reached', stop['s'] - R_STOP), ('left', stop['s'] + R_STOP)):
                if (kind == 'reached' and k == 0) or (kind == 'left' and k == len(st) - 1):
                    continue
                x = min(max(x, 0.0), L)
                j = int(np.searchsorted(S, x, side='left'))
                if j == 0 or j >= len(S):
                    continue
                gap = T[j] - T[j - 1]
                ds = S[j] - S[j - 1]
                ti = T[j - 1] + (x - S[j - 1]) / ds * gap if ds > 0 else T[j - 1]
                passages.append((tid, per, rec['line'], k, stop['stop'], kind, j - 1, gap, ds, ds > MOVE_M, ti, T[j - 1], T[j], S[j - 1], S[j], x))
        # ---- moving interval that follows a still run
        still_max = -1.0   # max dt among still intervals since the last moving one (-1: no still interval)
        for m in range(len(dT)):
            if not mv[m]:
                still_max = max(still_max, dT[m]); continue
            if still_max >= 0:
                typ = 'A: still gap >60 s, then moved' if still_max > 60 else ('B: short stop, then >60 s gap that moved' if dT[m] > 60 else 'C: short stop, then moved within 60 s')
                dwell_events.append((tid, per, typ, still_max, dT[m], dS[m]))
            still_max = -1.0
        # ---- empirical interpolation error by subsampling dense passages
        if want_pairs:
            for k, stop in enumerate(st):
                for kind, x in (('reached', stop['s'] - R_STOP), ('left', stop['s'] + R_STOP)):
                    if (kind == 'reached' and k == 0) or (kind == 'left' and k == len(st) - 1):
                        continue
                    j = int(np.searchsorted(S, x, side='left'))
                    if j == 0 or j >= len(S) or T[j] - T[j - 1] > 20 or rng.random() > 0.10:
                        continue
                    tstar = T[j - 1] + (x - S[j - 1]) / (S[j] - S[j - 1]) * (T[j] - T[j - 1])
                    I = np.arange(max(0, np.searchsorted(T, T[j - 1] - 330)), j)
                    K = np.arange(j, min(len(T), np.searchsorted(T, T[j] + 330, side='right')))
                    Ti, Si = T[I][:, None], S[I][:, None]
                    Tk, Sk = T[K][None, :], S[K][None, :]
                    span = Tk - Ti
                    est = Ti + (x - Si) / (Sk - Si) * span
                    # longest still run (sum of consecutive still interval durations) inside each (i, k) span
                    stillsec = np.where(~mv, dT, 0.0)
                    c = np.concatenate([[0], np.cumsum(stillsec)])
                    inside_still = c[K][None, :] - c[I][:, None]
                    ok = (span >= 30) & (span <= 330) & ~((I[:, None] == j - 1) & (K[None, :] == j))
                    pairs.append(pd.DataFrame({'kind': kind, 'span': span[ok], 'err': (est - tstar)[ok],
                                               'still_inside': inside_still[ok], 'ds': (Sk - Si)[ok]}))
    P = pd.DataFrame(passages, columns=['trip_id', 'period', 'line', 'stop_idx', 'stop', 'kind', 'fix_before', 'gap', 'ds', 'moved', 't_interp', 't_before', 't_after', 's_before', 's_after', 'x'])
    return {'trips': pd.DataFrame(trips), 'intervals': pd.concat(intervals, ignore_index=True) if intervals else pd.DataFrame(),
            'passages': P, 'dwell': pd.DataFrame(dwell_events, columns=['trip_id', 'period', 'type', 'still_max', 'dt', 'ds']),
            'pairs': pd.concat(pairs, ignore_index=True) if pairs else None, 'skipped': skipped}


def q1_rows(R, groups):
    I, rows = R['intervals'], []
    for gname, gm in groups:
        for lab, mm in (('moved', I.moved), ('still', ~I.moved), ('all', slice(None))):
            sub = I[gm][mm] if isinstance(mm, slice) else I[gm & mm]
            rows.append({'period': gname, 'between fixes': lab, **q(sub.dt)})
    return rows


def q2_tables(R, groups, label=''):
    P, out = R['passages'], []
    dist = []
    shares = []
    trips_share = []
    for gname, gm in groups:
        Pg = P[gm(P)]
        for kind in ('reached', 'left', 'both'):
            Pk = Pg if kind == 'both' else Pg[Pg.kind == kind]
            for lab, mm in (('moved', Pk.moved), ('still', ~Pk.moved), ('all', pd.Series(True, index=Pk.index))):
                sub = Pk[mm]
                dist.append({'period': gname, 'passage': kind, 'gap moved?': lab, **q(sub.gap)})
                if len(sub):
                    shares.append({'period': gname, 'passage': kind, 'gap moved?': lab, 'n': len(sub), 'share of all passages': len(sub) / max(1, len(Pk)),
                                   **{f'>{t}s': float(np.mean(sub.gap > t)) for t in THR}})
        nt = Pg.trip_id.nunique()
        for lab, sub in (('any passage', Pg), ('moved gap', Pg[Pg.moved]), ('still gap', Pg[~Pg.moved]), ('left, moved gap', Pg[(Pg.kind == 'left') & Pg.moved])):
            mx = sub.groupby('trip_id').gap.max().reindex(Pg.trip_id.unique()).fillna(0)
            trips_share.append({'period': gname, 'trips with >=1 ... over T': lab, 'n trips': nt, **{f'>{t}s': float(np.mean(mx > t)) for t in THR}})
    return dist, shares, trips_share


def main(csv_path, pkl_path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    lines = build_lines()
    by_trip, recs = load(csv_path, pkl_path)
    rng = np.random.default_rng(7)
    R = analyse(by_trip, recs, lines, 'ts', want_pairs=True, rng=rng)
    rep = []
    T = R['trips']
    rep.append('# Fix gaps in legacy ring_history\n')
    rep.append(f'Trips used: {len(T)}; skipped: {R["skipped"]}')
    for name, a, b in PERIODS:
        t = T[T.period == name]
        rep.append(f'- {name} {a}..{b}: {len(t)} trips on {t.date.nunique()} service days, {int(t.n_fix.sum())} fixes; lines {t.line.value_counts().to_dict()}')
    groups = [(n, R['intervals'].period == n) for n, _, _ in PERIODS] + [('spring+summer', R['intervals'].period.isin(['spring', 'summer']))]
    rep.append(fmt_table(q1_rows(R, groups), ['period', 'between fixes', 'n', 'p50', 'p90', 'p95', 'p99', 'p99.9', 'max'],
                         'Q1. Gap between consecutive fixes during a trip (s), fixes = position runs, on-route, moved = s grew > 50 m'))
    # raw rows for comparison
    Rr = analyse(by_trip, recs, lines, 'rows')
    gr = [(n, Rr['intervals'].period == n) for n, _, _ in PERIODS]
    rep.append(fmt_table(q1_rows(Rr, gr), ['period', 'between fixes', 'n', 'p50', 'p90', 'p95', 'p99', 'p99.9', 'max'],
                         'Q1 (reference). Same, but consecutive raw rows (no position dedup) - what the brief called fix gaps'))
    pg = [(n, (lambda P, n=n: P.period == n)) for n, _, _ in PERIODS] + [('spring+summer', lambda P: P.period.isin(['spring', 'summer']))]
    dist, shares, tsh = q2_tables(R, pg)
    rep.append(fmt_table(dist, ['period', 'passage', 'gap moved?', 'n', 'p50', 'p90', 'p95', 'p99', 'p99.9', 'max'], 'Q2a. Gap around each interpolated stop passage (s)'))
    rep.append(fmt_table(shares, ['period', 'passage', 'gap moved?', 'n', 'share of all passages'] + [f'>{t}s' for t in THR], 'Q2b. Share of passages whose gap exceeds T'))
    rep.append(fmt_table(tsh, ['period', 'trips with >=1 ... over T', 'n trips'] + [f'>{t}s' for t in THR], 'Q2c. Share of trips with at least one passage whose gap exceeds T'))
    # clustering: several passages inside one long gap
    P = R['passages']
    grp = P.groupby(['trip_id', 'fix_before']).agg(gap=('gap', 'first'), ds=('ds', 'first'), n=('stop', 'size'), period=('period', 'first'), line=('line', 'first'),
                                                   stops=('stop', lambda s: ','.join(dict.fromkeys(s))), t_before=('t_before', 'first')).reset_index()
    rep.append('\n### Q2d. Passages sharing one fix pair (one long gap swallowing several stop crossings)')
    for t in (60, 120, 180):
        g = grp[grp.gap > t]
        rep.append(f'- gaps > {t} s holding passages: {len(g)} fix pairs; passages per pair p50 {np.median(g.n) if len(g) else 0:.0f}, p90 {np.percentile(g.n, 90) if len(g) else 0:.0f}, max {g.n.max() if len(g) else 0}; '
                   f'share of those passages in pairs holding >= 4 passages (2+ stops): {g.n[g.n >= 4].sum() / max(1, g.n.sum()):.1%}; trips affected {g.trip_id.nunique()}')
    top = grp.sort_values(['n', 'gap'], ascending=False).head(12)
    for _, r in top.iterrows():
        when = datetime.datetime.fromtimestamp(r.t_before, datetime.timezone(datetime.timedelta(hours=3))).strftime('%Y-%m-%d %H:%M:%S')
        rep.append(f'  {r.trip_id} {r.line} {when} +03  gap {r.gap:.0f} s  ds {r.ds:.0f} m  passages {r.n}  stops {r.stops}')
    # moved passage gaps: how much of the still passages are at the first stop etc
    rep.append('\n### Q2e. Where the long-gap passages are (gap > 60 s): top stops by line and kind')
    lg = P[P.gap > 60]
    rep.append(lg.groupby(['line', 'stop_idx', 'stop', 'kind', 'moved']).size().sort_values(ascending=False).head(15).to_string())
    rep.append(f'share of gap>60 passages at stop index 0 or last: {np.mean((lg.stop_idx == 0) | lg.stop_idx.eq(lg.line.map(lambda l: len(lines[l]["stops"]) - 1))):.1%}')
    # Q3
    Dw = R['dwell']
    rows3 = []
    for per in ['all periods'] + [n for n, _, _ in PERIODS]:
        D = Dw if per == 'all periods' else Dw[Dw.period == per]
        for typ in sorted(D.type.unique()):
            d = D[D.type == typ]
            rows3.append({'period': per, 'event': typ, 'n': len(d), 'ds p50 m': np.percentile(d.ds, 50), 'ds p90 m': np.percentile(d.ds, 90),
                          'dt p50 s': np.percentile(d.dt, 50), 'dt p90 s': np.percentile(d.dt, 90), 'share dt>30': float(np.mean(d.dt > 30)), 'share dt>60': float(np.mean(d.dt > 60)),
                          'share ds>300': float(np.mean(d.ds > 300))})
    rep.append(fmt_table(rows3, ['period', 'event', 'n', 'ds p50 m', 'ds p90 m', 'dt p50 s', 'dt p90 s', 'share dt>30', 'share dt>60', 'share ds>300'],
                         'Q3. First moving fix pair after a still run: along-route distance and time from the last still fix'))
    A = Dw[Dw.type.str.startswith('A')]
    rep.append(f'A events: still gap length p50 {np.percentile(A.still_max, 50):.0f} s, p90 {np.percentile(A.still_max, 90):.0f} s; ds quantiles p25/p50/p75/p90/p95/p99 = {np.percentile(A.ds, [25, 50, 75, 90, 95, 99]).round(0)}')
    mv = R['intervals'][R['intervals'].moved]
    rep.append(f'reference, all moving fix pairs: ds p50 {np.percentile(mv.ds, 50):.0f} m p90 {np.percentile(mv.ds, 90):.0f} m; dt p50 {np.percentile(mv.dt, 50):.0f} s p90 {np.percentile(mv.dt, 90):.0f} s')
    # Q4
    I = R['intervals']
    sp = I[(I.moved) & (I.dt >= 8) & (I.dt <= 40)]
    v = sp.ds / sp.dt
    vq = np.percentile(v, [50, 90, 99, 99.9, 100])
    vmax = float(np.ceil(np.percentile(v, 99.9)))
    rep.append(f'\n### Q4. Interpolation error bound\nspeed over moving fix pairs 8-40 s apart (m/s): p50 {vq[0]:.1f} p90 {vq[1]:.1f} p99 {vq[2]:.1f} p99.9 {vq[3]:.1f} max {vq[4]:.1f}; vmax used = {vmax:.0f} m/s')
    Pm = P.copy()
    lo = Pm.t_before + (Pm.x - Pm.s_before) / vmax
    hi = Pm.t_after - (Pm.s_after - Pm.x) / vmax
    lo2, hi2 = np.minimum(lo, hi), np.maximum(lo, hi)
    Pm['bound_v'] = np.maximum(Pm.t_interp - lo2, hi2 - Pm.t_interp).clip(lower=0)
    rows4 = []
    for lab, mm in (('moved gap', Pm.moved), ('still gap', ~Pm.moved)):
        for a, b in [(0, 30), (30, 45), (45, 60), (60, 90), (90, 120), (120, 180), (180, 300), (300, 1e9)]:
            s = Pm[mm & (Pm.gap > a) & (Pm.gap <= b)]
            if len(s):
                rows4.append({'gap moved?': lab, 'gap (s)': f'({a},{b if b < 1e9 else "inf"}]', 'n': len(s), 'bound=gap p50': np.percentile(s.gap, 50),
                              'speed bound p50': np.percentile(s.bound_v, 50), 'speed bound p90': np.percentile(s.bound_v, 90), 'speed bound max': s.bound_v.max()})
    rep.append(fmt_table(rows4, ['gap moved?', 'gap (s)', 'n', 'bound=gap p50', 'speed bound p50', 'speed bound p90', 'speed bound max'],
                         f'Q4a. Worst-case error of the interpolated passage time if speed never exceeds {vmax:.0f} m/s (the bus may stand still for any part of the gap)'))
    pr = R['pairs']
    rows4b = []
    for kind in ('reached', 'left'):
        for lab, mm in (('no still time inside', pr.still_inside == 0), ('still time inside', pr.still_inside > 0), ('all', pd.Series(True, index=pr.index))):
            for a, b in [(30, 45), (45, 60), (60, 90), (90, 120), (120, 180), (180, 300)]:
                s = pr[(pr.kind == kind) & mm & (pr.span > a) & (pr.span <= b)]
                if len(s):
                    ae = s.err.abs()
                    rows4b.append({'passage': kind, 'span content': lab, 'gap (s)': f'({a},{b}]', 'n pairs': len(s), 'signed p50': np.percentile(s.err, 50),
                                   '|err| p50': np.percentile(ae, 50), '|err| p90': np.percentile(ae, 90), '|err| p99': np.percentile(ae, 99), 'share |err|>30': float(np.mean(ae > 30))})
    rep.append(fmt_table(rows4b, ['passage', 'span content', 'gap (s)', 'n pairs', 'signed p50', '|err| p50', '|err| p90', '|err| p99', 'share |err|>30'],
                         'Q4b. Empirical error: dense passages (bracket <= 20 s) re-interpolated from sparser fix pairs spanning the crossing (truth = dense interpolation; signed = est - truth)'))
    # Q5
    rep.append('\n## Q5. Poll time vs fix time (trips from 2026-08-03)')
    Rt = analyse(by_trip, recs, lines, 'ts', date_from='2026-08-03')
    Rf = analyse(by_trip, recs, lines, 'fix_ts', date_from='2026-08-03')
    rep.append(f'trips ts-mode {len(Rt["trips"])}, fix_ts-mode {len(Rf["trips"])}; fix_ts steps backwards after dedup (clipped): {int(Rf["trips"].nonmono.sum())}')
    ids = set(Rt['trips'].trip_id) & set(Rf['trips'].trip_id)
    It, If = Rt['intervals'], Rf['intervals']
    It, If = It[It.trip_id.isin(ids)].reset_index(drop=True), If[If.trip_id.isin(ids)].reset_index(drop=True)
    assert len(It) == len(If)
    diff = It.dt - If.dt
    rows5 = []
    for lab, mm in (('moved', It.moved), ('still', ~It.moved), ('all', pd.Series(True, index=It.index))):
        d, ad = diff[mm], diff[mm].abs()
        rows5.append({'between fixes': lab, 'n': int(mm.sum()), 'poll gap p50': np.percentile(It.dt[mm], 50), 'poll gap p99': np.percentile(It.dt[mm], 99), 'poll gap max': It.dt[mm].max(),
                      'fix gap p50': np.percentile(If.dt[mm], 50), 'fix gap p99': np.percentile(If.dt[mm], 99), 'fix gap max': If.dt[mm].max(),
                      'poll-fix p1': np.percentile(d, 1), 'poll-fix p50': np.percentile(d, 50), 'poll-fix p99': np.percentile(d, 99), '|diff| max': ad.max(),
                      'share |diff|>5': float(np.mean(ad > 5)), 'share |diff|>10': float(np.mean(ad > 10)), 'share |diff|>30': float(np.mean(ad > 30))})
    rep.append(fmt_table(rows5, list(rows5[0].keys()), 'Q5a. Gap between consecutive fixes: poll-time vs fix-time (same fix pairs)'))
    lagdf = pd.DataFrame({'poll_minus_fix': None}, index=[])
    for tag, RR in (('poll time (ts)', Rt), ('fix time (fix_ts)', Rf)):
        _, sh, tsh5 = q2_tables(RR, [('2026-08-03..09-13', lambda P: P.trip_id.isin(ids))])
        rep.append(fmt_table([r for r in sh if r['passage'] == 'both'], ['period', 'passage', 'gap moved?', 'n'] + [f'>{t}s' for t in THR], f'Q5b. Passage gap shares using {tag}'))
        rep.append(fmt_table(tsh5, ['period', 'trips with >=1 ... over T', 'n trips'] + [f'>{t}s' for t in THR], f'Q5c. Trip shares using {tag}'))
    open(os.path.join(out_dir, 'gaps_report.md'), 'w').write('\n'.join(rep) + '\n')
    P.to_csv(os.path.join(out_dir, 'passages.csv.gz'), index=False)
    R['intervals'].to_csv(os.path.join(out_dir, 'intervals.csv.gz'), index=False)
    Dw.to_csv(os.path.join(out_dir, 'dwell_events.csv.gz'), index=False)
    print('\n'.join(rep))


if __name__ == '__main__':
    main(*sys.argv[1:4])
