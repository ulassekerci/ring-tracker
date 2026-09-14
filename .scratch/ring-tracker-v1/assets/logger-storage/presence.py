"""Fact check for issue 05: how upstream lists vehicles around departures.

Usage: python3 presence.py rows.csv
Rows: trip_id,lat,lng,color,state,plate,ts,fix,src (legacy rows, one per new fix).
"""
import csv, json, math, sys
from collections import Counter, defaultdict
from datetime import datetime, timezone, date

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
LINES = {l['id']: l for l in json.load(open(f'{ROOT}/data/lines.json'))['lines']}
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
SCHED = json.load(open(f'{ROOT}/data/schedule.json'))
g = json.load(open(f'{ROOT}/data/geojson/polygons/garage.geojson'))
GARAGE = (g['features'][0] if 'features' in g else g)['geometry']['coordinates'][0]

WIN = {'yellow-red': (-3, 10), 'brown': (-3, 10), 'blue': (-3, 15), 'purple': (-3, 15), 'gray-day': (-3, 20), 'gray-night': (-3, 20)}
FIRST = {lid: l['sections'][0]['stops'][0] for lid, l in LINES.items()}
FIRST_STOPS = sorted(set(FIRST.values()))
GAP = 330  # parked trackers report at least every 300 s


def hav(lat1, lng1, lat2, lng2):
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def in_poly(lng, lat, poly):
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def sd_of(ts):
    s = ts - 3 * 3600
    return datetime.fromtimestamp(s, timezone.utc).date()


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
            return None, 'holiday'
    for t in SCHED['temporary']:
        if t['start'] <= iso <= t['end']:
            if t.get('unknown'):
                return None, 'unknown'
            return t['weekends' if sd.weekday() >= 5 else 'weekdays'], t['name']
    return SCHED['default']['weekends' if sd.weekday() >= 5 else 'weekdays'], 'default'


_dep_cache = {}
def departures(sd):
    """[(abs_ts, line_id, 'HH:MM')] for a service day, [] if no known timetable."""
    if sd not in _dep_cache:
        blk, _ = block_for(sd)
        out = []
        if blk:
            base = sd_epoch(sd) + 3 * 3600
            for lid, times in blk.items():
                for t in times:
                    out.append((base + hhmm_ss(t), lid, t))
        _dep_cache[sd] = sorted(out)
    return _dep_cache[sd]


def pct(xs, ps=(0.05, 0.25, 0.5, 0.75, 0.95)):
    xs = sorted(xs)
    if not xs:
        return '-'
    return ' '.join(f'p{int(p*100)}={xs[min(len(xs)-1, int(p*len(xs)))]:.1f}' for p in ps)


def word(state):
    return (state or '').rsplit(' - ', 1)[-1].strip()


# ---- E. schedule window overlap check (same first stop, different lines, same block)
print('== E. first stops, and lines passing them mid-route')
for fs in FIRST_STOPS:
    starts = [lid for lid in LINES if FIRST[lid] == fs]
    passes = [lid for lid, l in LINES.items()
              if any(fs in sec['stops'][1:-1] or (i > 0 and fs in sec['stops'][:1]) for i, sec in enumerate(l['sections']))]
    ends = [lid for lid, l in LINES.items() if l['sections'][-1]['stops'][-1] == fs]
    print(f'  {fs}: first stop of {starts}; passed mid-route by {passes}; last stop of {ends}')

print('== E. overlapping departure windows between different lines sharing a first stop')
blocks = [('default/weekdays', SCHED['default']['weekdays']), ('default/weekends', SCHED['default']['weekends'])]
for t in SCHED['temporary']:
    if not t.get('unknown'):
        blocks += [(f"{t['name']}/weekdays", t['weekdays']), (f"{t['name']}/weekends", t['weekends'])]
any_overlap = False
for name, blk in blocks:
    ws = []
    for lid, times in blk.items():
        lo, hi = WIN[lid]
        for tm in times:
            s = hhmm_ss(tm)
            ws.append((FIRST[lid], s + lo * 60, s + hi * 60, lid, tm))
    for i, a in enumerate(ws):
        for b in ws[i + 1:]:
            if a[0] == b[0] and a[3] != b[3] and a[1] < b[2] and b[1] < a[2]:
                any_overlap = True
                print(f'  {name}: {a[3]} {a[4]} overlaps {b[3]} {b[4]} at {a[0]}')
    same_time = Counter(tm for lid, times in blk.items() for tm in times)
    dup = sorted(t for t, c in same_time.items() if c > 1)
    if dup:
        print(f'  {name}: departures at the same HH:MM on different lines: {dup}')
if not any_overlap:
    print('  none')

# ---- load rows
rows = defaultdict(list)
with open(sys.argv[1]) as f:
    for r in csv.DictReader(f):
        rows[r['plate']].append((int(r['ts']), float(r['lat']), float(r['lng']), word(r['state']),
                                 int(r['fix']) if r['fix'] else None, r['trip_id']))

