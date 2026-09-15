r"""Garage-polygon rows per month and table, and approach fragments per month and first stop.

Usage: python3 garage_and_fragments.py rows.csv [restored.csv] > out/garage_and_fragments.txt

Read-only. rows.csv is an extract of both legacy tables (not committed), made with:
  psql "$LEGACY_DATABASE_URL" -c "\copy (select 'h' as src, id, trip_id, plate, extract(epoch from timestamp)::bigint as ts, lat, lng, color, state from ring_history union all select 'a', id, trip_id, plate, extract(epoch from timestamp)::bigint, lat, lng, color, state from ring_archive order by ts) to 'rows.csv' with csv header"
restored.csv is the 2026-01-18 backup, made as in ../jan-18-backup/deleted_rows.py. Its rows whose id is in neither table are added as src 'd'.
"""
import csv, json, math, sys
from collections import defaultdict, Counter
from datetime import datetime, timezone, timedelta
from statistics import median
ROOT = '/Users/ulassekerci/Developer/ring-tracker'
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
g = json.load(open(f'{ROOT}/data/geojson/polygons/garage.geojson'))
GARAGE = (g['features'][0] if 'features' in g else g)['geometry']['coordinates'][0]
TZ = timezone(timedelta(hours=3))
FAM = {'#FFFF57': 'yr', '#FF0000': 'yr', '#737373': 'gray', '#A64D00': 'brown', '#9600CD': 'purple', '#0000FF': 'blue'}
FIRST = {'yr': 'a2Metro', 'gray': 'a2Metro', 'brown': 'a1Kapisi', 'purple': 'a1Kapisi', 'blue': 'doguYurtlar'}
def hav(a, b, c, d):
    p1, p2 = math.radians(a), math.radians(c)
    x = math.sin((p2-p1)/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(math.radians(d-b)/2)**2
    return 12742000*math.asin(math.sqrt(x))
def in_poly(lng, lat, poly):
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside
def read_rows():
    """rows.csv as is, then restored.csv's rows whose id is in neither table, as src 'd'."""
    ids = set()
    for r in csv.DictReader(open(sys.argv[1])):
        ids.add(r['id']); yield r
    for path in sys.argv[2:3]:
        for r in csv.DictReader(open(path)):
            if r['id'] not in ids: r['src'] = 'd'; yield r
garage = Counter(); total = Counter()
trips = defaultdict(list)
for r in read_rows():
    try: lat, lng = float(r['lat']), float(r['lng'])
    except ValueError: continue
    ts = int(r['ts']); m = (datetime.fromtimestamp(ts, TZ) - timedelta(hours=6)).strftime('%Y-%m')
    total[(m, r['src'])] += 1
    if in_poly(lng, lat, GARAGE): garage[(m, r['src'])] += 1
    trips[(r['src'], r['trip_id'])].append((ts, lat, lng, FAM.get(r['color'], '?')))
print('== garage-polygon rows per service month (history / archive / only in the backup) ==')
for m in sorted({k[0] for k in total}):
    print(f"{m}  history {garage[(m,'h')]:>5} of {total[(m,'h')]:>6}   archive {garage[(m,'a')]:>5} of {total[(m,'a')]:>6}   backup {garage[(m,'d')]:>5} of {total[(m,'d')]:>6}")
# fragments: trip_ids never 1500 m from first stop, ending within 150 m of it
print('\n== fragments (never >=1500 m from first stop, last row <=150 m from it) per month and first stop ==')
agg = defaultdict(list); first_day = {}
for (src, tid), rs in trips.items():
    rs.sort(); fam = Counter(x[3] for x in rs).most_common(1)[0][0]
    if fam not in FIRST: continue
    s = STOPS[FIRST[fam]]; ds = [hav(x[1], x[2], s['lat'], s['lng']) for x in rs]
    if max(ds) >= 1500 or ds[-1] > 150: continue
    day = (datetime.fromtimestamp(rs[0][0], TZ) - timedelta(hours=6))
    stop = 'A2' if FIRST[fam] == 'a2Metro' else FIRST[fam]
    agg[(day.strftime('%Y-%m'), stop)].append((src, in_poly(rs[0][2], rs[0][1], GARAGE), ds[0], (rs[-1][0]-rs[0][0])/60))
    k = (stop, 'garage' if in_poly(rs[0][2], rs[0][1], GARAGE) else 'nogarage')
    d = day.strftime('%Y-%m-%d')
    first_day.setdefault(k, []).append(d)
print(f"{'month':<8}{'stop':<12}{'n':>5}{'in hist':>8}{'in backup':>10}{'starts in garage':>18}{'start dist p50':>16}{'dur min p50':>12}")
for k in sorted(agg):
    v = agg[k]
    print(f"{k[0]:<8}{k[1]:<12}{len(v):>5}{sum(x[0]=='h' for x in v):>8}{sum(x[0]=='d' for x in v):>10}{sum(x[1] for x in v):>18}{median(x[2] for x in v):>16.0f}{median(x[3] for x in v):>12.1f}")
print('\n== earliest service days of fragments ==')
for k, ds in sorted(first_day.items()):
    ds = sorted(set(ds)); print(k, ds[:4], 'days:', len(ds))
