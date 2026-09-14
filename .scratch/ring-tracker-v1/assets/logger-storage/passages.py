"""Fact check for issue 05 round 3: do fixes land close enough to stops to time stop passages?

Usage: python3 passages.py rows.csv   (reuses the trip detection in arrival.py)
"""
import io, contextlib
with contextlib.redirect_stdout(io.StringIO()):
    exec(open(__file__.replace('passages.py', 'arrival.py')).read().split('next_start_idx = defaultdict(list)')[0])

def seq(line):
    out = []
    for sec in line['sections']:
        st = sec['stops']
        out += st[1:] if out and st and st[0] == out[-1] else st
    return out

next_idx = defaultdict(list)
for s in trip_of:
    next_idx[s[3]].append(s[4])

spacing = []                 # metres between consecutive fixes while driving
tgap = []                    # seconds between consecutive fixes while driving
near = defaultdict(Counter)  # line -> radius -> stop visits with a fix that close
visits = Counter()
for s, (dep, day, lid, tm) in trip_of.items():
    ts, plate, fs, si, i = s
    rs = segments[si][1]
    st0 = STOPS[fs]
    later = [j for j in next_idx[si] if j > i]
    end = min(later) if later else len(rs)
    away, arr = False, None
    for j in range(i, end):
        d = hav(rs[j][1], rs[j][2], st0['lat'], st0['lng'])
        away = away or d >= 1200
        if away and d <= 200:
            arr = j
            break
    if arr is None:
        continue
    trip = rs[i:arr + 1]
    for a, b in zip(trip, trip[1:]):
        m = hav(a[1], a[2], b[1], b[2])
        if m > 20:
            spacing.append(m)
            tgap.append(b[0] - a[0])
    sq = seq(LINES[lid])
    once = [x for x in sq[1:-1] if sq.count(x) == 1]  # skip stops a line visits twice, and the first stop
    for stop in once:
        p = STOPS[stop]
        dmin = min(hav(r[1], r[2], p['lat'], p['lng']) for r in trip)
        visits[lid] += 1
        for R in (15, 30, 50, 100):
            if dmin <= R:
                near[lid][R] += 1

print(f'== fixes while driving (consecutive fixes >20 m apart): metres {pct(spacing)}; seconds {pct(tgap)}')
print('== share of stop visits on arrived trips with a fix within R m of the stop')
for lid in sorted(visits):
    print(f'  {lid:11s} visits={visits[lid]:6d} ' + ' '.join(f'{R} m {near[lid][R]/visits[lid]:.0%}' for R in (15, 30, 50, 100)))
allv = sum(visits.values())
print(f'  all         visits={allv:6d} ' + ' '.join(f'{R} m {sum(near[l][R] for l in visits)/allv:.0%}' for R in (15, 30, 50, 100)))