# ---- listings
segments = []  # (plate, [rows])
for plate, rs in rows.items():
    rs.sort()
    cur = [rs[0]]
    for prev, r in zip(rs, rs[1:]):
        if r[0] - prev[0] > GAP:
            segments.append((plate, cur))
            cur = []
        cur.append(r)
    segments.append((plate, cur))

# ---- B. trip starts at first stops, matched greedily in order to departures
starts = []  # (ts, plate, fs, seg_index)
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
matched = {}  # (sd, lid, hhmm) -> start tuple
trip_of_start = {}
for s in starts:
    ts, plate, fs, si, i = s
    sd = sd_of(ts)
    cands = []
    for day in {sd, sd.fromordinal(sd.toordinal() - 1)}:
        for dep, lid, tm in departures(day):
            if FIRST[lid] != fs:
                continue
            lo, hi = WIN[lid]
            if dep + lo * 60 <= ts <= dep + hi * 60 and (day, lid, tm) not in matched:
                cands.append((dep, day, lid, tm))
    if cands:
        dep, day, lid, tm = min(cands)
        matched[(day, lid, tm)] = s
        trip_of_start[s] = (dep, day, lid, tm)

print(f'\n== B. detected starts {len(starts)}, matched to a departure {len(trip_of_start)}')
n_dep = sum(len(departures(d)) for d in {sd_of(r[0]) for rs in rows.values() for r in rs})
print(f'   departures on logged service days with a known timetable: {n_dep}')

# ---- A/D. how each matched trip's vehicle was first listed
by_seg = defaultdict(list)
for s, t in trip_of_start.items():
    by_seg[s[3]].append((s, t))
cls = Counter()
fresh_offsets = defaultdict(list)
fresh_garage = Counter()
fresh_word = Counter()
fresh_fix_age = []
end_after_arrival = []
long_listed = []
for si, trips in by_seg.items():
    plate, rs = segments[si]
    trips.sort()
    seg_t0 = rs[0][0]
    for k, (s, (dep, day, lid, tm)) in enumerate(trips):
        if k > 0:
            cls['same listing as the vehicle\'s previous trip'] += 1
            continue
        off = (dep - seg_t0) / 60
        if 0 <= off <= 15:
            cls['vehicle listed by upstream 0-15 min before the departure'] += 1
            fresh_offsets[lid].append(off)
            r0 = rs[0]
            fresh_garage['in garage polygon' if in_poly(r0[2], r0[1], GARAGE) else
                         f"within 350 m of first stop" if hav(r0[1], r0[2], STOPS[FIRST[lid]]['lat'], STOPS[FIRST[lid]]['lng']) <= 350
                         else 'elsewhere'] += 1
            fresh_word[(lid, r0[3])] += 1
            if r0[4]:
                fresh_fix_age.append(r0[0] - r0[4])
        elif off < 0:
            cls['vehicle appeared after the departure time (start found later)'] += 1
        else:
            cls['vehicle listed >15 min before, no earlier trip in that listing'] += 1
            long_listed.append(off)
    # end of listing vs last trip's arrival
    s, (dep, day, lid, tm) = trips[-1]
    st = STOPS[FIRST[lid]]
    away = False
    arr = None
    for r in rs[s[4]:]:
        d = hav(r[1], r[2], st['lat'], st['lng'])
        if d >= 1200:
            away = True
        if away and d <= (200 if FIRST[lid] == 'doguYurtlar' else 300):
            arr = r[0]
            break
    if arr:
        end_after_arrival.append((rs[-1][0] - arr) / 60)

print('\n== A. how matched trips\' vehicles were first listed by upstream')
for k, v in cls.most_common():
    print(f'   {v:5d}  {k}')
print('\n   minutes between being listed and the departure, by line (fresh appearances only):')
for lid, xs in sorted(fresh_offsets.items()):
    exact = sum(1 for x in xs if 7.5 <= x <= 8.5)
    print(f'   {lid:11s} n={len(xs):4d} {pct(xs)}  share in [7.5, 8.5]: {exact/len(xs):.0%}')
allx = [x for xs in fresh_offsets.values() for x in xs]
hist = Counter(round(x) for x in allx)
print('   histogram (rounded min):', dict(sorted(hist.items())))
print('   where the first row is:', dict(fresh_garage))
print('   fix age at first row (s):', pct(fresh_fix_age) if fresh_fix_age else 'no fix_ts')
print('   (line, color word at first row):', dict(fresh_word.most_common(20)))
print('   listed >15 min before without an earlier trip, minutes:', pct(long_listed))

print('\n== C. minutes the vehicle stays listed after its last trip of that listing arrives')
print('  ', pct(end_after_arrival, (0.1, 0.25, 0.5, 0.75, 0.9)), f'n={len(end_after_arrival)}')
print('   histogram:', dict(sorted(Counter(min(30, round(x)) for x in end_after_arrival).items())))

# ---- F. listings that never produced a matched trip
orphan = [si for si in range(len(segments)) if si not in by_seg]
dur = [(segments[si][1][-1][0] - segments[si][1][0][0]) / 60 for si in orphan]
print(f'\n== F. listings with no matched trip: {len(orphan)} of {len(segments)}; duration min {pct(dur)}')
