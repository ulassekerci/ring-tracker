r"""For each driven legacy trip, what rows does its vehicle have before it leaves the first stop?

Usage: python3 pre_departure.py rows.csv [restored.csv] > out/pre_departure.txt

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
LOOKBACK = 20 * 60

def hav(lat1, lng1, lat2, lng2):
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))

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
        ids.add(r['id'])
        yield r
    for path in sys.argv[2:3]:
        for r in csv.DictReader(open(path)):
            if r['id'] not in ids:
                r['src'] = 'd'
                yield r

rows = []
for r in read_rows():
    try:
        lat, lng = float(r['lat']), float(r['lng'])
    except ValueError:
        continue
    rows.append((int(r['ts']), r['src'], r['trip_id'], r['plate'], lat, lng, FAM.get(r['color'], '?')))
rows.sort()

by_trip = defaultdict(list)
by_plate = defaultdict(list)
for i, r in enumerate(rows):
    by_trip[(r[1], r[2])].append(r)
    by_plate[r[3]].append(r)
plate_ts = {p: [r[0] for r in rs] for p, rs in by_plate.items()}

import bisect
def dist_to(r, stop):
    s = STOPS[stop]
    return hav(r[4], r[5], s['lat'], s['lng'])

trip_maxd = {}
trip_fam = {}
for k, rs in by_trip.items():
    fam = Counter(r[6] for r in rs).most_common(1)[0][0]
    trip_fam[k] = fam
    if fam in FIRST:
        trip_maxd[k] = max(dist_to(r, FIRST[fam]) for r in rs)

month_stats = defaultdict(Counter)
first_d = defaultdict(list)
wait_s = defaultdict(list)
examples = defaultdict(list)
for k, rs in by_trip.items():
    src, tid = k
    fam = trip_fam[k]
    if src != 'h' or fam not in FIRST or trip_maxd[k] < 1500:
        continue
    stop = FIRST[fam]
    ds = [dist_to(r, stop) for r in rs]
    far = max(range(len(rs)), key=lambda i: ds[i])
    near_idx = [i for i in range(far) if ds[i] <= 150]
    if near_idx:
        dep_ts = rs[near_idx[-1] + 1][0]
    else:
        dep_ts = rs[0][0]
    t0 = datetime.fromtimestamp(rs[0][0], TZ)
    # service day month
    m = (t0 - timedelta(hours=6)).strftime('%Y-%m')
    grp = f'{m} {"A2" if stop == "a2Metro" else "other"}'
    plate = rs[0][3]
    pts = plate_ts[plate]
    lo = bisect.bisect_left(pts, rs[0][0] - LOOKBACK)
    hi = bisect.bisect_left(pts, dep_ts)
    before = by_plate[plate][lo:hi]
    # previous driven trip of this plate ending within lookback => back-to-back, skip for pull-out view
    other_keys = {(r[1], r[2]) for r in before if (r[1], r[2]) != k}
    prev_driven = [ok for ok in other_keys if trip_maxd.get(ok, 0) >= 1500]
    s = month_stats[grp]
    s['trips'] += 1
    if prev_driven:
        s['back_to_back'] += 1
        continue
    s['pullout'] += 1
    first_d[grp].append(ds[0])
    own_near = bool(near_idx)
    any_near = any(dist_to(r, stop) <= 150 for r in before)
    frag = [ok for ok in other_keys if trip_maxd.get(ok, 0) < 1500]
    garage = any(in_poly(r[5], r[4], GARAGE) for r in before)
    if own_near: s['own_tripid_near_stop'] += 1
    if any_near: s['any_fix_near_stop_before_dep'] += 1
    if frag: s['separate_fragment'] += 1
    if any(ok[0] == 'h' for ok in frag): s['fragment_in_history'] += 1
    if any(ok[0] == 'a' for ok in frag): s['fragment_in_archive'] += 1
    if any(ok[0] == 'd' for ok in frag): s['fragment_in_backup'] += 1
    if any(r[1] == 'd' for r in before): s['backup_rows_before_dep'] += 1
    if garage: s['garage_fix_before_dep'] += 1
    if before:
        wait_s[grp].append((dep_ts - before[0][0]) / 60)
    else:
        s['no_rows_before_dep'] += 1
    if len(examples[grp]) < 2 and not any_near:
        examples[grp].append((plate, t0.strftime('%Y-%m-%d %H:%M:%S'), round(ds[0])))

print('Driven ring_history trips (>=1500 m from first stop). Pull-out = no earlier driven trip by the plate in the 20 min before.')
print('Percentages are of pull-outs. first_d = distance of the trip_id\'s first row from the first stop. pre_min = minutes from the first row in the lookback to departure.')
print('fragD% = approach fragment only in the backup; bakB% = any backup-only row before departure (0 without restored.csv).')
print()
hdr = f"{'month stop':<16}{'trips':>6}{'b2b':>6}{'pull':>6}{'none%':>7}{'near%':>7}{'ownNr%':>7}{'frag%':>7}{'fragH%':>7}{'fragA%':>7}{'fragD%':>7}{'bakB%':>7}{'garg%':>7}{'first_d p50':>12}{'pre_min p50':>12}"
print(hdr)
for grp in sorted(month_stats):
    s = month_stats[grp]
    p = s['pullout'] or 1
    pct = lambda c: f"{100 * s[c] / p:6.1f}%"
    fd = f"{median(first_d[grp]):.0f}" if first_d[grp] else '-'
    wm = f"{median(wait_s[grp]):.1f}" if wait_s[grp] else '-'
    print(f"{grp:<16}{s['trips']:>6}{s['back_to_back']:>6}{s['pullout']:>6}{pct('no_rows_before_dep')}{pct('any_fix_near_stop_before_dep')}{pct('own_tripid_near_stop')}{pct('separate_fragment')}{pct('fragment_in_history')}{pct('fragment_in_archive')}{pct('fragment_in_backup')}{pct('backup_rows_before_dep')}{pct('garage_fix_before_dep')}{fd:>12}{wm:>12}")
print()
for grp in sorted(examples):
    print(grp, examples[grp])
