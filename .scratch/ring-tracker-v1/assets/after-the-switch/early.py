# The window's 5 min, on the record since 13 Oct 2026. Two checks, by the first argument:
# - `missed`: for each ghost bus, any vehicle that left the line's first stop 5 to 15 min before the departure
#   time, before its window opened, and reached the line's 3rd stop within 20 min after. Early departures the
#   5 min still misses.
# - `taken-back`: for each departure, any vehicle that left the first stop 3 to 5 min before the departure
#   time and didn't reach the 3rd stop within 20 min: starts the 5 min adds that are taken back.
# Leaving is a fix over 150 m from the first stop whose previous fix was within 150 m of it. Reaching is a fix
# within 100 m of the stop.
# Run from the repo root with .env loaded: python3 -I .../early.py missed > .../out/early.txt
import csv, datetime as dt, io, json, math, os, subprocess, sys

mode = sys.argv[1]
campus = dt.timezone(dt.timedelta(hours=3))
stops = json.load(open('data/stops.json'))
lines = {l['id']: l['sections'][0]['stops'] for l in json.load(open('data/lines.json'))['lines']}

def query(sql):
    run = subprocess.run(['psql', os.environ['DATABASE_URL'], '-Atc', f'copy ({sql}) to stdout csv'],
                         capture_output=True, text=True)
    if run.returncode: sys.exit('psql failed')
    return list(csv.reader(io.StringIO(run.stdout)))

def metres(a, b):
    x = (b[1] - a[1]) * math.cos(math.radians(a[0])) * 111320
    return math.hypot(x, (b[0] - a[0]) * 111320)

def clock(t): return dt.datetime.fromtimestamp(t, campus).strftime('%d %b %H:%M:%S')

which = "and status = 'ghost_bus'" if mode == 'missed' else ''
departures = query(f"select line, extract(epoch from departure), status, coalesce(plate, '') from trips "
                   f"where service_day >= '2026-10-13' {which} order by departure")
print(f'departures since 13 Oct looked at: {len(departures)}')
fixes = {}
for plate, ts, lat, lng in query("select plate, extract(epoch from timestamp), lat, lng from observations "
                                 "where timestamp >= '2026-10-13' and legacy_id is null order by plate, timestamp"):
    fixes.setdefault(plate, []).append((float(ts), (float(lat), float(lng))))

earliest, latest = (15, 5) if mode == 'missed' else (5, 3)
found = 0
for line, dep, status, driver in departures:
    dep = float(dep)
    first, third = (stops[lines[line][0]], stops[lines[line][2]])
    first, third = (first['lat'], first['lng']), (third['lat'], third['lng'])
    for plate, all_fixes in fixes.items():
        fs = [f for f in all_fixes if dep - 15 * 60 <= f[0] <= dep + 20 * 60]
        for (t0, p0), (t1, p1) in zip(fs, fs[1:]):
            if not (dep - earliest * 60 <= t1 < dep - latest * 60): continue
            if not metres(p0, first) <= 150 < metres(p1, first): continue
            reached = next((t for t, p in fs if t1 < t <= t1 + 20 * 60 and metres(p, third) <= 100), None)
            if (mode == 'missed') != (reached is None):
                found += 1
                what = f'reached the 3rd stop at {clock(reached)}' if reached else 'never reached the 3rd stop'
                print(f'  {line} {clock(dep)}: {plate} left at {clock(t1)}, {(dep - t1) / 60:.1f} min early, {what}; '
                      f'the departure is {status}{" by " + driver if driver else ""}')
print(f'found: {found}')
