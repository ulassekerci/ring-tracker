"""Fact check for issue 05: upstream lists a bus for a phantom 17:00 Sarı-Kırmızı departure.

For every listing that starts 16:45-17:03 local on a weekday, print when it was listed, where the
vehicle was, and whether/when it left a2Metro. Usage: python3 check_1700.py rows.csv
"""
import csv, json, math, sys
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
STOPS = json.load(open(f'{ROOT}/data/stops.json'))
SCHED = json.load(open(f'{ROOT}/data/schedule.json'))
g = json.load(open(f'{ROOT}/data/geojson/polygons/garage.geojson'))
GARAGE = (g['features'][0] if 'features' in g else g)['geometry']['coordinates'][0]
A2 = STOPS['a2Metro']
GAP = 330
TZ = timezone(timedelta(hours=3))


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


def timetable(d):
    iso = d.isoformat()
    if any(h['start'] <= iso <= h['end'] for h in SCHED['holidays']):
        return 'holiday'
    for t in SCHED['temporary']:
        if t['start'] <= iso <= t['end']:
            return t['name']
    return 'default'


rows = defaultdict(list)
with open(sys.argv[1]) as f:
    for r in csv.DictReader(f):
        rows[r['plate']].append((int(r['ts']), float(r['lat']), float(r['lng']), r['state'].rsplit(' - ', 1)[-1]))

summary = Counter()
lines_out = []
for plate, rs in rows.items():
    rs.sort()
    segs, cur = [], [rs[0]]
    for p, r in zip(rs, rs[1:]):
        if r[0] - p[0] > GAP:
            segs.append(cur)
            cur = []
        cur.append(r)
    segs.append(cur)
    for seg in segs:
        t0 = datetime.fromtimestamp(seg[0][0], TZ)
        if t0.weekday() >= 5 or not (16 * 60 + 45 <= t0.hour * 60 + t0.minute <= 17 * 60 + 3):
            continue
        tt = timetable(t0.date())
        if tt == 'holiday':
            continue
        # first departure from a2Metro: leave 150 m after being within it, and get 1200 m away
        start = None
        near = False
        for i, r in enumerate(seg):
            d = hav(r[1], r[2], A2['lat'], A2['lng'])
            if d <= 150:
                near = True
            elif near:
                if max(hav(x[1], x[2], A2['lat'], A2['lng']) for x in seg[i:]) >= 1200:
                    start = datetime.fromtimestamp(r[0], TZ)
                    break
                near = False
        where = 'garage' if in_poly(seg[0][2], seg[0][1], GARAGE) else f"{hav(seg[0][1], seg[0][2], A2['lat'], A2['lng']):.0f}m from a2Metro"
        dur = (seg[-1][0] - seg[0][0]) / 60
        bucket = 'listed ~16:52' if (16 * 60 + 51) <= t0.hour * 60 + t0.minute <= 16 * 60 + 53 else \
                 'listed ~16:57' if (16 * 60 + 56) <= t0.hour * 60 + t0.minute <= 16 * 60 + 58 else 'listed other'
        if start is None:
            outcome = 'never left a2Metro'
        elif start.hour * 60 + start.minute < 17 * 60 + 3:
            outcome = 'left ~17:00'
        elif start.hour * 60 + start.minute < 17 * 60 + 15:
            outcome = 'left ~17:05'
        else:
            outcome = 'left later'
        summary[(tt, bucket, outcome)] += 1
        lines_out.append(f"{t0:%Y-%m-%d %a} {tt:18s} {plate} listed {t0:%H:%M:%S} ({where}, {seg[0][3]}) "
                         f"start {start:%H:%M:%S} " if start else
                         f"{t0:%Y-%m-%d %a} {tt:18s} {plate} listed {t0:%H:%M:%S} ({where}, {seg[0][3]}) no start ")
        lines_out[-1] += f"listed for {dur:.0f} min"

print('== (timetable, listing time, outcome): count')
for k, v in sorted(summary.items()):
    print(f'  {v:4d}  {k}')
print('\n== sample of individual listings')
for l in sorted(lines_out)[-25:]:
    print(' ', l)
