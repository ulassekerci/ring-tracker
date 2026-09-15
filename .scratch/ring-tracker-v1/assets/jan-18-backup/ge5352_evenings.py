r"""06 GE 5352 on weekdays 2025-11-10 to 2026-01-17 from 16:45: its extra-service runs, with rows deleted since the 2026-01-18 backup.

Usage: python3 ge5352_evenings.py rows.csv restored.csv > out/ge5352_evenings.txt

Read-only. rows.csv and restored.csv are made as in deleted_rows.py; backup rows whose id is in neither legacy table are added.
P is the spot near rektorluk where the runs come to rest (../winter-1700-runs/make_geojson.py).
A run: first row by 17:05, a row within 100 m of P by 17:30, and no row within 150 m of a2Metro before that.
Columns (local time): first row (G = inside the garage polygon); the first stretch of rows within 100 m of P; first off-campus
row after it; farthest from a2Metro after it; last row before 20:00; rows from the tables / only in the backup; where the
run's rows up to P are.
"""
import bisect, csv, json, math, sys
from datetime import date, datetime, timedelta, timezone

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
PLATE = '06 GE 5352'
P = (39.895183, 32.784660)
TZ = timezone(timedelta(hours=3))
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
A2 = (STOPS['a2Metro']['lat'], STOPS['a2Metro']['lng'])


def hav(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 12742000 * math.asin(math.sqrt(a))


def poly(name):
    g = json.load(open(f'{ROOT}/data/geojson/polygons/{name}.geojson'))
    geom = (g['features'][0] if 'features' in g else g)['geometry']
    return geom['coordinates'][0] if geom['type'] == 'Polygon' else geom['coordinates'][0][0]


def in_poly(lng, lat, poly):
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


GARAGE, CAMPUS = poly('garage'), poly('campus')
hm = lambda ts: datetime.fromtimestamp(ts, TZ).strftime('%H:%M') if ts else '-'
at = lambda d, h, m: int(datetime(d.year, d.month, d.day, h, m, tzinfo=TZ).timestamp())

rows, ids = [], set()
for src, path in (('tables', sys.argv[1]), ('backup', sys.argv[2])):
    for r in csv.DictReader(open(path)):
        if src == 'tables':
            ids.add(r['id'])
        elif r['id'] in ids:
            continue
        if r['plate'] != PLATE:
            continue
        try:
            rows.append((int(r['ts']), float(r['lat']), float(r['lng']), src))
        except ValueError:
            pass
rows.sort()
T = [r[0] for r in rows]

print(f"{'day':<15}{'first':<8}{'at P':<13}{'off campus':<11}{'far m':>7}{'last':>7}{'tables/backup':>15}  run")
runs, no_run = [], []
d = date(2025, 11, 10)
while d <= date(2026, 1, 17):
    rs = rows[bisect.bisect_left(T, at(d, 16, 45)):bisect.bisect_left(T, at(d, 20, 0))]
    d, day = d + timedelta(days=1), d
    if day.weekday() >= 5 or not rs:
        continue
    near = [hav(r[1], r[2], *P) <= 100 for r in rs]
    i0 = near.index(True) if True in near else None
    i1 = i0
    while i1 is not None and i1 + 1 < len(rs) and near[i1 + 1]:
        i1 += 1
    before = rs[:i0] if i0 is not None else rs
    min_a2 = min((hav(r[1], r[2], *A2) for r in before), default=9999)
    is_run = i0 is not None and rs[0][0] <= at(day, 17, 5) and rs[i0][0] <= at(day, 17, 30) and min_a2 > 150
    after = rs[i1 + 1:] if i1 is not None else []
    off = next((r[0] for r in after if not in_poly(r[2], r[1], CAMPUS)), None)
    far = round(max(hav(r[1], r[2], *A2) for r in after)) if after else None
    n_tab = sum(r[3] == 'tables' for r in rs)
    run_src = {r[3] for r in rs[:i1 + 1]} if is_run else set()
    first = hm(rs[0][0]) + (' G' if in_poly(rs[0][2], rs[0][1], GARAGE) else '')
    at_p = f'{hm(rs[i0][0])}-{hm(rs[i1][0])}' if i0 is not None else '-'
    print(f"{day} {day:%a}  {first:<8}{at_p:<13}{hm(off):<11}{far if far else '-':>7}"
          f"{hm(rs[-1][0]):>7}{f'{n_tab}/{len(rs) - n_tab}':>15}  {'+'.join(sorted(run_src)) or '-'}")
    if is_run:
        runs.append((day, run_src, rs[0], off, far, rs[-1][0]))
    else:
        all_off = all(not in_poly(r[2], r[1], CAMPUS) for r in rs)
        no_run.append(f"{day} ({hm(rs[0][0])}-{hm(rs[-1][0])}{', all off campus' if all_off else ''})")

print(f'\nruns: {len(runs)} days')
for label, test in (('run rows only in the tables', lambda s: s == {'tables'}), ('only in the backup', lambda s: s == {'backup'}),
                    ('in both', lambda s: len(s) == 2)):
    print(f'  {label}: {sum(test(r[1]) for r in runs)}')
print(f'  first row inside the garage polygon: {sum(in_poly(r[2][2], r[2][1], GARAGE) for r in runs)}')
left = [r for r in runs if r[3]]
span = lambda xs: f'{min(map(hm, xs))}-{max(map(hm, xs))}' if xs else '-'
print(f'  left campus after P: {len(left)}; off campus {span([r[3] for r in left])},'
      f' farthest from a2Metro {min(r[4] for r in left)}-{max(r[4] for r in left)} m, last row {span([r[5] for r in left])}')
print(f'weekdays with rows from 16:45 but no run: {len(no_run)}')
for x in no_run:
    print(' ', x)
