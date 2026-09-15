r"""What the 2026-01-18 backup holds that the legacy tables no longer do, and where ids are missing.

Usage: python3 deleted_rows.py rows.csv restored.csv > out/deleted_rows.txt

Read-only; neither extract is committed.
- rows.csv: both legacy tables, made as in ../pre-departure-rows/pre_departure.py.
- restored.csv: the backup (ring_history only, 2025-09-25 to 2026-01-17), made with
  psql "$RESTORED_DATABASE_URL" -c "\copy (select 'r' as src, id, trip_id, plate, extract(epoch from timestamp)::bigint as ts, lat, lng, color, state from ring_history order by ts) to 'restored.csv' with csv header"
"""
import csv, json, sys
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
TZ = timezone(timedelta(hours=3))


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
month = lambda ts: (datetime.fromtimestamp(ts, TZ) - timedelta(hours=6)).strftime('%Y-%m')
day = lambda ts: datetime.fromtimestamp(ts, TZ).strftime('%Y-%m-%d')

cur = {int(r['id']): (int(r['ts']), r['trip_id']) for r in csv.DictReader(open(sys.argv[1]))}
bak = {int(r['id']): r for r in csv.DictReader(open(sys.argv[2]))}


def gaps(pairs, label):
    G = {}
    pairs = sorted(pairs)
    for (i1, t1), (i2, t2) in zip(pairs, pairs[1:]):
        if i2 - i1 > 1:
            g = G.setdefault(month(t1), {'gaps': 0, 'ids': 0, 'first': day(t1), 'last': day(t2)})
            g['gaps'] += 1
            g['ids'] += i2 - i1 - 1
            g['last'] = day(t2)
    print(f'== {label}: missing ids, by service month of the row before the gap')
    print(f"{'month':<9}{'gaps':>7}{'missing':>9}  days")
    for m, g in sorted(G.items()):
        print(f"{m:<9}{g['gaps']:>7}{g['ids']:>9}  {g['first']}..{g['last']}")
    print()


gaps([(i, t) for i, (t, _) in cur.items()], 'legacy tables (ring_history + ring_archive)')
gaps([(i, int(r['ts'])) for i, r in bak.items()], 'backup')

S = defaultdict(Counter)
trips = {}  # backup trip_id -> [first ts, rows left in the legacy tables]
for i, r in bak.items():
    ts = int(r['ts'])
    c = S[month(ts)]
    c['backup'] += 1
    t = trips.setdefault(r['trip_id'], [ts, 0])
    t[0] = min(t[0], ts)
    if i in cur:
        c['in_tables'] += 1
        t[1] += 1
        if cur[i][1] != r['trip_id']:
            c['trip_id_changed'] += 1
        continue
    c['backup_only'] += 1
    try:
        lat, lng = float(r['lat']), float(r['lng'])
    except ValueError:
        continue
    if in_poly(lng, lat, GARAGE):
        c['garage'] += 1
    elif not in_poly(lng, lat, CAMPUS):
        c['off_campus'] += 1
for t0, left in trips.values():
    if not left:
        S[month(t0)]['trip_ids_gone'] += 1

cols = ['backup', 'in_tables', 'trip_id_changed', 'backup_only', 'garage', 'off_campus', 'trip_ids_gone']
print('== backup rows by service month')
print('   in_tables: same id in ring_history or ring_archive; trip_id_changed: of those, under another trip_id now')
print('   garage, off_campus: of backup_only; trip_ids_gone: backup trip_ids with no row left in the tables')
print(f"{'month':<9}" + ''.join(f'{c:>16}' for c in cols))
tot = Counter()
for m in sorted(S):
    tot.update(S[m])
    print(f'{m:<9}' + ''.join(f'{S[m][c]:>16}' for c in cols))
print(f"{'total':<9}" + ''.join(f'{tot[c]:>16}' for c in cols))
end = max(int(r['ts']) for r in bak.values())
print(f'\nrows in the tables up to the backup\'s last row ({day(end)}) that the backup lacks:',
      sum(1 for i, (t, _) in cur.items() if t <= end and i not in bak))
