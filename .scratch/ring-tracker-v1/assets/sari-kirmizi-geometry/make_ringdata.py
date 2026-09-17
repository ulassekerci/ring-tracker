"""Convert data/lines.json (plain stop ids) to the old shape geom.py expects ({stop, mins} per stop),
taking mins from the research branch's geometry.txt (same stop sequence required)."""
import json, re, sys
D = sys.argv[1]
ref, cur = {}, None
for line in open(f'{D}/lib/geometry.txt'):
    m = re.match(r'== (.+?)  length=', line)
    if m:
        cur = m.group(1); ref[cur] = []; continue
    m = re.match(r'\s+(\d+) min\s+(\S+)\s+s=', line)
    if m and cur:
        ref[cur].append((m.group(2), int(m.group(1))))
L = json.load(open('/Users/ulassekerci/Developer/ring-tracker/data/lines.json'))['lines']
for l in L:
    seq = []
    for si, sec in enumerate(l['sections']):
        for k, st in enumerate(sec['stops']):
            if si > 0 and k == 0 and seq and seq[-1] == st:
                continue
            seq.append(st)
    r = ref[l['name']]
    ok = [x[0] for x in r] == seq
    print(l['name'], 'sequence matches geometry.txt' if ok else f'MISMATCH {seq} vs {[x[0] for x in r]}')
    mins = iter([x[1] for x in r]) if ok else None
    for si, sec in enumerate(l['sections']):
        new = []
        for k, st in enumerate(sec['stops']):
            if si > 0 and k == 0:
                new.append({'stop': st, 'mins': None}); continue
            new.append({'stop': st, 'mins': next(mins)})
        sec['stops'] = new
    for si, sec in enumerate(l['sections']):
        if si > 0:
            prev = l['sections'][si - 1]['stops'][-1]
            sec['stops'][0]['mins'] = prev['mins']
    l.setdefault('weekend', l['id'].startswith('gray')); l.setdefault('departures', [])
json.dump({'lines': L}, open(f'{D}/ringdata/lines.json', 'w'), ensure_ascii=False, indent=1)
