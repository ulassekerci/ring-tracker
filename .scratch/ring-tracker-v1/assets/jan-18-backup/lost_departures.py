r"""Driven trips that exist only in the 2026-01-18 backup, and which of them are departures missing from the legacy tables.

Usage: python3 lost_departures.py rows.csv restored.csv > out/lost_departures.txt

Read-only. rows.csv and restored.csv are made as in deleted_rows.py.
- Lost trip: a backup trip_id with no row left in the legacy tables that gets >= 1500 m from its first stop (line by color,
  yr = Sarı-Kırmızı). Lost trips by one plate less than 180 s apart are joined into one run.
- Extra service: 06 GE 5352's runs from 2025-11-10 to 2026-01-17 starting 16:30-19:00 (ticket 09), counted apart.
- Departure: a run whose first row is within 350 m of its first stop, with no trip of that line in the tables leaving within
  5 min of it. Leaving = the row after the last one within 150 m of the first stop before the farthest point.
- Full loop: a departure that also ends within 350 m of its first stop.
"""
import bisect, csv, json, math, sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
TZ = timezone(timedelta(hours=3))
FAM = {'#FFFF57': 'yr', '#FF0000': 'yr', '#737373': 'gray', '#A64D00': 'brown', '#9600CD': 'purple', '#0000FF': 'blue'}
FIRST = {'yr': 'a2Metro', 'gray': 'a2Metro', 'brown': 'a1Kapisi', 'purple': 'a1Kapisi', 'blue': 'doguYurtlar'}


def hav(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 12742000 * math.asin(math.sqrt(a))


loc = lambda ts: datetime.fromtimestamp(ts, TZ)
month = lambda ts: (loc(ts) - timedelta(hours=6)).strftime('%Y-%m')


def row(r):
    try:
        return int(r['ts']), r['plate'], float(r['lat']), float(r['lng']), FAM.get(r['color'], '?')
    except ValueError:
        return None


def feats(rs):
    """(line, distances to its first stop, leaving time) for time-sorted rows, or None without a known line."""
    fam = Counter(x[4] for x in rs).most_common(1)[0][0]
    if fam not in FIRST:
        return None
    s = STOPS[FIRST[fam]]
    ds = [hav(x[2], x[3], s['lat'], s['lng']) for x in rs]
    far = max(range(len(rs)), key=ds.__getitem__)
    near = [i for i in range(far) if ds[i] <= 150]
    return fam, ds, rs[near[-1] + 1][0] if near else rs[0][0]


ids, cur = set(), defaultdict(list)
for r in csv.DictReader(open(sys.argv[1])):
    ids.add(r['id'])
    x = row(r)
    if x:
        cur[(r['src'], r['trip_id'])].append(x)
leaving = defaultdict(list)
for rs in cur.values():
    rs.sort()
    f = feats(rs)
    if f and max(f[1]) >= 1500:
        leaving[f[0]].append(f[2])
for v in leaving.values():
    v.sort()

bak, kept = defaultdict(list), set()
for r in csv.DictReader(open(sys.argv[2])):
    if r['id'] in ids:
        kept.add(r['trip_id'])
        continue
    x = row(r)
    if x:
        bak[r['trip_id']].append(x)
lost = []
for tid, rs in bak.items():
    rs.sort()
    f = feats(rs) if tid not in kept else None
    if f and max(f[1]) >= 1500:
        lost.append(rs)
lost.sort(key=lambda rs: (rs[0][1], rs[0][0]))
runs = []
for rs in lost:
    if runs and runs[-1][-1][1] == rs[0][1] and 0 <= rs[0][0] - runs[-1][-1][0] < 180:
        runs[-1].extend(rs)
    else:
        runs.append(list(rs))


def extra_service(plate, ts):
    t = loc(ts)
    return plate == '06 GE 5352' and date(2025, 11, 10) <= t.date() <= date(2026, 1, 17) and 16 * 60 + 30 <= t.hour * 60 + t.minute <= 19 * 60


T, times = defaultdict(Counter), defaultdict(Counter)
for rs in runs:
    rs.sort()
    f = feats(rs)
    if not f:
        continue
    fam, ds, dep = f
    c = T[month(rs[0][0])]
    c['lost_runs'] += 1
    if extra_service(rs[0][1], rs[0][0]):
        c['extra_service'] += 1
        continue
    L = leaving[fam]
    i = bisect.bisect_left(L, dep - 300)
    if ds[0] > 350 or (i < len(L) and L[i] <= dep + 300):
        continue
    c['departures'] += 1
    c[fam] += 1
    c['full_loop'] += ds[-1] <= 350
    t = loc(dep)
    times[fam][f'{t.hour:02d}:{t.minute // 5 * 5:02d}'] += 1

fams = ['yr', 'gray', 'purple', 'brown', 'blue']
cols = ['lost_runs', 'extra_service', 'departures', *fams, 'full_loop']
print(f"{'month':<9}" + ''.join(f'{c:>14}' for c in cols))
tot = Counter()
for m in sorted(T):
    tot.update(T[m])
    print(f'{m:<9}' + ''.join(f'{T[m][c]:>14}' for c in cols))
print(f"{'total':<9}" + ''.join(f'{tot[c]:>14}' for c in cols))
print('\ndeparture leaving times, 5-min bins:')
for f in fams:
    print(f'  {f}:', ', '.join(f'{k} x{v}' for k, v in sorted(times[f].items())))
