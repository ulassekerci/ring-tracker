# Legacy fixes missing from the new record, over the overlap export.sh exports.
# The legacy logger writes a row about every 31 s while a vehicle's position stays the same, and the new logger
# writes a fix only when it changes. So each run of one plate's rows at one position is one fix, and it is
# found when the new record has that plate at that position within 60 s of the run.
# Run: python3 -I fixes.py extract > out/fixes.txt
import collections, csv, datetime as dt, sys

d = sys.argv[1]
campus = dt.timezone(dt.timedelta(hours=3))
def clock(ts): return dt.datetime.fromtimestamp(ts, campus).strftime('%d %b %H:%M:%S')

legacy = sorted(csv.DictReader(open(f'{d}/legacy.csv')), key=lambda r: int(r['id']))
new = collections.defaultdict(list)
for r in csv.DictReader(open(f'{d}/new.csv')):
    new[r['plate']].append((float(r['ts']), float(r['lat']), float(r['lng'])))

runs, latest = [], {}
for r in legacy:
    at, ts = (float(r['lat']), float(r['lng'])), float(r['ts'])
    run = latest.get(r['plate'])
    if run and run['at'] == at:
        run['end'] = ts
    else:
        run = {'plate': r['plate'], 'at': at, 'start': ts, 'end': ts}
        runs.append(run)
        latest[r['plate']] = run

end = max(float(r['ts']) for r in legacy)
print(f'legacy rows: {len(legacy)}, {clock(min(float(r["ts"]) for r in legacy))} to {clock(end)}')
print(f'legacy fixes: {len(runs)}')
missing = [u for u in runs if not any(
    u['start'] - 60 <= ts <= u['end'] + 60 and (lat, lng) == u['at'] for ts, lat, lng in new[u['plate']])]
print(f'legacy fixes missing from the new record: {len(missing)}')
for u in missing: print(f'  {u["plate"]} {clock(u["start"])}-{clock(u["end"])} {u["at"]}')

seen = {(r['plate'], float(r['lat']), float(r['lng'])) for r in legacy}
upto = [(p, f) for p, fixes in new.items() for f in fixes if f[0] <= end]
print(f'new fixes up to the legacy end: {len(upto)}, at a position legacy never had: '
      f'{sum((p, f[1], f[2]) not in seen for p, f in upto)}')
