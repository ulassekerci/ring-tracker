"""Fact check for issue 05 round 2: arrival radius (100 m vs 300 m) and a 3 s poll rate.

Usage: python3 arrival.py rows.csv
"""
import csv, json, math, sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
LINES = {l['id']: l for l in json.load(open(f'{ROOT}/data/lines.json'))['lines']}
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
SCHED = json.load(open(f'{ROOT}/data/schedule.json'))
WIN = {'yellow-red': (-3, 10), 'brown': (-3, 10), 'blue': (-3, 15), 'purple': (-3, 15), 'gray-day': (-3, 20), 'gray-night': (-3, 20)}
FIRST = {lid: l['sections'][0]['stops'][0] for lid, l in LINES.items()}
FIRST_STOPS = sorted(set(FIRST.values()))
GAP = 330
RADII = [50, 100, 150, 200, 300]


def hav(lat1, lng1, lat2, lng2):
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def sd_of(ts):
    return datetime.fromtimestamp(ts - 3 * 3600, timezone.utc).date()


def sd_epoch(sd):
    return int(datetime(sd.year, sd.month, sd.day, tzinfo=timezone.utc).timestamp())


def hhmm_ss(t):
    h, m = map(int, t.split(':'))
    s = h * 3600 + m * 60 - 6 * 3600
    return s + 86400 if s < 0 else s


def block_for(sd):
    iso = sd.isoformat()
    for h in SCHED['holidays']:
        if h['start'] <= iso <= h['end']:
            return None
    for t in SCHED['temporary']:
        if t['start'] <= iso <= t['end']:
            return None if t.get('unknown') else t['weekends' if sd.weekday() >= 5 else 'weekdays']
    return SCHED['default']['weekends' if sd.weekday() >= 5 else 'weekdays']


_dc = {}
def departures(sd):
    if sd not in _dc:
        blk = block_for(sd)
        base = sd_epoch(sd) + 3 * 3600
        _dc[sd] = sorted((base + hhmm_ss(t), lid, t) for lid, ts in (blk or {}).items() for t in ts)
    return _dc[sd]


def pct(xs, ps=(0.1, 0.25, 0.5, 0.75, 0.9)):
    xs = sorted(xs)
    if not xs:
        return '-'
    return ' '.join(f'p{int(p*100)}={xs[min(len(xs)-1, int(p*len(xs)))]:.0f}' for p in ps) + f' n={len(xs)}'


rows = defaultdict(list)
with open(sys.argv[1]) as f:
    for r in csv.DictReader(f):
        rows[r['plate']].append((int(r['ts']), float(r['lat']), float(r['lng'])))

segments = []
for plate, rs in rows.items():
    rs.sort()
    cur = [rs[0]]
    for prev, r in zip(rs, rs[1:]):
        if r[0] - prev[0] > GAP:
            segments.append((plate, cur)); cur = []
        cur.append(r)
    segments.append((plate, cur))

# ---- 3 s poll: share of fixes a 3 s poller never sees (legacy ts = first 1 s poll showing the fix)
gaps = Counter()
missed = 0.0
total = 0
for plate, rs in segments:
    for a, b in zip(rs, rs[1:]):
        L = b[0] - a[0]
        total += 1
        gaps[min(L, 4)] += 1
        if L < 3:
            missed += (3 - L) / 3
print(f'== 3 s poll: consecutive fix gaps (s, 4 = 4+): {dict(sorted(gaps.items()))}')
print(f'   expected share of fixes a 3 s poller never sees: {missed/total:.1%} of {total}')

# ---- starts, matched to departures (same rule as presence.py)
starts = []
for si, (plate, rs) in enumerate(segments):
    for fs in FIRST_STOPS:
        st = STOPS[fs]
        near_since = None
        for i, r in enumerate(rs):
            d = hav(r[1], r[2], st['lat'], st['lng'])
            if d <= 150:
                if near_since is None:
                    near_since = r[0]
                continue
            if near_since is not None:
                dwell = rs[i - 1][0] - near_since
                far = max(hav(x[1], x[2], st['lat'], st['lng']) for x in rs[i:] if x[0] - r[0] <= 25 * 60)
                if dwell >= 60 and far >= 1200:
                    starts.append((r[0], plate, fs, si, i))
                near_since = None
starts.sort()
matched, trip_of = set(), {}
for s in starts:
    ts, plate, fs, si, i = s
    sd = sd_of(ts)
    c = []
    for day in {sd, sd.fromordinal(sd.toordinal() - 1)}:
        for dep, lid, tm in departures(day):
            lo, hi = WIN[lid]
            if FIRST[lid] == fs and dep + lo * 60 <= ts <= dep + hi * 60 and (day, lid, tm) not in matched:
                c.append((dep, day, lid, tm))
    if c:
        m = min(c)
        matched.add(m[1:])
        trip_of[s] = m

next_start_idx = defaultdict(list)
for s in trip_of:
    next_start_idx[s[3]].append(s[4])

reach = defaultdict(Counter)       # first stop -> radius -> trips reaching it
n_trips = Counter()
delay = defaultdict(list)          # (fs, radius) -> seconds after first fix within 300 m
min_d_300 = defaultdict(list)      # fs -> closest fix (m) among trips reaching 300 m
miss100 = defaultdict(Counter)     # fs -> what came after a trip that reached 300 m but never 100 m
tail_300 = []                      # seconds listed after first fix within 300 m, trips ending their listing
tail_100 = []
last_fix_d = defaultdict(list)     # fs -> distance of last fix when the listing ends after arrival
line_n = Counter(); line_reach = defaultdict(Counter); last_hist = defaultdict(Counter); gdist = defaultdict(list)
g = json.load(open(f'{ROOT}/data/geojson/polygons/garage.geojson'))
GP = (g['features'][0] if 'features' in g else g)['geometry']['coordinates'][0]
GC = (sum(p[0] for p in GP) / len(GP), sum(p[1] for p in GP) / len(GP))
print('garage centroid distance from first stops (m):', {fs: round(hav(STOPS[fs]['lat'], STOPS[fs]['lng'], GC[1], GC[0])) for fs in FIRST_STOPS})
for s, (dep, day, lid, tm) in trip_of.items():
    ts, plate, fs, si, i = s
    rs = segments[si][1]
    st = STOPS[fs]
    later = [j for j in next_start_idx[si] if j > i]
    end = min(later) if later else len(rs)
    away = False
    first = {}
    closest = None
    for r in rs[i:end]:
        d = hav(r[1], r[2], st['lat'], st['lng'])
        if d >= 1200:
            away = True
        if not away:
            continue
        for R in RADII:
            if d <= R and R not in first:
                first[R] = r[0]
        if 300 in first:
            closest = d if closest is None else min(closest, d)
    n_trips[fs] += 1
    line_n[lid] += 1
    if 300 in first:
        line_reach[lid][300] += 1
    if 100 in first:
        line_reach[lid][100] += 1
    if 300 in first and not later:
        last_hist[fs][min(300, int(hav(rs[-1][1], rs[-1][2], st['lat'], st['lng']) // 25 * 25))] += 1
        gdist[fs].append(hav(rs[-1][1], rs[-1][2], GC[1], GC[0]))
    for R in first:
        reach[fs][R] += 1
    if 300 in first:
        min_d_300[fs].append(closest)
        for R in (50, 100, 150, 200):
            if R in first:
                delay[(fs, R)].append(first[R] - first[300])
        if 100 not in first:
            miss100[fs]['next trip started from the stop' if later else 'listing ended'] += 1
        if not later:
            tail_300.append(rs[-1][0] - first[300])
            last_fix_d[fs].append(hav(rs[-1][1], rs[-1][2], st['lat'], st['lng']))
            if 100 in first:
                tail_100.append(rs[-1][0] - first[100])

print(f'\n== arrival radius: {len(trip_of)} matched trips')
for fs in FIRST_STOPS:
    n = n_trips[fs]
    if not n:
        continue
    print(f'  {fs} ({n} trips): reached within ' + ', '.join(f'{R} m {reach[fs][R]/n:.1%}' for R in RADII))
    print(f'     closest fix after reaching 300 m (m): {pct(min_d_300[fs])}')
    for R in (200, 150, 100, 50):
        print(f'     seconds from first fix within 300 m to first within {R} m: {pct(delay[(fs, R)])}')
    print(f'     reached 300 m but never 100 m, then: {dict(miss100[fs])}')
    print(f'     last trip of a listing: distance of last listed fix (m): {pct(last_fix_d[fs])}')
print(f'  last trip of a listing: seconds listed after first fix within 300 m: {pct(tail_300)}')
print(f'  last trip of a listing: seconds listed after first fix within 100 m: {pct(tail_100)}')

print('  per line: trips, reached 300 m, reached 100 m:', {l: (line_n[l], line_reach[l][300], line_reach[l][100]) for l in sorted(line_n)})
for fs in FIRST_STOPS:
    if last_hist[fs]:
        print(f'  {fs}: last listed fix distance, 25 m bins: {dict(sorted(last_hist[fs].items()))}; distance to garage centroid: {pct(gdist[fs])}')
